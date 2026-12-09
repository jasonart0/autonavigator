import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createConfiguredNarration, createNavigatorProjectAssistant, createNavigatorProjectDiscovery } from '../../projects/auto-navigator/server/index.mjs';
import { createEhrNavigatorHandler } from '../../projects/auto-navigator/server/ehr-configured-handler.mjs';
import oldModules from '../ehr-project-discovery/module-demos.json' with { type: 'json' };
import oldPatient from '../ehr-project-discovery/patient-demo.json' with { type: 'json' };
import demos from './demos.config.json' with { type: 'json' };
import explainers from './explainers.config.json' with { type: 'json' };
import combos from './combos.config.json' with { type: 'json' };
import packaged from '../ehr-automatic/catalogue.workflows.json' with { type: 'json' };
import liveScribe from '../../projects/auto-navigator/src/lib/ehr-scribe-live.json' with { type: 'json' };

const catalogue = { demos, explainers, combos };
const narration = createConfiguredNarration(catalogue, 'Maximus EHR');

test('uses approved module context for shared labels and prefers an explicitly named module', async () => {
  let sanitize;
  createEhrNavigatorHandler({
    apiBase: new URL('https://ehr.example/'), projectRoot: process.cwd(), catalogue,
    createNavigatorProjectDiscovery,
    createNavigatorProjectAssistant(options) { sanitize = options.sanitizeQuestion; },
  });
  const letters = { name: 'Letters', featureIds: ['new'] };
  const tasks = { name: 'Tasks', featureIds: ['new'] };
  const knowledge = { modules: [letters, tasks], features: [{ id: 'new', name: 'New' }] };
  const signal = new AbortController().signal;
  const resolve = (question, module) => sanitize(question, {}, signal, undefined, { knowledge, module });
  assert.equal(await resolve('Where is the New button?', letters), 'Explain New in Letters.');
  assert.equal(await resolve('New in Tasks', letters), 'Explain New in Tasks.');
  assert.equal(await resolve('New', undefined), 'Explain New.');
  const encounters = {
    modules: [],
    features: [
      { id: 'encounter', name: 'Encounter' },
      { id: 'examination', name: 'Examination', relatedFeatureIds: ['encounter'] },
      { id: 'vitals', name: 'Vitals', relatedFeatureIds: ['examination'] },
    ],
  };
  assert.equal(await sanitize('Encounter Examination mein Vitlas kahan hai?', {}, signal, undefined,
    { knowledge: encounters }), 'Where is Vitals in Examination within Encounter?');
  assert.equal(await sanitize('Show the inner tabs in Encounter', {}, signal, undefined,
    { knowledge: encounters }), 'Explain the inner tabs and sections in Encounter.');
});

test('recognizes full module requests and approves host catalogue tutorial narration', () => {
  const moduleNarration = createConfiguredNarration(packaged, 'Maximus EHR');
  assert.equal(moduleNarration.findQuestion('Show me the full Scheduler module from start to finish').name, 'Scheduler');
  assert.equal(moduleNarration.findQuestion('appointment').name, 'Scheduler');
  assert.equal(moduleNarration.findQuestion('appointment book karo').name, 'New Appointment');
  assert.equal(moduleNarration.findQuestion('view appointment report').name, 'Appointment Report');
  const overviews = demos.filter(({ steps }) => steps[1]?.id === 'explain');
  assert.equal(overviews.length, 17);
  for (const { id } of overviews) {
    const tutorial = packaged.demos.find((demo) => demo.id === id);
    assert.ok(tutorial.steps.length >= 3, id);
    for (const line of [tutorial.result, ...tutorial.steps.map(({ instruction }) => instruction)]) {
      assert.equal(moduleNarration.approve(line, () => false), true, id);
    }
  }
});

test('preserves every EHR demo and authorizes its configured narration', () => {
  assert.deepEqual(demos.map(({ id }) => id), [oldPatient.featureId, ...oldModules.map(({ id }) => 'ehr-module-' + id)]);
  assert.equal(combos.length, demos.length);
  for (const demo of demos) {
    const combo = combos.find(({ demoId }) => demoId === demo.id);
    assert.ok(combo);
    const explanation = explainers.find(({ id }) => id === combo.explainerId)?.description ?? demo.description;
    for (const line of [combo.intro, explanation, demo.result, combo.outro, ...demo.steps.map(({ instruction }) => instruction)]) {
      assert.doesNotMatch(line, /\bI(?:['’]ll| will| can| recommend)\b/i);
    }
    const permitted = (permission) => permission === demo.permission;
    assert.equal(narration.approve(combo.intro + '\n\n' + explanation, permitted), true);
    for (const step of demo.steps) assert.equal(narration.approve(step.instruction, permitted), true);
    assert.equal(narration.approve(demo.result, permitted), true);
    assert.equal(narration.approve(combo.outro, permitted), true);
  }
  assert.equal(narration.findQuestion('How do I add a patient?').name, 'Add Patient');
  assert.equal(narration.findQuestion('Show me how AI Scribe works').preview, true);
  assert.equal(narration.findQuestion('Send a fax to a patient'), undefined);
  assert.equal(narration.approve('An arbitrary line.', () => true), undefined);
});

test('checks EHR sign-in and rights for configured speech before calling the provider', async (t) => {
  const upstream = async (url, { headers }) => {
    if (url.pathname.endsWith('/introspect')) return Response.json({ active: true, user_id: 17 });
    assert.equal(url.searchParams.get('user_id'), '17');
    return Response.json(headers.Authorization === 'Bearer registration'
      ? [{ right_key: 'patient_edit' }] : headers.Authorization === 'Bearer scribe' ? [{ right_key: 'ai_assistant' }] : []);
  };
  const provider = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/audio/transcriptions')) return Response.json({ text: 'Thank you!' });
    assert.match(url, /\/audio\/speech$/);
    return new Response('mock audio');
  });
  const prior = process.env.AUTO_NAVIGATOR_OPENAI_API_KEY;
  process.env.AUTO_NAVIGATOR_OPENAI_API_KEY = 'fake-configured-test-key';
  t.after(() => {
    if (prior === undefined) delete process.env.AUTO_NAVIGATOR_OPENAI_API_KEY;
    else process.env.AUTO_NAVIGATOR_OPENAI_API_KEY = prior;
  });
  const handle = createEhrNavigatorHandler({
    apiBase: new URL('https://ehr.example/'), projectRoot: process.cwd(),
    catalogue: { ...catalogue, demos: [...demos, ...packaged.demos.filter(({ preview }) => preview?.id === 'ai-scribe-demo')] },
    upstream,
    createNavigatorProjectAssistant, createNavigatorProjectDiscovery,
  });
  const send = (token, text) => handle(new Request('https://localhost:4361/api/navigator/speech', {
    method: 'POST', headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    }, body: JSON.stringify({ text }),
  }));
  const line = demos[0].steps[1].instruction;
  assert.equal((await send(null, line)).status, 401);
  assert.equal((await send('viewer', line)).status, 403);
  assert.equal(provider.mock.calls.length, 0);
  assert.equal(await (await send('registration', line)).text(), 'mock audio');
  assert.equal(provider.mock.calls.length, 1);
  const greeting = 'Hi! Which feature would you like me to show you?';
  assert.equal((await send(null, greeting)).status, 401);
  assert.equal(await (await send('viewer', greeting)).text(), 'mock audio');
  assert.equal((await send('viewer', 'An arbitrary opening line.')).status, 403);
  assert.equal(provider.mock.calls.length, 2);
  const liveLine = liveScribe.steps[1].instruction;
  assert.equal((await send('viewer', liveLine)).status, 403);
  assert.equal(await (await send('scribe', liveLine)).text(), 'mock audio');
  const form = new FormData();
  form.append('audio', new Blob(['synthetic'], { type: 'audio/webm' }), 'question.webm');
  const transcript = await handle(new Request('https://localhost:4361/api/navigator/transcribe', {
    method: 'POST', headers: { Authorization: 'Bearer viewer' }, body: form,
  }));
  assert.deepEqual(await transcript.json(), { text: 'thank you' });
  assert.equal(await (await send('viewer', 'You’re welcome! What else would you like to see?')).text(), 'mock audio');
  assert.equal(provider.mock.calls.length, 5);
});
