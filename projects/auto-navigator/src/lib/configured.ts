import type {
  NavigatorActionContext,
  NavigatorConfig,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorStep,
} from './contracts';
import { createNavigatorHttpProviders, navigatorApiPath } from './http-providers';
import { createNavigatorProjectBridge } from './project-bridge';
import { safeText } from './policy';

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
  showPreview?(id: string | null): void;
  /** Keep source-based help for features outside the three config lists. Defaults to true. */
  discover?: boolean;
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
    .replace(/(?: works?| feature| module| tab| ka demo| demo| tutorial| walkthrough| dikhao| explain karo| from start to finish| start to end| end to end| without (?:a )?demo| please)+$/, '');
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
    })) ?? [];
    const steps: NavigatorStep[] = demo?.steps.map((step, index) => ({
      id: step.id, screenId, controlId: controls[index].id, instruction: step.instruction,
      completionSignal: copy.id + '-complete-' + index,
      permission: copy.permission, risk: 'read', allowDemo: true,
    })) ?? [];
    const feature: NavigatorFeature = {
      id: copy.id, name: copy.name, description: copy.description, keywords: copy.aliases,
      permission: copy.permission,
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
    onAccessChanged, showPreview, discover = true, voice = true, ...ui } = options;
  const entries = entriesFor(options);
  const endpoint = navigatorApiPath(ui.apiEndpoint);
  const base = createNavigatorProjectBridge({ endpoint, isAuthenticated, onAccessChanged, headers });
  const transport = createNavigatorHttpProviders({ endpoint, voiceInput: ui.voiceInput,
    automaticDemo: !!ui.automaticDemo, headers });
  let revision = 0;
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
    (!demo?.preview || !!showPreview) &&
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
      if (!step.opens || target(demo, step.opens)) return;
      const control = target(demo, step.target);
      if (!control || control.matches(':disabled, [aria-disabled="true"], button[type="submit"], input[type="submit"], button[type="reset"]') ||
          (control instanceof HTMLButtonElement && control.form && control.type !== 'button'))
        throw new Error('The approved navigation control is unavailable.');
      if (control.matches('[role="tab"][aria-selected="true"]')) return;
      if (step.opens.scope === 'dialog' && demo.dialog &&
          find(document, { selector: demo.dialog.selector, first: true }))
        throw new Error('Another dialog is already open.');
      control.click();
    },
    readCompletionRevision: () => revision,
    async waitForCompletion(action, signal) {
      return observed(() => {
        const { demo, step } = checkedStep(action);
        if (target(demo, step.opens ?? step.target)) {
          return { signal: action.completionSignal, revision: ++revision };
        }
        return undefined;
      }, signal);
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
          let entry = entries.find((candidate) =>
            selection ? candidate.feature.id === selection.featureId :
              candidate.commands.has(requested) && (!available(candidate) ||
                scoped.has(candidate.feature.id) || input.features.length !== 1));
          if (!entry) {
            if (selection || !discover) return { intent: 'unsupported', explanation: 'No matching configured feature is available.' };
            const decision = await transport.brain.explain(input, signal);
            if (decision.intent !== 'explanation') return decision;
            const feature = input.features.find(({ id }) => id === decision.featureId);
            if (!feature) return decision;
            const candidates = entries.filter((candidate) => candidate.commands.has(command(feature.name)));
            if (candidates.length !== 1) return decision;
            [entry] = candidates;
          }
          if (!available(entry) || (selection && (!entry.demo || entry.workflowId !== selection.workflowId))) {
            return { intent: 'unsupported', explanation: entry.demo?.deniedMessage ??
              'This feature is unavailable in your current app session.' };
          }
          return {
            intent: selection ? 'workflow' : 'explanation',
            explanation: entry.feature.description,
            featureId: entry.feature.id,
            workflowId: selection ? entry.workflowId : undefined,
          };
        },
      },
    },
  };
}
