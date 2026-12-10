import type {
  NavigatorActiveMode,
  NavigatorBrainProvider,
  NavigatorBrainDecision,
  NavigatorBrainRequest,
  NavigatorConfig,
  NavigatorExecutionStrategy,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorMode,
  NavigatorVoiceProvider,
} from './contracts';
import { NavigatorSecurityPolicy } from './security';

abstract class BaseNavigatorStrategy implements NavigatorExecutionStrategy {
  abstract readonly mode: NavigatorActiveMode;
  abstract readonly transportMode: 'guide' | 'demo';
  abstract readonly explanationOnly: boolean;
  abstract readonly allowsNavigation: boolean;
  abstract readonly allowsWorkflows: boolean;
  abstract readonly allowsAutomaticActions: boolean;
}

/** Runs only host-approved, read-only or explicitly confirmed demo actions. */
export class DemoNavigatorStrategy extends BaseNavigatorStrategy {
  readonly mode = 'demo' as const;
  readonly transportMode = 'demo' as const;
  readonly explanationOnly = false;
  readonly allowsNavigation = true;
  readonly allowsWorkflows = true;
  readonly allowsAutomaticActions = true;
}

/** Guides a verified workflow while every host action remains with the user. */
export class ExplainerNavigatorStrategy extends BaseNavigatorStrategy {
  readonly mode = 'explainer' as const;
  readonly transportMode = 'guide' as const;
  readonly explanationOnly = false;
  readonly allowsNavigation = true;
  readonly allowsWorkflows = true;
  readonly allowsAutomaticActions = false;
}

/** Runs autonomous QA only after the synthetic test environment is explicitly authorized. */
export class TestNavigatorStrategy extends BaseNavigatorStrategy {
  readonly mode = 'test' as const;
  readonly transportMode = 'guide' as const;
  readonly explanationOnly = false;
  readonly allowsNavigation = true;
  readonly allowsWorkflows = true;
  readonly allowsAutomaticActions = true;
}

const defaults: Readonly<Record<NavigatorActiveMode, NavigatorExecutionStrategy>> = Object.freeze({
  demo: Object.freeze(new DemoNavigatorStrategy()),
  explainer: Object.freeze(new ExplainerNavigatorStrategy()),
  test: Object.freeze(new TestNavigatorStrategy()),
});

export function activeNavigatorMode(mode: NavigatorMode | undefined): NavigatorActiveMode {
  return !mode || mode === 'guide' ? 'test' : mode;
}

export function navigatorExecutionStrategy(
  mode: NavigatorMode | undefined,
  overrides?: NavigatorConfig['strategies'],
): NavigatorExecutionStrategy {
  const active = activeNavigatorMode(mode);
  const strategy = overrides?.[active] ?? defaults[active];
  if (strategy.mode !== active)
    throw new Error(`Navigator strategy ${active} must identify itself as ${active}.`);
  return strategy;
}

/** Shared, abortable intelligence access. */
export class NavigatorIntelligenceInfrastructure {
  constructor(readonly provider?: NavigatorBrainProvider) {}

  explain(request: NavigatorBrainRequest, signal: AbortSignal): Promise<NavigatorBrainDecision> {
    if (!this.provider) return Promise.reject(new Error('Navigator intelligence is unavailable.'));
    signal.throwIfAborted();
    return this.provider.explain(request, signal);
  }
}

/** Shared authorized knowledge and discovery access. */
export class NavigatorKnowledgeInfrastructure {
  constructor(private readonly host: NavigatorHostBridge) {}

  async load(signal: AbortSignal): Promise<NavigatorKnowledge> {
    signal.throwIfAborted();
    if (!this.host.isAuthenticated()) throw new Error('Navigator requires an authenticated session.');
    const knowledge = await this.host.loadKnowledge(signal);
    signal.throwIfAborted();
    if (!this.host.isAuthenticated()) throw new Error('The host session changed.');
    return knowledge;
  }

  context() {
    return this.host.readContext();
  }
}

/** Shared navigation and verified-workflow access to the secure host bridge. */
export class NavigatorWorkflowInfrastructure {
  constructor(readonly host: NavigatorHostBridge) {}

  control(id: string): HTMLElement | null {
    return this.host.isAuthenticated() ? this.host.getControl(id) : null;
  }
}

/** Owns one abortable reusable session independently of any host application. */
export class NavigatorSessionInfrastructure {
  private current?: { id: string; mode: NavigatorMode; controller: AbortController };

  begin(mode: NavigatorMode, id: string = globalThis.crypto?.randomUUID?.() || `navigator-${Date.now()}`) {
    this.stop();
    return this.current = { id, mode, controller: new AbortController() };
  }

  active(id: string): boolean {
    return this.current?.id === id && !this.current.controller.signal.aborted;
  }

  stop(): void {
    this.current?.controller.abort();
    this.current = undefined;
  }
}

/** Shared voice gateway; credentials remain behind the host provider. */
export class NavigatorVoiceInfrastructure {
  constructor(readonly provider?: NavigatorVoiceProvider) {}

  synthesize(text: string, signal: AbortSignal, language?: string): Promise<Blob> {
    if (!this.provider) return Promise.reject(new Error('Navigator voice is unavailable.'));
    return this.provider.synthesize({ text, language }, signal);
  }
}

/** Central reusable runtime assembled by Angular dependency injection. */
export class NavigatorRuntimeInfrastructure {
  readonly security: NavigatorSecurityPolicy;
  readonly intelligence: NavigatorIntelligenceInfrastructure;
  readonly knowledge: NavigatorKnowledgeInfrastructure;
  readonly workflows: NavigatorWorkflowInfrastructure;
  readonly sessions = new NavigatorSessionInfrastructure();
  readonly voice: NavigatorVoiceInfrastructure;

  constructor(readonly config: NavigatorConfig) {
    this.security = new NavigatorSecurityPolicy(config.environment);
    this.intelligence = new NavigatorIntelligenceInfrastructure(config.providers?.brain);
    this.knowledge = new NavigatorKnowledgeInfrastructure(config.hostBridge);
    this.workflows = new NavigatorWorkflowInfrastructure(config.hostBridge);
    this.voice = new NavigatorVoiceInfrastructure(config.providers?.voice);
  }

  strategy(mode?: NavigatorMode): NavigatorExecutionStrategy {
    return navigatorExecutionStrategy(mode, this.config.strategies);
  }
}
