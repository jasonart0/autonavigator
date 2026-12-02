import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createNavigatorProjectAssistant } from './index.mjs';

async function project(context) {
  const root = await mkdtemp(join(tmpdir(), 'navigator-assistant-test-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const app = join(root, 'src', 'app');
  await mkdir(app, { recursive: true });
  await writeFile(join(app, 'scheduling.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-scheduling', template: '<p>Made-up sample</p>' })
    export class SchedulingComponent {}
    const privateExample = 'PRIVATE_SOURCE_SENTINEL';
  `);
  await writeFile(join(app, 'billing.component.ts'), `
    import { Component } from '@angular/core';
    @Component({ selector: 'app-billing', template: '' })
    export class BillingComponent {}
  `);
  return root;
}

function makeRequest(route, body, role = 'employee') {
  const headers = role ? { Authorization: 'Bearer fake-' + role } : {};
  if (body) headers['Content-Type'] = 'application/json';
  return new Request('https://app.test/api/navigator/' + route, {
    headers,
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  });
}

test('builds fresh authorized knowledge and sends only scoped product evidence to OpenAI', async (context) => {
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: await project(context),
    authenticate: (request) => request.headers.get('authorization'),
    allowFeature: (feature, role) => feature.name === 'Scheduling' || role === 'Bearer fake-admin',
    sanitizeQuestion: (question) => question.trim(),
    openAI: { apiKey: 'fake-openai-test-key' },
  });
  assert.equal((await assistant.handle(makeRequest('knowledge', null, null))).status, 401);
  const response = await assistant.handle(makeRequest('knowledge'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const knowledge = await response.json();
  assert.deepEqual(knowledge.features.map(({ name }) => name), ['Scheduling']);
  assert.equal((await (await assistant.handle(makeRequest('knowledge', null, 'admin'))).json())
    .features.some(({ name }) => name === 'Billing'), true);

  const fetchMock = context.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(request.headers.Authorization, 'Bearer fake-openai-test-key');
    const body = JSON.parse(request.body);
    const evidence = JSON.parse(body.input);
    assert.equal(body.store, false);
    assert.equal(evidence.request, 'What is scheduling?');
    assert.deepEqual(evidence.features.map(({ name }) => name), ['Scheduling']);
    assert.equal(evidence.features[0].hasLocation, false);
    assert.deepEqual(evidence.features[0].workflows, []);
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
    features: [{ id: 'client-supplied', name: 'client-supplied', description: 'client-supplied' }],
  }));
  assert.equal(explain.status, 200);
  assert.equal((await explain.json()).featureId, knowledge.features[0].id);
  assert.equal(fetchMock.mock.calls.length, 1);
});

test('blocks private questions, workflow selection and unapproved speech before contacting OpenAI', async (context) => {
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: await project(context),
    authenticate: () => 'employee',
    allowFeature: () => true,
    sanitizeQuestion: (question) => question,
    approveNarration: () => false,
    openAI: { apiKey: 'fake-openai-test-key' },
  });
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected network call');
  });
  const privateQuestion = await assistant.handle(makeRequest('explain', {
    request: 'Patient name: Synthetic Example',
  }));
  assert.equal((await privateQuestion.json()).code, 'NAVIGATOR_PRIVATE_QUESTION');
  const workflow = await assistant.handle(makeRequest('explain', {
    request: 'Start workflow',
    selectedWorkflow: { featureId: 'billing', workflowId: 'save' },
  }));
  assert.equal(workflow.status, 400);
  assert.equal((await assistant.handle(makeRequest('speech', { text: 'Synthetic product help' }))).status, 403);
  assert.equal(fetchMock.mock.calls.length, 0);
});

test('uses the same OpenAI credential for approved narration and transcription', async (context) => {
  const assistant = createNavigatorProjectAssistant({
    applicationName: 'Test project',
    projectRoot: await project(context),
    authenticate: () => 'employee',
    allowFeature: () => true,
    sanitizeQuestion: (question) => question.trim(),
    approveNarration: (text) => text === 'Scheduling is available.',
    allowTranscription: () => true,
    openAI: { apiKey: 'fake-shared-navigator-key' },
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
