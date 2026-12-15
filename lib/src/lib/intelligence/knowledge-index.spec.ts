import { NavigatorKnowledgeIndex, type NavigatorKnowledgeFragment,
  type NavigatorKnowledgeIndexSource } from './knowledge-index';

function source(id: string, kind: NavigatorKnowledgeIndexSource['kind'], fragment: NavigatorKnowledgeFragment) {
  let revision = '1';
  let changed: (() => void) | undefined;
  let current = fragment;
  let loads = 0;
  return {
    source: {
      id, kind, revision: async () => revision,
      load: async () => { loads++; return current; },
      onChanged: (refresh: () => void) => { changed = refresh; return () => { changed = undefined; }; },
    } satisfies NavigatorKnowledgeIndexSource,
    update(next: NavigatorKnowledgeFragment, nextRevision: string) {
      current = next; revision = nextRevision; changed?.();
    },
    loads: () => loads,
  };
}

const angular = source('angular', 'angular-metadata', {
  modules: [{ id: 'patients', name: 'Patients', featureIds: ['patient-module', 'patient-forms'] }],
  features: [
    { id: 'patient-module', name: 'Patients', description: 'Patient application area.', kind: 'module',
      childFeatureIds: ['patient-forms'] },
    { id: 'patient-forms', name: 'Patient Forms', description: 'Registered Angular patient forms.',
      kind: 'form', parentFeatureIds: ['patient-module'], keywords: ['pashent forms'] },
    { id: 'source-only', name: 'Source Only', description: 'Static source evidence only.' },
  ],
});

const catalogue = source('catalogue', 'catalogue', {
  screens: [{ id: 'patient-screen', name: 'Patient workspace' }],
  features: [
    { id: 'patient-module', name: 'Patients', description: 'Manage authorized patient workflows.', kind: 'module',
      childFeatureIds: ['patient-forms'] },
    { id: 'patient-forms', name: 'Patient Forms', description: 'Manage approved patient forms.', kind: 'form',
      permission: 'patient:view', location: { screenId: 'patient-screen', controlId: 'forms-tab' },
      controlIds: ['forms-tab', 'add-form'], parentFeatureIds: ['patient-module'],
      prerequisites: [{ description: 'Open a permitted patient workspace.', controlId: 'forms-tab' }],
      workflows: [{ id: 'add-form-workflow', name: 'Add form', description: 'Open a blank form.',
        expectedResult: 'A blank authorized form is visible.', steps: [{ id: 'open', screenId: 'patient-screen',
          controlId: 'add-form', instruction: 'Open Add Form.', completionSignal: 'blank-form-visible',
          permission: 'patient:view', risk: 'read', allowDemo: true }] }],
    },
    { id: 'missing-control', name: 'Unavailable Settings', description: 'Settings with a missing registered control.',
      kind: 'settings', location: { screenId: 'patient-screen', controlId: 'missing' } },
    { id: 'restricted', name: 'Restricted Clinical Feature', description: 'Must never be exposed.',
      status: 'restricted', permission: 'clinical:restricted' },
  ],
  relationships: [{ fromFeatureId: 'patient-forms', toFeatureId: 'patient-module', type: 'parent' }],
});

const controls = source('controls', 'control-api', {
  controls: [
    { id: 'forms-tab', screenId: 'patient-screen', label: 'Forms', kind: 'tab',
      authorizedActions: ['click', 'navigate'] },
    { id: 'add-form', screenId: 'patient-screen', label: 'Add Form', kind: 'button',
      parentControlId: 'forms-tab', authorizedActions: ['click'], prerequisiteControlIds: ['forms-tab'] },
    { id: 'orphan-control', screenId: 'patient-screen', label: 'Restricted Orphan', kind: 'button' },
  ],
  features: [{ id: 'patient-forms', name: 'Patient Forms', description: 'Live registered form controls.',
    controlIds: ['forms-tab', 'add-form'], authorizedActions: ['read'] }],
});

const documentation = source('manual', 'manual', {
  features: [{ id: 'patient-forms', name: 'Patient Forms', description: 'Documented patient form guidance.',
    documentation: [{ id: 'manual-patient-forms', title: 'Patient Forms', section: 'Adding a form', source: 'manual' }],
    relatedFeatureIds: ['patient-module'] }],
});

describe('automatic host knowledge index', () => {
  it('merges approved catalogue, controls, documentation and Angular metadata into a graph', async () => {
    const index = new NavigatorKnowledgeIndex({
      sources: [angular.source, catalogue.source, controls.source, documentation.source],
    });
    const knowledge = await index.load(new AbortController().signal);
    const forms = knowledge.features.find(({ id }) => id === 'patient-forms')!;
    expect(forms).toMatchObject({ status: 'verified', kind: 'form', permission: 'patient:view',
      controlIds: ['forms-tab', 'add-form'] });
    expect(forms.sources).toEqual(expect.arrayContaining(['angular-metadata', 'catalogue', 'control-api', 'manual']));
    expect(forms.documentation).toContainEqual(expect.objectContaining({ id: 'manual-patient-forms' }));
    expect(forms.expectedOutcomes).toContain('A blank authorized form is visible.');
    expect(knowledge.controls.map(({ kind }) => kind)).toEqual(['tab', 'button']);
    expect(JSON.stringify(knowledge)).not.toContain('Restricted Orphan');
    expect(knowledge.features.find(({ id }) => id === 'source-only')?.status).toBe('discovered');
    expect(knowledge.features.find(({ id }) => id === 'missing-control')?.status).toBe('unavailable');
    expect(knowledge.features.some(({ id }) => id === 'restricted')).toBe(false);
    expect(knowledge.index).toMatchObject({ verified: 1, discovered: 1, restricted: 1, unavailable: 1 });
    expect(index.related('patient-forms').map(({ id }) => id)).toContain('patient-module');
    expect(index.search('pashent forms')[0].feature.id).toBe('patient-forms');
    index.destroy();
  });

  it('refreshes for documentation, catalogue, host-version or permission revision changes', async () => {
    let allowed = true;
    const permissions = source('permissions', 'host', { features: [] });
    const index = new NavigatorKnowledgeIndex({
      sources: [angular.source, catalogue.source, controls.source, documentation.source, permissions.source],
      authorizeFeature: (feature) => feature.id !== 'patient-forms' || allowed,
    });
    const notices = vi.fn();
    index.onChanged(notices);
    const signal = new AbortController().signal;
    const baseline = [angular.loads(), catalogue.loads(), controls.loads(), documentation.loads(), permissions.loads()];
    const first = await index.load(signal);
    expect([angular.loads(), catalogue.loads(), controls.loads(), documentation.loads(), permissions.loads()])
      .toEqual(baseline.map((count) => count + 1));
    expect(await index.load(signal)).toBe(first);
    expect([angular.loads(), catalogue.loads(), controls.loads(), documentation.loads(), permissions.loads()])
      .toEqual(baseline.map((count) => count + 1));

    documentation.update({ features: [{ id: 'patient-forms', name: 'Patient Forms',
      description: 'Updated approved documentation.', documentation: [{ id: 'updated-doc', title: 'Updated Forms' }] }] }, '2');
    const refreshed = await index.load(signal);
    expect(notices).toHaveBeenCalled();
    expect(refreshed.index?.revision).not.toBe(first.index?.revision);
    expect(refreshed.features.find(({ id }) => id === 'patient-forms')?.documentation)
      .toContainEqual(expect.objectContaining({ id: 'updated-doc' }));
    expect([angular.loads(), catalogue.loads(), controls.loads(), documentation.loads(), permissions.loads()])
      .toEqual(baseline.map((count, index) => count + (index === 3 ? 2 : 1)));

    allowed = false;
    permissions.update({ features: [] }, 'permission-2');
    const restricted = await index.load(signal);
    expect(restricted.features.some(({ id }) => id === 'patient-forms')).toBe(false);
    expect(restricted.index!.restricted).toBeGreaterThan(0);
    expect([angular.loads(), catalogue.loads(), controls.loads(), documentation.loads(), permissions.loads()])
      .toEqual(baseline.map((count, index) => count + (index === 3 || index === 4 ? 2 : 1)));
    index.destroy();
  });

  it('works for SPA control metadata without routes, URLs, DOM scanning or field values', async () => {
    const spa = source('spa-controls', 'control-api', {
      screens: [{ id: 'dialog-screen', name: 'Current dialog' }],
      controls: [{ id: 'save-dialog', screenId: 'dialog-screen', label: 'Save', kind: 'button',
        authorizedActions: ['click'] }],
      features: [{ id: 'dialog-feature', name: 'Edit Dialog', description: 'Edit an approved record.',
        kind: 'dialog', location: { screenId: 'dialog-screen', controlId: 'save-dialog' },
        controlIds: ['save-dialog'] }],
    });
    const index = new NavigatorKnowledgeIndex({ sources: [spa.source] });
    const knowledge = await index.load(new AbortController().signal);
    expect(knowledge.features[0].status).toBe('verified');
    expect(JSON.stringify(knowledge)).not.toContain('value');
    expect(knowledge.version).toMatch(/^index-/);
    index.destroy();
  });
});
