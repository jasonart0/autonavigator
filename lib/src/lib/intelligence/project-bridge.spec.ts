import { createNavigatorProjectBridge } from '../../public-api';

const projectIndex = {
  version: '1',
  automaticTest: true,
  modules: [{ id: 'area', name: 'Documentation', featureIds: ['notes', 'editor', 'restricted'] }],
  screens: [{ id: 'screen', name: 'Private screen' }],
  controls: [{ id: 'confirm', screenId: 'screen', label: 'Delete' }],
  features: [
    {
      id: 'notes',
      name: 'Notes',
      description: 'Organize notes.',
      keywords: ['editor', 'patient name: secret'],
      options: ['Browse notes'],
      limitations: ['Save is unavailable.'],
      relatedFeatureIds: ['editor', 'restricted'],
      parentFeatureIds: ['editor'],
      childFeatureIds: ['restricted'],
      kind: 'feature',
      status: 'indexed',
      sources: ['angular-metadata', 'manual'],
      documentation: [{ id: 'manual-notes', title: 'Notes guide', section: 'Documentation', source: 'manual' }],
      location: { screenId: 'screen', controlId: 'confirm' },
      workflows: [{ id: 'delete', steps: [{ controlId: 'confirm' }] }],
      presentation: { demoWorkflowId: 'delete' },
    },
    { id: 'editor', name: 'Editor', description: 'Edit a note.' },
    { id: 'restricted', name: 'Restricted', description: 'Hidden.', permission: 'private' },
  ],
  relationships: [{ fromFeatureId: 'notes', toFeatureId: 'editor', type: 'parent' }],
  index: { revision: 'index-1', sourceRevisions: { 'angular-metadata': 'source-1', manual: 'manual-1' },
    discovered: 1, indexed: 1, verified: 0, restricted: 1, unavailable: 0 },
};

afterEach(() => vi.unstubAllGlobals());

it('fetches the same-origin index on every request and exposes only explanatory data', async () => {
  const fetchMock = vi.fn(() => Promise.resolve(Response.json(projectIndex)));
  vi.stubGlobal('fetch', fetchMock);
  const bridge = createNavigatorProjectBridge({
    endpoint: '/api/trainer/',
    isAuthenticated: () => true,
  });
  const { signal } = new AbortController();
  const knowledge = await bridge.loadKnowledge(signal);
  await bridge.loadKnowledge(signal);

  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenCalledWith('/api/trainer/knowledge', {
    method: 'GET',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal,
  });
  expect(knowledge.screens).toEqual([]);
  expect(knowledge.controls).toEqual([]);
  expect(knowledge.modules[0].featureIds).toEqual(['notes', 'editor']);
  expect(knowledge.features[0]).toEqual({
    id: 'notes',
    name: 'Notes',
    description: 'Organize notes.',
    keywords: ['editor'],
    options: ['Browse notes'],
    limitations: ['Save is unavailable.'],
    relatedFeatureIds: ['editor'],
    parentFeatureIds: ['editor'],
    kind: 'feature',
    status: 'indexed',
    sources: ['angular-metadata', 'manual'],
    documentation: [{ id: 'manual-notes', title: 'Notes guide', section: 'Documentation', source: 'manual' }],
  });
  expect(knowledge.relationships).toEqual([{ fromFeatureId: 'notes', toFeatureId: 'editor', type: 'parent' }]);
  expect(knowledge.index).toMatchObject({ revision: 'index-1', indexed: 1, restricted: 1 });
  expect(knowledge.automaticTest).toBe(true);
  expect(bridge.execute).toBeUndefined();
  expect(bridge.navigate).toBeUndefined();
  expect(bridge.getControl('confirm')).toBeNull();
});

it('rejects cross-origin endpoints and invalid index responses', async () => {
  expect(() =>
    createNavigatorProjectBridge({ endpoint: '//remote.example', isAuthenticated: () => true }),
  ).toThrow('same-origin API path');
  const bridge = createNavigatorProjectBridge({
    isAuthenticated: () => true,
    loadKnowledge: async () => ({ version: '1', features: [{ id: 'notes' }] }),
  });
  await expect(bridge.loadKnowledge(new AbortController().signal)).rejects.toThrow(
    'invalid Navigator project knowledge',
  );
});

it('supports authenticated custom transport and discards results after sign-out', async () => {
  let signedIn = true;
  const loadKnowledge = vi.fn(async () => {
    signedIn = false;
    return projectIndex;
  });
  const bridge = createNavigatorProjectBridge({ isAuthenticated: () => signedIn, loadKnowledge });
  const { signal } = new AbortController();
  await expect(bridge.loadKnowledge(signal)).rejects.toThrow('authenticated session');
  await expect(bridge.loadKnowledge(signal)).rejects.toThrow('authenticated session');
  expect(loadKnowledge).toHaveBeenCalledExactlyOnceWith(signal);
});
