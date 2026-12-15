import type {
  NavigatorActionContext,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorScreenContext,
} from '../core/contracts';
import { NavigatorCompletionVerificationError, NavigatorNavigationEngine, NavigatorReplanRequiredError,
  type NavigatorNavigationProgress } from './navigation-engine';

function fixture(options: {
  context?: NavigatorScreenContext;
  allowed?: boolean;
  alternativeControl?: boolean;
  alternativeWorkflow?: boolean;
} = {}) {
  let context = options.context || { screenId: 'home',
    visibleControlIds: [options.alternativeControl ? 'open-alt' : 'open'] };
  const revisionKey = (sessionId: string, signal: string) => `${sessionId}\u0000${signal}`;
  const revisions = new Map<string, number>();
  const elements = new Map<string, HTMLElement>();
  for (const id of ['open', 'form', 'finish', 'open-alt', 'alternate']) {
    const element = document.createElement('button');
    element.dataset['controlId'] = id;
    elements.set(id, element);
  }
  if (options.alternativeControl) elements.delete('open');
  const workflow = {
    id: 'primary', description: 'Open and finish.', alternativeWorkflowIds: options.alternativeWorkflow ? ['alternate-path'] : undefined,
    steps: [
      { id: 'open-step', screenId: 'home', controlId: 'open', instruction: 'Open it.', completionSignal: 'opened',
        allowDemo: true, risk: 'read' as const, expectedState: { screenId: 'form', visibleControlIds: ['form'] },
        alternatives: options.alternativeControl ? [{ id: 'open-other', screenId: 'home', controlId: 'open-alt',
          completionSignal: 'opened', expectedState: { screenId: 'form', visibleControlIds: ['form'] } }] : undefined },
      { id: 'finish-step', screenId: 'form', controlId: 'form', instruction: 'Finish it.', completionSignal: 'finished',
        allowDemo: true, risk: 'read' as const },
    ],
  };
  const alternate = { id: 'alternate-path', description: 'Use another path.', steps: [
    { id: 'alternate-step', screenId: 'home', controlId: 'alternate', instruction: 'Use the alternate.',
      completionSignal: 'alternate-finished', allowDemo: true, risk: 'read' as const },
  ] };
  const knowledge: NavigatorKnowledge = {
    version: 'test', modules: [],
    screens: [{ id: 'home', name: 'Home' }, { id: 'form', name: 'Form' }],
    controls: [
      { id: 'open', screenId: 'home', label: 'Open' },
      { id: 'open-alt', screenId: 'home', label: 'Open another way' },
      { id: 'form', screenId: 'form', label: 'Form' },
      { id: 'finish', screenId: 'form', label: 'Finish' },
      { id: 'alternate', screenId: 'home', label: 'Alternate' },
    ],
    features: [
      { id: 'current-form', name: 'Current form', description: 'The current registered form.',
        location: { screenId: 'form', controlId: 'form' } },
      { id: 'feature', name: 'Feature', description: 'A feature.',
        permission: 'feature.read', workflows: options.alternativeWorkflow ? [workflow, alternate] : [workflow] },
    ],
    relationships: [{ fromFeatureId: 'current-form', toFeatureId: 'feature', type: 'related' }],
  };
  const execute = vi.fn(async (action: NavigatorActionContext) => {
    const key = revisionKey(action.sessionId, action.completionSignal);
    revisions.set(key, (revisions.get(key) || 0) + 1);
    if (action.stepId === 'open-step' && !options.alternativeWorkflow) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      context = { screenId: 'form', visibleControlIds: ['form'] };
    }
  });
  const host: NavigatorHostBridge = {
    isAuthenticated: () => true,
    hasPermission: () => options.allowed !== false,
    sanitizeRequest: (request) => request,
    loadKnowledge: async () => knowledge,
    readContext: () => context,
    getControl: (id) => elements.get(id) || null,
    execute,
    readCompletionRevision: (signal, sessionId = '') => revisions.get(revisionKey(sessionId, signal)) || 0,
    waitForCompletion: async (action) => ({ signal: action.completionSignal,
      revision: revisions.get(revisionKey(action.sessionId, action.completionSignal)) || 0 }),
  };
  return { host, knowledge, execute,
    complete: (signal: string, nextContext?: NavigatorScreenContext, sessionId = '') => {
      const key = revisionKey(sessionId, signal);
      revisions.set(key, (revisions.get(key) || 0) + 1);
      if (nextContext) context = nextContext;
    },
    setContext: (value: NavigatorScreenContext) => context = value };
}

it('detects only registered host state and resumes a workflow from a verified later state', async () => {
  const { host } = fixture({ context: { screenId: 'form', focusedControlId: 'unknown',
    visibleControlIds: ['form', 'unknown'] } });
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'test' });
  const plan = await engine.plan('feature', 'primary', new AbortController().signal);
  expect(plan.initialState).toMatchObject({ screenId: 'form', visibleControlIds: ['form'],
    focusedControlId: undefined });
  expect(plan.observedStepIds).toEqual(['open-step']);
  expect(plan.actions.map(({ step }) => step.id)).toEqual(['finish-step']);
  expect(plan.relationshipPathIds).toEqual(['current-form', 'feature']);
});

it('executes through the authorized bridge and waits for the declared asynchronous state', async () => {
  const { host, execute } = fixture();
  const progress: NavigatorNavigationProgress[] = [];
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'demo',
    transitionTimeoutMs: 500, pollIntervalMs: 10, onProgress: (event) => progress.push(event) });
  const result = await engine.execute({ sessionId: 'one', featureId: 'feature', workflowId: 'primary' },
    new AbortController().signal);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(result.completedStepIds).toEqual(['open-step', 'finish-step']);
  expect(progress.at(-1)?.phase).toBe('completed');
});

it('keeps Explainer user-driven while verifying each trusted user transition', async () => {
  const { host, execute, complete } = fixture();
  const userActions: string[] = [];
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'explainer',
    transitionTimeoutMs: 500, pollIntervalMs: 10 });
  const result = await engine.execute({ sessionId: 'explain', featureId: 'feature', workflowId: 'primary' },
    new AbortController().signal, {
      awaitAction: async (action) => {
        userActions.push(action.step.id);
        complete(action.completionSignal, action.step.id === 'open-step'
          ? { screenId: 'form', visibleControlIds: ['form'] } : undefined, 'explain');
      },
    });
  expect(userActions).toEqual(['open-step', 'finish-step']);
  expect(execute).not.toHaveBeenCalled();
  expect(result.completedStepIds).toEqual(['open-step', 'finish-step']);
});

it('selects an approved alternative control when the primary control is unavailable', async () => {
  const { host, execute } = fixture({ alternativeControl: true });
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'demo',
    transitionTimeoutMs: 500, pollIntervalMs: 10 });
  await engine.execute({ sessionId: 'two', featureId: 'feature', workflowId: 'primary' },
    new AbortController().signal);
  expect(execute.mock.calls[0][0]).toMatchObject({ controlId: 'open-alt', completionSignal: 'opened' });
});

it('stops without retrying or replanning when completion evidence is missing', async () => {
  const { host, execute } = fixture({ alternativeWorkflow: true });
  host.waitForCompletion = async (action) => action.workflowId === 'primary' ? null : {
    signal: action.completionSignal, revision: 1,
  };
  host.readCompletionRevision = () => 0;
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'demo',
    maxRetries: 0, maxReplans: 1, transitionTimeoutMs: 200 });
  await expect(engine.execute({ sessionId: 'three', featureId: 'feature', workflowId: 'primary' },
    new AbortController().signal)).rejects.toBeInstanceOf(NavigatorCompletionVerificationError);
  expect(execute).toHaveBeenCalledOnce();
  expect(execute.mock.calls[0][0].workflowId).toBe('primary');
});

it('immediately replans Explainer when registered user navigation advances unexpectedly', async () => {
  const { host, execute, complete } = fixture({ alternativeWorkflow: true });
  const attempted: string[] = [];
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host),
    mode: 'explainer', maxRetries: 5, maxReplans: 1 });
  const result = await engine.execute({ sessionId: 'changed', featureId: 'feature', workflowId: 'primary' },
    new AbortController().signal, {
      awaitAction: async (action) => {
        attempted.push(action.workflowId);
        if (action.workflowId === 'primary') throw new NavigatorReplanRequiredError();
        complete(action.completionSignal, undefined, 'changed');
      },
    });
  expect(attempted).toEqual(['primary', 'alternate-path']);
  expect(result.plan.workflow.id).toBe('alternate-path');
  expect(execute).not.toHaveBeenCalled();
});

it('blocks unauthorized features before resolving or executing controls', async () => {
  const { host, execute } = fixture({ allowed: false });
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'demo' });
  await expect(engine.plan('feature', 'primary', new AbortController().signal))
    .rejects.toThrow('feature is not available');
  expect(execute).not.toHaveBeenCalled();
});

it('stops safely when the action throws after dispatch instead of retrying it', async () => {
  const { host, execute } = fixture();
  host.execute = vi.fn(async () => { throw new Error('Host action result was uncertain.'); });
  const progress: NavigatorNavigationProgress[] = [];
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'demo',
    maxRetries: 0, maxReplans: 0, onProgress: (event) => progress.push(event) });
  await expect(engine.execute({ sessionId: 'four', featureId: 'feature', workflowId: 'primary' },
    new AbortController().signal)).rejects.toBeInstanceOf(NavigatorCompletionVerificationError);
  expect(host.execute).toHaveBeenCalledOnce();
  expect(execute).not.toHaveBeenCalled();
  expect(progress.at(-1)?.phase).toBe('blocked');
});

it('cancels while awaiting host verification without attempting another action', async () => {
  const { host, execute } = fixture();
  let markWaiting!: () => void;
  const waiting = new Promise<void>((resolve) => { markWaiting = resolve; });
  host.waitForCompletion = (_action, signal) => {
    markWaiting();
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  };
  const controller = new AbortController();
  const engine = new NavigatorNavigationEngine({ host, knowledge: host.loadKnowledge.bind(host), mode: 'demo' });
  const running = engine.execute({ sessionId: 'cancelled', featureId: 'feature', workflowId: 'primary' },
    controller.signal);
  await waiting;
  controller.abort(new DOMException('Cancelled by user.', 'AbortError'));
  await expect(running).rejects.toMatchObject({ name: 'AbortError' });
  expect(execute).toHaveBeenCalledOnce();
});
