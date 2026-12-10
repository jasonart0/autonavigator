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
} from './contracts';
import { approvedFeatures, permitted, registered, verifiedWorkflow } from './policy';
import { bounded } from './runtime';

export type NavigatorNavigationPhase =
  'detecting' | 'planning' | 'verifying' | 'executing' | 'waiting' |
  'recovering' | 'replanning' | 'completed' | 'blocked';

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
  actionReady?(action: NavigatorPlannedAction, index: number, total: number): void | Promise<void>;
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
    return bounded(signal, async (boundedSignal) => {
      let latest = await this.detectState(boundedSignal);
      while (!matchesState(latest, expected)) {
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
      const action = plan.actions[actionIndex];
      const signature = `${plan.initialState.fingerprint}|${action.workflowId}|${action.step.id}|${action.controlId}`;
      const attempt = (attempts.get(signature) || 0) + 1;
      attempts.set(signature, attempt);
      let completionAccepted = false;
      try {
        this.progress('verifying', action.featureId, action.workflowId, completed,
          plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id);
        const knowledge = await this.options.knowledge(signal);
        const current = await this.ensureActionState(action, signal);
        this.resolveAction(knowledge, plan.feature, plan.workflow, action.step, action.stepIndex,
          current, action.alternativeId);
        const readRevision = this.options.host.readCompletionRevision;
        const waitForCompletion = this.options.host.waitForCompletion;
        if (!readRevision || !waitForCompletion) throw new Error('Missing completion hooks.');
        const previousRevision = readRevision.call(this.options.host, action.completionSignal);
        if (!Number.isSafeInteger(previousRevision) || previousRevision < 0)
          throw new Error('Invalid completion revision.');
        await driver.actionReady?.(action, actionIndex + 1, plan.actions.length);
        const context: NavigatorActionContext = {
          sessionId: request.sessionId,
          featureId: action.featureId,
          workflowId: action.workflowId,
          stepId: action.step.id,
          controlId: action.controlId,
          completionSignal: action.completionSignal,
          previousRevision,
          confirmed: action.step.risk !== 'read',
        };
        this.progress('executing', action.featureId, action.workflowId, completed,
          plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id);
        if (this.options.mode === 'demo') {
          if (!action.step.allowDemo || !this.options.host.execute)
            throw new Error('Automatic execution is not approved.');
          await bounded(signal, (boundedSignal) =>
            this.options.host.execute!.call(this.options.host, context, boundedSignal));
        } else if (this.options.mode !== 'explainer') {
          if (!driver.awaitAction) throw new Error('A trusted Test-mode action driver is required.');
          await driver.awaitAction(action, previousRevision, signal);
        } else {
          return { plan, completedStepIds: completed, replans };
        }
        this.progress('waiting', action.featureId, action.workflowId, completed,
          plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id);
        const completion = await bounded(signal, (boundedSignal) =>
          waitForCompletion.call(this.options.host, context, boundedSignal));
        if (completion?.signal !== action.completionSignal ||
            !Number.isSafeInteger(completion.revision) || completion.revision <= previousRevision)
          throw new Error('The host did not confirm the result.');
        completionAccepted = true;
        await this.verifyExpectedState(action, plan.workflow.steps[action.stepIndex + 1], signal);
        completed.push(action.step.id);
        await driver.actionCompleted?.(action, completion);
        actionIndex += 1;
      } catch (error) {
        if (signal.aborted) throw error;
        const state = await this.detectState(signal);
        const loopCount = (seenStates.get(state.fingerprint) || 0) + 1;
        seenStates.set(state.fingerprint, loopCount);
        if (!completionAccepted && attempt <= this.maxRetries && loopCount <= this.maxRetries + 1) {
          this.progress('recovering', action.featureId, action.workflowId, completed,
            plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id,
            errorMessage(error));
          continue;
        }
        if (replans >= this.maxReplans) {
          this.progress('blocked', action.featureId, action.workflowId, completed,
            plan.actions.slice(actionIndex).map(({ step }) => step.id), attempt, replans, action.step.id,
            'Navigation recovery limit reached.');
          throw new Error('Navigation recovery limit reached.', { cause: error });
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
    if (state.visibleControlIds.includes(controlId)) return true;
    const controlState = state.controlStates[controlId];
    if (controlState) return controlState.visible && !controlState.disabled;
    return !!this.options.host.getControl(controlId);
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
