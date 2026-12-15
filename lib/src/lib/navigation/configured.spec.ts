import { createConfiguredNavigator } from './configured';
import type { NavigatorActionContext } from '../core/contracts';

function configured() {
  document.body.innerHTML = '<button id="open" type="button">Open</button><div id="destination" hidden>Done</div>';
  const open = document.querySelector<HTMLElement>('#open')!;
  const destination = document.querySelector<HTMLElement>('#destination')!;
  for (const element of [open, destination]) {
    Object.defineProperty(element, 'getClientRects', {
      configurable: true,
      value: () => element.hidden ? [] : { length: 1 },
    });
  }
  open.addEventListener('click', () => { destination.hidden = false; });
  const config = createConfiguredNavigator({
    applicationName: 'Test host',
    document,
    isAuthenticated: () => true,
    discover: false,
    voice: false,
    demos: [{
      id: 'sample',
      name: 'Sample',
      description: 'Open the sample view.',
      result: 'The sample view is open.',
      steps: [{
        id: 'open-step',
        label: 'Open sample',
        instruction: 'Open the sample view.',
        target: { selector: '#open' },
        opens: { selector: '#destination' },
      }],
    }],
  });
  const action: NavigatorActionContext = {
    sessionId: 'session-a',
    featureId: 'sample',
    workflowId: 'demo-sample',
    stepId: 'open-step',
    controlId: 'sample-control-0',
    completionSignal: 'sample-complete-0',
    previousRevision: 0,
    confirmed: false,
    executionMode: 'demo',
    syntheticTest: false,
  };
  return { host: config.hostBridge, action, destination };
}

it('binds completion evidence to the session and the executed action', async () => {
  const { host, action } = configured();
  const signal = new AbortController().signal;
  expect(host.readCompletionRevision?.(action.completionSignal, 'session-a')).toBe(0);
  expect(host.readCompletionRevision?.(action.completionSignal, 'session-b')).toBe(0);

  await host.execute?.(action, signal);
  await expect(host.waitForCompletion?.({ ...action, sessionId: 'session-b' }, signal))
    .rejects.toThrow('No matching executed action');

  await expect(host.waitForCompletion?.(action, signal)).resolves.toEqual({
    signal: action.completionSignal,
    revision: 1,
  });
  expect(host.readCompletionRevision?.(action.completionSignal, 'session-a')).toBe(1);
  expect(host.readCompletionRevision?.(action.completionSignal, 'session-b')).toBe(0);
});

it('does not create completion evidence when the expected destination was already visible', async () => {
  const { host, action, destination } = configured();
  destination.hidden = false;
  await expect(host.execute?.(action, new AbortController().signal))
    .rejects.toThrow('already visible before this action');
  expect(host.readCompletionRevision?.(action.completionSignal, action.sessionId)).toBe(0);
});

it('routes an explicit natural-language request to the longest matching registered demo', async () => {
  document.body.innerHTML = '<button id="scribe" type="button">AI Scribe</button>';
  const button = document.querySelector<HTMLElement>('#scribe')!;
  Object.defineProperty(button, 'getClientRects', { configurable: true, value: () => ({ length: 1 }) });
  const config = createConfiguredNavigator({
    applicationName: 'Test host',
    document,
    isAuthenticated: () => true,
    discover: true,
    providerFirst: true,
    voice: false,
    demos: [{
      id: 'ai-scribe',
      workflowId: 'ai-scribe-workflow',
      name: 'AI Scribe',
      aliases: ['ai scribe'],
      description: 'Prepare an AI Scribe draft.',
      result: 'The AI Scribe draft is ready for review.',
      steps: [{
        id: 'open-scribe',
        label: 'AI Scribe',
        instruction: 'Open AI Scribe.',
        target: { selector: '#scribe' },
      }],
    }, {
      id: 'ai',
      workflowId: 'ai-workflow',
      name: 'AI',
      description: 'Open the AI area.',
      result: 'The AI area is open.',
      steps: [{ id: 'open-ai', label: 'AI', instruction: 'Open AI.', target: { selector: '#scribe' } }],
    }],
  });

  const decision = await config.providers!.brain!.explain({
    request: 'Show me how to use AI Scribe.',
    mode: 'demo',
    applicationName: 'Test host',
    catalogueVersion: 'test',
    context: {},
    features: [{ id: 'ai-scribe', name: 'AI Scribe', description: 'Prepare an AI Scribe draft.',
      moduleNames: [], workflows: [], hasLocation: false },
      { id: 'ai', name: 'AI', description: 'Open the AI area.',
        moduleNames: [], workflows: [], hasLocation: false }],
  }, new AbortController().signal);

  expect(decision).toMatchObject({
    intent: 'workflow',
    featureId: 'ai-scribe',
    workflowId: 'ai-scribe-workflow',
  });
});
