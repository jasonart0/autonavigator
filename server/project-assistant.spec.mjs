import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createNavigatorProjectAssistant } from './index.mjs';
import { createManualKnowledge } from './manual-knowledge.mjs';

async function project(context) {
  const root = await mkdtemp(join(tmpdir(), 'navigator-assistant-test-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const app = join(root, 'src', 'app');
  await mkdir(app, { recursive: true });
  await writeFile(join(app, 'scheduling.component.ts'), `
    import { Component } from '@angular/core';
      @Component({ selector: 'app-scheduling', templateUrl: './scheduling.component.html' })
    export class SchedulingComponent {}
    const privateExample = 'PRIVATE_SOURCE_SENTINEL';
  `);
  await writeFile(join(app, 'scheduling.component.html'), '<button><span>New Appointment</span></button>');
  await writeFile(join(app, 'billing.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-billing', template: '' })
    export class BillingComponent {}
  `);
  return root;
}

async function localEnv(root, gptKey = 'fake-openai-test-key', deepgramKey) {
  const envFile = join(root, 'navigator.env');
  const lines = [`AN_GPT_API_KEY=${gptKey}`];
  if (deepgramKey) lines.push(`AN_DEEPGRAM_API_KEY=${deepgramKey}`);
  await writeFile(envFile, lines.join('\n'));
  return envFile;
}

function makeRequest(route, body, role = 'employee') {
  const headers = role ? { Authorization: 'Bearer fake-' + role } : {};
  if (body) headers['Content-Type'] = 'application/json';
  return new Request('https://app.test/api/navigator/' + route, {
    headers,
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  });
}

test('ranks approved manual headings, refreshes after edits, and excludes fenced code', async (context) => {
  const root = await project(context);
  const source = join(root, 'manual.md');
  await writeFile(source, '# Manual\n## Scheduling\nChoose the calendar.\n```\nSENSITIVE_FIXTURE\n```\n## Billing\nReview invoices.');
  const search = createManualKnowledge({ source });
  const signal = new AbortController().signal;
  const initial = await search.prepare(signal);
  assert.equal(initial.sections, 2);
  assert.equal((await search.prepare(signal)).revision, initial.revision);
  assert.deepEqual(await search('Explain scheduling', signal), [
    { heading: 'Scheduling', text: 'Choose the calendar.' },
  ]);
  await writeFile(source, '## Scheduling\nOpen the appointment calendar.');
  assert.notEqual((await search.prepare(signal)).revision, initial.revision);
  assert.deepEqual(await search('Explain scheduling', signal), [
    { heading: 'Scheduling', text: 'Open the appointment calendar.' },
  ]);
});

test('finds the documented path to an inner feature and retrieves a complete module group for an overview', async (context) => {
  const source = join(await project(context), 'manual.md');
  await writeFile(source, `## Encounter
Encounter overview.
### Examination
**Navigation:** Left Menu > Encounters > Open the encounter
1. Vitals - the visit measurements.
2. Physical Exam - the visit findings.
### History
The history screen.
### Notes
Visit notes.
### Orders
Available orders.
## Billing
Billing can reference an encounter.
## Creating a New Patient Record
**Navigation:** Patients > Create Patient
Open the new record form.
## Patient Referral
Complete the referral form.`);
  const search = createManualKnowledge({ source });
  const signal = new AbortController().signal;
  assert.deepEqual((await search('Show me Vitals', signal))[0].path,
    ['Left Menu', 'Encounters', 'Open the encounter', 'Vitals']);
  assert.deepEqual((await search('Show me Vitlas', signal))[0].path,
    ['Left Menu', 'Encounters', 'Open the encounter', 'Vitals']);
  assert.deepEqual((await search('Explain all inner Encounter tabs', signal)).map(({ heading }) => heading).sort(),
    ['Encounter', 'Examination', 'History', 'Notes', 'Orders']);
  assert.deepEqual(await search('Show me all S.O.A.P. sections', signal), []);
  assert.deepEqual(await search('Explain Patient Forms', signal), []);
  assert.deepEqual((await search('add patien', signal))[0].path, ['Patients', 'Create Patient']);
});

test('returns a manual-specific error when the configured source is missing', async (context) => {
  const root = await project(context);
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root,
    knowledge: { source: join(root, 'missing.md') },
    authenticate: () => 'employee', allowFeature: () => true,
    sanitizeQuestion: (question) => question,
  });
  const response = await assistant.handle(makeRequest('explain', { request: 'Explain scheduling' }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { code: 'NAVIGATOR_MANUAL_UNAVAILABLE' });
});

test('builds fresh authorized knowledge and sends only scoped product evidence to OpenAI', async (context) => {
  const root = await project(context);
  const source = join(root, 'nav.md');
  await writeFile(source, '## Scheduling\nChoose the date in the calendar.\n## Internal billing\nDo not include this section.');
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: root,
    knowledge: { source },
    authenticate: (request) => request.headers.get('authorization'),
    allowFeature: (feature, role) => feature.name === 'Scheduling' || role === 'Bearer fake-admin',
    sanitizeQuestion: (question) => question.trim(),
    openAI: { envFile: await localEnv(root) },
  });
  const discovered = await assistant.discovery.loadKnowledge('Bearer fake-employee');
  assert.deepEqual(discovered.features.map(({ name }) => name), ['Scheduling']);
  assert.equal((await assistant.handle(makeRequest('knowledge', null, null))).status, 401);
  const response = await assistant.handle(makeRequest('knowledge'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const knowledge = await response.json();
  assert.deepEqual(knowledge.features.map(({ name }) => name), ['Scheduling', 'User Manual']);
  assert.equal(knowledge.manualKnowledge, true);
  assert.match(knowledge.version, /-manual-/);
  assert.deepEqual(knowledge.features[0].documentation.map(({ title }) => title), ['Scheduling']);
  assert.doesNotMatch(JSON.stringify(knowledge), /Internal billing/);
  assert.equal((await (await assistant.handle(makeRequest('knowledge', null, 'admin'))).json())
    .features.some(({ name }) => name === 'Billing'), true);

  const fetchMock = context.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(request.headers.Authorization, 'Bearer fake-openai-test-key');
    const body = JSON.parse(request.body);
    const evidence = JSON.parse(body.input);
    assert.equal(body.store, false);
    assert.equal(evidence.request, 'What is scheduling?');
    assert.deepEqual(evidence.features.map(({ name }) => name), ['Scheduling', 'User Manual']);
    assert.equal(evidence.features[0].hasLocation, false);
    assert.deepEqual(evidence.features[0].workflows, []);
    assert.deepEqual(evidence.manualSections, [{ heading: 'Scheduling', text: 'Choose the date in the calendar.' }]);
    assert.doesNotMatch(body.input, /PRIVATE_SOURCE_SENTINEL|client-supplied|billing/i);
    return Response.json({
      status: 'completed',
      output: [{
        type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify({
          intent: 'explanation', featureId: evidence.features[0].id,
          explanation: 'The project has a Scheduling component.',
        }) }],
      }],
    });
  });
  const explain = await assistant.handle(makeRequest('explain', {
    request: 'What is scheduling?',
    context: { moduleName: 'client-supplied' },
    features: [{ id: 'client-supplied', name: 'client-supplied', description: 'client-supplied' }],
  }));
  assert.equal(explain.status, 200);
  const decision = await explain.json();
  assert.equal(decision.featureId, knowledge.features[0].id);
  assert.deepEqual(decision.manualSources, ['Scheduling']);
  assert.equal(fetchMock.mock.calls.length, 1);
});

test('answers from reviewed manual evidence when the AI provider fails', async (context) => {
  const root = await project(context);
  const source = join(root, 'nav.md');
  await writeFile(source, '## Scheduling\n**Navigation:** Home > Scheduling\nUse the calendar to review the selected day.');
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root, knowledge: { source },
    authenticate: () => 'employee', allowFeature: () => true, sanitizeQuestion: (question) => question,
    openAI: { envFile: await localEnv(root) },
  });
  context.mock.method(globalThis, 'fetch', async () => { throw new Error('synthetic provider failure'); });
  const response = await assistant.handle(makeRequest('explain', { request: 'Explain Scheduling' }));
  assert.equal(response.status, 200);
  const decision = await response.json();
  assert.deepEqual(decision.manualPath, ['Home', 'Scheduling']);
  assert.deepEqual(decision.manualSources, ['Scheduling']);
  assert.match(decision.explanation, /review the selected day/);
  assert.doesNotMatch(decision.explanation, /synthetic provider failure/);
});

test('does not mask exhausted provider credits with a manual fallback', async (context) => {
  const root = await project(context);
  const source = join(root, 'nav.md');
  await writeFile(source, '## Scheduling\nUse the calendar to review the selected day.');
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root, knowledge: { source },
    authenticate: () => 'employee', allowFeature: () => true, sanitizeQuestion: (question) => question,
    openAI: { envFile: await localEnv(root) },
  });
  context.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { code: 'insufficient_quota' },
  }, { status: 429 }));
  const response = await assistant.handle(makeRequest('explain', { request: 'Explain Scheduling' }));
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { code: 'NAVIGATOR_BUDGET_EXCEEDED' });
});

test('keeps a misspelled authorized feature inside the scoped GPT evidence', async (context) => {
  const root = await project(context);
  const app = join(root, 'src', 'app');
  for (let index = 0; index < 45; index++) {
    await writeFile(join(app, `other-${index}.component.ts`), `
      import { Component } from '@angular/core';
      @Component({ selector: 'app-other-${index}', template: '' })
      export class OtherFeature${index}Component {}
    `);
  }
  await writeFile(join(app, 'ai-scribe.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-ai-scribe', template: '' })
    export class AiScribeComponent {}
  `);
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root,
    authenticate: () => 'employee', allowFeature: () => true, sanitizeQuestion: (question) => question,
    openAI: { envFile: await localEnv(root) },
  });
  context.mock.method(globalThis, 'fetch', async (_url, request) => {
    const evidence = JSON.parse(JSON.parse(request.body).input);
    const feature = evidence.features.find(({ name }) => name.toLowerCase() === 'ai scribe');
    assert.ok(feature, 'the typo-tolerant candidate set should include AI Scribe');
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text', text: JSON.stringify({
        intent: 'explanation', featureId: feature.id, explanation: 'AI Scribe is available.',
      }),
    }] }] });
  });
  const response = await assistant.handle(makeRequest('explain', { request: 'scrib' }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).explanation, 'AI Scribe is available.');
});

test('sends approved multilingual retrieval and follow-up context to GPT', async (context) => {
  const root = await project(context);
  const app = join(root, 'src', 'app');
  await writeFile(join(app, 'ai-scribe.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-ai-scribe', template: '' })
    export class AiScribeComponent {}
  `);
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root,
    authenticate: () => 'employee', allowFeature: () => true, sanitizeQuestion: (question) => question,
    openAI: { envFile: await localEnv(root) },
  });
  const knowledge = await (await assistant.handle(makeRequest('knowledge'))).json();
  const scribe = knowledge.features.find(({ name }) => name.toLowerCase() === 'ai scribe');
  assert.ok(scribe);
  const fetchMock = context.mock.method(globalThis, 'fetch', async (_url, request) => {
    const evidence = JSON.parse(JSON.parse(request.body).input);
    assert.equal(evidence.previousFeatureId, scribe.id);
    assert.equal(evidence.previousIntent, 'explanation');
    assert.equal(evidence.promptUnderstanding.featureId, scribe.id);
    assert.equal(evidence.promptUnderstanding.intent, 'explanation');
    assert.ok(evidence.features.some(({ id }) => id === scribe.id));
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text', text: JSON.stringify({ intent: 'explanation', featureId: scribe.id,
        explanation: 'AI Scribe creates an approved documentation draft.', closing: null,
        exploreAll: null, workflowId: null, proposedStepIds: null }),
    }] }] });
  });
  const response = await assistant.handle(makeRequest('explain', {
    request: 'how does it work?', previousFeatureId: scribe.id, previousIntent: 'explanation',
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).featureId, scribe.id);
  assert.equal(fetchMock.mock.calls.length, 1);
});

test('clarifies materially different authorized features before GPT', async (context) => {
  const root = await project(context);
  const app = join(root, 'src', 'app');
  await writeFile(join(app, 'patient-list.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-patient-list', template: '' })
    export class PatientListComponent {}
  `);
  await writeFile(join(app, 'patient-chart.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-patient-chart', template: '' })
    export class PatientChartComponent {}
  `);
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root,
    authenticate: () => 'employee', allowFeature: () => true, sanitizeQuestion: (question) => question,
    openAI: { envFile: await localEnv(root) },
  });
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('GPT should not be called for a deterministic ambiguity.');
  });
  const response = await assistant.handle(makeRequest('explain', { request: 'patient' }));
  const decision = await response.json();
  assert.equal(decision.intent, 'clarification');
  assert.match(decision.explanation, /Patient Chart|Patient List/);
  assert.equal(fetchMock.mock.calls.length, 0);
});

test('continues a clear misspelled feature request instead of returning a spelling question', async (context) => {
  const root = await project(context);
  const app = join(root, 'src', 'app');
  await writeFile(join(app, 'consent.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-consent', template: '' })
    export class ConsentComponent {}
  `);
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root,
    authenticate: () => 'employee', allowFeature: () => true, sanitizeQuestion: (question) => question,
    openAI: { envFile: await localEnv(root) },
  });
  const knowledge = await (await assistant.handle(makeRequest('knowledge'))).json();
  const consent = knowledge.features.find(({ name }) => name === 'Consent');
  assert.ok(consent);
  const fetchMock = context.mock.method(globalThis, 'fetch', async (_url, request) => {
    const evidence = JSON.parse(JSON.parse(request.body).input);
    assert.equal(evidence.mode, 'demo');
    assert.equal(evidence.promptUnderstanding.featureId, consent.id);
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text', text: JSON.stringify({ intent: 'clarification', featureId: null,
        explanation: 'Did you mean Consent?', closing: null, exploreAll: null,
        workflowId: null, proposedStepIds: null }),
    }] }] });
  });
  const response = await assistant.handle(makeRequest('explain', { request: 'show me consnt', mode: 'demo' }));
  const decision = await response.json();
  assert.equal(decision.intent, 'explanation');
  assert.equal(decision.featureId, consent.id);
  assert.equal(fetchMock.mock.calls.length, 1);
});

test('blocks private questions, workflow selection and unapproved speech before contacting OpenAI', async (context) => {
  const root = await project(context);
  const envFile = await localEnv(root);
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: root,
    authenticate: () => 'employee',
    allowFeature: () => true,
    sanitizeQuestion: (question) => question === 'Show me the internal queue' ? undefined : question,
    approveNarration: () => false,
    openAI: { envFile },
  });
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected network call');
  });
  const privateQuestion = await assistant.handle(makeRequest('explain', {
    request: 'Patient name: Synthetic Example',
  }));
  assert.equal((await privateQuestion.json()).code, 'NAVIGATOR_PRIVATE_QUESTION');
  const unknown = await assistant.handle(makeRequest('explain', { request: 'Show me the internal queue' }));
  assert.equal(unknown.status, 200);
  assert.equal((await unknown.json()).intent, 'unsupported');
  const workflow = await assistant.handle(makeRequest('explain', {
    request: 'Start workflow',
    selectedWorkflow: { featureId: 'billing', workflowId: 'save' },
  }));
  assert.equal(workflow.status, 400);
  assert.equal((await assistant.handle(makeRequest('speech', { text: 'Synthetic product help' }))).status, 403);
  assert.equal(fetchMock.mock.calls.length, 0);
});

test('plans sandbox demos using only authorized static labels and opaque controls', async (context) => {
  const root = await project(context);
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project', projectRoot: root,
    authenticate: (request) => request.headers.get('authorization'),
    allowFeature: ({ name }) => name !== 'Billing', sanitizeQuestion: (request) => request,
    allowDemo: (role) => role === 'Bearer fake-sandbox',
    openAI: { envFile: await localEnv(root, 'fake-demo-test-key') },
  });
  const allowed = await (await assistant.handle(makeRequest('knowledge', null, 'sandbox'))).json();
  assert.equal(allowed.automaticDemo, true);
  const featureId = allowed.features.find(({ name }) => name === 'Scheduling').id;
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/audio/speech')) {
      assert.equal(JSON.parse(options.body).input, 'Click New Appointment.');
      return new Response('sample voice');
    }
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    const { controls, completed } = JSON.parse(body.input);
    assert.deepEqual(controls, [{ id: 'control-0', label: 'New Appointment', action: 'click' }]);
    assert.deepEqual(completed, []);
    return Response.json({ status: 'completed', output: [{ type: 'message',
      content: [{ type: 'output_text', text: '{"controlId":"control-0"}' }],
    }] });
  });
  const body = { featureId, request: 'Demo Scheduling', completed: ['PRIVATE_VALUE'], controls: [
    { id: 'control-0', label: 'New Appointment', action: 'click', selector: 'PRIVATE_SELECTOR' },
    { id: 'control-1', label: 'Billing', action: 'click' },
  ] };
  assert.equal((await assistant.handle(makeRequest('demo', body))).status, 403);
  assert.equal(fetchMock.mock.calls.length, 0);
  const response = await assistant.handle(makeRequest('demo', body, 'sandbox'));
  assert.deepEqual(await response.json(), { controlId: 'control-0', instruction: 'Click New Appointment.' });
  const speech = await assistant.handle(makeRequest('speech', { text: 'Click New Appointment.' }, 'sandbox'));
  assert.equal(await speech.text(), 'sample voice');
});

test('uses the same OpenAI credential for approved narration and transcription', async (context) => {
  const root = await project(context);
  const envFile = join(root, 'navigator.env');
  await writeFile(envFile, 'AN_GPT_API_KEY=fake-shared-navigator-key\nAUTO_NAVIGATOR_VOICE_PROVIDER=retired-voice\nAUTO_NAVIGATOR_TRANSCRIPTION_PROVIDER=retired-transcription\n');
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: root,
    authenticate: () => 'employee',
    allowFeature: () => true,
    sanitizeQuestion: (question) => question.trim(),
    approveNarration: (text) => text === 'Scheduling is available.',
    allowTranscription: () => true,
    openAI: { envFile },
  });
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(request.headers.Authorization, 'Bearer fake-shared-navigator-key');
    if (url === 'https://api.openai.com/v1/audio/speech')
      return new Response('fake mp3');
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(request.body.get('file').name, 'question.webm');
    return Response.json({ text: 'Where is Scheduling?' });
  });
  const voice = await assistant.handle(makeRequest('speech', { text: 'Scheduling is available.' }));
  assert.equal(voice.headers.get('content-type'), 'audio/mpeg');
  assert.equal(await voice.text(), 'fake mp3');
  const form = new FormData();
  form.append('audio', new Blob(['synthetic'], { type: 'audio/webm' }), 'question.webm');
  const recording = new Request('https://app.test/api/navigator/transcribe', {
    method: 'POST',
    body: form,
  });
  const transcript = await assistant.handle(recording);
  assert.deepEqual(await transcript.json(), { text: 'Where is Scheduling?' });
  assert.equal(fetchMock.mock.calls.length, 2);
});

test('routes approved narration to Deepgram while retaining OpenAI transcription', async (context) => {
  const root = await project(context);
  const envFile = await localEnv(root, 'fake-openai-key', 'fake-deepgram-key');
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: root,
    authenticate: () => 'employee',
    allowFeature: () => true,
    sanitizeQuestion: (question) => question.trim(),
    approveNarration: () => true,
    allowTranscription: () => true,
    openAI: { envFile },
    deepgram: { envFile, model: 'aura-2-thalia-en', transcription: false },
  });
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url, request) => {
    if (url instanceof URL && url.hostname === 'api.deepgram.com') {
      assert.equal(request.headers.Authorization, 'Token fake-deepgram-key');
      return new Response('deepgram mp3', { headers: { 'Content-Type': 'audio/mpeg' } });
    }
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(request.headers.Authorization, 'Bearer fake-openai-key');
    return Response.json({ text: 'Where is Scheduling?' });
  });
  const voice = await assistant.handle(makeRequest('speech', { text: 'Scheduling is available.' }));
  assert.equal(await voice.text(), 'deepgram mp3');
  const form = new FormData();
  form.append('audio', new Blob(['synthetic'], { type: 'audio/webm' }), 'question.webm');
  const transcript = await assistant.handle(new Request('https://app.test/api/navigator/transcribe', {
    method: 'POST', body: form,
  }));
  assert.deepEqual(await transcript.json(), { text: 'Where is Scheduling?' });
  assert.equal(fetchMock.mock.calls.length, 2);
});

test('routes speech and transcription to Deepgram without requiring an OpenAI key', async (context) => {
  const root = await project(context);
  const envFile = await localEnv(root, 'unused-openai-key', 'fake-deepgram-key');
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: root,
    authenticate: () => 'employee',
    allowFeature: () => true,
    sanitizeQuestion: (question) => question.trim(),
    approveNarration: () => true,
    allowTranscription: () => true,
    deepgram: { envFile },
  });
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.ok(url instanceof URL);
    assert.equal(url.hostname, 'api.deepgram.com');
    assert.equal(request.headers.Authorization, 'Token fake-deepgram-key');
    return url.pathname === '/v1/speak'
      ? new Response('deepgram mp3', { headers: { 'Content-Type': 'audio/mpeg' } })
      : Response.json({ results: { channels: [{ alternatives: [{ transcript: 'Where is Scheduling?' }] }] } });
  });
  const voice = await assistant.handle(makeRequest('speech', { text: 'Scheduling is available.' }));
  assert.equal(await voice.text(), 'deepgram mp3');
  const form = new FormData();
  form.append('audio', new Blob(['synthetic'], { type: 'audio/webm' }), 'question.webm');
  const transcript = await assistant.handle(new Request('https://app.test/api/navigator/transcribe', {
    method: 'POST', body: form,
  }));
  assert.deepEqual(await transcript.json(), { text: 'Where is Scheduling?' });
  assert.equal(fetchMock.mock.calls.length, 2);
});

test('distinguishes silent and unmatched microphone turns without returning captured text', async (context) => {
  const root = await project(context);
  const envFile = await localEnv(root, 'fake-navigator-key');
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: root,
    authenticate: () => 'employee',
    allowFeature: () => true,
    sanitizeQuestion: () => null,
    allowTranscription: () => true,
    openAI: { envFile },
  });
  let text = '';
  context.mock.method(globalThis, 'fetch', async () => Response.json({ text }));
  async function record() {
    const form = new FormData();
    form.append('audio', new Blob(['synthetic'], { type: 'audio/webm' }), 'question.webm');
    return assistant.handle(new Request('https://app.test/api/navigator/transcribe', {
      method: 'POST', body: form,
    }));
  }
  const silent = await record();
  assert.equal(silent.status, 422);
  assert.deepEqual(await silent.json(), { code: 'NAVIGATOR_NO_SPEECH' });
  text = 'Something without a feature name';
  const unmatched = await record();
  assert.equal(unmatched.status, 422);
  assert.deepEqual(await unmatched.json(), { code: 'NAVIGATOR_UNMATCHED_TRANSCRIPT' });
});
