import type { NavigatorAutomatedTestReport } from './automated-testing';
import { createNavigatorQaReport, formatNavigatorQaReport, NavigatorQaHistory } from './qa-reporting';

function source(status: 'PASS' | 'FAIL' = 'FAIL'): NavigatorAutomatedTestReport {
  const evidence = [{ caseId: 'feature-workflow-2', featureId: 'feature', workflowId: 'workflow',
    stepId: 'save-step', controlId: 'save-control', completionSignal: 'saved',
    expected: 'The registered result is visible.',
    actual: status === 'FAIL' ? 'Completion state missing for user@example.test; clinical note: secret-value' : 'Verified.',
    status }];
  return {
    runId: 'run-1', status, cleanupStatus: 'PASS', evidence,
    plan: { id: 'run-1-plan', objective: 'Test Feature at level 2.', level: 2,
      targetModuleIds: ['module'], targetFeatureIds: ['feature'],
      startingState: { screenId: 'screen', visibleControlIds: [], controlStates: {}, fingerprint: 'state' },
      navigationSteps: ['Open the registered module.', 'Select the registered Save control.'],
      controlsToTest: ['save-control'], requiredSyntheticData: [],
      expectedResults: ['The registered result is visible.'], completionSignals: ['saved'],
      potentialFailures: [], cases: [], authorized: true },
    results: [{ caseId: 'feature-workflow-2', status,
      message: evidence[0].actual, completedStepIds: status === 'PASS' ? ['save-step'] : [], evidence }],
    ownedRecords: [{ recordId: 'record-1', sessionId: 'run-1-plan', testRunId: 'run-1', featureId: 'feature',
      creationTimestamp: '2026-12-10T00:00:00.000Z', verificationStatus: status,
      lifecycleStatus: 'CLEANED', cleanupStatus: 'PASS' }],
    summary: { PASS: status === 'PASS' ? 1 : 0, FAIL: status === 'FAIL' ? 1 : 0,
      SKIPPED: 0, BLOCKED: 0, 'NOT VERIFIED': 0 },
  };
}

it('creates copy-ready full, failed and summary reports without sensitive values', () => {
  const report = createNavigatorQaReport(source(), { hostName: 'EHR', hostVersion: 'host-1',
    libraryVersion: '0.9.0', executionDate: '2026-12-10T01:00:00Z' });
  const full = formatNavigatorQaReport(report, 'markdown', 'full');
  expect(full).toContain('# Test Feature at level 2.');
  expect(full).toContain('Failed: 1');
  expect(full).toContain('Established root cause: The registered completion signal');
  expect(full).toContain('Synthetic Data Lifecycle');
  expect(full).not.toContain('user@example.test');
  expect(full).not.toContain('secret-value');
  expect(formatNavigatorQaReport(report, 'text', 'failed')).toContain('FAILED AND BLOCKED CASES');
  expect(formatNavigatorQaReport(report, 'markdown', 'summary')).not.toContain('Detailed Results');
});

it('calculates verification coverage independently from pass rate', () => {
  const report = createNavigatorQaReport(source('PASS'), { hostName: 'EHR', libraryVersion: '0.9.0' });
  expect(report.coverage).toEqual({ verified: 1, total: 1, percentage: 100 });
  expect(report.failedControlIds).toEqual([]);
});

it('persists sanitized reports and ownership across history instances through the host boundary', async () => {
  let stored: unknown;
  const persistence = { read: vi.fn(async () => stored), write: vi.fn(async (value: unknown) => { stored = value; }) };
  const controller = new AbortController();
  const report = createNavigatorQaReport(source(), { hostName: 'EHR', libraryVersion: '0.9.0' });
  const first = new NavigatorQaHistory(persistence);
  await first.append(report, controller.signal);
  expect(persistence.write).toHaveBeenCalledOnce();
  const restored = await new NavigatorQaHistory(persistence).load(controller.signal);
  expect(restored.reports[0].reportReference).toBe('run-1-report');
  expect(restored.ownedRecords[0]).toMatchObject({ recordId: 'record-1', lifecycleStatus: 'CLEANED' });
});

it('rejects an unversioned or malformed persisted history payload', async () => {
  const history = new NavigatorQaHistory({ read: async () => ({ reports: [{ patientName: 'Private' }] }),
    write: async () => undefined });
  expect(await history.load(new AbortController().signal)).toEqual({ schemaVersion: 1, reports: [], ownedRecords: [] });
});
