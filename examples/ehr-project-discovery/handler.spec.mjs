import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createNavigatorProjectAssistant, createNavigatorProjectDiscovery } from '../../projects/auto-navigator/server/index.mjs';
import { createEhrNavigatorHandler } from './handler.mjs';
import patientDemo from './patient-demo.json' with { type: 'json' };
import moduleDemos from './module-demos.json' with { type: 'json' };
import { findModuleDemo, moduleDemoLines } from './module-demos.mjs';

test('EHR product discovery exposes help to signed-in users and checks rights for patient-demo speech', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'navigator-ehr-contract-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const app = join(root, 'src', 'app');
  await mkdir(app, { recursive: true });
  for (const [file, name] of [['ai-scribe', 'AiScribe'], ['provider-note', 'ProviderNote']]) {
    await writeFile(join(app, file + '.component.ts'), `@Component({}) export class ${name}Component {}`);
  }
  const envFile = join(root, '.env');
  await writeFile(envFile, 'AUTO_NAVIGATOR_OPENAI_API_KEY=fake-example-key\n');
  const upstream = async (url, { headers }) => {
    if (url.pathname.endsWith('/introspect')) return Response.json({ active: true, user_id: 17 });
    assert.equal(url.searchParams.get('user_id'), '17');
    return Response.json([
      ...(headers.Authorization.endsWith('no-ai') ? [] : [{ right_key: 'ai_assistant' }]),
      ...(headers.Authorization.endsWith('provider') ? [{ right_key: 'pat_phynotes' }] : []),
      ...(headers.Authorization.endsWith('registration') ? [{ right_key: 'patient_edit' }] : []),
      ...(headers.Authorization.endsWith('scheduler') ? [{ right_key: 'scheduler_edit' }] : []),
    ]);
  };
  const provider = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer fake-example-key');
    if (url.endsWith('/audio/speech')) return new Response('synthetic voice');
    if (url.endsWith('/audio/transcriptions')) return Response.json({ text: 'How does AI Scribe work?' });
    const input = JSON.parse(JSON.parse(options.body).input);
    assert.equal(input.request, 'How does AI Scribe work?');
    assert.ok(input.features.some((feature) => feature.name === 'Provider Note'));
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text', text: JSON.stringify({
        intent: 'explanation', featureId: input.features[0].id,
        explanation: 'AI Scribe is a project feature.', closing: 'That covers the product feature.',
      }),
    }] }] });
  });
  const handle = createEhrNavigatorHandler({
    apiBase: 'https://ehr.example/', projectRoot: root, envFile, upstream,
    createNavigatorProjectAssistant, createNavigatorProjectDiscovery, patientDemo, moduleDemos,
  });
  const request = (route, token, body) => new Request('https://localhost:4361/api/navigator/' + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  assert.equal((await handle(request('knowledge'))).status, 401);
  const ordinary = await (await handle(request('knowledge', 'scribe'))).json();
  assert.deepEqual(ordinary.features.map(({ name }) => name).sort(), ['AI Scribe', 'Provider Note']);
  const privileged = await (await handle(request('knowledge', 'provider'))).json();
  assert.ok(privileged.features.some(({ name }) => name === 'Provider Note'));
  assert.equal((await handle(request('explain', 'scribe', { request: 'How does AI Scribe work?' }))).status, 200);
  const spoken = await handle(request('speech', 'scribe', { text:
    'Here is how AI Scribe works in Maximus EHR.\n\nAI Scribe is a project feature.',
  }));
  assert.equal(await spoken.text(), 'synthetic voice');
  assert.equal((await handle(request('speech', 'scribe', { text: 'Unapproved voice' }))).status, 403);
  const form = new FormData();
  form.set('audio', new Blob(['synthetic'], { type: 'audio/webm' }), 'question.webm');
  assert.deepEqual(await (await handle(request('transcribe', 'scribe', form))).json(),
    { text: 'How does AI Scribe work?' });
  assert.equal(provider.mock.calls.length, 3);
  assert.equal((await handle(request('speech', 'scribe', { text: patientDemo.result }))).status, 403);
  const demoText = patientDemo.intro + '\n\n' + patientDemo.description;
  assert.equal((await handle(request('speech', 'registration', { text: demoText }))).status, 200);
  assert.equal((await handle(request('speech', 'registration', { text: patientDemo.tabInstruction }))).status, 200);
  assert.equal((await handle(request('speech', 'registration', { text: patientDemo.formInstruction }))).status, 200);
  assert.equal((await handle(request('speech', 'registration', { text: patientDemo.result }))).status, 200);
  assert.equal(provider.mock.calls.length, 7);
  const scheduler = findModuleDemo(moduleDemos, 'Show me the Scheduler module.');
  assert.equal(scheduler?.id, 'scheduler');
  assert.equal(findModuleDemo(moduleDemos, 'Send a fax to a patient'), undefined);
  const tourSpeech = moduleDemoLines(scheduler).open;
  assert.equal((await handle(request('speech', '', { text: tourSpeech }))).status, 401);
  assert.equal((await handle(request('speech', 'scribe', { text: tourSpeech }))).status, 200);
  assert.equal(provider.mock.calls.length, 8);
  const appointment = findModuleDemo(moduleDemos, 'How do I book an appointment?');
  const lab = findModuleDemo(moduleDemos, 'Walk me through finding a lab order');
  assert.equal(appointment?.id, 'new-appointment');
  assert.equal(lab?.id, 'find-lab-order');
  const detailed = moduleDemos.filter((demo) => demo.steps?.length);
  assert.deepEqual(new Set(detailed.map(({ tab }) => tab)), new Set(moduleDemos.map(({ tab }) => tab)));
  assert.equal(new Set(moduleDemos.map(({ id }) => id)).size, moduleDemos.length);
  const appointmentSpeech = moduleDemoLines(appointment).steps[0];
  assert.equal((await handle(request('speech', 'scribe', { text: appointmentSpeech }))).status, 403);
  assert.equal((await handle(request('speech', 'scheduler', { text: appointmentSpeech }))).status, 200);
  const labSpeech = moduleDemoLines(lab).steps[1];
  assert.equal((await handle(request('speech', 'scribe', { text: labSpeech }))).status, 200);
  const scribe = findModuleDemo(moduleDemos, 'Show me how AI Scribe works');
  assert.equal(scribe?.id, 'ai-scribe-demo');
  assert.equal(scribe.preview, true);
  const scribeSpeech = moduleDemoLines(scribe).steps[2];
  assert.equal((await handle(request('speech', 'no-ai', { text: scribeSpeech }))).status, 403);
  assert.equal((await handle(request('speech', 'scribe', { text: scribeSpeech }))).status, 200);
});
