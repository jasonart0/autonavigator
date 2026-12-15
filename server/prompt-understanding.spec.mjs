import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzePrompt, normalizePrompt, rankPromptFeatures } from './prompt-understanding.mjs';

const features = [
  { id: 'ai-scribe', name: 'AI Scribe', description: 'Automatically creates clinical notes for doctors.',
    keywords: ['medical documentation', 'doctor notes'] },
  { id: 'patient-forms', name: 'Patient Forms', description: 'Manage forms for a patient.',
    keywords: ['intake forms'] },
  { id: 'appointments', name: 'Appointments', description: 'Create and manage patient appointments.',
    keywords: ['booking', 'schedule'] },
  { id: 'engagement', name: 'Patient Engagement', description: 'Communicate with and engage patients.' },
];

for (const [prompt, expected] of [
  ['ai scrib', 'ai-scribe'],
  ['pashent forms', 'patient-forms'],
  ['apointment kesy banow', 'appointments'],
  ['doctor ke notes automatically kesy banay', 'ai-scribe'],
  ['show me patient engagement', 'engagement'],
  ['اپائنٹمنٹ کیسے بنائیں', 'appointments'],
]) test(`understands ${prompt}`, () => {
  assert.equal(analyzePrompt(prompt, features).featureId, expected);
});

test('classifies module tests and keeps approved follow-up context', () => {
  assert.equal(analyzePrompt('test all forms in this module', features, 'patient-forms').intent, 'test');
  assert.equal(analyzePrompt('how does it work?', features, 'ai-scribe').featureId, 'ai-scribe');
});

test('clarifies tied alternatives and never invents an unknown feature', () => {
  const ambiguous = analyzePrompt('patient', [
    { id: 'patient-list', name: 'Patient List', description: 'View patients.' },
    { id: 'patient-chart', name: 'Patient Chart', description: 'View a patient chart.' },
  ]);
  assert.equal(ambiguous.clarificationRequired, true);
  assert.deepEqual(ambiguous.alternatives, ['patient-list', 'patient-chart']);
  assert.equal(analyzePrompt('unknown cheez', features).featureId, undefined);
  assert.match(normalizePrompt('Mujhe pashent ki apointment dikhao'), /patient.*appointment/);
  assert.equal(rankPromptFeatures('ai scrib', features)[0].featureId, 'ai-scribe');
});

test('accepts a clear typo when duplicate source entries share the same feature label', () => {
  const understood = analyzePrompt('show me consnt', [
    { id: 'consent-intake', name: 'Consent', description: 'Open consent from intake.' },
    { id: 'consent-chart', name: 'Consent', description: 'Open consent from the chart.' },
  ]);
  assert.equal(understood.clarificationRequired, false);
  assert.equal(understood.featureId, 'consent-intake');
});
