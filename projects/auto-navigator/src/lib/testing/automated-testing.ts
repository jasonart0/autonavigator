import type {
  NavigatorConfig,
  NavigatorEnvironmentAuthority,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorOwnedTestRecord,
  NavigatorTestLevel,
  NavigatorTestStatus,
  NavigatorWorkflow,
} from '../core/contracts';
import { NavigatorNavigationEngine, type NavigatorApplicationState,
  type NavigatorNavigationDriver, type NavigatorNavigationProgress,
  type NavigatorPlannedAction } from '../navigation/navigation-engine';
import { approvedFeatures, safeText, verifiedWorkflow } from '../core/policy';
import { NavigatorSecurityPolicy, type NavigatorEnvironmentSnapshot } from '../core/security';

export interface NavigatorAutomatedTestRequest {
  runId: string;
  request: string;
  featureId: string;
  workflowId?: string;
  workflowIds?: readonly string[];
  level?: NavigatorTestLevel;
}

export interface NavigatorAutomatedTestCase {
  id: string;
  kind: 'control' | 'workflow' | 'end-to-end';
  objective: string;
  featureId: string;
  workflowId?: string;
  controlIds: readonly string[];
  expectedResults: readonly string[];
  completionSignals: readonly string[];
  potentialFailures: readonly string[];
  initialStatus: 'NOT VERIFIED' | 'SKIPPED';
}

export interface NavigatorAutomatedTestPlan {
  id: string;
  objective: string;
  level: NavigatorTestLevel;
  targetModuleIds: readonly string[];
  targetFeatureIds: readonly string[];
  startingState: NavigatorApplicationState;
  navigationSteps: readonly string[];
  controlsToTest: readonly string[];
  requiredSyntheticData: readonly string[];
  expectedResults: readonly string[];
  completionSignals: readonly string[];
  potentialFailures: readonly string[];
  cases: readonly NavigatorAutomatedTestCase[];
  authorized: boolean;
  blocker?: string;
}

export interface NavigatorTestEvidence {
  caseId: string;
  featureId: string;
  workflowId?: string;
  stepId?: string;
  controlId?: string;
  completionSignal?: string;
  expected: string;
  actual: string;
  status: NavigatorTestStatus;
  evidenceId?: string;
}

export interface NavigatorAutomatedTestResult {
  caseId: string;
  status: NavigatorTestStatus;
  message: string;
  completedStepIds: readonly string[];
  evidence: readonly NavigatorTestEvidence[];
}

export interface NavigatorAutomatedTestReport {
  runId: string;
  plan: NavigatorAutomatedTestPlan;
  status: NavigatorTestStatus;
  results: readonly NavigatorAutomatedTestResult[];
  evidence: readonly NavigatorTestEvidence[];
  cleanupStatus: NavigatorTestStatus;
  ownedRecords: readonly NavigatorOwnedTestRecord[];
  summary: Readonly<Record<NavigatorTestStatus, number>>;
}

export interface NavigatorAutomatedTestingOptions {
  host: NavigatorHostBridge;
  knowledge(signal: AbortSignal): Promise<NavigatorKnowledge>;
  environment?: NavigatorConfig['automatedTesting'];
  authority?: NavigatorEnvironmentAuthority;
  origin: string;
  driver?: NavigatorNavigationDriver;
  onProgress?(progress: NavigatorNavigationProgress): void;
  onEvidence?(evidence: NavigatorTestEvidence): void;
}

export function inferNavigatorTestLevel(request: string): NavigatorTestLevel {
  if (/\b(?:end[ -]?to[ -]?end|e2e|backend|api|database)\b/i.test(request)) return 3;
  if (/\b(?:tab|button|control|field|input|dropdown|accordion)s?\b/i.test(request) ||
      /\b(?:all|every|registered|untested)\b/i.test(request)) return 1;
  return 2;
}

/** Autonomous QA runner restricted to an explicitly authorized synthetic environment. */
export class NavigatorAutomatedTestingEngine {
  private readonly security: NavigatorSecurityPolicy;
  private environmentSnapshot?: NavigatorEnvironmentSnapshot;

  constructor(private readonly options: NavigatorAutomatedTestingOptions) {
    this.security = new NavigatorSecurityPolicy(options.authority);
  }

  async plan(request: NavigatorAutomatedTestRequest, signal: AbortSignal): Promise<NavigatorAutomatedTestPlan> {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(request.runId) || !safeText(request.request, 500))
      throw new Error('The automated test request is invalid.');
    const level = request.level ?? inferNavigatorTestLevel(request.request);
    const knowledge = await this.options.knowledge(signal);
    signal.throwIfAborted();
    const allowed = approvedFeatures(knowledge, this.options.host);
    const target = allowed.find(({ id }) => id === request.featureId);
    if (!target) throw new Error('The requested test feature is not available.');
    const broad = /\b(?:all|every|module|untested|registered)\b/i.test(request.request);
    const moduleIds = knowledge.modules.filter((module) => module.id === target.id ||
      module.featureIds.includes(target.id)).map(({ id }) => id);
    const featureIds = new Set([target.id]);
    if (broad) {
      for (const module of knowledge.modules) {
        if (moduleIds.includes(module.id) || module.id === target.id)
          for (const id of module.featureIds) if (allowed.some((feature) => feature.id === id)) featureIds.add(id);
      }
      for (const id of target.childFeatureIds || []) if (allowed.some((feature) => feature.id === id)) featureIds.add(id);
    }
    const features = allowed.filter(({ id }) => featureIds.has(id));
    const workflows = features.flatMap((feature) => (feature.workflows || []).flatMap((candidate) => {
      const requestedIds = request.workflowIds?.length ? request.workflowIds :
        request.workflowId ? [request.workflowId] : undefined;
      if (requestedIds && !requestedIds.includes(candidate.id)) return [];
      const workflow = verifiedWorkflow(knowledge, this.options.host, feature, candidate.id);
      return workflow ? [{ feature, workflow }] : [];
    }));
    if ((request.workflowId || request.workflowIds?.length) && !workflows.length)
      throw new Error('The requested test workflow is not available.');
    const stateEngine = new NavigatorNavigationEngine({ host: this.options.host,
      knowledge: this.options.knowledge, mode: 'test' });
    const startingState = await stateEngine.detectState(signal);
    const workflowControlIds = new Set(workflows.flatMap(({ workflow }) =>
      workflow.steps.map(({ controlId }) => controlId)));
    const registeredControlIds = [...new Set(features.flatMap((feature) => [
      ...(feature.controlIds || []), ...(feature.location ? [feature.location.controlId] : []),
      ...(feature.workflows || []).flatMap((workflow) => workflow.steps.map(({ controlId }) => controlId)),
    ]))];
    const cases: NavigatorAutomatedTestCase[] = workflows.map(({ feature, workflow }) => ({
      id: `${feature.id}-${workflow.id}-${level}`,
      kind: level === 1 ? 'control' : level === 2 ? 'workflow' : 'end-to-end',
      objective: level === 1 ? `Verify registered controls in ${workflow.name || feature.name}.`
        : level === 2 ? `Verify the complete ${workflow.name || feature.name} workflow.`
          : `Verify ${workflow.name || feature.name} through the authorized backend.`,
      featureId: feature.id,
      workflowId: workflow.id,
      controlIds: [...new Set(workflow.steps.map(({ controlId }) => controlId))],
      expectedResults: [workflow.expectedResult, ...(feature.expectedOutcomes || [])].flatMap((item) =>
        safeText(item, 500) || []),
      completionSignals: workflow.steps.map(({ completionSignal }) => completionSignal),
      potentialFailures: [...new Set([...(workflow.test?.potentialFailures || []),
        'Control unavailable, hidden, disabled, or permission denied.',
        'Completion signal missing or application state did not match the expected result.'])],
      initialStatus: 'NOT VERIFIED',
    }));
    if (level === 1 || /\b(?:untested|registered)\b/i.test(request.request)) {
      for (const controlId of registeredControlIds.filter((id) => !workflowControlIds.has(id))) {
        const feature = features.find((item) => item.controlIds?.includes(controlId) || item.location?.controlId === controlId) || target;
        cases.push({ id: `${feature.id}-${controlId}-unverified`, kind: 'control',
          objective: `Verify registered control ${controlId}.`, featureId: feature.id,
          controlIds: [controlId], expectedResults: [], completionSignals: [],
          potentialFailures: ['No approved workflow or completion signal is registered for this control.'],
          initialStatus: 'NOT VERIFIED' });
      }
    }
    const requirements = [...new Set(workflows.flatMap(({ workflow }) => [
      ...(workflow.test?.syntheticData || []),
      ...(workflow.steps.some(({ risk }) => risk !== 'read') && !workflow.test?.syntheticData?.length
        ? ['Host-approved synthetic record fixture'] : []),
    ]))];
    const authorization = this.authorization(knowledge, level, workflows.map(({ workflow }) => workflow));
    return {
      id: `${request.runId}-plan`,
      objective: safeText(`Test ${target.name} at level ${level}.`, 300)!,
      level,
      targetModuleIds: moduleIds,
      targetFeatureIds: features.map(({ id }) => id),
      startingState,
      navigationSteps: workflows.flatMap(({ workflow }) => workflow.steps.map(({ instruction }) => instruction)),
      controlsToTest: registeredControlIds,
      requiredSyntheticData: requirements,
      expectedResults: [...new Set(cases.flatMap(({ expectedResults }) => expectedResults))],
      completionSignals: [...new Set(cases.flatMap(({ completionSignals }) => completionSignals))],
      potentialFailures: [...new Set(cases.flatMap(({ potentialFailures }) => potentialFailures))],
      cases,
      authorized: !authorization,
      blocker: authorization,
    };
  }

  async execute(plan: NavigatorAutomatedTestPlan, signal: AbortSignal): Promise<NavigatorAutomatedTestReport> {
    if (!/^[a-zA-Z0-9_-]{1,100}-plan$/.test(plan.id))
      throw new Error('The automated test plan is invalid.');
    if (!plan.authorized) return this.report(plan, [{ caseId: `${plan.id}-authorization`, status: 'BLOCKED',
      message: plan.blocker || 'Automated testing is not authorized.', completedStepIds: [], evidence: [] }], 'SKIPPED');
    const knowledge = await this.options.knowledge(signal);
    const featureById = new Map(approvedFeatures(knowledge, this.options.host).map((feature) => [feature.id, feature]));
    const currentWorkflows = plan.cases.flatMap((testCase) => {
      const feature = featureById.get(testCase.featureId);
      return feature && testCase.workflowId
        ? verifiedWorkflow(knowledge, this.options.host, feature, testCase.workflowId) || [] : [];
    });
    const blocker = this.authorization(knowledge, plan.level, currentWorkflows);
    if (blocker) return this.report(plan, [{ caseId: `${plan.id}-reauthorization`, status: 'BLOCKED',
      message: blocker, completedStepIds: [], evidence: [] }], 'SKIPPED');
    const results: NavigatorAutomatedTestResult[] = [];
    const ownedRecords: NavigatorOwnedTestRecord[] = [];
    let cleanupStatus: NavigatorTestStatus = 'SKIPPED';
    for (const testCase of plan.cases) {
      signal.throwIfAborted();
      if (!testCase.workflowId) {
        results.push({ caseId: testCase.id, status: testCase.initialStatus,
          message: 'No approved action and completion signal are registered.', completedStepIds: [], evidence: [] });
        continue;
      }
      const feature = featureById.get(testCase.featureId);
      const workflow = feature && verifiedWorkflow(knowledge, this.options.host, feature, testCase.workflowId);
      if (!feature || !workflow) {
        results.push({ caseId: testCase.id, status: 'BLOCKED', message: 'The approved workflow changed.',
          completedStepIds: [], evidence: [] });
        continue;
      }
      const evidence: NavigatorTestEvidence[] = [];
      let fixtureReference: string | undefined;
      let caseOwnedRecords: NavigatorOwnedTestRecord[] = [];
      const mutations = workflow.steps.some(({ risk }) => risk !== 'read');
      try {
        if (mutations || workflow.test?.syntheticData?.length) {
          if (!this.environmentAuthorized()) throw new Error('The synthetic test environment changed.');
          const prepared = await this.options.host.prepareSyntheticTest!({ runId: plan.id,
            featureId: feature.id, workflowId: workflow.id,
            requirements: workflow.test?.syntheticData || ['Host-approved synthetic record fixture'] }, signal);
          const reference = safeText(prepared.reference, 160);
          if (!reference) throw new Error('The host returned an invalid synthetic fixture reference.');
          const createdAt = new Date().toISOString();
          const preparedRecords = prepared.records || [];
          const ids = [...new Set(preparedRecords.flatMap((record) =>
            safeIdentifier(record.recordId) || []))];
          if (!ids.length) throw new Error('The host did not positively identify any Navigator-owned synthetic records.');
          if (ids.some((recordId) => ownedRecords.some((record) => record.recordId === recordId)))
            throw new Error('The host reused a synthetic record ID within this test run.');
          fixtureReference = reference;
          caseOwnedRecords = ids.map((recordId) => ({ recordId, sessionId: plan.id,
            testRunId: plan.id.replace(/-plan$/, ''), featureId: feature.id,
            creationTimestamp: validTimestamp(preparedRecords.find((item) => item.recordId === recordId)?.createdAt) || createdAt,
            verificationStatus: 'NOT VERIFIED', lifecycleStatus: 'ACTIVE', cleanupStatus: 'NOT VERIFIED' }));
          ownedRecords.push(...caseOwnedRecords);
        }
        const navigation = new NavigatorNavigationEngine({ host: this.options.host,
          knowledge: this.options.knowledge, mode: 'test',
          automaticTest: { isAuthorized: () => this.environmentAuthorized(),
            allowMutations: this.options.environment?.allowMutations === true },
          onProgress: this.options.onProgress });
        const result = await navigation.execute({ sessionId: plan.id, featureId: feature.id,
          workflowId: workflow.id }, signal, {
          actionReady: async (action, index, total) => {
            await this.options.driver?.actionReady?.(action, index, total, signal);
          },
          actionCompleted: async (action, completion) => {
            const actual = await navigation.detectState(signal);
            const item: NavigatorTestEvidence = { caseId: testCase.id, featureId: feature.id,
              workflowId: workflow.id, stepId: action.step.id, controlId: action.controlId,
              completionSignal: completion.signal,
              expected: expectedDescription(action),
              actual: `Completion revision ${completion.revision}; state ${actual.fingerprint}.`,
              status: 'PASS' };
            evidence.push(item);
            this.options.onEvidence?.(item);
            await this.options.driver?.actionCompleted?.(action, completion);
          },
        });
        let status: NavigatorTestStatus = result.completedStepIds.length === workflow.steps.length ? 'PASS' : 'NOT VERIFIED';
        let message = status === 'PASS' ? 'All registered UI transitions were verified.' : 'Some transitions were not verified.';
        if (workflow.expectedResult) {
          const outcome: NavigatorTestEvidence = { caseId: testCase.id, featureId: feature.id,
            workflowId: workflow.id, expected: workflow.expectedResult,
            actual: status === 'PASS'
              ? `All ${result.completedStepIds.length} registered workflow steps were verified.`
              : `${result.completedStepIds.length} of ${workflow.steps.length} workflow steps were verified.`,
            status };
          evidence.push(outcome);
          this.options.onEvidence?.(outcome);
        }
        if (plan.level === 3) {
          if (!this.environmentAuthorized()) throw new Error('The synthetic test environment changed.');
          const verification = await this.options.host.verifySyntheticTest!({ runId: plan.id,
            featureId: feature.id, workflowId: workflow.id,
            completionSignals: workflow.steps.map(({ completionSignal }) => completionSignal),
            expectation: workflow.test?.backendExpectation, fixtureReference }, signal);
          const backendEvidence: NavigatorTestEvidence = { caseId: testCase.id, featureId: feature.id,
            workflowId: workflow.id, expected: workflow.test?.backendExpectation || 'Authorized backend result.',
            actual: safeText(verification.message, 500) || (verification.verified ? 'Backend verified.' : 'Backend did not verify.'),
            status: verification.verified ? 'PASS' : 'FAIL', evidenceId: safeText(verification.evidenceId, 160) };
          evidence.push(backendEvidence);
          this.options.onEvidence?.(backendEvidence);
          status = verification.verified && status === 'PASS' ? 'PASS' : 'FAIL';
          message = verification.verified ? 'UI and backend results were verified.' : backendEvidence.actual;
        }
        results.push({ caseId: testCase.id, status, message,
          completedStepIds: result.completedStepIds, evidence: [...evidence] });
        caseOwnedRecords.forEach((record) => record.verificationStatus = status);
      } catch (error) {
        if (signal.aborted) throw error;
        const message = errorMessage(error);
        const status: NavigatorTestStatus = /permission|authorized|authentication|fixture|positively identify|record ID/i.test(message)
          ? 'BLOCKED' : 'FAIL';
        const item: NavigatorTestEvidence = { caseId: testCase.id, featureId: feature.id,
          workflowId: workflow.id, expected: testCase.expectedResults.join('; ') || 'Verified workflow result.',
          actual: message, status };
        evidence.push(item);
        this.options.onEvidence?.(item);
        results.push({ caseId: testCase.id, status, message, completedStepIds: [], evidence: [...evidence] });
        caseOwnedRecords.forEach((record) => record.verificationStatus = status);
      } finally {
        if (fixtureReference) {
          if (workflow.test?.retainSyntheticRecords) {
            caseOwnedRecords.forEach((record) => {
              record.lifecycleStatus = 'RETAINED';
              record.cleanupStatus = 'SKIPPED';
            });
            if (cleanupStatus !== 'FAIL') cleanupStatus = 'SKIPPED';
            continue;
          }
          try {
            if (!this.environmentAuthorized()) throw new Error('Cleanup was blocked because the test environment changed.');
            caseOwnedRecords.forEach((record) => {
              record.lifecycleStatus = 'CLEANUP PENDING';
              record.cleanupStatus = 'NOT VERIFIED';
            });
            const requestedIds = caseOwnedRecords.map(({ recordId }) => recordId);
            const cleanup = await this.options.host.cleanupSyntheticTest!({ runId: plan.id, fixtureReference,
              ownedRecordIds: requestedIds }, signal);
            const cleaned = new Set((cleanup.cleanedRecordIds || []).flatMap((id) => safeIdentifier(id) || []));
            const exact = requestedIds.every((id) => cleaned.has(id)) && [...cleaned].every((id) => requestedIds.includes(id));
            const status: NavigatorTestStatus = cleanup.verified && exact ? 'PASS' : 'FAIL';
            caseOwnedRecords.forEach((record) => {
              record.lifecycleStatus = status === 'PASS' ? 'CLEANED' : 'CLEANUP FAILED';
              record.cleanupStatus = status;
            });
            if (status === 'FAIL' || cleanupStatus !== 'FAIL') cleanupStatus = status;
            const item: NavigatorTestEvidence = { caseId: `${testCase.id}-cleanup`, featureId: feature.id,
              workflowId: workflow.id, expected: 'Synthetic fixture cleanup is verified.',
              actual: safeText(cleanup.message, 500) || (cleanup.verified ? 'Cleanup verified.' : 'Cleanup not verified.'),
              status, evidenceId: safeText(cleanup.evidenceId, 160) };
            this.options.onEvidence?.(item);
            results.push({ caseId: item.caseId, status, message: item.actual,
              completedStepIds: [], evidence: [item] });
          } catch (error) {
            if (signal.aborted) throw error;
            cleanupStatus = 'FAIL';
            caseOwnedRecords.forEach((record) => {
              record.lifecycleStatus = 'CLEANUP FAILED';
              record.cleanupStatus = 'FAIL';
            });
            const item: NavigatorTestEvidence = { caseId: `${testCase.id}-cleanup`, featureId: feature.id,
              workflowId: workflow.id, expected: 'Synthetic fixture cleanup is verified.',
              actual: errorMessage(error), status: 'FAIL' };
            this.options.onEvidence?.(item);
            results.push({ caseId: item.caseId, status: 'FAIL', message: item.actual,
              completedStepIds: [], evidence: [item] });
          }
        }
      }
    }
    return this.report(plan, results, cleanupStatus, ownedRecords);
  }

  private authorization(
    knowledge: NavigatorKnowledge,
    level: NavigatorTestLevel,
    workflows: readonly NavigatorWorkflow[],
  ): string | undefined {
    if (!this.options.authority) return 'A trusted test environment authority is required.';
    if (!this.options.host.isAuthenticated()) return 'An authenticated synthetic test account is required.';
    if (knowledge.automaticTest !== true) return 'The host did not authorize autonomous synthetic testing.';
    if (!this.environmentAuthorized()) return 'The current origin or account is not an authorized synthetic test environment.';
    const maximum = this.options.environment?.maxLevel ?? 1;
    if (level > maximum) return `Test level ${level} is not authorized in this environment.`;
    const mutates = workflows.some((workflow) => workflow.steps.some(({ risk }) => risk !== 'read'));
    const needsFixtures = mutates || workflows.some((workflow) => !!workflow.test?.syntheticData?.length);
    if (mutates && this.options.environment?.allowMutations !== true)
      return 'Synthetic record mutations are not authorized.';
    if (needsFixtures && (!this.options.host.prepareSyntheticTest || !this.options.host.cleanupSyntheticTest))
      return 'Synthetic fixture preparation and cleanup hooks are required.';
    if (level === 3 && !this.options.host.verifySyntheticTest)
      return 'Authorized backend verification is required for Level 3.';
    return;
  }

  private environmentAuthorized(): boolean {
    const environment = this.options.environment;
    if (!environment) return false;
    try {
      const sandbox = new URL(environment.sandboxOrigin);
      const legacy = !sandbox.username && !sandbox.password && sandbox.origin === environment.sandboxOrigin &&
        sandbox.origin === this.options.origin && environment.isAuthorized() && environment.isSyntheticAccount();
      if (!legacy) return false;
      if (!this.options.authority) return true;
      if (!this.environmentSnapshot)
        this.environmentSnapshot = this.security.capture('test', this.options.origin);
      return this.security.authorized('test', this.options.origin, this.environmentSnapshot);
    } catch {
      return false;
    }
  }

  private report(
    plan: NavigatorAutomatedTestPlan,
    results: readonly NavigatorAutomatedTestResult[],
    cleanupStatus: NavigatorTestStatus,
    ownedRecords: readonly NavigatorOwnedTestRecord[] = [],
  ): NavigatorAutomatedTestReport {
    const evidence = results.flatMap((result) => result.evidence);
    const testResults = results.filter(({ caseId }) => !caseId.endsWith('-cleanup'));
    const statuses: NavigatorTestStatus[] = testResults.map(({ status }) => status);
    if (cleanupStatus === 'FAIL') statuses.push('FAIL');
    const status = aggregateStatus(statuses);
    const values: NavigatorTestStatus[] = ['PASS', 'FAIL', 'SKIPPED', 'BLOCKED', 'NOT VERIFIED'];
    return { runId: plan.id.replace(/-plan$/, ''), plan, status, results, evidence, cleanupStatus,
      ownedRecords: ownedRecords.map((record) => ({ ...record })),
      summary: Object.fromEntries(values.map((value) => [value,
        testResults.filter(({ status }) => status === value).length])) as Readonly<Record<NavigatorTestStatus, number>> };
  }
}

function expectedDescription(action: NavigatorPlannedAction): string {
  const expected = action.expectedState;
  return expected ? `Completion ${action.completionSignal} and registered state ${JSON.stringify(expected)}.`
    : `Completion ${action.completionSignal} and the next registered workflow state.`;
}

function aggregateStatus(statuses: readonly NavigatorTestStatus[]): NavigatorTestStatus {
  if (statuses.includes('FAIL')) return 'FAIL';
  if (statuses.includes('BLOCKED')) return 'BLOCKED';
  if (statuses.includes('NOT VERIFIED')) return 'NOT VERIFIED';
  if (statuses.length && statuses.every((status) => status === 'SKIPPED')) return 'SKIPPED';
  return statuses.length && statuses.every((status) => status === 'PASS') ? 'PASS' : 'NOT VERIFIED';
}

function errorMessage(error: unknown): string {
  return safeText(error instanceof Error ? error.message : undefined, 500) || 'The test did not complete.';
}

function safeIdentifier(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/.test(value)
    ? value : undefined;
}

function validTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 40) return;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}
