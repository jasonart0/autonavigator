import type {
  NavigatorBrainProvider,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorMode,
  NavigatorStep,
  NavigatorWorkflow,
} from '../core/contracts';
import {
  approvedContext,
  approvedFeatures,
  permitted,
  safeText,
} from '../core/policy';
import { bounded, waitForTrustedAction } from '../core/runtime';
import { NavigatorNavigationEngine, NavigatorReplanRequiredError, type NavigatorNavigationProgress,
  type NavigatorNavigationResult, type NavigatorPlannedAction } from './navigation-engine';

interface WalkthroughSession {
  id: string;
  mode: NavigatorMode;
  presentationDemo?: boolean;
  signal: AbortSignal;
  host: NavigatorHostBridge;
  brain?: NavigatorBrainProvider;
  document: Document;
  knowledge(): Promise<NavigatorKnowledge>;
  whenReady<T>(operation: () => T): Promise<Awaited<T>>;
  control(location: NavigatorLocation): HTMLElement | null;
  presentStep(step: NavigatorStep, index: number, total: number, auto: boolean): void;
  clearStep(): void;
  confirm(message: string): Promise<boolean>;
  stop(): void;
  canAcceptInput(): boolean;
  say(text: string, showText?: boolean, onAudioStart?: () => void, demoStep?: boolean): Promise<void>;
  setPhase(phase: 'waiting' | 'thinking'): void;
  reportObservationFailure(): void;
  refresh?(): void;
  refreshTarget?(location: NavigatorLocation): void;
  verified?(stepId: string): void;
  navigationProgress?(progress: NavigatorNavigationProgress): void;
  prefetch?(text: string): void;
  stepPauseMs?: number;
}

export async function runWalkthrough(
  session: WalkthroughSession,
  feature: NavigatorFeature,
  workflow: NavigatorWorkflow,
): Promise<NavigatorNavigationResult> {
  const { host, signal } = session;
  const announced = new Set<string>();
  const completed = new Set<string>();
  const engine = new NavigatorNavigationEngine({
    host,
    knowledge: (cancel) => bounded(cancel, () => session.knowledge()),
    mode: session.mode,
    onProgress: session.navigationProgress,
  });
  const result = await engine.execute({ sessionId: session.id, featureId: feature.id,
    workflowId: workflow.id }, signal, {
    actionReady: async (action, index, total) => {
      const step = action.step;
      if (session.presentationDemo && (step.risk !== 'read' || step.allowDemo !== true))
        throw new Error('The presentation workflow changed.');
      const auto = session.mode === 'demo' && step.allowDemo === true;
      await session.whenReady(() => session.presentStep(
        { ...step, screenId: action.screenId, controlId: action.controlId }, index, total, auto));
      const key = `${action.workflowId}:${step.id}:${action.controlId}`;
      if (announced.has(key)) return;
      announced.add(key);
      if (step.risk !== 'read' && !(await session.confirm(step.confirmation!))) {
        signal.throwIfAborted();
        session.stop();
        signal.throwIfAborted();
        throw new Error('The workflow was cancelled.');
      }
      if (auto) {
        const selectedWorkflow = feature.workflows?.find(({ id }) => id === action.workflowId) || workflow;
        const nextStep = selectedWorkflow.steps[action.stepIndex + 1];
        const upcoming = nextStep
          ? nextStep.risk === 'read' && nextStep.allowDemo ? nextStep.instruction : undefined
          : safeText(selectedWorkflow.expectedResult) || 'The host verified all workflow steps.';
        const prepare = upcoming && upcoming !== step.instruction
          ? () => session.prefetch?.(upcoming)
          : undefined;
        await session.say(step.instruction, true, prepare, true);
      }
      await session.whenReady(() => session.setPhase('waiting'));
    },
    awaitAction: async (action, previousRevision) => {
      const initial = await session.knowledge();
      const step = action.step;
      const location = { screenId: action.screenId, controlId: action.controlId };
      const attempt = new AbortController();
      const attemptSignal = AbortSignal.any([signal, attempt.signal]);
      const user = waitForTrustedAction(
        session.document,
        step.guideEvent || 'click',
        () => session.control(location),
        () => host.readCompletionRevision?.(action.completionSignal, session.id) ?? previousRevision,
        () => session.canAcceptInput() && permitted(host, feature.permission) &&
          permitted(host, action.permission),
        attemptSignal,
      );
      const screen = host.readContext().screenId !== action.screenId &&
        safeText(initial.screens.find(({ id }) => id === action.screenId)?.name, 120);
      const instruction = screen ? `Open ${screen} to continue. ${step.instruction}` : step.instruction;
      let waiting = true;
      const monitor = async () => {
        const selectedWorkflow = feature.workflows?.find(({ id }) => id === action.workflowId) || workflow;
        const laterSteps = selectedWorkflow.steps.slice(action.stepIndex + 1);
        while (waiting && !attemptSignal.aborted) {
          await monitorDelay(100, attemptSignal);
          if (!waiting || attemptSignal.aborted) return;
          await session.whenReady(() => {
            session.refresh?.();
            session.refreshTarget?.(location);
          });
          const context = host.readContext();
          const visible = new Set(context.visibleControlIds || []);
          if (laterSteps.some((later) => context.screenId === later.screenId &&
              visible.has(later.controlId) && !!host.getControl(later.controlId)))
            throw new NavigatorReplanRequiredError();
        }
      };
      try {
        await Promise.all([Promise.race([user, monitor()]), session.say(instruction, !!screen)]);
      } finally {
        waiting = false;
        attempt.abort();
      }
    },
    actionCompleted: async (action) => {
      await session.whenReady(() => session.clearStep());
      if (!completed.has(action.step.id)) {
        completed.add(action.step.id);
        session.verified?.(action.step.id);
      }
      session.refresh?.();
      await session.whenReady(() => session.setPhase('waiting'));
      await observeCompletion(session, feature, action);
      if (session.stepPauseMs) await monitorDelay(session.stepPauseMs, signal);
    },
  });
  for (const id of result.completedStepIds) {
    if (completed.has(id)) continue;
    completed.add(id);
    session.verified?.(id);
  }
  await session.say(
    safeText(result.plan.workflow.expectedResult) || 'The host verified all workflow steps.',
    true,
  );
  return result;
}

function monitorDelay(ms: number, signal: AbortSignal): Promise<void> {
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

async function observeCompletion(
  session: WalkthroughSession,
  feature: NavigatorFeature,
  action: NavigatorPlannedAction,
): Promise<void> {
  const { host, signal } = session;
    const brain = session.brain;
    const observe = brain?.observe;
    if (observe) {
      const latest = await session.knowledge();
      if (!approvedFeatures(latest, host).some((item) => item.id === feature.id))
        throw new Error('Permission changed.');
      await session.whenReady(() => session.setPhase('thinking'));
      try {
        const response = await bounded(signal, (signal) =>
          observe.call(
            brain,
            {
              featureId: feature.id,
              workflowId: action.workflowId,
              completedStepId: action.step.id,
              completionSignal: action.completionSignal,
              context: approvedContext(latest, host),
            },
            signal,
          ),
        );
        const explanation = safeText(response?.explanation);
        if (explanation) await session.say(explanation);
      } catch {
        await session.whenReady(() => session.reportObservationFailure());
      }
    }
}
