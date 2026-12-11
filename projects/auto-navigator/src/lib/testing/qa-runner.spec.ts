import type { NavigatorPlannedAction } from '../navigation/navigation-engine';
import {
  NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION,
  NavigatorQaRunnerDriver,
  type NavigatorQaRunnerActionRequest,
  type NavigatorQaRunnerTransport,
} from './qa-runner';

function action(): NavigatorPlannedAction {
  return {
    featureId: 'patient-search', workflowId: 'open-search', stepIndex: 0,
    controlId: 'search-patient', screenId: 'home', completionSignal: 'search-opened',
    step: { id: 'open', screenId: 'home', controlId: 'search-patient',
      instruction: 'Open the registered patient search.', completionSignal: 'search-opened', risk: 'read' },
  };
}

it('sends registered IDs without selectors or values to the host QA transport', async () => {
  let received: NavigatorQaRunnerActionRequest | undefined;
  const transport: NavigatorQaRunnerTransport = {
    executeAction: vi.fn(async (request) => {
      received = request;
      return { protocolVersion: NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION, runId: request.runId,
        controlId: request.controlId, status: 'PASS' as const, message: 'Authorized action completed.' };
    }),
    cleanupSession: vi.fn(async () => undefined),
  };
  const driver = new NavigatorQaRunnerDriver({ runId: 'qa-run-1', origin: 'https://demo.example.test', transport });
  await driver.actionReady(action(), 1, 1, new AbortController().signal);
  expect(received).toEqual({ protocolVersion: 1, runId: 'qa-run-1', origin: 'https://demo.example.test',
    featureId: 'patient-search', workflowId: 'open-search', stepId: 'open', controlId: 'search-patient',
    completionSignal: 'search-opened', risk: 'read' });
  expect(received).not.toHaveProperty('selector');
  expect(received).not.toHaveProperty('value');
});

it('rejects blocked and malformed runner receipts', async () => {
  const blocked = new NavigatorQaRunnerDriver({ runId: 'qa-run-1', origin: 'https://demo.example.test',
    transport: { executeAction: async (request) => ({ protocolVersion: 1, runId: request.runId,
      controlId: request.controlId, status: 'BLOCKED', message: 'Synthetic account required.' }),
    cleanupSession: async () => undefined } });
  await expect(blocked.actionReady(action(), 1, 1, new AbortController().signal))
    .rejects.toThrow('Synthetic account required.');

  const malformed = new NavigatorQaRunnerDriver({ runId: 'qa-run-1', origin: 'https://demo.example.test',
    transport: { executeAction: async () => ({ protocolVersion: 1, runId: 'other-run',
      controlId: 'search-patient', status: 'PASS', message: 'Invalid run.' }),
    cleanupSession: async () => undefined } });
  await expect(malformed.actionReady(action(), 1, 1, new AbortController().signal))
    .rejects.toThrow('invalid action receipt');
});

it('delegates isolated session cleanup to the host runner', async () => {
  const cleanupSession = vi.fn(async () => undefined);
  const driver = new NavigatorQaRunnerDriver({ runId: 'qa-run-1', origin: 'https://demo.example.test',
    transport: { executeAction: async (request) => ({ protocolVersion: 1, runId: request.runId,
      controlId: request.controlId, status: 'PASS', message: 'Completed.' }), cleanupSession } });
  const signal = new AbortController().signal;
  await driver.cleanup(signal);
  expect(cleanupSession).toHaveBeenCalledWith('qa-run-1', signal);
});
