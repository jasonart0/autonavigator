import type {
  NavigatorConfig,
  NavigatorEnvironmentAuthority,
  NavigatorEnvironmentCapability,
  NavigatorEnvironmentIdentity,
} from './contracts';

const identityPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/;
const forbiddenConfigKey = /^(?:api[-_]?key|secret|client[-_]?secret|private[-_]?key|password|access[-_]?token|credential)$/i;

export interface NavigatorEnvironmentSnapshot extends NavigatorEnvironmentIdentity {
  capability: NavigatorEnvironmentCapability;
}

/** Validates and continuously rechecks the host-owned deployment identity. */
export class NavigatorSecurityPolicy {
  constructor(private readonly authority?: NavigatorEnvironmentAuthority) {}

  capture(capability: NavigatorEnvironmentCapability, browserOrigin: string): NavigatorEnvironmentSnapshot | undefined {
    if (!this.authority) return;
    const identity = this.readIdentity(browserOrigin);
    this.assertCapability(capability, identity);
    if (!this.authority.isAuthorized(capability, identity))
      throw new Error(`The host did not authorize Navigator ${capability} capability.`);
    return Object.freeze({ ...identity, capability });
  }

  authorized(
    capability: NavigatorEnvironmentCapability,
    browserOrigin: string,
    snapshot?: NavigatorEnvironmentSnapshot,
  ): boolean {
    try {
      const current = this.capture(capability, browserOrigin);
      return !snapshot || !!current && current.id === snapshot.id && current.kind === snapshot.kind &&
        current.origin === snapshot.origin && current.capability === snapshot.capability;
    } catch {
      return false;
    }
  }

  private readIdentity(browserOrigin: string): NavigatorEnvironmentIdentity {
    const identity = this.authority!.current();
    if (!identity || !identityPattern.test(identity.id) ||
        (identity.kind !== 'production' && identity.kind !== 'demo' && identity.kind !== 'test'))
      throw new Error('The host returned an invalid Navigator environment identity.');
    let expected: URL;
    let actual: URL;
    try {
      expected = new URL(identity.origin);
      actual = new URL(browserOrigin);
    } catch {
      throw new Error('The host returned an invalid Navigator environment origin.');
    }
    if (expected.username || expected.password || expected.origin !== identity.origin ||
        expected.pathname !== '/' || expected.search || expected.hash || actual.origin !== expected.origin)
      throw new Error('The Navigator environment does not match the current browser origin.');
    if (expected.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(expected.hostname))
      throw new Error('Navigator automatic capabilities require HTTPS outside local development.');
    return { id: identity.id, kind: identity.kind, origin: identity.origin };
  }

  private assertCapability(
    capability: NavigatorEnvironmentCapability,
    identity: NavigatorEnvironmentIdentity,
  ): void {
    if (capability === 'demo' && identity.kind === 'production')
      throw new Error('Automatic Demo is not authorized in production.');
    if (capability === 'test' && identity.kind === 'production')
      throw new Error('Autonomous Test requires an isolated demo or test environment.');
  }
}

/** Rejects accidental browser configuration fields that look like provider or database secrets. */
export function assertNavigatorBrowserConfig(config: NavigatorConfig): void {
  const seen = new WeakSet<object>();
  const visit = (value: unknown, depth: number): void => {
    if (!value || typeof value !== 'object' || depth > 8 || seen.has(value)) return;
    seen.add(value);
    for (const [key, nested] of Object.entries(value)) {
      if (forbiddenConfigKey.test(key))
        throw new Error(`Navigator browser configuration must not contain ${key}.`);
      if (typeof nested !== 'function') visit(nested, depth + 1);
    }
  };
  visit(config, 0);
  if ((config.automaticDemo || config.automatedTesting) && !config.environment)
    throw new Error('Automatic Demo/Test requires a trusted Navigator environment authority.');
}

/** Validates headers immediately before a same-origin request leaves the browser. */
export function assertNavigatorBrowserHeaders(headers: Headers): void {
  for (const [name, value] of headers) {
    if (/^(?:x-)?(?:api[-_]?key|client[-_]?secret|private[-_]?key|password|secret)$/i.test(name) ||
        /\bsk-(?:proj-|svcacct-|admin-)?[\w-]{16,}/i.test(value))
      throw new Error('Navigator provider credentials must remain on the host backend.');
  }
}
