import type {
  NavigatorActionContext,
  NavigatorCompletion,
  NavigatorControlState,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorMode,
  NavigatorStateExpectation,
  NavigatorStep,
  NavigatorStepAlternative,
  NavigatorWorkflow,
} from '../core/contracts';
import { approvedFeatures, permitted, registered, verifiedWorkflow } from '../core/policy';
import { bounded } from '../core/runtime';

export type NavigatorNavigationPhase =
  'detecting' | 'planning' | 'verifying' | 'executing' | 'waiting' |
  'recovering' | 'replanning' | 'completed' | 'blocked';

/** Signals that registered SPA state advanced outside the currently awaited action. */
export class NavigatorReplanRequiredError extends Error {
  constructor(message = 'The registered application state changed.') {
    super(message);
    this.name = 'NavigatorReplanRequiredError';
  }
}

export class NavigatorCompletionVerificationError extends Error {
  constructor(message = 'The host did not verify action completion; the walkthrough stopped safely.', options?: ErrorOptions) {
    super(message, options);
    this.name = 'NavigatorCompletionVerificationError';
  }
}

export interface NavigatorApplicationState {
  screenId?: string;
  focusedControlId?: string;
  visibleControlIds: readonly string[];
  controlStates: Readonly<Record<string, NavigatorControlState>>;
  /** Contains approved identifiers only and is suitable for retry-loop detection. */
  fingerprint: string;
}

export interface NavigatorPlannedAction {
  featureId: string;
  workflowId: string;
  step: NavigatorStep;
  stepIndex: number;
  controlId: string;
  screenId: string;
  completionSignal: string;
  permission?: string;
  expectedState?: NavigatorStateExpectation;
  alternativeId?: string;
}

export interface NavigatorNavigationPlan {
  feature: NavigatorFeature;
  workflow: NavigatorWorkflow;
  actions: readonly NavigatorPlannedAction[];
  observedStepIds: readonly string[];
  alternativeWorkflowIds: readonly string[];
  /** Shortest approved feature-relationship path from the current registered feature to the goal. */
  relationshipPathIds: readonly string[];
  initialState: NavigatorApplicationState;
}

export interface NavigatorNavigationProgress {
  phase: NavigatorNavigationPhase;
  featureId: string;
  workflowId?: string;
  stepId?: string;
  completedStepIds: readonly string[];
  remainingStepIds: readonly string[];
  attempt: number;
  replans: number;
  message?: string;
}

export interface NavigatorNavigationRequest {
  sessionId: string;
  featureId: string;
  workflowId: string;
}

export interface NavigatorNavigationResult {
  plan: NavigatorNavigationPlan;
  completedStepIds: readonly string[];
  replans: number;
}

export interface NavigatorNavigationDriver {
  /** In Test mode, wait for the user to activate this exact registered control. */
  awaitAction?(action: NavigatorPlannedAction, previousRevision: number, signal: AbortSignal): Promise<void>;
  actionReady?(action: NavigatorPlannedAction, index: number, total: number, signal?: AbortSignal): void | Promise<void>;
  actionCompleted?(action: NavigatorPlannedAction, completion: NavigatorCompletion): void | Promise<void>;
}

export interface NavigatorNavigationEngineOptions {
  host: NavigatorHostBridge;
  knowledge(signal: AbortSignal): Promise<NavigatorKnowledge>;
  mode: NavigatorMode;
  maxRetries?: number;
  maxReplans?: number;
  maxActions?: number;
  transitionTimeoutMs?: number;
  pollIntervalMs?: number;
  /** Supplied only by the automated QA engine after synthetic-environment authorization. */
  automaticTest?: { isAuthorized(): boolean; allowMutations: boolean };
  onProgress?(progress: NavigatorNavigationProgress): void;
}

/**
 * Plans and verifies workflows using host-authored metadata. It never discovers selectors, reads
 * input values, or scans the unrestricted DOM; live state comes only from the authorized bridge.
 */
export class NavigatorNavigationEngine {
  private readonly maxRetries: number;
  private readonly maxReplans: number;
  private readonly maxActions: number;
  private readonly transitionTimeoutMs: number;
  private readonly pollIntervalMs: number;

  constructor(private readonly options: NavigatorNavigationEngineOptions) {
    this.maxRetries = boundedInteger(options.maxRetries, 2, 0, 5);
    this.maxReplans = boundedInteger(options.maxReplans, 3, 0, 8);
    this.maxActions = boundedInteger(options.maxActions, 64, 1, 200);
    this.transitionTimeoutMs = boundedInteger(options.transitionTimeoutMs, 5_000, 100, 30_000);
    this.pollIntervalMs = boundedInteger(options.pollIntervalMs, 50, 10, 1_000);
  }

  async detectState(signal: AbortSignal): Promise<NavigatorApplicationState> {
    this.progress('detecting', '', undefined, [], [], 0, 0);
    const knowledge = await this.options.knowledge(signal);
    signal.throwIfAborted();
    if (!this.options.host.isAuthenticated()) throw new Error('Authentication changed.');
    const context = this.options.host.readContext();
    const screenId = context.screenId && knowledge.screens.some(({ id }) => id === context.screenId)
      ? context.screenId : undefined;
    const allowed = new Map(knowledge.controls
      .filter((control) => permitted(this.options.host, control.permission))
      .map((control) => [control.id, control]));
    const visible = [...new Set(context.visibleControlIds || [])]
      .filter((id) => allowed.has(id))
      .slice(0, 100);
    const focusedControlId = context.focusedControlId && allowed.has(context.focusedControlId)
      ? context.focusedControlId : undefined;
    const stateIds = new Set([...visible, ...(focusedControlId ? [focusedControlId] : [])]);
    const controlStates: Record<string, NavigatorControlState> = {};
    for (const id of stateIds) {
      const state = this.options.host.readControlState?.(id);
      if (state?.id === id) controlStates[id] = sanitizeControlState(state);
    }
    const stateParts = Object.values(controlStates).sort((a, b) => a.id.localeCompare(b.id))
      .map(({ id, visible, disabled, selected, expanded }) =>
        `${id}:${+visible}${+disabled}${+selected}${+expanded}`);
    return {
      screenId,
      focusedControlId,
      visibleControlIds: visible,
      controlStates,
      fingerprint: [screenId || '-', focusedControlId || '-', ...visible.slice().sort(), ...stateParts].join('|'),
    };
  }

  async plan(featureId: string, workflowId: string, signal: AbortSignal): Promise<NavigatorNavigationPlan> {
    this.progress('planning', featureId, workflowId, [], [], 0, 0);
    const [knowledge, state] = await Promise.all([
      this.options.knowledge(signal),
      this.detectState(signal),
    ]);
    signal.throwIfAborted();
    const feature = approvedFeatures(knowledge, this.options.host).find(({ id }) => id === featureId);
    if (!feature) throw new Error('The requested feature is not available.');
    this.validatePrerequisites(knowledge, feature);
    const requested = verifiedWorkflow(knowledge, this.options.host, feature, workflowId);
    if (!requested) throw new Error('The requested workflow is not available.');
    const candidateIds = [requested.id, ...(requested.alternativeWorkflowIds || [])];
    const candidates = candidateIds.flatMap((id) =>
      verifiedWorkflow(knowledge, this.options.host, feature, id) || []);
    const ranked = candidates.map((workflow, order) => {
      const entry = this.entryIndex(workflow, state);
      return { workflow, entry, order, score: entry * 100 - order };
    }).sort((left, right) => right.score - left.score);
    const selected = ranked[0];
    if (!selected) throw new Error('No approved navigation path is available.');
    const observedStepIds = selected.workflow.steps.slice(0, selected.entry).map(({ id }) => id);
    const actions = selected.workflow.steps.slice(selected.entry).map((step, offset) =>
      this.resolveAction(knowledge, feature, selected.workflow, step, selected.entry + offset, state));
    if (actions.length > this.maxActions) throw new Error('The workflow exceeds the action limit.');
    return {
      feature,
      workflow: selected.workflow,
      actions,
      observedStepIds,
      alternativeWorkflowIds: candidates.filter(({ id }) => id !== selected.workflow.id).map(({ id }) => id),
      relationshipPathIds: this.relationshipPath(knowledge, state, feature.id),
      initialState: state,
    };
  }

  async verifyExpectedState(
    action: NavigatorPlannedAction,
    nextStep: NavigatorStep | undefined,
    signal: AbortSignal,
  ): Promise<NavigatorApplicationState> {
    const expected = action.expectedState || (nextStep ? {
      screenId: nextStep.screenId,
      visibleControlIds: [nextStep.controlId],
    } : undefined);
    if (!expected) return this.detectState(signal);
    const nextControlFallback = !action.expectedState && nextStep;
    return bounded(signal, async (boundedSignal) => {
      let latest = await this.detectState(boundedSignal);
      while (!(nextControlFallback
        ? this.available(nextControlFallback.screenId, nextControlFallback.controlId, latest)
        : matchesState(latest, expected))) {
        await delay(this.pollIntervalMs, boundedSignal);
        latest = await this.detectState(boundedSignal);
      }
      return latest;
    }, this.transitionTimeoutMs);
  }

  async execute(
    request: NavigatorNavigationRequest,
    signal: AbortSignal,
    driver: NavigatorNavigationDriver = {},
  ): Promise<NavigatorNavigationResult> {
    let plan = await this.plan(request.featureId, request.workflowId, signal);
    const completed = [...plan.observedStepIds];
    const attempts = new Map<string, number>();
    const seenStates = new Map<string, number>();
    let replans = 0;
    let actionIndex = 0;
    while (actionIndex < plan.actions.length) {
      signal.throwIfAborted();
      let action = plan.actions[actionIndex];
      const signature = `${plan.initialState.fingerprint}|${action.workflowId}|${action.step.id}|${action.controlId}`;
      const attempt = (attempts.get(signature) || 0) + 1;
      attempts.set(signature, attempt);
      let actionInvoked = false;
      let completionAccepted = false;
      try {
        this.progress('verifying', action.featureId, action.workflowId, completed,
          plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id);
        const knowledge = await this.options.knowledge(signal);
        const automaticTest = this.options.mode === 'test' && this.options.automaticTest;
        if (automaticTest && (knowledge.automaticTest !== true || !automaticTest.isAuthorized()))
          throw new Error('Autonomous testing is not authorized in this environment.');
        const current = await this.ensureActionState(action, signal);
        action = this.resolveAction(knowledge, plan.feature, plan.workflow, action.step, action.stepIndex,
          current, action.alternativeId);
        const readRevision = this.options.host.readCompletionRevision;
        const waitForCompletion = this.options.host.waitForCompletion;
        if (!readRevision || !waitForCompletion) throw new Error('Missing completion hooks.');
        const previousRevision = readRevision.call(this.options.host, action.completionSignal, request.sessionId);
        if (!Number.isSafeInteger(previousRevision) || previousRevision < 0)
          throw new Error('Invalid completion revision.');
        await driver.actionReady?.(action, actionIndex + 1, plan.actions.length, signal);
        const context: NavigatorActionContext = {
          sessionId: request.sessionId,
          featureId: action.featureId,
          workflowId: action.workflowId,
          stepId: action.step.id,
          controlId: action.controlId,
          completionSignal: action.completionSignal,
          previousRevision,
          confirmed: action.step.risk !== 'read' && !automaticTest,
          executionMode: this.options.mode === 'guide' ? 'test' : this.options.mode,
          syntheticTest: !!automaticTest,
        };
        this.progress('executing', action.featureId, action.workflowId, completed,
          plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id);
        if (this.options.mode === 'demo' || automaticTest) {
          if (this.options.mode === 'demo' && !action.step.allowDemo)
            throw new Error('Automatic execution is not approved.');
          if (automaticTest && action.step.risk !== 'read' && !automaticTest.allowMutations)
            throw new Error('Synthetic test mutations are not authorized.');
          if (!this.options.host.execute) throw new Error('Missing execution hook.');
          actionInvoked = true;
          await bounded(signal, (boundedSignal) =>
            this.options.host.execute!.call(this.options.host, context, boundedSignal));
        } else {
          if (!driver.awaitAction) throw new Error('A trusted Test-mode action driver is required.');
          actionInvoked = true;
          await driver.awaitAction(action, previousRevision, signal);
        }
        this.progress('waiting', action.featureId, action.workflowId, completed,
          plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id);
        let completion: NavigatorCompletion | null;
        try {
          completion = await bounded(signal, (boundedSignal) =>
            waitForCompletion.call(this.options.host, context, boundedSignal));
        } catch (error) {
          if (signal.aborted) throw error;
          throw new NavigatorCompletionVerificationError(undefined, { cause: error });
        }
        if (completion?.signal !== action.completionSignal ||
            !Number.isSafeInteger(completion.revision) || completion.revision <= previousRevision)
          throw new NavigatorCompletionVerificationError();
        completionAccepted = true;
        await this.verifyExpectedState(action, plan.workflow.steps[action.stepIndex + 1], signal);
        completed.push(action.step.id);
        await driver.actionCompleted?.(action, completion);
        actionIndex += 1;
      } catch (error) {
        if (signal.aborted) throw error;
        const userStateAdvanced = error instanceof NavigatorReplanRequiredError && this.options.mode !== 'demo';
        if (error instanceof NavigatorCompletionVerificationError || (actionInvoked && !userStateAdvanced)) {
          this.progress('blocked', action.featureId, action.workflowId, completed,
            plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id,
            'The host did not verify this action. No further actions were taken.');
          if (error instanceof NavigatorCompletionVerificationError) throw error;
          throw new NavigatorCompletionVerificationError(undefined, { cause: error });
        }
        const replanRequested = error instanceof NavigatorReplanRequiredError;
        const state = await this.detectState(signal);
        const loopCount = (seenStates.get(state.fingerprint) || 0) + 1;
        seenStates.set(state.fingerprint, loopCount);
        if (!replanRequested && !completionAccepted &&
            attempt <= this.maxRetries && loopCount <= this.maxRetries + 1) {
          this.progress('recovering', action.featureId, action.workflowId, completed,
            plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id,
            errorMessage(error));
          continue;
        }
        if (replans >= this.maxReplans) {
          this.progress('blocked', action.featureId, action.workflowId, completed,
            plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id,
            'Navigation recovery limit reached.');
          throw new Error(`Navigation recovery limit reached: ${errorMessage(error)}`, { cause: error });
        }
        replans += 1;
        this.progress('replanning', action.featureId, action.workflowId, completed,
          plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id,
          errorMessage(error));
        const alternativeId = plan.alternativeWorkflowIds[0] || request.workflowId;
        plan = await this.plan(request.featureId, alternativeId, signal);
        for (const id of plan.observedStepIds) if (!completed.includes(id)) completed.push(id);
        actionIndex = 0;
      }
    }
    this.progress('completed', request.featureId, plan.workflow.id, completed, [], 0, replans);
    return { plan, completedStepIds: completed, replans };
  }

  private entryIndex(workflow: NavigatorWorkflow, state: NavigatorApplicationState): number {
    for (let index = workflow.steps.length - 1; index > 0; index -= 1) {
      const step = workflow.steps[index];
      if (this.observedAvailable(step.screenId, step.controlId, state) ||
          step.alternatives?.some((item) => this.observedAvailable(item.screenId, item.controlId, state)))
        return index;
    }
    return 0;
  }

  private validatePrerequisites(knowledge: NavigatorKnowledge, feature: NavigatorFeature): void {
    const approved = new Set(approvedFeatures(knowledge, this.options.host).map(({ id }) => id));
    for (const prerequisite of feature.prerequisites || []) {
      if (prerequisite.permission && !permitted(this.options.host, prerequisite.permission))
        throw new Error('A required permission is not available.');
      if (prerequisite.featureId && !approved.has(prerequisite.featureId))
        throw new Error('A required feature is not available.');
      if (prerequisite.controlId) {
        const control = knowledge.controls.find(({ id }) => id === prerequisite.controlId);
        if (!control || !permitted(this.options.host, control.permission))
          throw new Error('A required control is not available.');
      }
    }
  }

  private relationshipPath(
    knowledge: NavigatorKnowledge,
    state: NavigatorApplicationState,
    targetId: string,
  ): readonly string[] {
    const features = approvedFeatures(knowledge, this.options.host);
    const allowed = new Set(features.map(({ id }) => id));
    const starts = features.filter(({ location }) => location && location.screenId === state.screenId &&
      (state.visibleControlIds.includes(location.controlId) || state.controlStates[location.controlId]?.visible))
      .map(({ id }) => id);
    if (!starts.length || starts.includes(targetId)) return [targetId];
    const graph = new Map<string, Set<string>>();
    const connect = (from: string, to: string) => {
      if (!allowed.has(from) || !allowed.has(to)) return;
      const neighbors = graph.get(from) || new Set<string>();
      neighbors.add(to);
      graph.set(from, neighbors);
    };
    for (const relationship of knowledge.relationships || []) {
      connect(relationship.fromFeatureId, relationship.toFeatureId);
      connect(relationship.toFeatureId, relationship.fromFeatureId);
    }
    for (const feature of features) {
      for (const id of [...(feature.parentFeatureIds || []), ...(feature.childFeatureIds || []),
        ...(feature.relatedFeatureIds || [])]) {
        connect(feature.id, id);
        connect(id, feature.id);
      }
      for (const prerequisite of feature.prerequisites || []) {
        if (prerequisite.featureId) connect(prerequisite.featureId, feature.id);
      }
    }
    const queue = starts.map((id) => [id]);
    const visited = new Set(starts);
    while (queue.length) {
      const path = queue.shift()!;
      const current = path[path.length - 1];
      for (const next of graph.get(current) || []) {
        if (visited.has(next)) continue;
        const candidate = [...path, next];
        if (next === targetId) return candidate;
        visited.add(next);
        queue.push(candidate);
      }
    }
    return [targetId];
  }

  private resolveAction(
    knowledge: NavigatorKnowledge,
    feature: NavigatorFeature,
    workflow: NavigatorWorkflow,
    step: NavigatorStep,
    stepIndex: number,
    state: NavigatorApplicationState,
    requiredAlternativeId?: string,
  ): NavigatorPlannedAction {
    const latestFeature = approvedFeatures(knowledge, this.options.host).find(({ id }) => id === feature.id);
    const latestWorkflow = latestFeature && verifiedWorkflow(knowledge, this.options.host, latestFeature, workflow.id);
    const latestStep = latestWorkflow?.steps.find(({ id }) => id === step.id);
    if (!latestStep) throw new Error('The workflow changed.');
    const options: Array<NavigatorStep | NavigatorStepAlternative> = [latestStep, ...(latestStep.alternatives || [])];
    const selected = options.find((item) =>
      (!requiredAlternativeId || ('id' in item && item.id === requiredAlternativeId)) &&
      registered(knowledge, this.options.host, item) &&
      permitted(this.options.host, item.permission) &&
      this.available(item.screenId, item.controlId, state)) ||
      options.find((item) =>
        (!requiredAlternativeId || ('id' in item && item.id === requiredAlternativeId)) &&
        registered(knowledge, this.options.host, item) && permitted(this.options.host, item.permission));
    if (!selected) throw new Error('No permitted registered control is available.');
    const alternative = selected === latestStep ? undefined : selected as NavigatorStepAlternative;
    return {
      featureId: feature.id,
      workflowId: workflow.id,
      step: latestStep,
      stepIndex,
      controlId: selected.controlId,
      screenId: selected.screenId,
      completionSignal: alternative?.completionSignal || latestStep.completionSignal,
      permission: selected.permission || latestStep.permission,
      expectedState: alternative?.expectedState || latestStep.expectedState,
      alternativeId: alternative?.id,
    };
  }

  private available(screenId: string, controlId: string, state: NavigatorApplicationState): boolean {
    if (state.screenId && state.screenId !== screenId) return false;
    const controlState = state.controlStates[controlId];
    if (controlState?.disabled) return false;
    const element = this.options.host.getControl(controlId);
    if (!element) return false;
    if (element?.matches(':disabled, [aria-disabled="true"]')) return false;
    if (state.visibleControlIds.includes(controlId)) return true;
    if (controlState) return controlState.visible;
    return !!element;
  }

  private observedAvailable(screenId: string, controlId: string, state: NavigatorApplicationState): boolean {
    if (state.screenId !== screenId) return false;
    return state.visibleControlIds.includes(controlId) || !!state.controlStates[controlId]?.visible;
  }

  private async ensureActionState(
    action: NavigatorPlannedAction,
    signal: AbortSignal,
  ): Promise<NavigatorApplicationState> {
    let state = await this.detectState(signal);
    if (this.available(action.screenId, action.controlId, state)) return state;
    const controlState = state.controlStates[action.controlId];
    const element = this.options.host.getControl(action.controlId);
    if (controlState?.disabled || element?.matches(':disabled, [aria-disabled="true"]'))
      throw new Error('The registered control is disabled.');
    // Explainer and legacy interactive Test remain user-driven. Demo and the separately authorized
    // synthetic QA runner may invoke the host's navigation capability.
    if (this.options.mode !== 'demo' && !this.options.automaticTest) return state;
    if (state.screenId !== action.screenId) {
      const navigate = this.options.host.navigate;
      if (!navigate) throw new Error('No approved path reaches the required screen.');
      await bounded(signal, (boundedSignal) =>
        navigate.call(this.options.host, action.screenId, boundedSignal));
    }
    return bounded(signal, async (boundedSignal) => {
      state = await this.detectState(boundedSignal);
      while (!this.available(action.screenId, action.controlId, state)) {
        await delay(this.pollIntervalMs, boundedSignal);
        state = await this.detectState(boundedSignal);
      }
      return state;
    }, this.transitionTimeoutMs);
  }

  private progress(
    phase: NavigatorNavigationPhase,
    featureId: string,
    workflowId: string | undefined,
    completedStepIds: readonly string[],
    remainingStepIds: readonly string[],
    attempt: number,
    replans: number,
    stepId?: string,
    message?: string,
  ): void {
    this.options.onProgress?.({ phase, featureId, workflowId, stepId,
      completedStepIds: [...completedStepIds], remainingStepIds: [...remainingStepIds],
      attempt, replans, message });
  }
}

function matchesState(state: NavigatorApplicationState, expected: NavigatorStateExpectation): boolean {
  if (expected.screenId && state.screenId !== expected.screenId) return false;
  if (expected.visibleControlIds?.some((id) =>
    !state.visibleControlIds.includes(id) && !state.controlStates[id]?.visible)) return false;
  if (expected.hiddenControlIds?.some((id) =>
    state.visibleControlIds.includes(id) || state.controlStates[id]?.visible)) return false;
  if (expected.selectedControlId && !state.controlStates[expected.selectedControlId]?.selected) return false;
  if (expected.expandedControlId && !state.controlStates[expected.expandedControlId]?.expanded) return false;
  return true;
}

function sanitizeControlState(state: NavigatorControlState): NavigatorControlState {
  return { id: state.id, visible: !!state.visible, disabled: !!state.disabled,
    selected: !!state.selected, expanded: !!state.expanded, required: !!state.required,
    role: state.role, inputType: state.inputType };
}

function boundedInteger(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  return Number.isSafeInteger(value) && value! >= minimum && value! <= maximum ? value! : fallback;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      signal.removeEventListener('abort', cancel);
      resolve();
    }
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Navigation failed.';
}
