import type { NavigatorFeature, NavigatorHostBridge, NavigatorStep } from 'auto-navigator';
import { moduleDemoLines, type EhrModuleDemo } from './module-demos.mjs';

export const ehrNavigationScreen = 'ehr-main-navigation';
export const moduleFeatureId = (demo: EhrModuleDemo) => 'ehr-module-' + demo.id;
export const moduleWorkflowId = (demo: EhrModuleDemo) => 'ehr-tour-' + demo.id;

export function withModuleDemos(
  bridge: NavigatorHostBridge,
  document: Document,
  demos: readonly EhrModuleDemo[],
  hasTaskPermission: (permission: string) => boolean = () => false,
  showPreview?: (id: string | null) => void,
): NavigatorHostBridge {
  let revision = 0;
  const visible = (element: HTMLElement | null | undefined): HTMLElement | null =>
    element?.getClientRects().length ? element : null;
  const permitted = (demo: EhrModuleDemo) =>
    bridge.isAuthenticated() && (!demo.permission || hasTaskPermission(demo.permission));
  const tab = (demo: EhrModuleDemo) => {
    if (!permitted(demo)) return null;
    const candidates = document.querySelectorAll<HTMLElement>(
      'nav-main .main-left-nav > ul > li > a[role="tab"]:not([aria-disabled="true"])',
    );
    const link = Array.from(candidates).find((candidate) =>
      candidate.querySelector(':scope > span:last-child')?.textContent?.trim() === demo.tab &&
      visible(candidate),
    );
    return link ?? null;
  };
  const panel = (demo: EhrModuleDemo) => {
    if (demo.preview) {
      return permitted(demo) ? visible(document.querySelector<HTMLElement>(demo.panel)) : null;
    }
    const link = tab(demo);
    const panelId = link?.getAttribute('aria-controls');
    if (!panelId || link?.getAttribute('aria-selected') !== 'true') return null;
    return visible(document.getElementById(panelId)?.querySelector<HTMLElement>(demo.panel));
  };
  const dialog = (demo: EhrModuleDemo) => demo.dialog
    ? visible(document.querySelector<HTMLElement>(demo.dialog)) : null;
  const taskControl = (demo: EhrModuleDemo, selector: string, text?: string) => {
    const workspace = panel(demo);
    if (!workspace) return null;
    for (const element of (dialog(demo) ?? workspace).querySelectorAll<HTMLElement>(selector)) {
      if (visible(element) && (!text || element.textContent?.trim() === text)) return element;
    }
    return null;
  };

  const entries = demos.map((demo) => {
    const copy = moduleDemoLines(demo);
    const prefix = moduleWorkflowId(demo);
    const screenId = demo.preview ? prefix + '-preview' : ehrNavigationScreen;
    const detailSteps = demo.steps ?? [];
    const steps: NavigatorStep[] = [
      {
        id: prefix + '-open', controlId: prefix + '-tab', screenId,
        completionSignal: prefix + '-opened', instruction: copy.open, risk: 'read', allowDemo: true,
      },
      ...(detailSteps.length ? detailSteps.map(({ instruction }, index): NavigatorStep => ({
        id: prefix + '-detail-' + index, controlId: prefix + '-detail-control-' + index,
        screenId, completionSignal: prefix + '-detail-ready-' + index,
        instruction, risk: 'read', allowDemo: true,
      })) : [{
        id: prefix + '-explain', controlId: prefix + '-panel', screenId,
        completionSignal: prefix + '-reviewed', instruction: copy.overview, risk: 'read' as const, allowDemo: true,
      }]),
    ];
    const feature: NavigatorFeature = {
      id: moduleFeatureId(demo), name: demo.name, description: copy.description,
      keywords: demo.aliases, permission: demo.permission,
      presentation: { intro: copy.intro, outro: copy.outro, demoWorkflowId: prefix },
      workflows: [{ id: prefix, name: demo.name + ' live tour', description: copy.description,
        steps, expectedResult: copy.result }],
    };
    return { demo, feature, prefix, steps, detailSteps, screenId };
  });
  const control = (entry: typeof entries[number], index: number) => {
    if (index === 0) return entry.demo.preview ? panel(entry.demo) : tab(entry.demo);
    const detail = entry.detailSteps[index - 1];
    return detail ? taskControl(entry.demo, detail.selector, detail.text) : panel(entry.demo);
  };
  function observeUntil<T>(read: () => T | undefined, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const observer = new MutationObserver(check);
      const cleanup = () => {
        observer.disconnect();
        signal.removeEventListener('abort', abort);
      };
      const abort = () => {
        cleanup();
        reject(signal.reason);
      };
      function check() {
        const result = read();
        if (result === undefined) return;
        cleanup();
        resolve(result);
      }
      signal.addEventListener('abort', abort, { once: true });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
      check();
    });
  }

  return {
    ...bridge,
    hasPermission(permission) {
      return demos.some((demo) => demo.permission === permission)
        ? hasTaskPermission(permission) : bridge.hasPermission(permission);
    },
    async loadKnowledge(signal) {
      const knowledge = await bridge.loadKnowledge(signal);
      const available = entries.filter(({ demo }) =>
        demo.preview ? showPreview && permitted(demo) : tab(demo));
      if (!available.length) return knowledge;
      const screens = [...knowledge.screens];
      for (const { demo, screenId } of available) {
        if (!screens.some(({ id }) => id === screenId)) {
          screens.push({ id: screenId, name: demo.preview ? demo.name : 'EHR main navigation' });
        }
      }
      return {
        ...knowledge,
        screens,
        controls: [...knowledge.controls, ...available.flatMap(({ demo, screenId, steps, detailSteps }) =>
          steps.map((step, index) => ({
            id: step.controlId, screenId,
            label: index === 0 ? demo.tab : detailSteps[index - 1]?.label ?? demo.name + ' workspace',
          })))],
        features: [...knowledge.features, ...available.map(({ feature }) => feature)],
      };
    },
    readContext() {
      const activePreview = entries.find(({ demo }) => demo.preview && panel(demo));
      if (activePreview) return { screenId: activePreview.screenId };
      return entries.some(({ demo }) => tab(demo)) ? { screenId: ehrNavigationScreen } : bridge.readContext();
    },
    async navigate(screenId, signal) {
      signal.throwIfAborted();
      const preview = entries.find((entry) => entry.demo.preview && entry.screenId === screenId);
      if (!preview) {
        const active = entries.find(({ demo }) => demo.preview && panel(demo));
        if (active) {
          showPreview?.(null);
          await observeUntil(() => panel(active.demo) ? undefined : true, signal);
        }
        return bridge.navigate?.(screenId, signal);
      }
      if (!showPreview || !permitted(preview.demo)) throw new Error('Preview unavailable.');
      showPreview(preview.demo.id);
      await observeUntil(() => panel(preview.demo) ? true : undefined, signal);
    },
    getControl(id) {
      const entry = entries.find(({ steps }) => steps.some(({ controlId }) => controlId === id));
      if (!entry) return bridge.getControl(id);
      return control(entry, entry.steps.findIndex(({ controlId }) => controlId === id));
    },
    async execute(action, signal) {
      const entry = entries.find(({ prefix }) => prefix === action.workflowId);
      if (!entry) return bridge.execute?.(action, signal);
      signal.throwIfAborted();
      const index = entry.steps.findIndex((step) => step.id === action.stepId &&
        step.controlId === action.controlId && step.completionSignal === action.completionSignal);
      const target = index < 0 ? null : control(entry, index);
      if (!target || action.featureId !== entry.feature.id) throw new Error('Module tour unavailable.');
      if (index === 0 && !entry.demo.preview && target.getAttribute('aria-selected') !== 'true') target.click();
      const opens = entry.detailSteps[index - 1]?.opens;
      if (opens && !taskControl(entry.demo, opens) && !dialog(entry.demo)) {
        if (target.matches(':disabled, [aria-disabled="true"]')) throw new Error('Task control is disabled.');
        target.click();
      }
    },
    readCompletionRevision(name) {
      return entries.some(({ steps }) => steps.some(({ completionSignal }) => completionSignal === name))
        ? revision : bridge.readCompletionRevision?.(name) ?? 0;
    },
    async waitForCompletion(action, signal) {
      const entry = entries.find(({ prefix }) => prefix === action.workflowId);
      if (!entry) return (await bridge.waitForCompletion?.(action, signal)) ?? null;
      signal.throwIfAborted();
      const index = entry.steps.findIndex((step) => step.id === action.stepId &&
        step.controlId === action.controlId && step.completionSignal === action.completionSignal);
      if (index < 0 || action.featureId !== entry.feature.id) return null;
      const detail = entry.detailSteps[index - 1];
      const firstDetail = entry.detailSteps[0];
      const ready = () => {
        if (detail?.opens) return taskControl(entry.demo, detail.opens);
        if (detail) return control(entry, index);
        return firstDetail ? control(entry, 1) : panel(entry.demo);
      };
      return observeUntil(() => {
        if (!control(entry, 0)) return null;
        if (ready()) return { signal: action.completionSignal, revision: ++revision };
      }, signal);
    },
  };
}
