import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { test } from 'node:test';
import { createProviderBudget } from './provider-budget.mjs';
import { createNavigatorDeepgram, createNavigatorOpenAI, NavigatorOpenAIError } from './index.mjs';

const input = {
  request: 'Add Lead',
  mode: 'demo',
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

function localEnv(context, keyName = 'AN_GPT_API_KEY', key = 'fake-local-key') {
  const directory = mkdtempSync(join(tmpdir(), 'navigator-local-env-'));
  context.after(() => rmSync(directory, { recursive: true }));
  const envFile = join(directory, 'navigator.env');
  writeFileSync(envFile, `${keyName}=${key}\n`);
  return envFile;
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
  configureEnv(context, 'AN_GPT_API_KEY', undefined);
  assert.throws(createNavigatorOpenAI, { code: 'NAVIGATOR_OPENAI_KEY_MISSING' });
});

test('does not accept the legacy dedicated key fallback', (context) => {
  configureEnv(context, 'AN_GPT_API_KEY', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-legacy-navigator-key');
  assert.throws(createNavigatorOpenAI, { code: 'NAVIGATOR_OPENAI_KEY_MISSING' });
});

test('prefers the canonical GPT key over the legacy fallback', async (context) => {
  const envFile = localEnv(context);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-legacy-key');
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => decisionResponse());
  await createNavigatorOpenAI({ envFile }).explain(input);
  assert.equal(fetchMock.mock.calls[0].arguments[1].headers.Authorization, 'Bearer fake-local-key');
});

test('does not accept an empty dedicated key', (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', undefined);
  configureEnv(context, 'AN_GPT_API_KEY', '');
  assert.throws(createNavigatorOpenAI, { code: 'NAVIGATOR_OPENAI_KEY_MISSING' });
});

test('uses a dedicated backend Deepgram key for speech and transcription', async (context) => {
  configureEnv(context, 'DEEPGRAM_API_KEY', 'fake-shared-key');
  configureEnv(context, 'AN_DEEPGRAM_API_KEY', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_DEEPGRAM_API_KEY', undefined);
  assert.throws(createNavigatorDeepgram, { code: 'NAVIGATOR_VOICE_KEY_MISSING' });
  const directory = mkdtempSync(join(tmpdir(), 'navigator-deepgram-'));
  context.after(() => rmSync(directory, { recursive: true }));
  const envFile = join(directory, '.env');
  writeFileSync(envFile, [
    'DEEPGRAM_API_KEY=fake-shared-key',
    'AN_DEEPGRAM_API_KEY=fake-navigator-key',
    'AN_DEEPGRAM_MODEL=nova-3',
    'AN_DEEPGRAM_TTS_MODEL=aura-2-luna-en',
  ].join('\n'));
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url) =>
    url.pathname === '/v1/speak'
      ? new Response('sample MP3', { headers: { 'Content-Type': 'audio/mpeg' } })
      : Response.json({ results: { channels: [{ alternatives: [{ transcript: 'Open Scheduling.' }] }] } }));
  const client = createNavigatorDeepgram({ envFile });
  const response = await client.speech('Open the form.');
  assert.equal(await response.text(), 'sample MP3');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const [url, request] = fetchMock.mock.calls[0].arguments;
  assert.equal(url.href,
    'https://api.deepgram.com/v1/speak?model=aura-2-luna-en&encoding=mp3');
  assert.equal(request.headers.Authorization, 'Token fake-navigator-key');
  assert.deepEqual(JSON.parse(request.body), { text: 'Open the form.' });
  assert.equal(await client.transcribe(new Blob(['fixture'], { type: 'audio/webm' })), 'Open Scheduling.');
  const [transcriptionUrl, transcriptionRequest] = fetchMock.mock.calls[1].arguments;
  assert.equal(transcriptionUrl.href,
    'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true');
  assert.equal(transcriptionRequest.headers.Authorization, 'Token fake-navigator-key');
  assert.equal(transcriptionRequest.headers['Content-Type'], 'audio/webm');
  assert.ok(transcriptionRequest.body instanceof Blob);
  assert.equal(env.AN_DEEPGRAM_API_KEY, undefined);
});

test('validates Deepgram recording input and response shape', async (context) => {
  const envFile = localEnv(context, 'AN_DEEPGRAM_API_KEY', 'fake-deepgram-key');
  const client = createNavigatorDeepgram({ envFile });
  await assert.rejects(client.transcribe(new Blob(['fixture'], { type: 'text/plain' })),
    /unsupported type or size/);
  context.mock.method(globalThis, 'fetch', async () => Response.json({ results: {} }));
  await assert.rejects(client.transcribe(new Blob(['fixture'], { type: 'audio/wav' })),
    /missing or oversized text/);
});

test('loads dedicated settings from a local file without changing process env', async (context) => {
  configureEnv(context, 'AN_GPT_API_KEY', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_VOICE', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_SPEECH_INSTRUCTIONS', undefined);
  const directory = mkdtempSync(join(tmpdir(), 'navigator-env-'));
  context.after(() => rmSync(directory, { recursive: true }));
  const envFile = join(directory, '.env');
  writeFileSync(envFile, 'OPENAI_API_KEY=fake-shared\n');
  assert.throws(() => createNavigatorOpenAI({ envFile }), { code: 'NAVIGATOR_OPENAI_KEY_MISSING' });
  writeFileSync(envFile, [
    'AN_GPT_API_KEY="fake-local-key"',
    'AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL=local-model',
    'AUTO_NAVIGATOR_OPENAI_VOICE=marin',
    'AUTO_NAVIGATOR_OPENAI_REASONING_EFFORT=medium',
    'AUTO_NAVIGATOR_OPENAI_SPEECH_MODEL=file-tts',
    'AUTO_NAVIGATOR_OPENAI_TRANSCRIPTION_MODEL=file-transcribe',
    'AUTO_NAVIGATOR_OPENAI_SPEECH_INSTRUCTIONS="Speak in a warm, friendly tone."',
  ].join('\n'));
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url) =>
    url.endsWith('/responses') ? decisionResponse() : url.endsWith('/transcriptions')
      ? Response.json({ text: 'Open the form.' }) : new Response('sample MP3'),
  );
  const client = createNavigatorOpenAI({ envFile });
  await client.explain(input);
  const audio = await client.speech('Open the form.');
  await audio.text();
  assert.equal(await client.transcribe(new Blob(['fixture'], { type: 'audio/wav' })), 'Open the form.');
  const [, request] = fetchMock.mock.calls[0].arguments;
  assert.equal(request.headers.Authorization, 'Bearer fake-local-key');
  assert.equal(JSON.parse(request.body).model, 'local-model');
  assert.deepEqual(JSON.parse(request.body).reasoning, { effort: 'medium' });
  const [, speechRequest] = fetchMock.mock.calls[1].arguments;
  assert.deepEqual(JSON.parse(speechRequest.body), {
    model: 'file-tts',
    voice: 'marin',
    input: 'Open the form.',
    instructions: 'Speak in a warm, friendly tone.',
    response_format: 'mp3',
  });
  assert.equal(env.AN_GPT_API_KEY, undefined);
  assert.equal(env.AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL, undefined);
  assert.equal(fetchMock.mock.calls[2].arguments[1].body.get('model'), 'file-transcribe');
});

test('reserves a per-host allowance before calls and resets each time window', () => {
  const settings = {
    AUTO_NAVIGATOR_API_REQUESTS_PER_MINUTE: '2',
    AUTO_NAVIGATOR_SPEND_LIMIT_USD_PER_HOUR: '0.10',
    AUTO_NAVIGATOR_RESERVE_RESPONSES_USD: '0.06',
    AUTO_NAVIGATOR_RESERVE_SPEECH_USD: '0.02',
    AUTO_NAVIGATOR_RESERVE_TRANSCRIPTION_USD: '0.03',
  };
  let time = 0;
  const budget = createProviderBudget((name) => settings[name], () => time);
  const otherHost = createProviderBudget((name) => settings[name], () => time);
  assert.equal(budget('responses'), undefined);
  assert.equal(budget('responses'), 'NAVIGATOR_BUDGET_EXCEEDED');
  assert.equal(budget('audio/speech'), undefined);
  assert.equal(budget('audio/speech'), 'NAVIGATOR_RATE_LIMIT');
  assert.equal(otherHost('responses'), undefined);
  time = 60_000;
  assert.equal(budget('audio/speech'), undefined);
  assert.equal(budget('audio/transcriptions'), 'NAVIGATOR_BUDGET_EXCEEDED');
  time = 3_600_000;
  assert.equal(budget('audio/transcriptions'), undefined);
});

test('two hosts can use different keys and model settings without changing the package', async (context) => {
  configureEnv(context, 'AN_GPT_API_KEY', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL', undefined);
  configureEnv(context, 'AUTO_NAVIGATOR_API_REQUESTS_PER_MINUTE', undefined);
  const directory = mkdtempSync(join(tmpdir(), 'navigator-isolated-hosts-'));
  context.after(() => rmSync(directory, { recursive: true }));
  const clients = ['one', 'two'].map((host) => {
    const envFile = join(directory, host + '.env');
    writeFileSync(envFile, `AN_GPT_API_KEY=test-${host}\nAUTO_NAVIGATOR_OPENAI_BRAIN_MODEL=${host}-model\nAUTO_NAVIGATOR_API_REQUESTS_PER_MINUTE=1\n`);
    return createNavigatorOpenAI({ envFile });
  });
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => decisionResponse());
  await clients[0].explain(input);
  await assert.rejects(clients[0].explain(input), { code: 'NAVIGATOR_RATE_LIMIT' });
  await clients[1].explain(input);
  assert.deepEqual(fetchMock.mock.calls.map(({ arguments: [, request] }) =>
    [request.headers.Authorization, JSON.parse(request.body).model]), [
    ['Bearer test-one', 'one-model'], ['Bearer test-two', 'two-model'],
  ]);
});

test('uses only the dedicated key for the two fixed OpenAI endpoints', async (context) => {
  configureEnv(context, 'OPENAI_API_KEY', 'fake-shared-test-key');
  configureEnv(context, 'AN_GPT_API_KEY', 'fake-navigator-test-key');
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_SPEECH_INSTRUCTIONS', undefined);
  const requests = [];
  context.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, init });
    return url.endsWith('/responses') ? decisionResponse() : new Response('sample MP3');
  });
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile });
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
      ['https://api.openai.com/v1/responses', 'Bearer fake-local-key', 'error'],
      ['https://api.openai.com/v1/audio/speech', 'Bearer fake-local-key', 'error'],
    ],
  );
  assert.equal(JSON.parse(requests[0].init.body).tools, undefined);
  assert.equal(JSON.parse(requests[0].init.body).model, 'gpt-5.4-mini');
  assert.equal(JSON.parse(requests[0].init.body).max_output_tokens, 1_600);
  assert.deepEqual(JSON.parse(requests[0].init.body).reasoning, { effort: 'low' });
  assert.equal(JSON.parse(requests[1].init.body).response_format, 'mp3');
  assert.match(JSON.parse(requests[1].init.body).instructions, /lively conversational pace/);
  assert.match(JSON.parse(requests[1].init.body).instructions, /Urdu and Roman Urdu/);
});

test('returns user-directed tutorial copy for both captions and narration', async (context) => {
  const explanation = "I'll show you how Leads works. I can help you open the form. Next, I'll click Add Lead.";
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url) => url.endsWith('/responses') ? decisionResponse({
    intent: 'explanation',
    explanation,
    closing: 'I recommend that you review the fields first.',
    proposedStepIds: null,
  }) : new Response('sample MP3'));
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile });
  const decision = await client.explain(input);
  assert.equal(decision.explanation, 'You can see how Leads works. You can open the form. Next, you can click Add Lead.');
  assert.equal(decision.closing, 'You should review the fields first.');
  const [, request] = fetchMock.mock.calls[0].arguments;
  assert.match(JSON.parse(request.body).instructions, /Address the user directly/);
  assert.match(JSON.parse(request.body).instructions, /Never mention source code, Angular, metadata, APIs/);

  await client.speech(decision.explanation);
  const [, speech] = fetchMock.mock.calls[1].arguments;
  assert.equal(JSON.parse(speech.body).input, decision.explanation);
});

test('keeps explicit workflows separate and reports rejected keys', async (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-navigator-test-key');
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => decisionResponse());
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile });
  const selection = { featureId: 'leads', workflowId: 'add-lead' };
  const decision = await client.explain({ ...input, selectedWorkflow: selection });
  assert.equal(decision.intent, 'workflow');
  assert.deepEqual(decision.proposedStepIds, ['open', 'save']);
  fetchMock.mock.mockImplementation(
    async () => new Response('private provider details', { status: 401 }),
  );
  await assert.rejects(() => client.explain(input), { code: 'NAVIGATOR_OPENAI_KEY_INVALID' });
});

test('classifies provider quota, network, timeout, and interrupted response failures', async (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-navigator-test-key');
  configureEnv(context, 'AUTO_NAVIGATOR_RESPONSES_TIMEOUT_MS', undefined);
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { code: 'insufficient_quota' },
  }, { status: 429 }));
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile });
  await assert.rejects(() => client.explain(input), { code: 'NAVIGATOR_BUDGET_EXCEEDED' });
  fetchMock.mock.mockImplementation(async () => Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429 }));
  await assert.rejects(() => client.explain(input), { code: 'NAVIGATOR_RATE_LIMIT' });
  fetchMock.mock.mockImplementation(async () => { throw new TypeError('synthetic network failure'); });
  await assert.rejects(() => client.explain(input), { code: 'NAVIGATOR_PROVIDER_NETWORK' });
  fetchMock.mock.mockImplementation(async () => new Response('{', {
    headers: { 'Content-Type': 'application/json' },
  }));
  await assert.rejects(() => client.explain(input), { code: 'NAVIGATOR_PROVIDER_INTERRUPTED' });

  configureEnv(context, 'AUTO_NAVIGATOR_RESPONSES_TIMEOUT_MS', '500');
  const timedEnvFile = localEnv(context, 'AN_GPT_API_KEY', 'fake-timed-key');
  const timedClient = createNavigatorOpenAI({ envFile: timedEnvFile });
  fetchMock.mock.mockImplementation((_url, request) => new Promise((resolve, reject) => {
    const keepAlive = setTimeout(() => reject(new Error('timeout signal did not abort')), 1_000);
    void resolve;
    request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true });
    request.signal.addEventListener('abort', () => clearTimeout(keepAlive), { once: true });
  }));
  await assert.rejects(() => timedClient.explain(input), { code: 'NAVIGATOR_PROVIDER_TIMEOUT' });
});

test('accepts provider configuration from the host backend', async (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-environment-key');
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_SPEECH_INSTRUCTIONS', undefined);
  const requests = [];
  context.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(init);
    return url.endsWith('/responses') ? decisionResponse() : new Response('sample MP3');
  });
  const envFile = localEnv(context, 'AN_GPT_API_KEY', 'fake-host-configured-key');
  const client = createNavigatorOpenAI({
    envFile,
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
  assert.equal(JSON.parse(requests[1].body).instructions, undefined);
});

test('rejects a workflow or step order outside the host-approved input', async (context) => {
  configureEnv(context, 'AUTO_NAVIGATOR_OPENAI_API_KEY', 'fake-navigator-test-key');
  const mock = context.mock.method(globalThis, 'fetch', async () =>
    decisionResponse({
      proposedStepIds: ['save', 'open'],
    }),
  );
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile });
  await assert.rejects(() => client.explain(input), /outside the approved Navigator catalogue/);
  mock.mock.mockImplementation(async () => decisionResponse({ featureId: 'unregistered' }));
  await assert.rejects(() => client.explain(input), /outside the approved Navigator catalogue/);
});

test('returns a recommendation without requiring a workflow and sends configured reasoning effort', async (context) => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () =>
    decisionResponse({
      intent: 'recommendation',
      featureId: 'leads',
      workflowId: null,
      proposedStepIds: null,
      closing: 'Use Leads to organize follow-ups.',
    }),
  );
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile, brainModel: 'host-mini', reasoningEffort: 'low' });
  assert.deepEqual(await client.explain(input), {
    intent: 'recommendation',
    featureId: 'leads',
    closing: 'Use Leads to organize follow-ups.',
  });
  assert.deepEqual(JSON.parse(fetchMock.mock.calls[0].arguments[1].body).reasoning, { effort: 'low' });
});

test('transcribes authorized audio using multipart and applies the host budget before fetching', async (context) => {
  const audio = new Blob(['synthetic audio'], { type: 'audio/webm; codecs=opus' });
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => Response.json({ text: 'Where are settings?' }));
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile, beforeRequest: (operation) => {
    assert.equal(operation, 'audio/transcriptions');
  } });
  assert.equal(await client.transcribe(audio), 'Where are settings?');
  const [url, request] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(request.body.get('model'), 'gpt-transcribe');
  assert.equal(request.body.get('file').name, 'question.webm');
  assert.equal(request.headers['Content-Type'], undefined);
  const blockedEnvFile = localEnv(context);
  const blocked = createNavigatorOpenAI({ envFile: blockedEnvFile, beforeRequest: () => {
    throw new NavigatorOpenAIError('NAVIGATOR_BUDGET_EXCEEDED', 'Blocked by host budget');
  } });
  await assert.rejects(() => blocked.transcribe(audio), { code: 'NAVIGATOR_BUDGET_EXCEEDED' });
  assert.equal(fetchMock.mock.calls.length, 1);
});

test('accepts only the named function proposal and reports counts without question text', async (context) => {
  const usage = [];
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => Response.json({
    status: 'completed',
    usage: { input_tokens: 80, output_tokens: 12 },
    output: [{
      type: 'function_call',
      name: 'propose_navigator_decision',
      arguments: JSON.stringify({ intent: 'explanation', featureId: 'leads' }),
    }],
  }));
  const envFile = localEnv(context);
  const client = createNavigatorOpenAI({ envFile, useFunctionTool: true, onUsage: (event) => usage.push(event) });
  assert.equal((await client.explain(input)).featureId, 'leads');
  const payload = JSON.parse(fetchMock.mock.calls[0].arguments[1].body);
  assert.deepEqual(payload.tool_choice, { type: 'function', name: 'propose_navigator_decision' });
  assert.equal(payload.tools.length, 1);
  assert.equal(payload.tools[0].strict, true);
  assert.equal(payload.parallel_tool_calls, false);
  assert.equal(usage[0].inputTokens, 80);
  assert.equal(usage[0].outputTokens, 12);
  assert.equal(JSON.stringify(usage[0]).includes(input.request), false);
  fetchMock.mock.mockImplementation(async () => Response.json({
    status: 'completed',
    output: [{ type: 'function_call', name: 'unexpected', arguments: '{}' }],
  }));
  await assert.rejects(() => client.explain(input), /approved Navigator proposal/);
});
