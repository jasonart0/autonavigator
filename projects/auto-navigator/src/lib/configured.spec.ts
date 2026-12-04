import { createConfiguredNavigator, createEhrNavigator, type NavigatorActionContext, type NavigatorConfiguredDemo } from '../public-api';
import { verifiedPresentationDemo } from './policy';
import { buildRequestContext } from './feature-discovery';
import { runWalkthrough } from './walkthrough';

const sample: NavigatorConfiguredDemo = {
  id: 'new-record',
  name: 'New record',
  aliases: ['add a record'],
  description: 'Open the blank registration form.',
  permission: 'records:open',
  result: 'The blank registration form is visible.',
  steps: [
    {
      id: 'open', label: 'Open form', instruction: 'Open the form.',
      target: { selector: '#open' }, opens: { selector: '#blank-form' },
    },
    {
      id: 'review', label: 'Blank form', instruction: 'Review the blank form.',
      target: { selector: '#blank-form' },
    },
  ],
};

function setup() {
  const root = document.createElement('section');
  root.innerHTML = '<button type="button" id="open">Open</button>';
  document.body.append(root);
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
  const open = vi.fn(() => {
    root.insertAdjacentHTML('beforeend', '<form id="blank-form"></form>');
  });
  root.querySelector('button')!.addEventListener('click', open);
  let allowed = true;
  const config = createConfiguredNavigator({
    document, applicationName: 'Test App', isAuthenticated: () => true,
    hasPermission: () => allowed, discover: false,
    demos: [sample, { ...sample, id: 'standalone', name: 'Standalone demo', aliases: [] }],
    explainers: [
      { id: 'registration-copy', name: 'Registration', description: 'Use registration to add a record.' },
      { id: 'help', name: 'Help', description: 'Find help about the app.' },
    ],
    combos: [{
      id: 'record-combo', demoId: 'new-record', explainerId: 'registration-copy',
      intro: 'Let us look at registration.', outro: 'The form stays blank.',
    }],
  });
  return { ...config, root, open, deny: () => { allowed = false; } };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('distinguishes explanation, demo and combination and exposes only approved workflows', async () => {
  const { hostBridge, providers } = setup();
  const { signal } = new AbortController();
  const knowledge = await hostBridge.loadKnowledge(signal);
  expect(knowledge.features.map(({ id }) => id)).toEqual(['standalone', 'help', 'record-combo']);
  const [standalone, help, combo] = knowledge.features;
  expect(standalone.presentation?.narration).toBe(false);
  expect(help.workflows).toBeUndefined();
  expect(combo.presentation).toEqual({
    demoWorkflowId: 'demo-record-combo', intro: 'Let us look at registration.', outro: 'The form stays blank.',
  });
  expect(verifiedPresentationDemo(knowledge, hostBridge, combo)?.steps).toHaveLength(2);
  await expect(providers!.brain!.explain({
    request: 'How do I add a record?', mode: 'guide', applicationName: 'Test App', context: {}, features: [],
  }, signal)).resolves.toMatchObject({
    intent: 'explanation', featureId: combo.id, explanation: 'Use registration to add a record.',
  });
});

it('waits for a real destination and rejects forged and newly unauthorized actions', async () => {
  const { hostBridge, root, open, deny } = setup();
  const { signal } = new AbortController();
  const knowledge = await hostBridge.loadKnowledge(signal);
  const feature = knowledge.features.find(({ id }) => id === 'record-combo')!;
  const workflow = feature.workflows![0];
  const step = workflow.steps[0];
  const action: NavigatorActionContext = {
    sessionId: 'test', featureId: feature.id, workflowId: workflow.id, stepId: step.id,
    controlId: step.controlId, completionSignal: step.completionSignal, confirmed: false, previousRevision: 0,
  };
  await expect(hostBridge.execute!({ ...action, stepId: 'forged' }, signal)).rejects.toThrow('Unapproved');
  expect(open).not.toHaveBeenCalled();
  const pending = hostBridge.waitForCompletion!(action, signal);
  await hostBridge.execute!(action, signal);
  await expect(pending).resolves.toMatchObject({ signal: step.completionSignal, revision: 1 });
  await hostBridge.execute!(action, signal);
  expect(open).toHaveBeenCalledOnce();
  expect(root.querySelector('#blank-form')).not.toBeNull();
  deny();
  expect(hostBridge.getControl(action.controlId)).toBeNull();
  await expect(hostBridge.execute!(action, signal)).rejects.toThrow('Unapproved');
});

it('offers direct tutorial actions only for verified, available configured demos', async () => {
  const config = setup();
  const { signal } = new AbortController();
  const context = async () => buildRequestContext(
    await config.hostBridge.loadKnowledge(signal), config, () => null,
  );
  expect((await context()).features.map(({ id, tutorialId }) => [id, tutorialId])).toEqual([
    ['standalone', 'demo-standalone'],
    ['help', undefined],
    ['record-combo', 'demo-record-combo'],
  ]);
  config.deny();
  expect((await context()).features.map(({ id }) => id)).toEqual(['help']);
});

it('runs the requested Scheduler module from its unopened tab through the closing step', async () => {
  document.body.innerHTML = `
    <nav-main><div class="main-left-nav"><ul><li>
      <a role="tab" aria-controls="scheduler-panel" aria-selected="false"><span>Scheduler</span></a>
    </li></ul></div></nav-main>
    <div id="scheduler-panel"><scheduler-main></scheduler-main></div>
  `;
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
  const tab = document.querySelector('[role="tab"]')!;
  const panel = document.querySelector('scheduler-main')!;
  const open = vi.fn(() => {
    tab.setAttribute('aria-selected', 'true');
    panel.innerHTML = `<ngb-datepicker formControlName="datePicker"></ngb-datepicker>
      <input id="txtFindPatient"><button type="button">Patient Appointments</button>`;
  });
  tab.addEventListener('click', open);
  const { hostBridge: host, providers } = createEhrNavigator({
    document, applicationName: 'Maximus EHR', isAuthenticated: () => true, discover: false,
  });
  const { signal } = new AbortController();
  const knowledge = () => host.loadKnowledge(signal);
  const approved = await knowledge();
  const brain = providers!.brain!;
  const decision = await brain.explain({
    request: 'Show me the full Scheduler module from start to finish',
    mode: 'guide', applicationName: 'Maximus EHR', context: {}, features: [],
  }, signal);
  expect(decision.featureId).toBe('ehr-module-scheduler');
  const feature = approved.features.find(({ id }) => id === decision.featureId)!;
  const workflow = verifiedPresentationDemo(approved, host, feature)!;
  const presented: string[] = [];
  const say = vi.fn(async (_text: string) => {});
  await runWalkthrough({
    id: 'scheduler', mode: 'demo', presentationDemo: true, signal, host, document, knowledge,
    whenReady: (operation) => Promise.resolve(operation()),
    control: ({ controlId }) => host.getControl(controlId),
    presentStep: ({ id }) => presented.push(id),
    clearStep: () => {}, confirm: async () => false, stop: () => {},
    canAcceptInput: () => true, say, setPhase: () => {}, reportObservationFailure: () => {},
  }, feature, workflow);
  expect(open).toHaveBeenCalledOnce();
  expect(presented).toEqual(['open', 'explain', 'date', 'patient-search', 'appointment-report']);
  expect(panel.querySelector('input')!.value).toBe('');
  expect(say).toHaveBeenLastCalledWith('The Scheduler tutorial is complete.', true);
});

it('never auto-clicks a native submit control even when it is listed in a demo', async () => {
  const { hostBridge, root, open } = setup();
  const { signal } = new AbortController();
  const feature = (await hostBridge.loadKnowledge(signal)).features[0];
  const workflow = feature.workflows![0];
  const step = workflow.steps[0];
  root.querySelector('button')!.setAttribute('type', 'submit');
  await expect(hostBridge.execute!({
    sessionId: 'test', featureId: feature.id, workflowId: workflow.id, stepId: step.id,
    controlId: step.controlId, completionSignal: step.completionSignal, confirmed: false, previousRevision: 0,
  }, signal)).rejects.toThrow('unavailable');
  expect(open).not.toHaveBeenCalled();
});
