import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createConfiguredNarration, createNavigatorProjectAssistant, createNavigatorProjectDiscovery } from '../../projects/auto-navigator/server/index.mjs';
import { createEhrNavigatorHandler } from '../../projects/auto-navigator/server/ehr-configured-handler.mjs';
import oldModules from '../ehr-project-discovery/module-demos.json' with { type: 'json' };
import oldPatient from '../ehr-project-discovery/patient-demo.json' with { type: 'json' };
import demos from './demos.config.json' with { type: 'json' };
import explainers from './explainers.config.json' with { type: 'json' };
import combos from './combos.config.json' with { type: 'json' };

const catalogue = { demos, explainers, combos };
const narration = createConfiguredNarration(catalogue, 'Maximus EHR');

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
      ? [{ right_key: 'patient_edit' }] : []);
  };
  const provider = t.mock.method(globalThis, 'fetch', async (url) => {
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
    apiBase: new URL('https://ehr.example/'), projectRoot: process.cwd(), catalogue, upstream,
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
});
