import type {
  NavigatorControl,
  NavigatorDocumentationReference,
  NavigatorFeature,
  NavigatorFeatureStatus,
  NavigatorKnowledge,
  NavigatorKnowledgeRelationship,
  NavigatorKnowledgeSourceKind,
  NavigatorModule,
  NavigatorScreen,
} from '../core/contracts';
import { rankNavigatorFeatures } from './prompt-understanding';
import { safeText } from '../core/policy';

export interface NavigatorKnowledgeFragment {
  modules?: readonly NavigatorModule[];
  screens?: readonly NavigatorScreen[];
  controls?: readonly NavigatorControl[];
  features?: readonly NavigatorFeature[];
  relationships?: readonly NavigatorKnowledgeRelationship[];
}

export interface NavigatorKnowledgeIndexSource {
  id: string;
  kind: NavigatorKnowledgeSourceKind;
  revision(signal: AbortSignal): string | Promise<string>;
  load(signal: AbortSignal): NavigatorKnowledgeFragment | Promise<NavigatorKnowledgeFragment>;
  onChanged?(invalidate: () => void): () => void;
}

export interface NavigatorKnowledgeIndexOptions {
  sources: readonly NavigatorKnowledgeIndexSource[];
  authorizeFeature?(feature: NavigatorFeature, signal: AbortSignal): boolean | Promise<boolean>;
  authorizeControl?(control: NavigatorControl, signal: AbortSignal): boolean | Promise<boolean>;
}

export interface NavigatorKnowledgeSearchResult {
  feature: NavigatorFeature;
  confidence: number;
  score: number;
}

const identifier = /^[a-zA-Z0-9_-]{1,100}$/;
const priorities: Readonly<Record<NavigatorKnowledgeSourceKind, number>> = {
  catalogue: 100, 'control-api': 90, host: 80, documentation: 50, manual: 40, 'angular-metadata': 30,
};
const executableSources = new Set<NavigatorKnowledgeSourceKind>(['catalogue', 'control-api', 'host']);

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function fingerprint(value: unknown): string {
  const input = JSON.stringify(value);
  let hash = 2166136261;
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function validReference(reference: NavigatorDocumentationReference): NavigatorDocumentationReference | undefined {
  const id = identifier.test(reference.id) ? reference.id : undefined;
  const title = safeText(reference.title, 140);
  const section = safeText(reference.section, 140);
  return id && title ? { id, title, section, source: reference.source } : undefined;
}

function safeFeature(feature: NavigatorFeature, kind: NavigatorKnowledgeSourceKind): NavigatorFeature | undefined {
  const name = safeText(feature.name, 120);
  const description = safeText(feature.description, 600);
  if (!identifier.test(feature.id) || !name || !description) return;
  const documentation = feature.documentation?.flatMap((reference) => validReference(reference) ?? []);
  const metadata: NavigatorFeature = {
    id: feature.id, name, description,
    keywords: feature.keywords?.flatMap((value) => safeText(value, 120) ?? []).slice(0, 24),
    benefit: safeText(feature.benefit, 400),
    options: feature.options?.flatMap((value) => safeText(value, 180) ?? []).slice(0, 20),
    limitations: feature.limitations?.flatMap((value) => safeText(value, 180) ?? []).slice(0, 20),
    relatedFeatureIds: feature.relatedFeatureIds?.filter((id) => identifier.test(id)),
    parentFeatureIds: feature.parentFeatureIds?.filter((id) => identifier.test(id)),
    childFeatureIds: feature.childFeatureIds?.filter((id) => identifier.test(id)),
    controlIds: feature.controlIds?.filter((id) => identifier.test(id)),
    prerequisites: feature.prerequisites?.flatMap((item) => {
      const value = safeText(item.description, 240);
      return value ? [{ description: value, featureId: item.featureId, permission: item.permission,
        controlId: item.controlId }] : [];
    }).slice(0, 20),
    expectedOutcomes: feature.expectedOutcomes?.flatMap((value) => safeText(value, 240) ?? []).slice(0, 20),
    documentation,
    kind: feature.kind,
    status: feature.status,
    permission: feature.permission,
    sources: [kind],
  };
  if (executableSources.has(kind)) {
    metadata.location = feature.location && { ...feature.location };
    metadata.workflows = feature.workflows?.map((workflow) => ({ ...workflow,
      steps: workflow.steps.map((step) => ({ ...step })),
      test: workflow.test && {
        level: workflow.test.level,
        syntheticData: workflow.test.syntheticData?.flatMap((value) => safeText(value, 180) ?? []).slice(0, 20),
        potentialFailures: workflow.test.potentialFailures?.flatMap((value) => safeText(value, 240) ?? []).slice(0, 20),
        backendExpectation: safeText(workflow.test.backendExpectation, 500),
      },
    }));
    metadata.authorizedActions = feature.authorizedActions;
    metadata.presentation = feature.presentation && { ...feature.presentation };
  }
  return metadata;
}

function safeControl(control: NavigatorControl): NavigatorControl | undefined {
  const label = safeText(control.label, 120);
  if (!identifier.test(control.id) || !identifier.test(control.screenId) || !label) return;
  return { id: control.id, screenId: control.screenId, label, permission: control.permission,
    kind: control.kind, parentControlId: control.parentControlId,
    authorizedActions: control.authorizedActions?.filter((action) =>
      ['click', 'fill', 'select', 'expand', 'navigate'].includes(action)),
    prerequisiteControlIds: control.prerequisiteControlIds?.filter((id) => identifier.test(id)),
  };
}

function mergeFeature(current: NavigatorFeature | undefined, incoming: NavigatorFeature, preferIncoming: boolean): NavigatorFeature {
  if (!current) return incoming;
  const preferred = preferIncoming ? incoming : current;
  const fallback = preferIncoming ? current : incoming;
  return {
    ...fallback, ...preferred,
    keywords: unique([...(current.keywords ?? []), ...(incoming.keywords ?? [])]),
    options: unique([...(current.options ?? []), ...(incoming.options ?? [])]),
    limitations: unique([...(current.limitations ?? []), ...(incoming.limitations ?? [])]),
    relatedFeatureIds: unique([...(current.relatedFeatureIds ?? []), ...(incoming.relatedFeatureIds ?? [])]),
    parentFeatureIds: unique([...(current.parentFeatureIds ?? []), ...(incoming.parentFeatureIds ?? [])]),
    childFeatureIds: unique([...(current.childFeatureIds ?? []), ...(incoming.childFeatureIds ?? [])]),
    controlIds: unique([...(current.controlIds ?? []), ...(incoming.controlIds ?? [])]),
    prerequisites: [...(current.prerequisites ?? []), ...(incoming.prerequisites ?? [])],
    expectedOutcomes: unique([...(current.expectedOutcomes ?? []), ...(incoming.expectedOutcomes ?? [])]),
    documentation: [...(current.documentation ?? []), ...(incoming.documentation ?? [])],
    sources: unique([...(current.sources ?? []), ...(incoming.sources ?? [])]),
  };
}

export class NavigatorKnowledgeIndex {
  private dirty = true;
  private reloadAll = true;
  private cached?: NavigatorKnowledge;
  private readonly fragments = new Map<string, { revision: string; fragment: NavigatorKnowledgeFragment }>();
  private readonly invalidated = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: (() => void)[];

  constructor(private readonly options: NavigatorKnowledgeIndexOptions) {
    const ids = options.sources.map(({ id }) => id);
    if (!ids.length || ids.some((id) => !identifier.test(id)) || new Set(ids).size !== ids.length)
      throw new Error('Navigator knowledge sources require unique safe IDs.');
    this.unsubscribe = options.sources.flatMap((source) => source.onChanged
      ? [source.onChanged(() => this.invalidate(source.id))] : []);
  }

  invalidate(sourceId?: string): void {
    this.dirty = true;
    if (sourceId && this.options.sources.some((source) => source.id === sourceId))
      this.invalidated.add(sourceId);
    else
      this.reloadAll = true;
    for (const listener of this.listeners) listener();
  }

  onChanged(refresh: () => void): () => void {
    this.listeners.add(refresh);
    return () => this.listeners.delete(refresh);
  }

  destroy(): void {
    for (const unsubscribe of this.unsubscribe.splice(0)) unsubscribe();
    this.listeners.clear();
    this.cached = undefined;
    this.dirty = true;
    this.reloadAll = true;
    this.fragments.clear();
    this.invalidated.clear();
  }

  snapshot(): NavigatorKnowledge | undefined {
    return this.cached;
  }

  async load(signal: AbortSignal): Promise<NavigatorKnowledge> {
    signal.throwIfAborted();
    const revisions = Object.fromEntries(await Promise.all(this.options.sources.map(async (source) =>
      [source.id, safeText(await source.revision(signal), 160) || 'unknown'] as const)));
    const revision = fingerprint(revisions);
    if (!this.dirty && this.cached?.index?.revision === revision) return this.cached;
    const reloadAll = this.reloadAll || !this.fragments.size;
    const fragments = await Promise.all(this.options.sources.map(async (source) => {
      const current = this.fragments.get(source.id);
      const nextRevision = revisions[source.id];
      if (!reloadAll && !this.invalidated.has(source.id) && current?.revision === nextRevision)
        return { source, fragment: current.fragment };
      const fragment = await source.load(signal);
      this.fragments.set(source.id, { revision: nextRevision, fragment });
      return { source, fragment };
    }));
    signal.throwIfAborted();
    const controls = new Map<string, NavigatorControl>();
    const screens = new Map<string, NavigatorScreen>();
    const modules = new Map<string, NavigatorModule>();
    const features = new Map<string, { feature: NavigatorFeature; priority: number }>();
    const relationships: NavigatorKnowledgeRelationship[] = [];
    const restrictedIds = new Set<string>();

    for (const { source, fragment } of fragments.sort((a, b) => priorities[a.source.kind] - priorities[b.source.kind])) {
      for (const item of fragment.screens ?? []) {
        const name = safeText(item.name, 120);
        if (identifier.test(item.id) && name) screens.set(item.id, { ...item, name });
      }
      for (const item of fragment.modules ?? []) {
        const name = safeText(item.name, 120);
        if (identifier.test(item.id) && name) modules.set(item.id, { ...item, name,
          featureIds: item.featureIds.filter((id) => identifier.test(id)) });
      }
      if (executableSources.has(source.kind)) for (const item of fragment.controls ?? []) {
        const control = safeControl(item);
        if (!control || await this.options.authorizeControl?.(control, signal) === false) continue;
        controls.set(control.id, control);
      }
      for (const item of fragment.features ?? []) {
        const feature = safeFeature(item, source.kind);
        if (!feature) continue;
        if (item.status === 'restricted' || await this.options.authorizeFeature?.(feature, signal) === false) {
          restrictedIds.add(feature.id);
          continue;
        }
        const current = features.get(feature.id);
        features.set(feature.id, { feature: mergeFeature(current?.feature, feature,
          priorities[source.kind] >= (current?.priority ?? -1)), priority: Math.max(current?.priority ?? -1, priorities[source.kind]) });
      }
      relationships.push(...(fragment.relationships ?? []).filter(({ fromFeatureId, toFeatureId }) =>
        identifier.test(fromFeatureId) && identifier.test(toFeatureId)));
    }

    const allowedIds = new Set(features.keys());
    const referencedControlIds = new Set([...features.values()].flatMap(({ feature }) => [
      ...(feature.controlIds ?? []), ...(feature.location ? [feature.location.controlId] : []),
      ...(feature.workflows ?? []).flatMap(({ steps }) => steps.map(({ controlId }) => controlId)),
      ...(feature.prerequisites ?? []).flatMap(({ controlId }) => controlId ? [controlId] : []),
    ]));
    for (const id of [...referencedControlIds]) {
      const control = controls.get(id);
      if (control?.parentControlId) referencedControlIds.add(control.parentControlId);
      for (const prerequisite of control?.prerequisiteControlIds ?? []) referencedControlIds.add(prerequisite);
    }
    for (const id of controls.keys()) if (!referencedControlIds.has(id)) controls.delete(id);
    const controlIds = new Set(controls.keys());
    const indexed = [...features.values()].map(({ feature }) => {
      const featureControls = unique([...(feature.controlIds ?? []),
        ...(feature.location ? [feature.location.controlId] : []),
        ...(feature.workflows ?? []).flatMap(({ steps }) => steps.map(({ controlId }) => controlId))]);
      const executable = !!(feature.location || feature.workflows?.length || featureControls.length);
      const referencesAvailable = featureControls.every((id) => controlIds.has(id));
      const prerequisitesAvailable = (feature.prerequisites ?? []).every(({ featureId, controlId }) =>
        (!featureId || allowedIds.has(featureId)) && (!controlId || controlIds.has(controlId)));
      const angularOnly = feature.sources?.every((source) => source === 'angular-metadata');
      const status: NavigatorFeatureStatus = feature.status === 'unavailable' || !prerequisitesAvailable ||
        (executable && !referencesAvailable) ? 'unavailable' : executable ? 'verified' : angularOnly ? 'discovered' : 'indexed';
      const related = unique([...(feature.relatedFeatureIds ?? []), ...(feature.parentFeatureIds ?? []),
        ...(feature.childFeatureIds ?? [])]).filter((id) => allowedIds.has(id));
      for (const id of feature.parentFeatureIds ?? []) if (allowedIds.has(id))
        relationships.push({ fromFeatureId: feature.id, toFeatureId: id, type: 'parent' });
      for (const id of feature.childFeatureIds ?? []) if (allowedIds.has(id))
        relationships.push({ fromFeatureId: feature.id, toFeatureId: id, type: 'child' });
      for (const id of feature.relatedFeatureIds ?? []) if (allowedIds.has(id))
        relationships.push({ fromFeatureId: feature.id, toFeatureId: id, type: 'related' });
      return { ...feature, status, relatedFeatureIds: related,
        controlIds: featureControls.filter((id) => controlIds.has(id)),
        expectedOutcomes: unique([...(feature.expectedOutcomes ?? []),
          ...(feature.workflows ?? []).flatMap(({ expectedResult }) => expectedResult ? [expectedResult] : [])]),
      };
    });
    const uniqueRelationships = [...new Map(relationships.filter(({ fromFeatureId, toFeatureId }) =>
      allowedIds.has(fromFeatureId) && allowedIds.has(toFeatureId) && fromFeatureId !== toFeatureId)
      .map((item) => [`${item.fromFeatureId}:${item.toFeatureId}:${item.type}`, item])).values()];
    const counts = (status: NavigatorFeatureStatus) => indexed.filter((feature) => feature.status === status).length;
    const usedScreenIds = new Set([...controls.values()].map(({ screenId }) => screenId));
    for (const { location } of indexed) if (location) usedScreenIds.add(location.screenId);
    this.cached = {
      version: `index-${revision}`,
      modules: [...modules.values()].map((module) => ({ ...module,
        featureIds: module.featureIds.filter((id) => allowedIds.has(id)) })),
      screens: [...screens.values()].filter(({ id }) => usedScreenIds.has(id)),
      controls: [...controls.values()], features: indexed,
      relationships: uniqueRelationships,
      index: { revision, sourceRevisions: revisions, discovered: counts('discovered'), indexed: counts('indexed'),
        verified: counts('verified'), restricted: restrictedIds.size, unavailable: counts('unavailable') },
    };
    this.dirty = false;
    this.reloadAll = false;
    this.invalidated.clear();
    return this.cached;
  }

  search(request: string, previousFeatureId?: string, limit = 12): NavigatorKnowledgeSearchResult[] {
    const knowledge = this.cached;
    if (!knowledge) return [];
    const byId = new Map(knowledge.features.map((feature) => [feature.id, feature]));
    return rankNavigatorFeatures(request, knowledge.features, previousFeatureId).slice(0, Math.max(1, Math.min(limit, 60)))
      .flatMap((match) => {
        const feature = byId.get(match.featureId);
        return feature ? [{ feature, confidence: match.confidence, score: match.score }] : [];
      });
  }

  related(featureId: string): NavigatorFeature[] {
    const knowledge = this.cached;
    if (!knowledge) return [];
    const ids = new Set(knowledge.relationships?.flatMap((item) => item.fromFeatureId === featureId
      ? [item.toFeatureId] : item.toFeatureId === featureId ? [item.fromFeatureId] : []) ?? []);
    return knowledge.features.filter(({ id }) => ids.has(id));
  }
}
