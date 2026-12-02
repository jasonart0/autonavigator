import type { NavigatorFeature, NavigatorHostBridge, NavigatorStep } from 'auto-navigator';
import { moduleDemoLines, type EhrModuleDemo } from './module-demos.mjs';

export const ehrNavigationScreen = 'ehr-main-navigation';
export const moduleFeatureId = (demo: EhrModuleDemo) => 'ehr-module-' + demo.id;
export const moduleWorkflowId = (demo: EhrModuleDemo) => 'ehr-tour-' + demo.id;

export function withModuleDemos(
  bridge: NavigatorHostBridge,
  document: Document,
  demos: readonly EhrModuleDemo[],
): NavigatorHostBridge {
  let revision = 0;
  const visible = (element: HTMLElement | null | undefined): HTMLElement | null =>
    element?.getClientRects().length ? element : null;
  const tab = (demo: EhrModuleDemo) => {
    if (!bridge.isAuthenticated()) return null;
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
    const link = tab(demo);
    const panelId = link?.getAttribute('aria-controls');
    if (!panelId || link?.getAttribute('aria-selected') !== 'true') return null;
    return visible(document.getElementById(panelId)?.querySelector<HTMLElement>(demo.panel));
  };

  const entries = demos.map((demo) => {
    const copy = moduleDemoLines(demo);
    const prefix = moduleWorkflowId(demo);
    const steps: NavigatorStep[] = [
      {
        id: prefix + '-open', controlId: prefix + '-tab', screenId: ehrNavigationScreen,
        completionSignal: prefix + '-opened', instruction: copy.open, risk: 'read', allowDemo: true,
      },
      {
        id: prefix + '-explain', controlId: prefix + '-panel', screenId: ehrNavigationScreen,
        completionSignal: prefix + '-reviewed', instruction: copy.overview, risk: 'read', allowDemo: true,
      },
    ];
    const feature: NavigatorFeature = {
      id: moduleFeatureId(demo), name: demo.name, description: copy.description,
      keywords: demo.aliases,
      presentation: { intro: copy.intro, outro: copy.outro, demoWorkflowId: prefix },
      workflows: [{ id: prefix, name: demo.name + ' live tour', description: copy.description,
        steps, expectedResult: copy.result }],
    };
    return { demo, feature, prefix, steps };
  });

  return {
    ...bridge,
    async loadKnowledge(signal) {
      const knowledge = await bridge.loadKnowledge(signal);
      const available = entries.filter(({ demo }) => tab(demo));
      if (!available.length) return knowledge;
      return {
        ...knowledge,
        screens: knowledge.screens.some(({ id }) => id === ehrNavigationScreen) ? knowledge.screens :
          [...knowledge.screens, { id: ehrNavigationScreen, name: 'EHR main navigation' }],
        controls: [...knowledge.controls, ...available.flatMap(({ demo, steps }) => [
          { id: steps[0].controlId, screenId: ehrNavigationScreen, label: demo.tab },
          { id: steps[1].controlId, screenId: ehrNavigationScreen, label: demo.name + ' workspace' },
        ])],
        features: [...knowledge.features, ...available.map(({ feature }) => feature)],
      };
    },
    readContext() {
      return entries.some(({ demo }) => tab(demo)) ? { screenId: ehrNavigationScreen } : bridge.readContext();
    },
    getControl(id) {
      const entry = entries.find(({ steps }) => steps.some(({ controlId }) => controlId === id));
      if (!entry) return bridge.getControl(id);
      return id === entry.steps[0].controlId ? tab(entry.demo) : panel(entry.demo);
    },
    async execute(action, signal) {
      const entry = entries.find(({ prefix }) => prefix === action.workflowId);
      if (!entry) return bridge.execute?.(action, signal);
      signal.throwIfAborted();
      const valid = entry.steps.find((step) => step.id === action.stepId &&
        step.controlId === action.controlId && step.completionSignal === action.completionSignal);
      const link = tab(entry.demo);
      if (!valid || !link || action.featureId !== entry.feature.id) throw new Error('Module tour unavailable.');
      if (valid === entry.steps[0] && link.getAttribute('aria-selected') !== 'true') link.click();
    },
    readCompletionRevision(name) {
      return entries.some(({ steps }) => steps.some(({ completionSignal }) => completionSignal === name))
        ? revision : bridge.readCompletionRevision?.(name) ?? 0;
    },
    async waitForCompletion(action, signal) {
      const entry = entries.find(({ prefix }) => prefix === action.workflowId);
      if (!entry) return (await bridge.waitForCompletion?.(action, signal)) ?? null;
      signal.throwIfAborted();
      return new Promise((resolve, reject) => {
        const observer = new MutationObserver(check);
        const finish = () => {
          observer.disconnect();
          signal.removeEventListener('abort', abort);
        };
        const abort = () => {
          finish();
          reject(signal.reason);
        };
        function check() {
          if (!tab(entry!.demo)) {
            finish();
            resolve(null);
          } else if (panel(entry!.demo)) {
            finish();
            resolve({ signal: action.completionSignal, revision: ++revision });
          }
        }
        signal.addEventListener('abort', abort, { once: true });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true });
        check();
      });
    },
  };
}
