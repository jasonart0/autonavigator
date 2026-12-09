import type {
  NavigatorActionContext,
  NavigatorBrainProvider,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorMode,
  NavigatorStep,
  NavigatorWorkflow,
} from './contracts';
import {
  approvedContext,
  approvedFeatures,
  permitted,
  safeText,
  verifiedPresentationDemo,
  verifiedWorkflow,
} from './policy';
import { bounded, waitForTrustedAction } from './runtime';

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
  verified?(stepId: string): void;
  prefetch?(text: string): void;
}

export async function runWalkthrough(
  session: WalkthroughSession,
  feature: NavigatorFeature,
  workflow: NavigatorWorkflow,
): Promise<void> {
  const { host, signal } = session;
  const { navigate, execute, readCompletionRevision, waitForCompletion } = host;
  if (!readCompletionRevision || !waitForCompletion) throw new Error('Missing completion hooks.');
  const verify = async (step: NavigatorStep) => {
    const knowledge = await session.knowledge();
    signal.throwIfAborted();
    verifyStep(knowledge, host, feature.id, workflow.id, step, session.presentationDemo);
    return knowledge;
  };
  for (const [index, step] of workflow.steps.entries()) {
    const initial = await verify(step);
    if (session.mode === 'demo' && index === 0 && navigate && host.readContext().screenId !== step.screenId) {
      await bounded(signal, (cancel) =>
        session.whenReady(() => {
          cancel.throwIfAborted();
          verifyStep(initial, host, feature.id, workflow.id, step, session.presentationDemo);
          cancel.throwIfAborted();
          return navigate.call(host, step.screenId, cancel);
        }),
      );
      await verify(step);
    }
    const auto = session.mode === 'demo' && step.allowDemo === true;
    await session.whenReady(() =>
      session.presentStep(step, index + 1, workflow.steps.length, auto),
    );
    if (step.risk !== 'read' && !(await session.confirm(step.confirmation!))) {
      signal.throwIfAborted();
      session.stop();
      return;
    }
    const revision = () => readCompletionRevision.call(host, step.completionSignal);
    let before: number;
    if (auto) {
      const upcoming = workflow.steps[index + 1];
      const prepare = upcoming?.risk === 'read' && upcoming.allowDemo && upcoming.instruction !== step.instruction
        ? () => session.prefetch?.(upcoming.instruction) : undefined;
      await session.say(step.instruction, true, prepare, true);
      before = revision();
    } else {
      const user = waitForTrustedAction(
        session.document,
        step.guideEvent || 'click',
        () => session.control(step),
        revision,
        () =>
          session.canAcceptInput() &&
          permitted(host, feature.permission) &&
          permitted(host, step.permission),
        signal,
      );
      const screen = host.readContext().screenId !== step.screenId &&
        safeText(initial.screens.find(({ id }) => id === step.screenId)?.name, 120);
      const instruction = screen ? `Open ${screen} to continue. ${step.instruction}` : step.instruction;
      [before] = await Promise.all([user, session.say(instruction, !!screen)]);
    }
    const latest = await verify(step);
    if (!Number.isSafeInteger(before) || before < 0 || (auto && !session.control(step)))
      throw new Error('The control changed.');
    const action: NavigatorActionContext = {
      sessionId: session.id,
      featureId: feature.id,
      workflowId: workflow.id,
      stepId: step.id,
      controlId: step.controlId,
      completionSignal: step.completionSignal,
      previousRevision: before,
      confirmed: step.risk !== 'read',
    };
    await session.whenReady(() => session.setPhase('waiting'));
    if (auto) {
      if (!execute) throw new Error('Missing execution hook.');
      await bounded(signal, (cancel) =>
        session.whenReady(() => {
          cancel.throwIfAborted();
          verifyStep(latest, host, feature.id, workflow.id, step, session.presentationDemo);
          if (!session.control(step)) throw new Error('The control changed.');
          cancel.throwIfAborted();
          return execute.call(host, action, cancel);
        }),
      );
    }
    const result = await bounded(signal, (cancel) => waitForCompletion.call(host, action, cancel));
    if (
      result?.signal !== step.completionSignal ||
      !Number.isSafeInteger(result.revision) ||
      result.revision <= before
    ) {
      throw new Error('The host did not confirm the result.');
    }
    await session.whenReady(() => session.clearStep());
    session.verified?.(step.id);
    session.refresh?.();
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
              workflowId: workflow.id,
              completedStepId: step.id,
              completionSignal: result.signal,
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
  await session.say(
    safeText(workflow.expectedResult) || 'The host verified all workflow steps.',
    true,
  );
}

function verifyStep(
  knowledge: NavigatorKnowledge,
  host: NavigatorHostBridge,
  featureId: string,
  workflowId: string,
  step: NavigatorStep,
  presentationDemo?: boolean,
): void {
  const feature = approvedFeatures(knowledge, host).find((item) => item.id === featureId);
  const workflow =
    feature &&
    (presentationDemo
      ? verifiedPresentationDemo(knowledge, host, feature)
      : verifiedWorkflow(knowledge, host, feature, workflowId));
  const latest =
    workflow?.id === workflowId ? workflow.steps.find((item) => item.id === step.id) : undefined;
  if (
    !latest ||
    latest.screenId !== step.screenId ||
    latest.controlId !== step.controlId ||
    latest.completionSignal !== step.completionSignal ||
    latest.allowDemo !== step.allowDemo ||
    latest.risk !== step.risk ||
    latest.confirmation !== step.confirmation ||
    latest.instruction !== step.instruction ||
    latest.permission !== step.permission ||
    latest.guideEvent !== step.guideEvent
  )
    throw new Error('The workflow changed.');
}
