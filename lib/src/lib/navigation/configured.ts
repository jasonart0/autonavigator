import type {
  NavigatorActionContext,
  NavigatorBrainDecision,
  NavigatorConfig,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorStep,
} from '../core/contracts';
import { createNavigatorHttpProviders, navigatorApiPath } from '../http-providers';
import { createNavigatorProjectBridge } from '../intelligence/project-bridge';
import { finalizesDemo, safeText } from '../core/policy';
import { understandNavigatorPrompt } from '../intelligence/prompt-understanding';

/** A control approved by the developer. Text matching is exact. */
export interface NavigatorConfiguredTarget {
  selector: string;
  text?: string;
  scope?: 'document' | 'workspace' | 'dialog';
  contains?: { selector: string; text: string };
  first?: boolean;
}

interface ConfiguredCopy {
  id: string;
  name: string;
  description: string;
  aliases?: readonly string[];
  permission?: string;
}

export interface NavigatorConfiguredStep {
  id: string;
  label: string;
  instruction: string;
  target: NavigatorConfiguredTarget;
  /** Only for a read-only navigation action. The destination must be observed before advancing. */
  opens?: NavigatorConfiguredTarget;
}

export interface NavigatorConfiguredDemo extends ConfiguredCopy {
  workflowId?: string;
  result: string;
  deniedMessage?: string;
  availableWhen?: NavigatorConfiguredTarget;
  workspace?: { tab: NavigatorConfiguredTarget; panel: string };
  dialog?: NavigatorConfiguredTarget;
  preview?: { id: string; panel: string };
  /** Run the approved demo for an exact feature name as well as an explicit demo phrase. */
  typedDemo?: boolean;
  steps: readonly NavigatorConfiguredStep[];
}

export type NavigatorConfiguredExplainer = ConfiguredCopy;

export interface NavigatorConfiguredCombo {
  id: string;
  demoId: string;
  explainerId?: string;
  intro: string;
  outro: string;
}

export interface NavigatorConfiguredOptions extends Omit<NavigatorConfig, 'hostBridge' | 'providers'> {
  document: Document;
  demos?: readonly NavigatorConfiguredDemo[];
  explainers?: readonly NavigatorConfiguredExplainer[];
  combos?: readonly NavigatorConfiguredCombo[];
  isAuthenticated(): boolean;
  hasPermission?(permission: string): boolean;
  headers?(): HeadersInit;
  onAccessChanged?: NavigatorHostBridge['onAccessChanged'];
  onKnowledgeChanged?: NavigatorHostBridge['onKnowledgeChanged'];
  showPreview?(id: string | null): void;
  canShowPreview?(id: string): boolean;
  readHelpModule?(): string | undefined;
  manualNavigation?: Pick<NavigatorHostBridge, 'describeManualNavigationControl' | 'executeManualNavigation'>;
  /** Keep source-based help for features outside the three config lists. Defaults to true. */
  discover?: boolean;
  /** Ask the authenticated backend AI before applying local catalogue command matching. */
  providerFirst?: boolean;
  voice?: boolean;
}

const workspaceScreen = 'navigator-configured-workspace';
const idPattern = /^[a-zA-Z0-9_-]{1,48}$/;
const noKnowledge: NavigatorKnowledge = {
  version: 'configured', modules: [], screens: [], controls: [], features: [],
};

function command(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(?:please |can you |could you )+/, '')
    .replace(/^(?:show me (?:how (?:to (?:use )?)?)?|walk me through |give me |explain and demo |(?:just |only )?explain |demonstrate |demo |open |go to |how (?:do i |to )(?:use )?|how does |what is )/, '')
    .trim().replace(/^(?:(?:the|full|complete) |(?:a )?(?:demo|tutorial|walkthrough) (?:of|for) )+/, '')
    .replace(/(?: works?| feature| module| tab| ka demo(?: do| dikhao)?| ka| demo(?: do)?| tutorial| walkthrough| dikhao| explain karo| from start to finish| start to end| end to end| without (?:a )?demo| please)+$/, '');
}

function comparableCommand(value: string): string[] {
  return value.replace(/^(?:add|create|new) (?:an? )?/, 'new ').split(' ');
}

function manualPathMatches(demo: NavigatorConfiguredDemo, path?: readonly string[]): boolean {
  const anchors = [demo.workspace?.tab.text, demo.workspace?.tab.contains?.text, demo.steps[0]?.label]
    .flatMap((label) => label ? [command(label)] : []);
  return !!path?.some((label) => anchors.some((anchor) => anchor && ` ${command(label)} `.includes(` ${anchor} `)));
}

function similarCommand(request: string, alias: string): boolean {
  const left = comparableCommand(request);
  const right = comparableCommand(alias);
  if (left.length !== right.length) return false;
  const changes = left.flatMap((word, index) => word === right[index] ? [] : [[word, right[index]]]);
  if (changes.length === 0) return left.length > 1;
  if (changes.length !== 1) return false;
  const [input, expected] = changes[0];
  if (expected.length < 5 || Math.abs(input.length - expected.length) > 1) return false;
  const offset = Array.from({ length: Math.min(input.length, expected.length) }, (_, i) => i)
    .find((i) => input[i] !== expected[i]) ?? Math.min(input.length, expected.length);
  if (input.length !== expected.length) {
    const longer = input.length > expected.length ? input : expected;
    const shorter = input.length > expected.length ? expected : input;
    return longer.slice(offset + 1) === shorter.slice(offset);
  }
  return input.slice(offset + 1) === expected.slice(offset + 1) ||
    (input[offset] === expected[offset + 1] && input[offset + 1] === expected[offset] &&
      input.slice(offset + 2) === expected.slice(offset + 2));
}

function entriesFor(options: NavigatorConfiguredOptions) {
  const { demos = [], explainers = [], combos = [] } = options;
  const usedDemos = new Set(combos.map(({ demoId }) => demoId));
  const usedExplainers = new Set(combos.map(({ explainerId }) => explainerId));
  const unique = (ids: readonly string[]) => ids.every((id) => idPattern.test(id)) &&
    new Set(ids).size === ids.length;
  if (!unique(demos.map(({ id }) => id)) || !unique(explainers.map(({ id }) => id)) ||
      !unique(combos.map(({ id }) => id))) throw new Error('Invalid or duplicate Navigator configuration IDs.');
  const selectorCheck = options.document.createDocumentFragment();
  const validTarget = (demo: NavigatorConfiguredDemo, target?: NavigatorConfiguredTarget) => {
    if (!target) return true;
    if (!target.selector || (target.scope && !['document', 'workspace', 'dialog'].includes(target.scope)) ||
        (target.scope === 'workspace' && !demo.workspace && !demo.preview) ||
        (target.scope === 'dialog' && !demo.dialog)) return false;
    try {
      selectorCheck.querySelector(target.selector);
      if (target.contains) selectorCheck.querySelector(target.contains.selector);
      return true;
    } catch {
      return false;
    }
  };
  for (const demo of demos) {
    if (!demo.steps.length || !unique(demo.steps.map(({ id }) => id)) ||
        (demo.workflowId !== undefined && !idPattern.test(demo.workflowId)) ||
        !safeText(demo.description, 500) || !safeText(demo.result) ||
        !validTarget(demo, demo.availableWhen) || !validTarget(demo, demo.dialog) ||
        !validTarget(demo, demo.workspace?.tab) ||
        !validTarget(demo, demo.workspace && { selector: demo.workspace.panel }) ||
        !validTarget(demo, demo.preview && { selector: demo.preview.panel }) ||
        demo.steps.some(({ instruction, target, opens }) =>
          !safeText(instruction) || !target || !validTarget(demo, target) || !validTarget(demo, opens)))
      throw new Error('Invalid Navigator demo: ' + demo.id);
  }
  const definitions = [
    ...demos.filter(({ id }) => !usedDemos.has(id)).map((demo) => ({ copy: demo, demo, combo: undefined })),
    ...explainers.filter(({ id }) => !usedExplainers.has(id)).map((copy) => ({ copy, demo: undefined, combo: undefined })),
    ...combos.map((combo) => {
      const demo = demos.find(({ id }) => id === combo.demoId);
      const explainer = explainers.find(({ id }) => id === combo.explainerId);
      if (!demo || (combo.explainerId && !explainer) ||
          !safeText(combo.intro, 500) || !safeText(combo.outro, 500) ||
          (explainer?.permission && explainer.permission !== demo.permission))
        throw new Error('Invalid Navigator combo: ' + combo.id);
      return {
        copy: { ...demo, id: combo.id, description: explainer?.description ?? demo.description,
          aliases: [...(demo.aliases ?? []), ...(explainer?.aliases ?? [])] },
        demo, combo,
      };
    }),
  ];
  if (!unique(definitions.map(({ copy }) => copy.id)) ||
      definitions.some(({ copy }) => !safeText(copy.name, 120) || !safeText(copy.description, 500)))
    throw new Error('Invalid or duplicate Navigator feature configuration.');
  return definitions.map(({ copy, demo, combo }) => {
    const screenId = demo?.preview ? 'navigator-preview-' + copy.id : workspaceScreen;
    const workflowId = demo?.workflowId ?? 'demo-' + copy.id;
    const controls = demo?.steps.map((step, index) => ({
      id: copy.id + '-control-' + index, screenId, permission: copy.permission, label: step.label,
      kind: 'button' as const, authorizedActions: ['click' as const],
    })) ?? [];
    const steps: NavigatorStep[] = demo?.steps.map((step, index) => ({
      id: step.id, screenId, controlId: controls[index].id, instruction: step.instruction,
      completionSignal: copy.id + '-complete-' + index,
      permission: copy.permission, risk: 'read', allowDemo: true,
    })) ?? [];
    const feature: NavigatorFeature = {
      id: copy.id, name: copy.name, description: copy.description, keywords: copy.aliases,
      permission: copy.permission,
      kind: demo ? 'workflow' : 'feature',
      status: demo ? 'verified' : 'indexed',
      sources: demo ? ['catalogue', 'control-api'] : ['catalogue'],
      controlIds: controls.map(({ id }) => id),
      authorizedActions: demo ? ['read'] : undefined,
      expectedOutcomes: demo ? [demo.result] : undefined,
      presentation: combo
        ? { demoWorkflowId: workflowId, intro: combo.intro, outro: combo.outro }
        : { narration: false, demoWorkflowId: demo ? workflowId : undefined },
      workflows: demo ? [{
        id: workflowId, name: copy.name, description: copy.description, steps, expectedResult: demo.result,
      }] : undefined,
    };
    return { feature, demo, screenId, workflowId, controls, steps,
      commands: new Set([copy.name, ...(copy.aliases ?? [])].map(command)) };
  });
}

/** Configure approved explainers, read-only demos and narrated combinations with one host adapter. */
export function createConfiguredNavigator(options: NavigatorConfiguredOptions): NavigatorConfig {
  const { document, demos, explainers, combos, isAuthenticated, hasPermission, headers,
    onAccessChanged, onKnowledgeChanged, showPreview, canShowPreview, readHelpModule, manualNavigation,
    discover = true, providerFirst = false, voice = true, ...ui } = options;
  const entries = entriesFor(options);
  const endpoint = navigatorApiPath(ui.apiEndpoint);
  const base = createNavigatorProjectBridge({ endpoint, isAuthenticated, onAccessChanged, headers });
  const transport = createNavigatorHttpProviders({ endpoint, voiceInput: ui.voiceInput,
    automaticDemo: !!ui.automaticDemo, headers });
  const completionRevisions = new Map<string, number>();
  const pendingCompletions = new Map<string, NavigatorActionContext>();
  const completionKey = (sessionId: string, signal: string) => `${sessionId}\u0000${signal}`;
  const sameAction = (left: NavigatorActionContext, right: NavigatorActionContext) =>
    left.sessionId === right.sessionId && left.featureId === right.featureId &&
    left.workflowId === right.workflowId && left.stepId === right.stepId &&
    left.controlId === right.controlId && left.completionSignal === right.completionSignal &&
    left.previousRevision === right.previousRevision;
  const permitted = (key?: string) => isAuthenticated() && (!key || hasPermission?.(key) === true);
  const visible = (element: HTMLElement | null | undefined) =>
    element?.isConnected && element.getClientRects().length > 0 && element.tagName !== 'IFRAME';
  function find(root: Document | HTMLElement | null, target: NavigatorConfiguredTarget): HTMLElement | null {
    const candidates = target.selector === ':scope' && root?.nodeType === 1
      ? [root as HTMLElement] : Array.from(root?.querySelectorAll<HTMLElement>(target.selector) ?? []);
    const matches = candidates
      .filter((element) => visible(element) &&
        (!target.text || element.textContent?.trim() === target.text) &&
        (!target.contains || Array.from(element.querySelectorAll(target.contains.selector))
          .some((child) => child.textContent?.trim() === target.contains!.text)));
    return matches.length === 1 || target.first ? matches[0] ?? null : null;
  }
  type Entry = typeof entries[number];
  const available = ({ feature, demo }: Entry) => permitted(feature.permission) &&
    (!demo?.preview || (!!showPreview && (canShowPreview?.(demo.preview.id) ?? true))) &&
    (!demo?.availableWhen || !!find(document, demo.availableWhen));
  function workspace(demo: NavigatorConfiguredDemo): HTMLElement | null {
    if (demo.preview) return find(document, { selector: demo.preview.panel });
    const tab = demo.workspace && find(document, demo.workspace.tab);
    const panelId = tab?.getAttribute('aria-controls');
    return panelId && tab?.getAttribute('aria-selected') === 'true'
      ? find(document.getElementById(panelId), { selector: demo.workspace!.panel }) : null;
  }
  function target(demo: NavigatorConfiguredDemo, value: NavigatorConfiguredTarget) {
    if (value.scope === 'workspace') return find(workspace(demo), value);
    if (value.scope === 'dialog')
      return find(demo.dialog ? find(document, demo.dialog) : null, value);
    return find(document, value);
  }
  const observed = <T>(read: () => T | undefined, signal: AbortSignal): Promise<T> => {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const observer = new MutationObserver(check);
      const cleanup = () => {
        observer.disconnect();
        signal.removeEventListener('abort', abort);
      };
      const abort = () => { cleanup(); reject(signal.reason); };
      function check() {
        try {
          const result = read();
          if (result === undefined) return;
          cleanup();
          resolve(result);
        } catch (error) {
          cleanup();
          reject(error);
        }
      }
      signal.addEventListener('abort', abort, { once: true });
      observer.observe(document.body, { attributes: true, childList: true, subtree: true });
      check();
    });
  };
  const activePreview = () =>
    entries.find((entry) => entry.demo?.preview && available(entry) && workspace(entry.demo));

  function checkedStep(action: NavigatorActionContext) {
    const entry = entries.find(({ feature, workflowId }) =>
      feature.id === action.featureId && workflowId === action.workflowId);
    const index = entry?.steps.findIndex((step) => step.id === action.stepId &&
      step.controlId === action.controlId && step.completionSignal === action.completionSignal) ?? -1;
    if (!entry?.demo || index < 0 || !available(entry)) throw new Error('Unapproved Navigator demo action.');
    return { entry, demo: entry.demo, step: entry.demo.steps[index] };
  }
  const hostBridge: NavigatorHostBridge = {
    ...base,
    ...manualNavigation,
    onKnowledgeChanged,
    hasPermission: (permission) => permitted(permission),
    async loadKnowledge(signal) {
      signal.throwIfAborted();
      if (!isAuthenticated()) throw new Error('Navigator requires an authenticated session.');
      const source = discover ? await base.loadKnowledge(signal) : noKnowledge;
      const allowed = entries.filter(available);
      const owned = new Set(entries.map(({ feature }) => feature.id));
      const screens = new Map(source.screens.map((screen) => [screen.id, screen]));
      for (const entry of allowed) {
        if (entry.demo) screens.set(entry.screenId, {
          id: entry.screenId, name: entry.demo.preview ? entry.feature.name : 'Application workspace',
        });
      }
      return {
        ...source, screens: [...screens.values()],
        ...(ui.automatedTesting ? { automaticTest: true } : {}),
        controls: [...source.controls, ...allowed.flatMap(({ controls }) => controls)],
        features: [...source.features.filter(({ id }) => !owned.has(id)), ...allowed.map(({ feature }) => feature)],
      };
    },
    readContext: () => ({ screenId: activePreview()?.screenId ?? workspaceScreen }),
    async navigate(screenId, signal) {
      signal.throwIfAborted();
      const next = entries.find((entry) => entry.demo?.preview && entry.screenId === screenId);
      const previous = activePreview();
      if (!next) {
        if (previous?.demo) {
          showPreview?.(null);
          await observed(() => workspace(previous.demo!) ? undefined : true, signal);
        }
        return;
      }
      if (!next.demo?.preview || !available(next) || !showPreview) throw new Error('Preview unavailable.');
      showPreview(next.demo.preview.id);
      await observed(() => {
        if (!available(next)) throw new Error('Preview access changed.');
        return workspace(next.demo!) ? true : undefined;
      }, signal);
    },
    getControl(id) {
      const entry = entries.find(({ controls }) => controls.some((control) => control.id === id));
      if (!entry?.demo || !available(entry)) return null;
      const step = entry.demo.steps[entry.controls.findIndex((control) => control.id === id)];
      return target(entry.demo, step.target) ?? (step.opens ? target(entry.demo, step.opens) : null);
    },
    async execute(action, signal) {
      signal.throwIfAborted();
      const { demo, step } = checkedStep(action);
      const key = completionKey(action.sessionId, action.completionSignal);
      const revision = completionRevisions.get(key) || 0;
      if (revision !== action.previousRevision || pendingCompletions.has(key))
        throw new Error('The action completion context is stale.');
      if (step.opens && target(demo, step.opens))
        throw new Error('The expected destination was already visible before this action.');
      const control = target(demo, step.target);
      if (!control || control.matches(':disabled, [aria-disabled="true"], button[type="submit"], input[type="submit"], button[type="reset"]') ||
          (control instanceof HTMLButtonElement && control.form && control.type !== 'button') ||
          (ui.liveNavigationOnly && finalizesDemo(control)))
        throw new Error('The approved navigation control is unavailable.');
      if (control.matches('[role="tab"][aria-selected="true"]')) {
        pendingCompletions.set(key, { ...action });
        return;
      }
      if (step.opens?.scope === 'dialog' && demo.dialog &&
          find(document, { selector: demo.dialog.selector, first: true }))
        throw new Error('Another dialog is already open.');
      pendingCompletions.set(key, { ...action });
      try {
        control.click();
      } catch (error) {
        pendingCompletions.delete(key);
        throw error;
      }
    },
    readCompletionRevision(completionSignal, sessionId = '') {
      return completionRevisions.get(completionKey(sessionId, completionSignal)) || 0;
    },
    async waitForCompletion(action, signal) {
      const key = completionKey(action.sessionId, action.completionSignal);
      const pending = pendingCompletions.get(key);
      if (!pending || !sameAction(pending, action))
        throw new Error('No matching executed action is awaiting host verification.');
      try {
        return await observed(() => {
          const { demo, step } = checkedStep(action);
          const current = pendingCompletions.get(key);
          if (!current || !sameAction(current, action)) return undefined;
          if (!target(demo, step.opens ?? step.target)) return undefined;
          const revision = (completionRevisions.get(key) || 0) + 1;
          completionRevisions.set(key, revision);
          pendingCompletions.delete(key);
          return { signal: action.completionSignal, revision };
        }, signal);
      } finally {
        const current = pendingCompletions.get(key);
        if (current && sameAction(current, action)) pendingCompletions.delete(key);
      }
    },
  };
  return {
    ...ui, apiEndpoint: endpoint, hostBridge,
    presentation: { ...ui.presentation, demoOnExplain: true },
    providers: {
      ...transport, voice: voice ? transport.voice : undefined,
      brain: {
        async explain(input, signal) {
          const selection = input.selectedWorkflow;
          const requested = command(input.request);
          const scoped = new Set(input.features.map(({ id }) => id));
          const inScope = (candidate: Entry) => scoped.has(candidate.feature.id) || input.features.length !== 1;
          const exact = entries.filter((candidate) =>
            selection ? candidate.feature.id === selection.featureId :
              candidate.commands.has(requested) && (!available(candidate) || inScope(candidate)));
          let [entry] = exact.length === 1 ? exact : [];
          let assumed = false;
          const understanding = !selection
            ? understandNavigatorPrompt(input.request, entries.map(({ feature }) => feature), input.previousFeatureId)
            : undefined;
          let manualDecision: NavigatorBrainDecision | undefined;
          const askHost = () => transport.brain.explain({ ...input, context: {
            ...input.context, moduleName: safeText(readHelpModule?.(), 120),
          } }, signal);
          const explicitDemo = input.mode === 'demo' ||
            /\b(?:demo|demonstrate|show me|walk me through|dikhao|end to end)\b/i.test(input.request);
          const explanationOnly = /\b(?:without (?:a )?demo|(?:just|only|sirf) explain|explain only)\b/i.test(input.request);
          const embeddedDemos = !selection && explicitDemo && !explanationOnly
            ? entries.flatMap((candidate) => {
              if (!candidate.demo || !available(candidate) || !inScope(candidate)) return [];
              const score = Math.max(0, ...[...candidate.commands]
                .filter((alias) => alias && ` ${requested} `.includes(` ${alias} `))
                .map((alias) => alias.length));
              return score ? [{ candidate, score }] : [];
            }).sort((left, right) => right.score - left.score)
            : [];
          const embeddedDemo = embeddedDemos[0]?.score !== embeddedDemos[1]?.score
            ? embeddedDemos[0]?.candidate : undefined;
          const registeredDemo = exact.length === 1 && entry?.demo && available(entry)
            ? entry : embeddedDemo;
          const registeredDemoWorkflowId = registeredDemo?.feature.presentation?.demoWorkflowId;
          if (providerFirst && discover && !selection) {
            if (!registeredDemo || !registeredDemoWorkflowId || !explicitDemo || explanationOnly) return askHost();
            let context: NavigatorBrainDecision | undefined;
            try {
              context = await askHost();
            } catch {
              signal.throwIfAborted();
            }
            const contextFeature = input.features.find(({ id }) => id === context?.featureId);
            const sameFeature = contextFeature && command(contextFeature.name) === command(registeredDemo.feature.name);
            return {
              intent: 'workflow',
              featureId: registeredDemo.feature.id,
              workflowId: registeredDemoWorkflowId,
              explanation: sameFeature ? safeText(context?.explanation) ?? registeredDemo.feature.description
                : registeredDemo.feature.description,
              ...(sameFeature && safeText(context?.closing, 500) ? { closing: safeText(context?.closing, 500) } : {}),
            };
          }
          const innerOverview = /\b(?:all|every|inner|nested|sab|sare|saare|tamam)\s+(?:(?:inner|nested)\s+)?(?:tabs|views|sections|options|features)\b/i.test(input.request);
          if (!selection && discover && innerOverview) return askHost();
          if (!entry && !selection && !exact.length) {
            const alternatives = (understanding?.alternatives ?? [])
              .flatMap((id) => entries.find((candidate) => candidate.feature.id === id) ?? [])
              .filter((candidate) => inScope(candidate) && available(candidate));
            if (understanding?.clarificationRequired && alternatives.length > 1) {
              return { intent: 'clarification', explanation:
                `Did you mean ${alternatives.slice(0, 3).map(({ feature }) => feature.name).join(' or ')}?` };
            }
            const understood = understanding?.featureId && entries.find((candidate) =>
              candidate.feature.id === understanding.featureId && inScope(candidate) && available(candidate));
            if (understood) {
              entry = understood;
              assumed = true;
            }
          }
          if (!entry && !selection && !exact.length) {
            const nearby = entries.filter((candidate) => inScope(candidate) && available(candidate) &&
              [...candidate.commands].some((alias) => similarCommand(requested, alias)));
            if (nearby.length === 1) {
              [entry] = nearby;
              assumed = true;
            }
          }
          if (!entry) {
            if (selection || !discover) return { intent: 'unsupported', explanation: 'No matching configured feature is available.' };
            const decision = await askHost();
            const wantsDemo = input.mode === 'demo' || /\b(?:demo|demonstrate|show me|walk me through|dikhao)\b/i.test(input.request);
            const topic = decision.manualGrounded && wantsDemo && safeText(decision.manualTopic, 140);
            if (topic && decision.intent !== 'clarification' && decision.intent !== 'unsupported') {
              const phrase = ` ${command(topic)} `;
              const ranked = entries.filter((item) => item.demo && available(item) &&
                manualPathMatches(item.demo, decision.manualPath)).map((item) => ({ item,
                score: Math.max(0, ...[...item.commands].filter((alias) => alias && phrase.includes(` ${alias} `))
                  .map((alias) => alias.length)),
              })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
              if (ranked[0] && ranked[0].score !== ranked[1]?.score) entry = ranked[0].item;
            }
            if (!entry) {
              if (decision.intent !== 'explanation') return decision;
              const feature = input.features.find(({ id }) => id === decision.featureId);
              if (!feature) return decision;
              const candidates = entries.filter((candidate) => candidate.commands.has(command(feature.name)));
              if (candidates.length !== 1) return decision;
              [entry] = candidates;
            }
            manualDecision = decision;
          }
          if (!available(entry) || (selection && (!entry.demo || entry.workflowId !== selection.workflowId))) {
            return { intent: entry.demo?.typedDemo && !selection && permitted(entry.feature.permission) ? 'clarification' : 'unsupported',
              explanation: (!entry.demo?.typedDemo || permitted(entry.feature.permission) ? entry.demo?.deniedMessage : undefined) ??
              'This feature is unavailable in your current app session.' };
          }
          const exactTitle = entry.demo && ui.navigateNamedTabs && requested === command(entry.feature.name);
          const namedDemo = (entry.demo?.preview || entry.demo?.typedDemo || exactTitle) &&
            !/^\s*(?:explain|what|where|tell me|how)\b/i.test(input.request);
          if (!selection && exact.length === 1 && entry.feature.presentation?.demoWorkflowId &&
              (namedDemo || (input.manualKnowledge && explicitDemo)) && !explanationOnly) {
            return { intent: 'workflow', explanation: entry.feature.description, featureId: entry.feature.id,
              workflowId: entry.feature.presentation.demoWorkflowId };
          }
          if (!selection && discover && input.manualKnowledge && !manualDecision) {
            manualDecision = await askHost();
            if (manualDecision.intent === 'clarification') return manualDecision;
          }
          const manualText = manualDecision?.manualGrounded ? safeText(manualDecision.explanation) : undefined;
          const pathConflict = !!(entry.demo && manualDecision?.manualPath?.length &&
            !manualPathMatches(entry.demo, manualDecision.manualPath));
          return {
            intent: selection ? 'workflow' : assumed || pathConflict ? 'recommendation' : 'explanation',
            explanation: manualText ?? entry.feature.description,
            ...(manualText ? { manualGrounded: true, manualSources: manualDecision?.manualSources,
              manualPath: manualDecision?.manualPath } : {}),
            featureId: entry.feature.id,
            workflowId: selection || assumed ? entry.workflowId : undefined,
          };
        },
      },
    },
  };
}
