import type { NavigatorConfig, NavigatorFeature, NavigatorHostBridge, NavigatorKnowledge } from './contracts';
import { createNavigatorHttpProviders, navigatorApiPath } from './http-providers';
import { safeText } from './policy';

export interface NavigatorProjectBridgeOptions {
  endpoint?: string;
  isAuthenticated(): boolean;
  onAccessChanged?: NavigatorHostBridge['onAccessChanged'];
  onKnowledgeChanged?: NavigatorHostBridge['onKnowledgeChanged'];
  headers?(): HeadersInit;
  /** An authenticated transport override for hosts such as bearer-token applications. */
  loadKnowledge?(signal: AbortSignal): Promise<unknown>;
}

export interface NavigatorDiscoveredOptions extends NavigatorProjectBridgeOptions,
  Omit<NavigatorConfig, 'hostBridge' | 'providers' | 'apiEndpoint'> {}

/** Shared defaults for discovered features, sandbox tutorials and the voice interface. */
export function createDiscoveredNavigator(options: NavigatorDiscoveredOptions): NavigatorConfig {
  const { endpoint, isAuthenticated, onAccessChanged, onKnowledgeChanged, headers, loadKnowledge, ...config } = options;
  const path = navigatorApiPath(endpoint);
  const voiceInput = config.voiceInput ?? true;
  return {
    ...config,
    voiceInput,
    voiceCall: config.voiceCall ?? voiceInput,
    apiEndpoint: path,
    hostBridge: createNavigatorProjectBridge({ endpoint: path, isAuthenticated, onAccessChanged, onKnowledgeChanged, headers, loadKnowledge }),
    providers: createNavigatorHttpProviders({ endpoint: path, headers, voiceInput, automaticDemo: !!config.automaticDemo }),
  };
}

const identifier = /^[a-zA-Z0-9_-]{1,80}$/;
const invalidKnowledge = 'The host returned invalid Navigator project knowledge.';
const maxEntries = 4_000;

/** Loads a server-discovered project index for explanations without granting host actions. */
export function createNavigatorProjectBridge(
  options: NavigatorProjectBridgeOptions,
): NavigatorHostBridge {
  const path = navigatorApiPath(options.endpoint);
  return {
    isAuthenticated: () => options.isAuthenticated(),
    hasPermission: () => false,
    sanitizeRequest: (request) => safeText(request, 500) ?? null,
    async loadKnowledge(signal) {
      signal.throwIfAborted();
      if (!options.isAuthenticated()) throw new Error('Navigator requires an authenticated session.');
      const knowledge = options.loadKnowledge
        ? await options.loadKnowledge(signal)
        : await getKnowledge(path, signal, options.headers?.());
      signal.throwIfAborted();
      if (!options.isAuthenticated()) throw new Error('Navigator requires an authenticated session.');
      return readKnowledge(knowledge);
    },
    readContext: () => ({}),
    getControl: () => null,
    onAccessChanged: options.onAccessChanged,
    onKnowledgeChanged: options.onKnowledgeChanged,
  };
}

async function getKnowledge(path: string, signal: AbortSignal, headers?: HeadersInit): Promise<unknown> {
  const response = await fetch(`${path}/knowledge`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    ...(headers ? { headers } : {}),
    signal,
  });
  const html = /^text\/html\b/i.test(response.headers.get('Content-Type') ?? '');
  if (!response.ok || html) {
    const error = new Error('Navigator project knowledge is unavailable.');
    if (response.status === 401) throw Object.assign(error, { code: 'NAVIGATOR_KNOWLEDGE_SIGN_IN' });
    if (response.status === 403) throw Object.assign(error, { code: 'NAVIGATOR_KNOWLEDGE_FORBIDDEN' });
    if (response.status === 404 || (response.ok && html))
      throw Object.assign(error, { code: 'NAVIGATOR_KNOWLEDGE_ROUTE_MISSING' });
    throw error;
  }
  return response.json();
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readId(id: unknown): string | undefined {
  return typeof id === 'string' && identifier.test(id) ? id : undefined;
}

function textList(value: unknown, limit: number, count: number): string[] | undefined {
  if (!Array.isArray(value)) return;
  const items = value.slice(0, count).flatMap((item: unknown) => safeText(item, limit) ?? []);
  return items.length ? items : undefined;
}

function featureIds(value: unknown, known: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .slice(0, maxEntries)
        .filter((id: unknown): id is string => typeof id === 'string' && known.has(id)),
    ),
  ];
}

function readKnowledge(value: unknown): NavigatorKnowledge {
  const knowledge = object(value);
  const version = safeText(knowledge?.['version'], 100);
  const rawFeatures = knowledge?.['features'];
  const rawModules = knowledge?.['modules'];
  if (
    !version ||
    !Array.isArray(rawFeatures) ||
    rawFeatures.length > maxEntries ||
    !Array.isArray(rawModules) ||
    rawModules.length > maxEntries
  )
    throw new Error(invalidKnowledge);

  const features = new Map<string, NavigatorFeature>();
  const rawRelated = new Map<string, unknown>();
  for (const value of rawFeatures) {
    const item = object(value);
    const id = readId(item?.['id']);
    const name = safeText(item?.['name'], 120);
    const description = safeText(item?.['description'], 600);
    // The server must resolve permissions before returning its index.
    if (!item || !id || !name || !description || item['permission'] != null) continue;
    if (features.has(id)) throw new Error(invalidKnowledge);
    features.set(id, {
      id,
      name,
      description,
      keywords: textList(item['keywords'], 120, 12),
      options: textList(item['options'], 180, 8),
      limitations: textList(item['limitations'], 180, 8),
    });
    rawRelated.set(id, item['relatedFeatureIds']);
  }

  const known = new Set(features.keys());
  for (const [id, feature] of features) {
    const related = featureIds(rawRelated.get(id), known)
      .filter((other) => other !== id)
      .slice(0, 12);
    if (related.length) feature.relatedFeatureIds = related;
  }

  const modules: NavigatorKnowledge['modules'][number][] = [];
  const moduleIds = new Set<string>();
  for (const value of rawModules) {
    const item = object(value);
    const id = readId(item?.['id']);
    const name = safeText(item?.['name'], 100);
    const ids = featureIds(item?.['featureIds'], known);
    if (!id || !name || !ids.length) continue;
    if (moduleIds.has(id)) throw new Error(invalidKnowledge);
    moduleIds.add(id);
    modules.push({ id, name, featureIds: ids });
  }
  return { version, modules, screens: [], controls: [], features: [...features.values()],
    ...(knowledge?.['automaticDemo'] === true ? { automaticDemo: true } : {}),
    ...(knowledge?.['manualKnowledge'] === true ? { manualKnowledge: true } : {}),
  };
}
