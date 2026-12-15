import type {
  NavigatorHostBridge, NavigatorKnowledge, NavigatorPreparationOptions, NavigatorPrerequisite,
  NavigatorStep, NavigatorWorkflow,
  NavigatorPreparationStatus, NavigatorPreparedWorkflow,
} from '../core/contracts';
import { approvedFeatures, safeText, verifiedWorkflow } from '../core/policy';
import { bounded } from '../core/runtime';

const requestWords = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
const reference = ({ featureId, workflowId }: NavigatorPreparedWorkflow) => `${featureId}:${workflowId}`;
const knowledgeId = /^[a-zA-Z0-9_-]{1,100}$/;

interface PreparedIndex {
  knowledge: NavigatorKnowledge;
  plans: ReadonlyMap<string, readonly NavigatorPreparedWorkflow[]>;
  preferred: ReadonlyMap<string, NavigatorPreparedWorkflow>;
}

function reusableKnowledge(value: unknown): NavigatorKnowledge | undefined {
  if (!value || typeof value !== 'object') return;
  const knowledge = value as Partial<NavigatorKnowledge>;
  const record = (item: unknown) => !!item && typeof item === 'object' && !Array.isArray(item);
  if (!safeText(knowledge.version, 100) || !Array.isArray(knowledge.modules) ||
      !Array.isArray(knowledge.screens) || !Array.isArray(knowledge.controls) ||
      !Array.isArray(knowledge.features) || knowledge.modules.length > 4_000 ||
      knowledge.screens.length > 4_000 || knowledge.controls.length > 4_000 ||
      knowledge.features.length > 4_000) return;
  const safeList = (items: readonly string[] | undefined, limit: number) =>
    !items || (Array.isArray(items) && items.every((item) => !!safeText(item, limit)));
  const safeOptional = (item: string | undefined, limit: number) => !item || !!safeText(item, limit);
  if (!knowledge.modules.every((module) => record(module) && knowledgeId.test(module.id) &&
      !!safeText(module.name, 120) && (!module.description || !!safeText(module.description, 600)) &&
      Array.isArray(module.featureIds) &&
      module.featureIds.every((id: string) => knowledgeId.test(id))) ||
      !knowledge.screens.every((screen) => record(screen) && knowledgeId.test(screen.id) && !!safeText(screen.name, 120)) ||
      !knowledge.controls.every((control) => record(control) && knowledgeId.test(control.id) &&
        knowledgeId.test(control.screenId) && !!safeText(control.label, 120)) ||
      !knowledge.features.every((feature) => record(feature) && knowledgeId.test(feature.id) &&
        !!safeText(feature.name, 120) && !!safeText(feature.description, 600) &&
        safeOptional(feature.benefit, 400) &&
        safeList(feature.keywords, 120) && safeList(feature.options, 180) &&
        safeList(feature.limitations, 180) && safeList(feature.expectedOutcomes, 240) &&
        (!feature.prerequisites || Array.isArray(feature.prerequisites)) &&
        (feature.prerequisites ?? []).every((item: NavigatorPrerequisite) =>
          record(item) && !!safeText(item.description, 240)) &&
        (!feature.workflows || Array.isArray(feature.workflows)) &&
        (feature.workflows ?? []).every((workflow: NavigatorWorkflow) => record(workflow) &&
          knowledgeId.test(workflow.id) && Array.isArray(workflow.steps) &&
          !!safeText(workflow.description, 600) && safeOptional(workflow.name, 120) &&
          safeOptional(workflow.expectedResult, 500) &&
          workflow.steps.every((step: NavigatorStep) => record(step) && knowledgeId.test(step.id) &&
            knowledgeId.test(step.screenId) && knowledgeId.test(step.controlId) &&
            !!safeText(step.instruction, 500) && !!safeText(step.completionSignal, 160) &&
            safeOptional(step.confirmation, 500)))))
    return;
  return knowledge as NavigatorKnowledge;
}

/** Cache entries are workflow references. Current host knowledge and permissions authorize all use. */
export class NavigatorPreparation {
  private active?: { revision: string; startedAt: number; controller: AbortController;
    result: Promise<PreparedIndex>; index?: PreparedIndex };
  private readonly maxAgeMs: number;

  constructor(private readonly host: NavigatorHostBridge, private readonly options: NavigatorPreparationOptions,
    private readonly load: (signal: AbortSignal) => Promise<NavigatorKnowledge>) {
    const maxAgeMs = options.maxAgeMs;
    this.maxAgeMs = typeof maxAgeMs === 'number' && Number.isSafeInteger(maxAgeMs) && maxAgeMs > 0
      ? Math.min(maxAgeMs, 300_000) : Number.POSITIVE_INFINITY;
  }

  reset(): void {
    this.active?.controller.abort();
    this.active = undefined;
  }

  ready(): PreparedIndex | undefined {
    return this.host.isAuthenticated() && this.active?.revision === this.options.revision().trim() &&
      Date.now() - this.active.startedAt < this.maxAgeMs
      ? this.active?.index : undefined;
  }

  start(): Promise<PreparedIndex> | undefined {
    if (!this.host.isAuthenticated()) {
      this.reset();
      return;
    }
    const revision = safeText(this.options.revision(), 240);
    if (!revision) return;
    if (this.active?.revision === revision && Date.now() - this.active.startedAt < this.maxAgeMs)
      return this.active.result;
    this.reset();
    const controller = new AbortController();
    const result = this.prepare(revision, controller.signal);
    this.active = { revision, startedAt: Date.now(), controller, result };
    void result.then(
      (index) => { if (this.active?.controller === controller) this.active.index = index; },
      () => { if (this.active?.controller === controller) this.active = undefined; },
    );
    return result;
  }

  match(index: PreparedIndex | undefined, request: string, featureId?: string): NavigatorPreparedWorkflow | undefined {
    if (featureId) return index?.preferred.get(featureId);
    const key = requestWords(request).replace(/^(?:show me|demo|demonstrate|walk me through) /, '')
      .replace(/ (?:please|dikhao)$/, '');
    const matches = index?.plans.get(key);
    return matches?.length === 1 ? matches[0] : undefined;
  }

  module(index: PreparedIndex | undefined, request: string) {
    const text = ` ${requestWords(request)} `;
    if (!index || !/\b(?:all|every|full|complete)\b/.test(text) ||
        !/\b(?:demo|demonstrate|show me|walk me through|dikhao)\b/.test(text)) return;
    const modules = index.knowledge.modules.filter(({ name }) => text.includes(` ${requestWords(name)} `));
    if (modules.length !== 1) return;
    const members = approvedFeatures(index.knowledge, this.host).filter(({ id }) => modules[0].featureIds.includes(id));
    const available = members.filter(({ id }) => index.preferred.has(id));
    return { ids: available.map(({ id }) => id),
      unavailable: members.filter(({ id }) => !index.preferred.has(id)).flatMap(({ name }) => safeText(name, 120) ?? []) };
  }

  private async prepare(revision: string, signal: AbortSignal): Promise<PreparedIndex> {
    const now = () => globalThis.performance.now();
    const started = now();
    const progress = (state: NavigatorPreparationStatus['state'], counts = {}) => {
      if (!signal.aborted) this.options.onStatus?.({
        state, modules: 0, features: 0, controls: 0, prepared: 0, cacheHits: 0,
        ...counts, elapsedMs: now() - started,
      });
    };
    try {
      progress('initializing');
      const store = this.options.store;
      let knowledgeCache: NavigatorPreparationStatus['knowledgeCache'] = store?.readKnowledge ? 'miss' : undefined;
      const readKnowledge = store?.readKnowledge
        ? bounded(signal, (cancel) => store.readKnowledge!(revision, cancel), 250)
          .catch((error) => {
            if (signal.aborted) throw error;
            knowledgeCache = 'unavailable';
            return undefined;
          })
        : Promise.resolve(undefined);
      const [cachedKnowledge, previous] = await Promise.all([
        readKnowledge,
        store ? bounded(signal, (cancel) => store.read(revision, cancel), 250)
          .catch((error) => {
            if (signal.aborted) throw error;
            return undefined;
          }) : undefined,
      ]);
      signal.throwIfAborted();
      const stored = reusableKnowledge(cachedKnowledge);
      if (stored) knowledgeCache = 'hit';
      const discoveryStarted = now();
      const knowledge = stored ?? await this.load(signal);
      const discoveryMs = stored ? 0 : now() - discoveryStarted;
      if (!this.host.isAuthenticated() || this.options.revision().trim() !== revision)
        throw new Error('Navigator preparation scope changed.');
      const indexingStarted = now();
      progress('indexing', { discoveryMs, ...(knowledgeCache ? { knowledgeCache } : {}) });
      const features = approvedFeatures(knowledge, this.host);
      const references = new Set(Array.isArray(previous) ? previous.slice(0, 8000).flatMap((entry) =>
        typeof entry?.featureId === 'string' && typeof entry?.workflowId === 'string'
          ? [reference(entry)] : []) : []);
      const items: NavigatorPreparedWorkflow[] = [];
      const plans = new Map<string, NavigatorPreparedWorkflow[]>();
      const preferredPlans = new Map<string, NavigatorPreparedWorkflow>();
      let ready = 0;
      for (const feature of features) {
        const eligible = feature.workflows?.flatMap(({ id }) => {
          const workflow = verifiedWorkflow(knowledge, this.host, feature, id);
          return workflow?.steps.every((step) => step.allowDemo && step.risk === 'read') ? [workflow] : [];
        }) ?? [];
        if (eligible.length) ready++;
        const preferred = feature.presentation?.demoWorkflowId ?? (eligible.length === 1 ? eligible[0].id : undefined);
        for (const workflow of eligible) {
          const entry = { featureId: feature.id, workflowId: workflow.id };
          items.push(entry);
          if (workflow.id === preferred) preferredPlans.set(feature.id, entry);
          const labels = new Set([workflow.name, ...(workflow.id === preferred ? [feature.name, ...(feature.keywords ?? [])] : [])]);
          for (const label of labels) {
            const text = safeText(label, 120);
            if (!text) continue;
            const key = requestWords(text);
            const matches = plans.get(key) ?? [];
            if (!matches.includes(entry)) plans.set(key, [...matches, entry]);
          }
        }
      }
      const cacheHits = items.filter((entry) => references.has(reference(entry))).length;
      if (store && (cacheHits !== items.length || references.size !== items.length))
        await bounded(signal, (cancel) => store.write(revision, items, cancel), 250)
          .catch((error) => { if (signal.aborted) throw error; });
      if (store?.writeKnowledge && !stored) {
        if (reusableKnowledge(knowledge)) {
          await bounded(signal, (cancel) => store.writeKnowledge!(revision, knowledge, cancel), 250)
            .catch((error) => {
              if (signal.aborted) throw error;
              knowledgeCache = 'unavailable';
            });
        } else {
          knowledgeCache = 'unavailable';
        }
      }
      signal.throwIfAborted();
      const indexingMs = now() - indexingStarted;
      const counts = { modules: knowledge.modules.length, features: features.length,
        controls: knowledge.controls.length, prepared: items.length, cacheHits, discoveryMs, indexingMs,
        ...(knowledgeCache ? { knowledgeCache } : {}) };
      progress(!features.length ? 'limited' : ready === features.length ? 'ready' : 'partially-ready', counts);
      return { knowledge, plans, preferred: preferredPlans };
    } catch (error) {
      progress('limited');
      throw error;
    }
  }
}
