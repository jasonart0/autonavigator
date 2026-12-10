import type {
  NavigatorHostBridge, NavigatorKnowledge, NavigatorPreparationOptions,
  NavigatorPreparationStatus, NavigatorPreparedWorkflow,
} from '../core/contracts';
import { approvedFeatures, safeText, verifiedWorkflow } from '../core/policy';
import { bounded } from '../core/runtime';

const requestWords = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
const reference = ({ featureId, workflowId }: NavigatorPreparedWorkflow) => `${featureId}:${workflowId}`;

interface PreparedIndex {
  knowledge: NavigatorKnowledge;
  plans: ReadonlyMap<string, readonly NavigatorPreparedWorkflow[]>;
  preferred: ReadonlyMap<string, NavigatorPreparedWorkflow>;
}

/** Cache entries are workflow references. Current host knowledge and permissions authorize all use. */
export class NavigatorPreparation {
  private active?: { revision: string; controller: AbortController; result: Promise<PreparedIndex>; index?: PreparedIndex };

  constructor(private readonly host: NavigatorHostBridge, private readonly options: NavigatorPreparationOptions,
    private readonly load: (signal: AbortSignal) => Promise<NavigatorKnowledge>) {}

  reset(): void {
    this.active?.controller.abort();
    this.active = undefined;
  }

  ready(): PreparedIndex | undefined {
    return this.host.isAuthenticated() && this.active?.revision === this.options.revision().trim()
      ? this.active?.index : undefined;
  }

  start(): Promise<PreparedIndex> | undefined {
    if (!this.host.isAuthenticated()) {
      this.reset();
      return;
    }
    const revision = safeText(this.options.revision(), 240);
    if (!revision) return;
    if (this.active?.revision === revision) return this.active.result;
    this.reset();
    const controller = new AbortController();
    const result = this.prepare(revision, controller.signal);
    this.active = { revision, controller, result };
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
      const [knowledge, previous] = await Promise.all([
        this.load(signal),
        store ? bounded(signal, (cancel) => store.read(revision, cancel), 2500).catch(() => undefined) : undefined,
      ]);
      signal.throwIfAborted();
      if (!this.host.isAuthenticated() || this.options.revision().trim() !== revision)
        throw new Error('Navigator preparation scope changed.');
      progress('indexing');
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
        await bounded(signal, (cancel) => store.write(revision, items, cancel), 2500).catch(() => undefined);
      signal.throwIfAborted();
      const counts = { modules: knowledge.modules.length, features: features.length,
        controls: knowledge.controls.length, prepared: items.length, cacheHits };
      progress(!features.length ? 'limited' : ready === features.length ? 'ready' : 'partially-ready', counts);
      return { knowledge, plans, preferred: preferredPlans };
    } catch (error) {
      progress('limited');
      throw error;
    }
  }
}
