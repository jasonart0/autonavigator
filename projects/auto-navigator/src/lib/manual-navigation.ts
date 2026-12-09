import { bounded } from './runtime';
import { safeText } from './policy';
import type { NavigatorHostBridge } from './contracts';

interface ManualNavigation {
  document: Document;
  root(): HTMLElement | null;
  workspace(): HTMLElement | null;
  signal: AbortSignal;
  authorized(): boolean;
  describe?: NavigatorHostBridge['describeManualNavigationControl'];
  execute?: NavigatorHostBridge['executeManualNavigation'];
  semanticTabs?: boolean;
  whenReady<T>(operation: () => T): Promise<Awaited<T>>;
  present(control: HTMLElement, instruction: string, index: number): void;
  say(text: string): Promise<void>;
  refresh?(): void;
}

const navigationTab = '[role="tab"][aria-controls][aria-selected]';
const approvedView = '[data-auto-navigator-view][aria-controls][aria-current]';
const viewScope = '[data-auto-navigator-view-scope]';
const blocked = 'dialog[open], [role="dialog"][aria-modal="true"], .modal.show';
const normalize = (label: string) => label.normalize('NFKC').trim().toLowerCase()
  .replace(/^(?:click|open|select|choose)\s+/, '').replace(/\s*\([^)]*\)\s*$/, '')
  .replace(/\s+tab$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function visible(element: HTMLElement): boolean {
  return element.isConnected && element.getClientRects().length > 0 &&
    !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    element.ownerDocument.defaultView?.getComputedStyle(element).visibility !== 'hidden';
}

function findTab(roots: readonly (HTMLElement | null)[], label: string, run: ManualNavigation): HTMLElement | undefined {
  const candidates = new Set<HTMLElement>();
  const variants = new Set<HTMLElement>();
  for (const root of roots) {
    if (!root || !visible(root)) continue;
    for (const element of root.querySelectorAll<HTMLElement>(`${navigationTab}, ${approvedView}`)) {
      const group = element.matches(approvedView) ? element.closest(viewScope) : element.closest('[role="tablist"]');
      if (!visible(element) || !group ||
          element.closest('form, table, [role="grid"], [role="dialog"]') ||
          element.matches(':disabled, [aria-disabled="true"]') ||
          !/^(?:A|BUTTON)$/.test(element.tagName)) continue;
      if (element instanceof HTMLButtonElement && element.type !== 'button') continue;
      if (element instanceof HTMLAnchorElement &&
          (element.hasAttribute('download') || (element.target && element.target !== '_self') ||
            (element.href && element.origin !== element.ownerDocument.location?.origin))) continue;
      if (element.matches(approvedView)) {
        const destination = element.ownerDocument.getElementById(element.getAttribute('aria-controls') ?? '');
        if (!destination || !group.contains(destination)) continue;
      }
      const mapping = run.describe?.(element);
      const registered = mapping && /^[a-zA-Z0-9_-]{1,80}$/.test(mapping.id);
      const name = registered ? mapping.label : run.semanticTabs && element.matches(navigationTab)
        ? element.getAttribute('aria-label') || element.textContent : undefined;
      const text = normalize(safeText(name, 140) ?? '');
      if (text && text === label) candidates.add(element);
      else if (text && (text === `${label}s` || label === `${text}s`)) variants.add(element);
    }
  }
  const matches = candidates.size ? candidates : variants;
  return matches.size === 1 ? matches.values().next().value : undefined;
}

function panelFor(tab: HTMLElement): HTMLElement | undefined {
  const id = tab.getAttribute('aria-controls');
  const panel = id ? tab.ownerDocument.getElementById(id) : null;
  if (!panel || !visible(panel)) return undefined;
  if (tab.matches(approvedView)) {
    return tab.getAttribute('aria-current') === 'true' && tab.closest(viewScope)?.contains(panel)
      ? panel : undefined;
  }
  return tab.getAttribute('aria-selected') === 'true' && panel.getAttribute('role') === 'tabpanel' ? panel : undefined;
}

function waitForPanel(tab: HTMLElement, signal: AbortSignal): Promise<HTMLElement> {
  return bounded(signal, (cancel) => new Promise((resolve, reject) => {
    const cleanup = () => {
      observer.disconnect();
      cancel.removeEventListener('abort', abort);
    };
    const abort = () => { cleanup(); reject(cancel.reason); };
    const check = () => {
      const panel = panelFor(tab);
      if (panel) { cleanup(); resolve(panel); }
    };
    const observer = new MutationObserver(check);
    observer.observe(tab.ownerDocument.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['aria-selected', 'aria-current', 'hidden', 'aria-hidden', 'class'] });
    cancel.addEventListener('abort', abort, { once: true });
    if (cancel.aborted) abort();
    else check();
  }), 3000);
}

/** Manual text selects an exact, visible navigation tab. The live DOM must prove each destination. */
export async function runManualNavigation(run: ManualNavigation, path: readonly string[]): Promise<string | undefined> {
  const labels = path.flatMap((value) => safeText(value, 140) || []).filter((label) =>
    !/^(?:left menu|main menu|main navigation|navigation menu)$/i.test(label));
  let panel: HTMLElement | undefined;
  const roots = () => panel ? [panel] : [run.root(), run.workspace()];
  const canProceed = () => run.authorized() && ![...run.document.querySelectorAll<HTMLElement>(blocked)].some(visible);
  const find = (label: string) => findTab(roots(), label, run);
  const inner = labels.length > 1 && findTab([run.workspace()], normalize(labels.at(-1)!), run);
  // The host's active workspace can already contain the requested record's approved inner view.
  const start = inner && inner.matches(approvedView) ? labels.length - 1 : 0;
  for (let index = start; index < labels.length; index++) {
    const label = labels[index];
    const key = normalize(label);
    if (!key || !canProceed() || /\b(?:save|submit|delete|send|sign|print|fax|export|merge|upload|logout|record|transcribe)\b/i.test(key)) return label;
    const tab = find(key);
    const following = labels[index + 1];
    // An already-open record can expose the next exact tab without Navigator touching any record row.
    if (!tab && following && /^(?:search and select patient|search select patient)$/.test(key) &&
        find(normalize(following))) continue;
    if (!tab) return label;
    const reached = panelFor(tab);
    if (reached) { panel = reached; continue; }
    const picked = tab;
    const text = `Next, go to ${label.replace(/\.$/, '')}.`;
    await run.whenReady(() => run.present(picked, text, index + 1));
    await run.say(text);
    try {
      const executed = await bounded(run.signal, (cancel) => run.whenReady(async () => {
        if (!canProceed() || find(key) !== picked) return false;
        cancel.throwIfAborted();
        if (panelFor(picked)) return true;
        const mapping = run.describe?.(picked);
        if (mapping && /^[a-zA-Z0-9_-]{1,80}$/.test(mapping.id) && run.execute)
          await run.execute(mapping.id, cancel);
        else if (run.semanticTabs && picked.matches(navigationTab))
          picked.click();
        else return false;
        return true;
      }));
      if (!executed) return label;
      panel = await waitForPanel(picked, run.signal);
      run.refresh?.();
    }
    catch { run.signal.throwIfAborted(); return label; }
  }
  return undefined;
}
