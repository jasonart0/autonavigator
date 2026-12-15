import { classifyNavigatorPrompt, normalizeNavigatorPrompt, understandNavigatorPrompt } from './prompt-understanding';
import type { NavigatorFeature } from '../core/contracts';

const features: NavigatorFeature[] = [
  { id: 'ai-scribe', name: 'AI Scribe', description: 'Automatically creates clinical notes for doctors.',
    keywords: ['medical documentation', 'doctor notes', 'doctor ke notes', 'ai scrib'] },
  { id: 'patient-forms', name: 'Patient Forms', description: 'Manage forms for a patient.',
    keywords: ['intake forms', 'pashent forms'], workflows: [{ id: 'test-forms', name: 'Test forms',
      description: 'Verify every form in this module.', steps: [] }] },
  { id: 'appointments', name: 'Appointments', description: 'Create and manage patient appointments.',
    keywords: ['booking', 'schedule', 'apointment', 'appt', 'اپائنٹمنٹ'], workflows: [{ id: 'new-appointment', name: 'New Appointment',
      description: 'Book an appointment.', steps: [] }] },
  { id: 'engagement', name: 'Patient Engagement', description: 'Communicate with and engage patients.' },
];

describe('intelligent prompt understanding', () => {
  it.each([
    ['ai scrib', 'ai-scribe'],
    ['pashent forms', 'patient-forms'],
    ['apointment kesy banow', 'appointments'],
    ['doctor ke notes automatically kesy banay', 'ai-scribe'],
    ['show me patient engagement', 'engagement'],
    ['اپائنٹمنٹ کیسے بنائیں', 'appointments'],
  ])('resolves multilingual, incomplete and misspelled prompt %s', (prompt, expected) => {
    expect(understandNavigatorPrompt(prompt, features).featureId).toBe(expected);
  });

  it('classifies a module-wide test as test/workflow intent', () => {
    const result = understandNavigatorPrompt('test all forms in this module', features, 'patient-forms');
    expect(result.intent).toBe('test');
    expect(result.featureId).toBe('patient-forms');
    expect(result.workflowId).toBe('test-forms');
  });

  it('preserves approved feature context for a conversational follow-up', () => {
    expect(understandNavigatorPrompt('how does it work?', features, 'ai-scribe').featureId).toBe('ai-scribe');
  });

  it('requests clarification when materially different matches remain tied', () => {
    const ambiguous = understandNavigatorPrompt('patient', [
      { id: 'patient-list', name: 'Patient List', description: 'View patients.' },
      { id: 'patient-chart', name: 'Patient Chart', description: 'View a patient chart.' },
    ]);
    expect(ambiguous.clarificationRequired).toBe(true);
    expect(ambiguous.featureId).toBeUndefined();
    expect(ambiguous.alternatives).toEqual(['patient-list', 'patient-chart']);
  });

  it('normalizes mixed Roman Urdu without inventing a feature', () => {
    expect(normalizeNavigatorPrompt('Mujhe pashent ki apointment dikhao')).toContain('pashent');
    expect(classifyNavigatorPrompt('unknown cheez')).toBe('feature');
    expect(understandNavigatorPrompt('unknown cheez', features).featureId).toBeUndefined();
  });
});
