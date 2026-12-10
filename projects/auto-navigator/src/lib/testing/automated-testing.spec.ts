import type {
  NavigatorActionContext,
  NavigatorConfig,
  NavigatorHostBridge,
  NavigatorKnowledge,
} from '../core/contracts';
import { NavigatorAutomatedTestingEngine, inferNavigatorTestLevel } from './automated-testing';

function setup(options: {
  automaticTest?: boolean;
  completion?: boolean;
  mutation?: boolean;
  backendVerified?: boolean;
  extraControl?: boolean;
  disabled?: boolean;
  cleanupVerified?: boolean;
  syntheticAccount?: boolean;
  origin?: string;
  retain?: boolean;
  missingRecordIds?: boolean;
  authority?: NavigatorConfig['environment'];
} = {}) {
  let revision = 0;
  const button = document.createElement('button');
  button.id = 'run';
  button.disabled = options.disabled === true;
  const extra = document.createElement('button');
  extra.id = 'extra';
  document.body.append(button, extra);
  const workflow = {
    id: 'workflow', name: 'Complete workflow', description: 'Run the registered workflow.',
    expectedResult: 'The synthetic result is visible.',
    test: { level: 2 as const, syntheticData: options.mutation ? ['Synthetic patient fixture'] : [],
      backendExpectation: 'The synthetic backend record exists.',
      potentialFailures: ['The result may be rejected.'], retainSyntheticRecords: options.retain },
    steps: [{ id: 'run-step', screenId: 'screen', controlId: 'run', instruction: 'Run the test action.',
      completionSignal: 'done', risk: options.mutation ? 'save' as const : 'read' as const,
      confirmation: options.mutation ? 'Create the synthetic test record?' : undefined }],
  };
  const knowledge: NavigatorKnowledge = {
    version: 'test', automaticTest: options.automaticTest !== false,
    modules: [{ id: 'module', name: 'Module', featureIds: ['feature'] }],
    screens: [{ id: 'screen', name: 'Screen' }],
    controls: [{ id: 'run', screenId: 'screen', label: 'Run' },
      ...(options.extraControl ? [{ id: 'extra', screenId: 'screen', label: 'Extra' }] : [])],
    features: [{ id: 'feature', name: 'Feature', description: 'Synthetic feature.',
      controlIds: options.extraControl ? ['run', 'extra'] : ['run'], workflows: [workflow] }],
  };
  const execute = vi.fn(async (_action: NavigatorActionContext) => {
    if (options.completion !== false) revision++;
  });
  const prepare = vi.fn(async () => ({ reference: 'fixture-1',
    records: options.missingRecordIds ? [] : [{ recordId: 'record-1' }] }));
  const cleanup = vi.fn(async () => ({ verified: options.cleanupVerified !== false,
    cleanedRecordIds: options.cleanupVerified === false ? [] : ['record-1'],
    evidenceId: 'cleanup-1', message: options.cleanupVerified === false ? 'Cleanup mismatch.' : 'Cleanup verified.' }));
  const verify = vi.fn(async () => ({ verified: options.backendVerified !== false,
    evidenceId: 'backend-1', message: options.backendVerified === false ? 'Backend mismatch.' : 'Backend verified.' }));
  const host: NavigatorHostBridge = {
    isAuthenticated: () => true, hasPermission: () => true, sanitizeRequest: (value) => value,
    loadKnowledge: async () => knowledge,
    readContext: () => ({ screenId: 'screen', visibleControlIds: options.extraControl ? ['run', 'extra'] : ['run'] }),
    getControl: (id) => id === 'run' ? button : id === 'extra' ? extra : null,
    execute,
    readCompletionRevision: () => revision,
    waitForCompletion: async (action) => ({ signal: action.completionSignal, revision }),
    prepareSyntheticTest: prepare,
    cleanupSyntheticTest: cleanup,
    verifySyntheticTest: verify,
  };
  const environment: NonNullable<NavigatorConfig['automatedTesting']> = {
    sandboxOrigin: 'https://synthetic.test', isAuthorized: () => true,
    isSyntheticAccount: () => options.syntheticAccount !== false, maxLevel: 3, allowMutations: true,
  };
  const authority = options.authority ?? { current: () => ({ id: 'synthetic-test', kind: 'test' as const,
    origin: 'https://synthetic.test' }), isAuthorized: () => true };
  const engine = new NavigatorAutomatedTestingEngine({ host, knowledge: host.loadKnowledge.bind(host),
    environment, authority, origin: options.origin ?? 'https://synthetic.test' });
  return { engine, host, execute, prepare, cleanup, verify };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('infers UI, workflow and end-to-end testing levels from natural requests', () => {
  expect(inferNavigatorTestLevel('Test every registered button in Patient Forms')).toBe(1);
  expect(inferNavigatorTestLevel('Test the complete Add Patient workflow')).toBe(2);
  expect(inferNavigatorTestLevel('Run an end-to-end backend test')).toBe(3);
});

it('builds an authorized plan with objectives, controls, signals, outcomes and failures', async () => {
  const { engine } = setup({ extraControl: true });
  const plan = await engine.plan({ runId: 'one', request: 'Test every registered button',
    featureId: 'feature' }, new AbortController().signal);
  expect(plan).toMatchObject({ level: 1, authorized: true, targetFeatureIds: ['feature'],
    controlsToTest: ['run', 'extra'], completionSignals: ['done'] });
  expect(plan.cases).toEqual(expect.arrayContaining([
    expect.objectContaining({ workflowId: 'workflow', kind: 'control' }),
    expect.objectContaining({ controlIds: ['extra'], initialStatus: 'NOT VERIFIED' }),
  ]));
  expect(plan.potentialFailures).toContain('The result may be rejected.');
});

it('blocks execution unless both host knowledge and the synthetic environment authorize it', async () => {
  const { engine, execute } = setup({ automaticTest: false });
  const plan = await engine.plan({ runId: 'two', request: 'Test Feature', featureId: 'feature' },
    new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(plan.authorized).toBe(false);
  expect(report.status).toBe('BLOCKED');
  expect(execute).not.toHaveBeenCalled();
});

it('blocks a wrong origin or non-synthetic account before execution', async () => {
  for (const options of [{ origin: 'https://production.test' }, { syntheticAccount: false }]) {
    const { engine, execute } = setup(options);
    const plan = await engine.plan({ runId: options.origin ? 'origin' : 'account',
      request: 'Test Feature', featureId: 'feature' }, new AbortController().signal);
    expect(plan.authorized).toBe(false);
    expect((await engine.execute(plan, new AbortController().signal)).status).toBe('BLOCKED');
    expect(execute).not.toHaveBeenCalled();
  }
});

it('blocks execution when the trusted environment identity changes after planning', async () => {
  let id = 'test-a';
  const { engine, execute } = setup({ authority: { current: () => ({ id, kind: 'test',
    origin: 'https://synthetic.test' }), isAuthorized: () => true } });
  const plan = await engine.plan({ runId: 'environment-switch', request: 'Test Feature',
    featureId: 'feature' }, new AbortController().signal);
  expect(plan.authorized).toBe(true);
  id = 'test-b';
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.status).toBe('BLOCKED');
  expect(execute).not.toHaveBeenCalled();
});

it('passes only after completion and registered application state verification', async () => {
  const { engine, execute } = setup();
  const plan = await engine.plan({ runId: 'three', request: 'Test Feature', featureId: 'feature' },
    new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.status).toBe('PASS');
  expect(report.evidence).toEqual(expect.arrayContaining([expect.objectContaining({
    stepId: 'run-step', status: 'PASS', completionSignal: 'done' }),
  expect.objectContaining({ expected: 'The synthetic result is visible.', status: 'PASS' })]));
  expect(execute).toHaveBeenCalledWith(expect.objectContaining({ executionMode: 'test', syntheticTest: true }),
    expect.any(AbortSignal));
});

it('does not pass when execution occurs without a newer completion revision', async () => {
  const { engine, execute } = setup({ completion: false });
  const plan = await engine.plan({ runId: 'four', request: 'Test Feature', featureId: 'feature' },
    new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.status).toBe('FAIL');
  expect(report.summary.PASS).toBe(0);
  expect(execute).toHaveBeenCalled();
});

it('fails without executing when the registered control is disabled', async () => {
  const { engine, execute } = setup({ disabled: true });
  const plan = await engine.plan({ runId: 'disabled', request: 'Test Feature', featureId: 'feature' },
    new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.status).toBe('FAIL');
  expect(report.evidence[0]).toMatchObject({ status: 'FAIL', actual: expect.stringContaining('disabled') });
  expect(execute).not.toHaveBeenCalled();
});

it('prepares and cleans synthetic fixtures for authorized record mutations', async () => {
  const { engine, prepare, cleanup } = setup({ mutation: true });
  const plan = await engine.plan({ runId: 'five', request: 'Test complete workflow',
    featureId: 'feature' }, new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(plan.requiredSyntheticData).toEqual(['Synthetic patient fixture']);
  expect(prepare).toHaveBeenCalledOnce();
  expect(cleanup).toHaveBeenCalledWith({ runId: plan.id, fixtureReference: 'fixture-1',
    ownedRecordIds: ['record-1'] },
    expect.any(AbortSignal));
  expect(report.cleanupStatus).toBe('PASS');
  expect(report.status).toBe('PASS');
});

it('fails the report when synthetic cleanup cannot be verified', async () => {
  const { engine } = setup({ mutation: true, cleanupVerified: false });
  const plan = await engine.plan({ runId: 'cleanup-failure', request: 'Test complete workflow',
    featureId: 'feature' }, new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.cleanupStatus).toBe('FAIL');
  expect(report.status).toBe('FAIL');
  expect(report.evidence.at(-1)).toMatchObject({ status: 'FAIL', actual: 'Cleanup mismatch.' });
});

it('tracks exact Navigator-owned records through verified cleanup', async () => {
  const { engine } = setup({ mutation: true });
  const plan = await engine.plan({ runId: 'ownership', request: 'Test complete workflow',
    featureId: 'feature' }, new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.ownedRecords).toEqual([expect.objectContaining({ recordId: 'record-1',
    testRunId: 'ownership', featureId: 'feature', verificationStatus: 'PASS',
    lifecycleStatus: 'CLEANED', cleanupStatus: 'PASS' })]);
});

it('retains positively identified records without invoking cleanup when retention is registered', async () => {
  const { engine, cleanup } = setup({ mutation: true, retain: true });
  const plan = await engine.plan({ runId: 'retention', request: 'Test complete workflow',
    featureId: 'feature' }, new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(cleanup).not.toHaveBeenCalled();
  expect(report.ownedRecords[0]).toMatchObject({ lifecycleStatus: 'RETAINED', cleanupStatus: 'SKIPPED' });
});

it('never executes or cleans an unidentified synthetic record', async () => {
  const { engine, execute, cleanup } = setup({ mutation: true, missingRecordIds: true });
  const plan = await engine.plan({ runId: 'unidentified', request: 'Test complete workflow',
    featureId: 'feature' }, new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.status).toBe('BLOCKED');
  expect(report.ownedRecords).toEqual([]);
  expect(execute).not.toHaveBeenCalled();
  expect(cleanup).not.toHaveBeenCalled();
});

it('fails Level 3 when authorized backend evidence does not match', async () => {
  const { engine, verify } = setup({ backendVerified: false });
  const plan = await engine.plan({ runId: 'six', request: 'Run an end-to-end backend test',
    featureId: 'feature' }, new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(verify).toHaveBeenCalledOnce();
  expect(report.status).toBe('FAIL');
  expect(report.evidence.at(-1)).toMatchObject({ status: 'FAIL', actual: 'Backend mismatch.' });
});

it('reports registered controls without approved completion signals as NOT VERIFIED', async () => {
  const { engine } = setup({ extraControl: true });
  const plan = await engine.plan({ runId: 'seven', request: 'Find untested features in this module',
    featureId: 'feature' }, new AbortController().signal);
  const report = await engine.execute(plan, new AbortController().signal);
  expect(report.status).toBe('NOT VERIFIED');
  expect(report.results).toContainEqual(expect.objectContaining({ status: 'NOT VERIFIED',
    message: expect.stringContaining('No approved action') }));
});
