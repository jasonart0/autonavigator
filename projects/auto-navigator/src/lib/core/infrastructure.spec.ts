import {
  NavigatorKnowledgeInfrastructure,
  NavigatorRuntimeInfrastructure,
  NavigatorSessionInfrastructure,
  activeNavigatorMode,
  navigatorExecutionStrategy,
} from './infrastructure';
import type { NavigatorConfig, NavigatorHostBridge, NavigatorKnowledge } from './contracts';

const knowledge: NavigatorKnowledge = {
  version: 'test', modules: [], screens: [], controls: [], features: [],
};

function host(): NavigatorHostBridge {
  return {
    isAuthenticated: () => true,
    hasPermission: () => false,
    sanitizeRequest: (request) => request,
    loadKnowledge: async () => knowledge,
    readContext: () => ({}),
    getControl: () => null,
  };
}

describe('reusable Navigator architecture', () => {
  it('provides distinct Demo, Explainer and Test strategies with a legacy guide alias', () => {
    expect(activeNavigatorMode('guide')).toBe('test');
    expect(navigatorExecutionStrategy('demo')).toMatchObject({
      mode: 'demo', transportMode: 'demo', allowsAutomaticActions: true,
    });
    expect(navigatorExecutionStrategy('explainer')).toMatchObject({
      mode: 'explainer', transportMode: 'guide', explanationOnly: false,
      allowsNavigation: true, allowsWorkflows: true, allowsAutomaticActions: false,
    });
    expect(navigatorExecutionStrategy('test')).toMatchObject({
      mode: 'test', transportMode: 'guide', allowsAutomaticActions: true,
      allowsNavigation: true, allowsWorkflows: true,
    });
  });

  it('centralizes host capabilities and strategy overrides in one runtime', () => {
    const config: NavigatorConfig = {
      applicationName: 'Host', hostBridge: host(),
      strategies: { test: { ...navigatorExecutionStrategy('test'), allowsNavigation: false } },
    };
    const runtime = new NavigatorRuntimeInfrastructure(config);
    expect(runtime.config).toBe(config);
    expect(runtime.knowledge.context()).toEqual({});
    expect(runtime.workflows.host).toBe(config.hostBridge);
    expect(runtime.strategy('test').allowsNavigation).toBe(false);
  });

  it('checks authentication on both sides of an asynchronous knowledge load', async () => {
    let authenticated = true;
    let resolve!: (value: NavigatorKnowledge) => void;
    const bridge = host();
    bridge.isAuthenticated = () => authenticated;
    bridge.loadKnowledge = () => new Promise((done) => { resolve = done; });
    const loading = new NavigatorKnowledgeInfrastructure(bridge).load(new AbortController().signal);
    authenticated = false;
    resolve(knowledge);
    await expect(loading).rejects.toThrow('host session changed');
  });

  it('owns and aborts independent sessions', () => {
    const sessions = new NavigatorSessionInfrastructure();
    const first = sessions.begin('demo', 'first');
    const second = sessions.begin('test', 'second');
    expect(first.controller.signal.aborted).toBe(true);
    expect(sessions.active('first')).toBe(false);
    expect(sessions.active('second')).toBe(true);
    sessions.stop();
    expect(second.controller.signal.aborted).toBe(true);
  });
});
