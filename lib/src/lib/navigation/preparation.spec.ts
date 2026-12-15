import type { NavigatorHostBridge, NavigatorKnowledge } from '../core/contracts';
import { NavigatorPreparation } from './preparation';

const knowledge: NavigatorKnowledge = {
  version: 'host-index-1',
  modules: [],
  screens: [],
  controls: [],
  features: [{ id: 'reports', name: 'Reports', description: 'Review available reports.' }],
};

const host: NavigatorHostBridge = {
  isAuthenticated: () => true,
  hasPermission: () => true,
  sanitizeRequest: (request) => request,
  loadKnowledge: async () => knowledge,
  readContext: () => ({}),
  getControl: () => null,
};

it('reuses sanitized host-persisted knowledge instead of rediscovering the application', async () => {
  let stored: unknown;
  const load = vi.fn(async () => knowledge);
  const writeKnowledge = vi.fn(async (_revision: string, value: NavigatorKnowledge) => { stored = value; });
  const store = {
    read: async () => [],
    write: async () => {},
    readKnowledge: async () => stored,
    writeKnowledge,
  };
  const options = { revision: () => 'host-a:app-1:permissions-1', store };
  const coldStatus = vi.fn();
  const cold = new NavigatorPreparation(host, { ...options, onStatus: coldStatus }, load);
  await cold.start();
  expect(load).toHaveBeenCalledOnce();
  expect(writeKnowledge).toHaveBeenCalledOnce();
  expect(coldStatus.mock.lastCall?.[0]).toMatchObject({
    knowledgeCache: 'miss',
    discoveryMs: expect.any(Number),
    indexingMs: expect.any(Number),
  });

  const warmStatus = vi.fn();
  const warmLoad = vi.fn(async () => knowledge);
  const warm = new NavigatorPreparation(host, { ...options, onStatus: warmStatus }, warmLoad);
  await warm.start();
  expect(warmLoad).not.toHaveBeenCalled();
  expect(warmStatus.mock.lastCall?.[0]).toMatchObject({ knowledgeCache: 'hit', discoveryMs: 0 });
});

it('rejects cached indexes containing sensitive text and performs a fresh authorized load', async () => {
  const unsafe = structuredClone(knowledge);
  unsafe.features[0].description = 'Contact patient@example.com for details.';
  const load = vi.fn(async () => knowledge);
  const onStatus = vi.fn();
  const preparation = new NavigatorPreparation(host, {
    revision: () => 'host-a:app-1:permissions-1',
    store: {
      read: async () => [],
      write: async () => {},
      readKnowledge: async () => unsafe,
    },
    onStatus,
  }, load);

  await preparation.start();
  expect(load).toHaveBeenCalledOnce();
  expect(onStatus.mock.lastCall?.[0]).toMatchObject({ knowledgeCache: 'miss', discoveryMs: expect.any(Number) });
});
