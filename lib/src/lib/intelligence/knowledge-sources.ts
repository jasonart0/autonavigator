import type { NavigatorKnowledge, NavigatorModuleSummary } from '../core/contracts';
import { safeText } from '../core/policy';
import { NavigatorKnowledgeIndex, type NavigatorKnowledgeIndexSource } from './knowledge-index';
import { extendNavigatorKnowledge } from './module-catalogue';

/** Structural subset of Angular Route. Lazy routes must be supplied by the host once registered. */
export interface NavigatorMetadataRoute {
  data?: Readonly<Record<string, unknown>>;
  children?: readonly NavigatorMetadataRoute[];
}

type Loader<T> = (signal: AbortSignal) => T | Promise<T>;

export interface NavigatorKnowledgeLoader {
  (signal: AbortSignal): Promise<NavigatorKnowledge>;
  invalidate(): void;
  onKnowledgeChanged(refresh: () => void): () => void;
  destroy(): void;
  readonly index: NavigatorKnowledgeIndex;
}

function revision(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(16);
}

/** Reads registered product metadata and reuses source fragments until their revisions change. */
export function createNavigatorKnowledgeLoader(options: {
  catalogue: Loader<NavigatorKnowledge>;
  /** Cheap host-owned revision token; avoids loading the entire catalogue to check its freshness. */
  catalogueRevision?: Loader<string>;
  routes?: Loader<readonly NavigatorMetadataRoute[]>;
  /** Additional approved manual, documentation, control API, host or Angular metadata sources. */
  sources?: readonly NavigatorKnowledgeIndexSource[];
  hostVersion?: Loader<string>;
  permissionRevision?: Loader<string>;
  onChanged?(invalidate: () => void): () => void;
}): NavigatorKnowledgeLoader {
  let catalogue: NavigatorKnowledge | undefined;
  let routes: readonly NavigatorMetadataRoute[] | undefined;
  let catalogueCacheKey: string | undefined;
  let eventRevision = 0;
  let invalidateAll = () => {};
  const sources: NavigatorKnowledgeIndexSource[] = [{
    id: 'host-catalogue', kind: 'catalogue',
    async revision(signal) {
      const tokens: string[] = [];
      if (options.catalogueRevision) {
        const token = safeText(await options.catalogueRevision(signal), 160);
        if (!token) throw new Error('Navigator catalogue revision is unavailable.');
        tokens.push(`catalogue-${token}`);
      }
      if (options.hostVersion) {
        const token = safeText(await options.hostVersion(signal), 160);
        if (!token) throw new Error('Navigator host version is unavailable.');
        tokens.push(`host-${token}`);
      }
      if (options.onChanged) tokens.push(`event-${eventRevision}`);
      if (tokens.length) {
        const key = tokens.join(':');
        if (catalogueCacheKey !== key) catalogue = undefined;
        catalogueCacheKey = key;
        return key;
      }
      catalogue = await options.catalogue(signal);
      return catalogue.version;
    },
    load: async (signal) => {
      catalogue ??= await options.catalogue(signal);
      return catalogue;
    },
  }];
  if (options.routes) sources.push({
    id: 'angular-routes', kind: 'angular-metadata',
    async revision(signal) {
      routes = await options.routes!(signal);
      return revision(routes);
    },
    async load(signal) {
      const registered = routes ?? await options.routes!(signal);
      const modules: NavigatorModuleSummary[] = [];
      const visit = (items: readonly NavigatorMetadataRoute[]) => {
        for (const route of items) {
          const metadata = route.data?.['autoNavigator'];
          if (metadata && typeof metadata === 'object' && 'id' in metadata && 'name' in metadata &&
              typeof metadata.id === 'string' && typeof metadata.name === 'string' &&
              (!('permission' in metadata) || typeof metadata.permission === 'string')) {
            modules.push({ id: metadata.id, name: metadata.name,
              description: 'description' in metadata && typeof metadata.description === 'string'
                ? metadata.description : undefined,
              permission: 'permission' in metadata && typeof metadata.permission === 'string'
                ? metadata.permission : undefined });
          }
          if (route.children) visit(route.children);
        }
      };
      visit(registered);
      const empty: NavigatorKnowledge = { version: 'routes', modules: [], screens: [], controls: [], features: [] };
      const knowledge = extendNavigatorKnowledge(empty, modules);
      return { modules: knowledge.modules, features: knowledge.features.map((feature) => ({ ...feature,
        status: 'discovered' as const, kind: 'module' as const })) };
    },
  });
  if (options.permissionRevision) sources.push({ id: 'permission-revision', kind: 'host',
    revision: options.permissionRevision, load: () => ({}) });
  if (options.onChanged) sources.push({ id: 'host-events', kind: 'host',
    revision: () => String(eventRevision), load: () => ({}),
    onChanged: () => options.onChanged!(() => {
      eventRevision++;
      catalogue = undefined;
      catalogueCacheKey = undefined;
      invalidateAll();
    }),
  });
  sources.push(...(options.sources ?? []));
  const index = new NavigatorKnowledgeIndex({ sources });
  invalidateAll = () => index.invalidate();
  const load = async (signal: AbortSignal) => {
    signal.throwIfAborted();
    const knowledge = await index.load(signal);
    return { ...knowledge, version: catalogue?.version ?? knowledge.version,
      ...(catalogue?.automaticDemo === true ? { automaticDemo: true } : {}),
      ...(catalogue?.automaticTest === true ? { automaticTest: true } : {}),
      ...(catalogue?.manualKnowledge === true ? { manualKnowledge: true } : {}) };
  };
  return Object.assign(load, {
    index,
    invalidate: () => index.invalidate(),
    onKnowledgeChanged: (refresh: () => void) => index.onChanged(refresh),
    destroy: () => index.destroy(),
  });
}
