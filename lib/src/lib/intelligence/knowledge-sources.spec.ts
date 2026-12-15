import { createNavigatorKnowledgeLoader, type NavigatorKnowledge } from '../../public-api';

it('reloads registered metadata and reads only routes explicitly registered for Navigator', async () => {
  let version = '1';
  const load = createNavigatorKnowledgeLoader({
    catalogue: () => ({
      version, automaticTest: true, modules: [], screens: [], controls: [], features: [],
    } satisfies NavigatorKnowledge),
    routes: () => [
      { data: { title: 'Internal route' } },
      { children: [
        { data: { autoNavigator: { id: 'settings', name: 'Settings', permission: 'settings:view' } } },
        { data: { autoNavigator: { id: 'private', name: 'Private', permission: 42 } } },
      ] },
    ],
  });
  const signal = new AbortController().signal;
  const first = await load(signal);
  expect(first.features).toMatchObject([{ id: 'module-settings', permission: 'settings:view' }]);
  expect(first.automaticTest).toBe(true);
  version = '2';
  expect((await load(signal)).version).toBe('2');
  await expect(load(AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
  load.destroy();
});

it('refreshes automatically for host versions, permission revisions and registered source events', async () => {
  let hostVersion = 'host-1';
  let permissionRevision = 'role-1';
  let notify: (() => void) | undefined;
  const changed = vi.fn();
  const load = createNavigatorKnowledgeLoader({
    catalogue: () => ({ version: 'catalogue-1', modules: [], screens: [], controls: [], features: [
      { id: 'settings', name: 'Settings', description: 'Approved settings.' },
    ] }),
    hostVersion: () => hostVersion,
    permissionRevision: () => permissionRevision,
    onChanged: (refresh) => { notify = refresh; return () => { notify = undefined; }; },
  });
  load.onKnowledgeChanged(changed);
  const signal = new AbortController().signal;
  const first = await load(signal);
  hostVersion = 'host-2';
  expect((await load(signal)).index?.revision).not.toBe(first.index?.revision);
  permissionRevision = 'role-2';
  const permissionRefresh = await load(signal);
  expect(permissionRefresh.index?.sourceRevisions['permission-revision']).toBe('role-2');
  notify?.();
  expect(changed).toHaveBeenCalled();
  load.destroy();
});

it('reuses the cached catalogue while its host revision is unchanged', async () => {
  let version = 'catalogue-1';
  let catalogueRevision = 'registry-1';
  const catalogue = vi.fn(() => ({
    version,
    modules: [],
    screens: [],
    controls: [],
    features: [{ id: 'reports', name: 'Reports', description: 'Review reports.' }],
  } satisfies NavigatorKnowledge));
  const load = createNavigatorKnowledgeLoader({
    catalogue,
    catalogueRevision: () => catalogueRevision,
  });
  const signal = new AbortController().signal;

  const first = await load(signal);
  const warm = await load(signal);
  expect(warm.index?.revision).toBe(first.index?.revision);
  expect(warm.version).toBe(first.version);
  expect(catalogue).toHaveBeenCalledOnce();

  catalogueRevision = 'registry-2';
  version = 'catalogue-2';
  const refreshed = await load(signal);
  expect(refreshed.version).toBe(version);
  expect(catalogue).toHaveBeenCalledTimes(2);
  load.destroy();
});
