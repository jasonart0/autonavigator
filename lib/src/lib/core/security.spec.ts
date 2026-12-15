import type { NavigatorConfig, NavigatorEnvironmentIdentity, NavigatorHostBridge, NavigatorKnowledge } from './contracts';
import { createCatalogueNavigator } from '../navigation/catalogue-navigator';
import { createNavigatorHostAdapter } from './host-adapter';
import { NavigatorSecurityPolicy, assertNavigatorBrowserConfig, assertNavigatorBrowserHeaders } from './security';

const emptyKnowledge = (version = 'host'): NavigatorKnowledge => ({
  version, modules: [], screens: [], controls: [], features: [],
});

function bridge(version = 'host'): NavigatorHostBridge {
  return {
    isAuthenticated: () => true,
    hasPermission: () => true,
    sanitizeRequest: (request) => request,
    loadKnowledge: async () => emptyKnowledge(version),
    readContext: () => ({}),
    getControl: () => null,
  };
}

it('binds Demo/Test authorization to one trusted environment identity and exact origin', () => {
  let identity: NavigatorEnvironmentIdentity = {
    id: 'tenant-a-test', kind: 'test', origin: 'https://test.host-a.example',
  };
  const authority = { current: () => identity,
    isAuthorized: vi.fn((capability: string) => capability === 'demo' || capability === 'test') };
  const policy = new NavigatorSecurityPolicy(authority);
  const snapshot = policy.capture('test', identity.origin)!;
  expect(policy.authorized('test', identity.origin, snapshot)).toBe(true);
  identity = { ...identity, id: 'tenant-b-test' };
  expect(policy.authorized('test', identity.origin, snapshot)).toBe(false);
  expect(policy.authorized('test', 'https://production.host-a.example', snapshot)).toBe(false);
});

it('prevents automatic capability escalation in production or a non-test demo', () => {
  let identity: NavigatorEnvironmentIdentity = {
    id: 'host-production', kind: 'production', origin: 'https://app.example',
  };
  const policy = new NavigatorSecurityPolicy({ current: () => identity, isAuthorized: () => true });
  expect(() => policy.capture('demo', identity.origin)).toThrow(/not authorized in production/i);
  expect(() => policy.capture('test', identity.origin)).toThrow(/isolated demo or test environment/i);
  identity = { ...identity, id: 'host-demo', kind: 'demo' };
  expect(policy.capture('demo', identity.origin)).toMatchObject({ id: 'host-demo', capability: 'demo' });
  expect(policy.capture('test', identity.origin)).toMatchObject({ id: 'host-demo', capability: 'test' });
});

it('rejects provider secrets in browser configuration and outbound headers', () => {
  const config = { applicationName: 'Host', hostBridge: bridge(),
    providers: {}, apiKey: 'sk-proj-browser-secret-value' } as NavigatorConfig & { apiKey: string };
  expect(() => assertNavigatorBrowserConfig(config)).toThrow(/must not contain apiKey/i);
  expect(() => assertNavigatorBrowserHeaders(new Headers({ 'X-API-Key': 'browser-secret' })))
    .toThrow(/credentials must remain/i);
  expect(() => assertNavigatorBrowserHeaders(new Headers({ Authorization: 'Bearer host-session-token' })))
    .not.toThrow();
  expect(() => assertNavigatorBrowserConfig({ applicationName: 'Host', hostBridge: bridge(),
    automatedTesting: { sandboxOrigin: 'https://test.example', isAuthorized: () => true,
      isSyntheticAccount: () => true } })).toThrow(/trusted Navigator environment authority/i);
});

it('composes isolated host capabilities and rejects incomplete adapters', async () => {
  const host = createNavigatorHostAdapter({
    security: { isAuthenticated: () => true, hasPermission: (permission) => permission === 'alpha:view',
      sanitizeRequest: (request) => request.trim() },
    knowledge: { loadKnowledge: async () => emptyKnowledge('alpha'), readContext: () => ({ screenId: 'alpha' }) },
    navigation: { getControl: () => null },
    workflow: { execute: vi.fn(async () => undefined) },
  });
  expect(Object.isFrozen(host)).toBe(true);
  expect((await host.loadKnowledge(new AbortController().signal)).version).toBe('alpha');
  expect(host.hasPermission('beta:view')).toBe(false);
  expect(() => createNavigatorHostAdapter({ security: {} as never, knowledge: {} as never,
    navigation: {} as never })).toThrow(/missing isAuthenticated/i);
});

it('supports unrelated hosts exclusively through their supplied catalogues', async () => {
  const alpha = createCatalogueNavigator({ document, applicationName: 'Warehouse Console', discover: false,
    isAuthenticated: () => true, catalogue: { features: [{ id: 'inventory-audit', name: 'Inventory Audit',
      description: 'Review approved stock checks.', aliases: ['stock review'] }] } });
  const beta = createCatalogueNavigator({ document, applicationName: 'Learning Portal', discover: false,
    isAuthenticated: () => true, catalogue: { features: [{ id: 'course-library', name: 'Course Library',
      description: 'Browse authorized courses.', aliases: ['training catalogue'] }] } });
  const signal = new AbortController().signal;
  const alphaKnowledge = await alpha.hostBridge.loadKnowledge(signal);
  const betaKnowledge = await beta.hostBridge.loadKnowledge(signal);
  expect(alphaKnowledge.features.map(({ id }) => id)).toEqual(['inventory-audit']);
  expect(betaKnowledge.features.map(({ id }) => id)).toEqual(['course-library']);
  expect(JSON.stringify(alphaKnowledge)).not.toMatch(/course|patient|appointment|scribe/i);
  expect(JSON.stringify(betaKnowledge)).not.toMatch(/inventory|patient|appointment|scribe/i);
});
