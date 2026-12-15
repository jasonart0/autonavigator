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
