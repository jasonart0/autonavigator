import type { NavigatorKnowledge, NavigatorModuleSummary } from './contracts';
import { extendNavigatorKnowledge } from './module-catalogue';

/** Structural subset of Angular Route. Lazy routes must be supplied by the host once registered. */
export interface NavigatorMetadataRoute {
  data?: Readonly<Record<string, unknown>>;
  children?: readonly NavigatorMetadataRoute[];
}

type Loader<T> = (signal: AbortSignal) => T | Promise<T>;

/** Reads registered product metadata only. Does not load routes or inspect rendered pages. */
export function createNavigatorKnowledgeLoader(options: {
  catalogue: Loader<NavigatorKnowledge>;
  routes?: Loader<readonly NavigatorMetadataRoute[]>;
}): (signal: AbortSignal) => Promise<NavigatorKnowledge> {
  return async (signal) => {
    signal.throwIfAborted();
    const [catalogue, routes] = await Promise.all([
      options.catalogue(signal),
      options.routes?.(signal),
    ]);
    signal.throwIfAborted();
    const modules: NavigatorModuleSummary[] = [];
    const visit = (registered: readonly NavigatorMetadataRoute[]) => {
      for (const route of registered) {
        const metadata = route.data?.['autoNavigator'];
        if (metadata && typeof metadata === 'object' && 'id' in metadata && 'name' in metadata &&
          typeof metadata.id === 'string' && typeof metadata.name === 'string' &&
          (!('permission' in metadata) || typeof metadata.permission === 'string')) {
          modules.push({
            id: metadata.id,
            name: metadata.name,
            description: 'description' in metadata && typeof metadata.description === 'string'
              ? metadata.description : undefined,
            permission: 'permission' in metadata && typeof metadata.permission === 'string'
              ? metadata.permission : undefined,
          });
        }
        if (route.children) visit(route.children);
      }
    };
    if (routes) visit(routes);
    return modules.length ? extendNavigatorKnowledge(catalogue, modules) : catalogue;
  };
}
