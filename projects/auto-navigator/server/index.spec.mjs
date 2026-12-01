import assert from 'node:assert/strict';
import { env } from 'node:process';
import { test } from 'node:test';
import { createNavigatorOpenAI } from './index.mjs';

const input = {
  request: 'Add Lead',
  mode: 'guide',
  applicationName: 'Test App',
  context: {},
  features: [
    {
      id: 'leads',
      name: 'Leads',
      description: 'Leads',
      moduleNames: [],
      hasLocation: false,
      workflows: [{ id: 'add-lead', description: 'Add a lead', stepIds: ['open', 'save'] }],
    },
  ],
};

function configureEnv(context, name, value) {
  const previous = env[name];
  if (value === undefined) delete env[name];
  else env[name] = value;
  context.after(() => {
    if (previous === undefined) delete env[name];
    else env[name] = previous;
  });
}

function decisionResponse(overrides = {}) {
  const text = JSON.stringify({
    intent: 'workflow',
    explanation: null,
    featureId: 'leads',
    workflowId: 'add-lead',
    proposedStepIds: ['open', 'save'],
    ...overrides,
  });
  return Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
  });
}

test('does not fall back to the host shared key', (context) => {
  configureEnv(context, 'OPENAI_API_KEY', 'fake-shared-test-key');
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', undefined);
  assert.throws(createNavigatorOpenAI, { code: 'NAVIGATOR_OPENAI_KEY_MISSING' });
});

test('uses only the dedicated key for the two fixed OpenAI endpoints', async (context) => {
  configureEnv(context, 'OPENAI_API_KEY', 'fake-shared-test-key');
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-navigator-test-key');
  const requests = [];
  context.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, init });
    return url.endsWith('/responses') ? decisionResponse() : new Response('sample MP3');
  });
  const client = createNavigatorOpenAI();
  assert.deepEqual(await client.explain(input), {
    intent: 'explanation',
    featureId: 'leads',
    workflowId: 'add-lead',
  });
  const audio = await client.speech('Next, open the form.');
  assert.equal(audio.headers.get('content-type'), 'audio/mpeg');
  assert.equal(audio.headers.get('cache-control'), 'no-store');
  assert.equal(await audio.text(), 'sample MP3');
  assert.deepEqual(
    requests.map(({ url, init }) => [url, init.headers.Authorization, init.redirect]),
    [
      ['https://api.openai.com/v1/responses', 'Bearer fake-navigator-test-key', 'error'],
      ['https://api.openai.com/v1/audio/speech', 'Bearer fake-navigator-test-key', 'error'],
    ],
  );
  assert.equal(JSON.parse(requests[0].init.body).tools, undefined);
  assert.equal(JSON.parse(requests[1].init.body).response_format, 'mp3');
});

test('keeps explicit workflows separate and reports rejected keys', async (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-navigator-test-key');
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => decisionResponse());
  const client = createNavigatorOpenAI();
  const selection = { featureId: 'leads', workflowId: 'add-lead' };
  const decision = await client.explain({ ...input, selectedWorkflow: selection });
  assert.equal(decision.intent, 'workflow');
  assert.deepEqual(decision.proposedStepIds, ['open', 'save']);
  fetchMock.mock.mockImplementation(
    async () => new Response('private provider details', { status: 401 }),
  );
  await assert.rejects(() => client.explain(input), { code: 'NAVIGATOR_OPENAI_KEY_INVALID' });
});

test('accepts provider configuration from the host backend', async (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-environment-key');
  const requests = [];
  context.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(init);
    return url.endsWith('/responses') ? decisionResponse() : new Response('sample MP3');
  });
  const client = createNavigatorOpenAI({
    apiKey: 'fake-host-configured-key',
    brainModel: 'host-brain',
    speechModel: 'host-speech',
    voice: 'host-voice',
  });
  await client.explain(input);
  await client.speech('Open the form.');
  assert.equal(requests[0].headers.Authorization, 'Bearer fake-host-configured-key');
  assert.equal(JSON.parse(requests[0].body).model, 'host-brain');
  assert.equal(JSON.parse(requests[1].body).model, 'host-speech');
  assert.equal(JSON.parse(requests[1].body).voice, 'host-voice');
});

test('rejects a workflow or step order outside the host-approved input', async (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-navigator-test-key');
  const mock = context.mock.method(globalThis, 'fetch', async () =>
    decisionResponse({
      proposedStepIds: ['save', 'open'],
    }),
  );
  const client = createNavigatorOpenAI();
  await assert.rejects(() => client.explain(input), /outside the approved Navigator catalogue/);
  mock.mock.mockImplementation(async () => decisionResponse({ featureId: 'unregistered' }));
  await assert.rejects(() => client.explain(input), /outside the approved Navigator catalogue/);
});
