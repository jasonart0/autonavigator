import { createNavigatorKnowledgeLoader, type NavigatorKnowledge } from '../public-api';

it('reloads registered metadata and reads only routes explicitly registered for Navigator', async () => {
  let version = '1';
  const load = createNavigatorKnowledgeLoader({
    catalogue: () => ({
      version, modules: [], screens: [], controls: [], features: [],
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
  version = '2';
  expect((await load(signal)).version).toBe('2');
  await expect(load(AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
});
