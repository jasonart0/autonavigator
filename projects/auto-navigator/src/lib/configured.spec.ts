import { createConfiguredNavigator, createEhrNavigator, type NavigatorActionContext, type NavigatorConfiguredDemo } from '../public-api';
import { verifiedPresentationDemo } from './policy';
import { buildRequestContext } from './feature-discovery';
import { runWalkthrough } from './walkthrough';
import ehrWorkflows from '../../../../examples/ehr-automatic/catalogue.workflows.json';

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

it.each([
  ['ai scrib', 'ai-scribe'],
  ['pashent forms', 'patient-forms'],
  ['apointment kesy banow', 'appointments'],
  ['doctor ke notes automatically kesy banay', 'ai-scribe'],
  ['show me patient engagement', 'patient-engagement'],
])('understands configured multilingual and conversational prompt %s', async (request, featureId) => {
  const config = createConfiguredNavigator({ document, applicationName: 'Test App', discover: false,
    isAuthenticated: () => true,
    explainers: [
      { id: 'ai-scribe', name: 'AI Scribe', description: 'Automatically create doctor clinical notes.',
        aliases: ['medical documentation', 'doctor notes'] },
      { id: 'patient-forms', name: 'Patient Forms', description: 'Manage forms for patients.',
        aliases: ['intake forms'] },
      { id: 'appointments', name: 'Appointments', description: 'Create and manage appointments.',
        aliases: ['booking', 'schedule'] },
      { id: 'patient-engagement', name: 'Patient Engagement', description: 'Communicate with patients.' },
    ],
  });
  await expect(config.providers!.brain!.explain({ request, mode: 'guide', applicationName: 'Test App',
    context: {}, features: [] }, new AbortController().signal)).resolves.toMatchObject({ featureId });
});

it('preserves configured feature context and clarifies materially different matches', async () => {
  const config = createConfiguredNavigator({ document, applicationName: 'Test App', discover: false,
    isAuthenticated: () => true, explainers: [
      { id: 'patient-list', name: 'Patient List', description: 'View the patient list.' },
      { id: 'patient-chart', name: 'Patient Chart', description: 'Review a patient chart.' },
      { id: 'ai-scribe', name: 'AI Scribe', description: 'Automatically create clinical notes.' },
    ],
  });
  const brain = config.providers!.brain!;
  const signal = new AbortController().signal;
  await expect(brain.explain({ request: 'patient', mode: 'guide', applicationName: 'Test App',
    context: {}, features: [] }, signal)).resolves.toMatchObject({ intent: 'clarification' });
  await expect(brain.explain({ request: 'how does it work?', mode: 'guide', applicationName: 'Test App',
    previousFeatureId: 'ai-scribe', previousIntent: 'explanation', context: {}, features: [] }, signal))
    .resolves.toMatchObject({ featureId: 'ai-scribe' });
});

it.each(['How do I add a recrod?', 'Create a record'])('offers the verified workflow for a close match: %s', async (request) => {
  const { providers, deny, open } = setup();
  const brain = providers!.brain!;
  const signal = new AbortController().signal;
  const input = { request, mode: 'guide' as const,
    applicationName: 'Test App', context: {}, features: [] };
  await expect(brain.explain(input, signal)).resolves.toMatchObject({
    intent: 'recommendation', featureId: 'record-combo', workflowId: 'demo-record-combo',
  });
  expect(open).not.toHaveBeenCalled();
  deny();
  await expect(brain.explain(input, signal)).resolves.toMatchObject({ intent: 'unsupported' });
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
    catalogue: { workflows: ehrWorkflows },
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

it('opens the real Scribe chooser from the chart without clicking the recording entry', async () => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return { length: this.hidden ? 0 : 1 } as DOMRectList;
  });
  const { signal } = new AbortController();
  let allowed = false;
  const { hostBridge: host, providers } = createEhrNavigator({
    document, applicationName: 'Maximus EHR', discover: false, isAuthenticated: () => true,
    hasPermission: (permission) => allowed && permission === 'ai_assistant',
    catalogue: { workflows: ehrWorkflows },
  });
  const knowledge = () => host.loadKnowledge(signal);
  const explain = (request = 'Show me AI Scribe end to end') => providers!.brain!.explain({
    request, mode: 'guide', applicationName: 'Maximus EHR',
    manualKnowledge: true, context: {}, features: [],
  }, signal);
  await expect(explain()).resolves.toMatchObject({ intent: 'unsupported' });
  expect(document.querySelector('[data-ehr-scribe-preview]')).toBeNull();
  allowed = true;
  await expect(explain()).resolves.toMatchObject({ intent: 'clarification',
    explanation: expect.stringContaining('authorized patient chart') });
  document.body.innerHTML = `<patient-content><div class="status"><button type="button">
    <img src="/assets/images/icons/ico_ai.svg" alt="" />
  </button></div></patient-content>`;
  const chart = document.querySelector('patient-content')!;
  const record = vi.fn();
  chart.querySelector('button')!.addEventListener('click', () => {
    chart.insertAdjacentHTML('beforeend', `<div class="aiq-panel"><ai-assistant-main-nav>
      <div class="aim-main"><button type="button" class="mx-actioncard">
      <span class="mx-actioncard-title">Generate Clinical Notes</span></button></div>
    </ai-assistant-main-nav></div>`);
    const assistant = chart.querySelector('ai-assistant-main-nav')!;
    assistant.querySelector('button')!.addEventListener('click', () => {
      assistant.innerHTML = `<ai-encounter-note-generator-main>
        <button type="button" aria-label="Open AI Scribe">AI Scribe</button>
      </ai-encounter-note-generator-main>`;
      assistant.querySelector('button')!.addEventListener('click', record);
    });
  });
  const decision = await explain();
  const approved = await knowledge();
  const feature = approved.features.find(({ id }) => id === decision.featureId)!;
  const workflow = verifiedPresentationDemo(approved, host, feature)!;
  expect(decision).toMatchObject({ intent: 'workflow', workflowId: workflow.id });
  for (const prompt of ['AI Scribe', 'AI Scribe ka demo do', 'AI Scribe ka']) {
    await expect(explain(prompt)).resolves.toMatchObject({ intent: 'workflow', workflowId: workflow.id });
  }
  await expect(explain('Explain AI Scribe')).resolves.toMatchObject({ intent: 'explanation' });
  const verified: string[] = [];
  await runWalkthrough({
    id: 'scribe', mode: 'demo', presentationDemo: true, signal, host, document, knowledge,
    whenReady: (operation) => Promise.resolve(operation()),
    control: ({ controlId }) => host.getControl(controlId), presentStep: () => {}, clearStep: () => {},
    confirm: async () => false, stop: () => {}, canAcceptInput: () => true, say: async () => {},
    setPhase: () => {}, reportObservationFailure: () => {}, verified: (id) => verified.push(id),
  }, feature, workflow);
  expect(verified).toEqual(['assistant', 'notes', 'scribe-entry']);
  expect(chart.querySelector('button[aria-label="Open AI Scribe"]')).not.toBeNull();
  expect(record).not.toHaveBeenCalled();
  expect(document.querySelector('[data-ehr-scribe-preview]')).toBeNull();
});

it('opens the selected chart appointment form, fills explicit fields, and leaves Save untouched', async () => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return { length: this.hidden || this.closest('[hidden]') ? 0 : 1 } as DOMRectList;
  });
  const { signal } = new AbortController();
  const { hostBridge: host, providers } = createEhrNavigator({
    document, applicationName: 'Maximus EHR', discover: false, isAuthenticated: () => true,
    hasPermission: (permission) => permission === 'scheduler_edit',
  });
  document.body.innerHTML = `<patient-content>
    <div class="patient-nav"><a role="tab" aria-selected="false">Appointments</a></div>
    <rpt-appointments hidden><button type="button" id="btn_add_patient_appointment">Add</button></rpt-appointments>
  </patient-content>`;
  const chart = document.querySelector('patient-content')!;
  const tab = chart.querySelector('a')!;
  const list = chart.querySelector<HTMLElement>('rpt-appointments')!;
  const submit = vi.fn();
  tab.addEventListener('click', () => {
    tab.setAttribute('aria-selected', 'true');
    list.hidden = false;
  });
  list.querySelector('button')!.addEventListener('click', () => {
    document.body.insertAdjacentHTML('beforeend', `<ngb-modal-window><appointment-popup>
      <h4 class="mx-modal-title">New Appointment</h4><form>
      <input formcontrolname="dpAppDate" />
      <select formcontrolname="cmbLocation"><option value="">Choose</option><option value="loc">Test Clinic</option></select>
      <select formcontrolname="cmbProvider"><option value="">Choose</option><option value="p">Test Provider</option></select>
      <select formcontrolname="cmbDuration"><option value="15">15 Minutes</option><option value="30">30 Minutes</option></select>
      <button type="submit">Save</button></form></appointment-popup></ngb-modal-window>`);
    document.querySelector('form')!.addEventListener('submit', submit);
    const location = document.querySelector('[formcontrolname="cmbLocation"]')!;
    const provider = document.querySelector('[formcontrolname="cmbProvider"]')!;
    const duration = document.querySelector('[formcontrolname="cmbDuration"]')!;
    location.addEventListener('change', () => {
      provider.innerHTML = '<option value="">Choose</option><option value="p">Test Provider</option>';
    });
    provider.addEventListener('change', () => {
      duration.innerHTML = '<option value="15">15 min</option><option value="30">30 min</option>';
    });
  });
  const request = 'Add an Appointment from the Patient Record with date=2027-01-15, location=Test Clinic, provider=Test Provider, duration=30';
  const decision = await providers!.brain!.explain({ request, mode: 'guide', applicationName: 'Maximus EHR',
    manualKnowledge: true, context: {}, features: [] }, signal);
  expect(decision).toMatchObject({ intent: 'workflow', workflowId: 'ehr-patient-appointment-form' });
  const knowledge = () => host.loadKnowledge(signal);
  const approved = await knowledge();
  const feature = approved.features.find(({ id }) => id === decision.featureId)!;
  const workflow = verifiedPresentationDemo(approved, host, feature)!;
  await runWalkthrough({
    id: 'appointment', mode: 'demo', presentationDemo: true, signal, host, document, knowledge,
    whenReady: (operation) => Promise.resolve(operation()),
    control: ({ controlId }) => host.getControl(controlId), presentStep: () => {}, clearStep: () => {},
    confirm: async () => false, stop: () => {}, canAcceptInput: () => true, say: async () => {},
    setPhase: () => {}, reportObservationFailure: () => {},
  }, feature, workflow);
  await expect(host.fillDemoDraft!(workflow.id, request, signal)).resolves.toContain('Filled date, location, provider, duration.');
  const values = [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('appointment-popup [formcontrolname]')]
    .map((field) => field.value);
  expect(values).toEqual(['01/15/2027', 'loc', 'p', '30']);
  expect(submit).not.toHaveBeenCalled();
});

it('has no built-in EHR paths for unauthorized requests and reads catalogue inventory without creating actions', async () => {
  const stop = new AbortController().signal;
  const defaults = { document, applicationName: 'Maximus EHR', isAuthenticated: () => true, discover: false };
  const empty = createEhrNavigator(defaults);
  expect((await empty.hostBridge.loadKnowledge(stop)).features).toEqual([]);

  const config = createEhrNavigator({ ...defaults, catalogue: { features: [
    { id: 'help-inbox', name: 'Message Inbox', description: 'Review incoming messages.', path: { steps: [
      { action: 'open', label: 'Internal Messages' }, { action: 'open', label: 'Inbox' },
      { action: 'open', label: 'Send', recordChange: true },
    ] } },
  ] } });
  const knowledge = await config.hostBridge.loadKnowledge(stop);
  expect(knowledge.controls).toEqual([]);
  expect(knowledge.features).toEqual([expect.objectContaining({ id: 'help-inbox', workflows: undefined })]);
  await expect(config.providers!.brain!.explain({ request: 'Message Inbox', mode: 'guide',
    applicationName: 'Maximus EHR', context: {}, features: [] }, stop)).resolves.toMatchObject({
    intent: 'explanation', featureId: 'help-inbox',
    explanation: 'Review incoming messages. Path: Internal Messages → Inbox.',
  });
});

it('uses the authenticated discovery endpoint for requests outside the host catalogue', async () => {
  const fetchMock = vi.fn(async () => Response.json({ intent: 'explanation', featureId: 'remote-help' }));
  vi.stubGlobal('fetch', fetchMock);
  try {
    const config = createEhrNavigator({ document, applicationName: 'Maximus EHR', isAuthenticated: () => true,
      catalogue: { features: [{ id: 'known', name: 'Known feature', description: 'Learn about a known feature.' }] },
    });
    await expect(config.providers!.brain!.explain({ request: 'Remote feature', mode: 'guide',
      applicationName: 'Maximus EHR', context: {}, features: [] }, new AbortController().signal))
      .resolves.toMatchObject({ intent: 'explanation', featureId: 'remote-help' });
    expect(fetchMock).toHaveBeenCalledWith('/api/navigator/explain', expect.objectContaining({
      credentials: 'same-origin', redirect: 'error',
    }));
  } finally {
    vi.unstubAllGlobals();
  }
});

it('approves an exact demo from the host registry even when manual knowledge is configured', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  try {
    let allowed = true;
    const config = createEhrNavigator({ document, applicationName: 'Maximus EHR', isAuthenticated: () => true,
      hasPermission: () => allowed, catalogue: { workflows: { demos: [sample] } },
    });
    const ask = () => config.providers!.brain!.explain({ request: 'Show me New record end to end',
      mode: 'guide', applicationName: 'Maximus EHR', manualKnowledge: true, context: {}, features: [],
    }, new AbortController().signal);
    await expect(ask()).resolves.toMatchObject({
      intent: 'workflow', featureId: 'new-record', workflowId: 'demo-new-record',
    });
    allowed = false;
    await expect(ask()).resolves.toMatchObject({ intent: 'unsupported' });
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('uses a matched manual topic to select only an available registered demo', async () => {
  const fetchMock = vi.fn(async () => Response.json({ intent: 'recommendation', featureId: 'navigator-manual-help',
    manualGrounded: true, manualTopic: 'Creating a New Record', manualPath: ['Open form'],
    explanation: 'Start from the registration form.' }));
  vi.stubGlobal('fetch', fetchMock);
  try {
    let allowed = true;
    const config = createEhrNavigator({ document, applicationName: 'Maximus EHR', isAuthenticated: () => true,
      hasPermission: () => allowed, catalogue: { workflows: { demos: [sample] } },
    });
    const ask = (request: string) => config.providers!.brain!.explain({ request, mode: 'guide',
      applicationName: 'Maximus EHR', manualKnowledge: true, context: {}, features: [] }, new AbortController().signal);
    await expect(ask('Show me the registration process')).resolves.toMatchObject({
      intent: 'explanation', featureId: 'new-record', manualGrounded: true,
      explanation: 'Start from the registration form.',
    });
    await expect(ask('Tell me about the registration process')).resolves.toMatchObject({ featureId: 'navigator-manual-help' });
    allowed = false;
    await expect(ask('Show me the registration process')).resolves.toMatchObject({ featureId: 'navigator-manual-help' });
  } finally {
    vi.unstubAllGlobals();
  }
});

it('routes everyday appointment requests to the host catalogue Scheduler help', async () => {
  document.body.innerHTML = '<nav-main><div class="main-left-nav"><ul><li>' +
    '<a role="tab"><span>Scheduler</span></a></li><li>' +
    '<a role="tab"><span>Reports</span></a></li></ul></div></nav-main>';
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
  let bookingAllowed = true;
  const { providers } = createEhrNavigator({
    document, applicationName: 'Maximus EHR', isAuthenticated: () => true, discover: false,
    catalogue: { workflows: ehrWorkflows },
    hasPermission: (permission) => permission === 'scheduler_edit' && bookingAllowed,
  });
  const signal = new AbortController().signal;
  const explain = (request: string) => providers!.brain!.explain({
    request, mode: 'guide', applicationName: 'Maximus EHR', context: {}, features: [],
  }, signal);
  for (const request of ['appointment', 'Show me appointments', 'appointment ka batao', 'appt']) {
    expect(await explain(request)).toMatchObject({ intent: 'explanation', featureId: 'ehr-module-scheduler' });
  }
  for (const request of ['book appt', 'appointment book karo', 'Book an appointment']) {
    expect(await explain(request)).toMatchObject({ intent: 'explanation', featureId: 'ehr-module-new-appointment' });
  }
  expect(await explain('view appointment report')).toMatchObject({ featureId: 'ehr-module-appointment-report' });
  bookingAllowed = false;
  expect(await explain('book appt')).toMatchObject({ intent: 'unsupported', explanation: expect.stringContaining('permission') });
  expect(await explain('appointments')).toMatchObject({ featureId: 'ehr-module-scheduler' });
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
