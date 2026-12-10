import type { NavigatorDemoProvider, NavigatorDemoRequest, NavigatorFeature } from '../core/contracts';
import { bounded } from '../core/runtime';
import { finalizesDemo } from '../core/policy';

type Action = NavigatorDemoRequest['controls'][number]['action'];
interface Candidate {
  element: HTMLElement;
  label: string;
  action: Action;
  sample?: string;
}

interface DemoRun {
  document: Document;
  signal: AbortSignal;
  authorized(): boolean;
  provider: NavigatorDemoProvider;
  approvedFeatures: readonly NavigatorFeature[];
  whenReady<T>(operation: () => T): Promise<Awaited<T>>;
  highlight(target: HTMLElement, instruction: string, step: number): void;
  clearHighlight(): void;
  say(text: string): Promise<void>;
  confirm(message: string): Promise<boolean>;
  stop(): void;
  draftOnly?: boolean;
}

const controlSelector = 'button, a[href], [role="tab"], [role="button"], input, textarea, select';
const deniedLabel = /\b(?:password|passphrase|log\s*out|sign\s*out|access token|api key|secret|credentials|credit card|card number|ssn)\b/i;
const clean = (text: string | null | undefined) => (text ?? '').trim().replace(/\s+/g, ' ');
const key = (text: string) => clean(text).normalize('NFKC').replace(/\s*[:*]+$/, '').toLowerCase();

function visible(element: HTMLElement): boolean {
  return element.isConnected && !!element.getClientRects().length &&
    !element.closest('[aria-hidden="true"], [inert], [hidden], [data-auto-navigator]') &&
    !element.matches(':disabled, [aria-disabled="true"]') &&
    element.ownerDocument.defaultView?.getComputedStyle(element).visibility !== 'hidden';
}

function sampleFor(field: HTMLInputElement | HTMLTextAreaElement, label: string): string | undefined {
  if (field instanceof HTMLTextAreaElement) return 'Sample notes for a Navigator demo.';
  switch (field.type) {
    case 'text':
    case 'search': return /\bfirst\b/i.test(label) ? 'Sample' : /\blast\b/i.test(label) ? 'Demo' : 'Sample Demo';
    case 'email': return 'navigator@example.invalid';
    case 'tel': return '2025550100';
    case 'url': return 'https://example.invalid';
    case 'date': return field.min || new Date().toISOString().slice(0, 10);
    case 'time': return field.min || '09:00';
    case 'number': return field.min || '1';
    default: return;
  }
}

function describe(element: HTMLElement, labels: ReadonlyMap<string, string>): Candidate | undefined {
  if (!visible(element)) return;
  const field = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ? element : undefined;
  const text = clean(element.getAttribute('aria-label') ||
    (field && (Array.from(field.labels ?? [], (label) => label.textContent).join(' ') || field.getAttribute('placeholder'))) ||
    (!field ? element.textContent : ''));
  const label = labels.get(key(text));
  if (!label || deniedLabel.test(label)) return;
  if (field instanceof HTMLSelectElement) {
    if (field.multiple || field.value) return;
    const option = Array.from(field.options).find((option) => option.value && !option.disabled &&
      !option.closest('optgroup[disabled]') && labels.has(key(option.text)));
    if (option) return { element, label, action: 'select', sample: option.value };
    return;
  }
  if (field) {
    if (field.value || field.readOnly || field.autocomplete === 'current-password') return;
    const sample = sampleFor(field, label);
    if (sample) return { element, label, action: 'fill', sample: field.maxLength >= 0 ? sample.slice(0, field.maxLength) : sample };
    return;
  }
  if (element instanceof HTMLAnchorElement &&
      (element.origin !== element.ownerDocument.location?.origin || (element.target && element.target !== '_self') ||
        element.hasAttribute('download'))) return;
  if (element instanceof HTMLButtonElement && element.type === 'submit' &&
      element.form && Array.from(element.form.elements).some((control) =>
        'validity' in control && !(control as HTMLInputElement).validity.valid)) return;
  return { element, label, action: 'click' };
}

function candidates(document: Document, labels: ReadonlyMap<string, string>, used: ReadonlySet<HTMLElement>): Candidate[] {
  const groups = new Map<string, Candidate[]>();
  const dialog = Array.from(document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"]')).filter(visible).at(-1);
  for (const element of (dialog ?? document).querySelectorAll<HTMLElement>(controlSelector)) {
    const candidate = describe(element, labels);
    if (!candidate) continue;
    const identity = `${candidate.action}:${candidate.label}`;
    const group = groups.get(identity) ?? [];
    group.push(candidate);
    groups.set(identity, group);
  }
  return [...groups.values()].flatMap((group) => group.length === 1 && !used.has(group[0].element) ? group : []);
}

function fingerprint(document: Document, labels: ReadonlyMap<string, string>): string {
  const alerts = [...document.querySelectorAll<HTMLElement>('[role="status"], [role="alert"]')]
    .filter(visible).map((element) => clean(element.textContent));
  // Live alerts stay in the browser. Only the fact that the screen changed is used.
  return JSON.stringify([document.location?.pathname, alerts,
    candidates(document, labels, new Set()).map(({ label, action, element }) => [label, action,
      element.getAttribute('aria-expanded'), element.getAttribute('aria-selected')])]);
}

function apply(candidate: Candidate): void {
  const { element, action, sample } = candidate;
  if (action === 'click') {
    element.click();
    return;
  }
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype :
    element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, sample);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function waitForChange(document: Document, signal: AbortSignal, changed: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (result: boolean) => {
      clearInterval(poll);
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      resolve(result);
    };
    const cancel = () => finish(false);
    const poll = setInterval(() => { if (document.defaultView && changed()) finish(true); }, 100);
    const timeout = setTimeout(cancel, 5000);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted || changed()) finish(!signal.aborted);
  });
}

/** Plans one observed action at a time. The provider never receives DOM content, credentials or values. */
export async function runAutomaticDemo(run: DemoRun, feature: NavigatorFeature, request: string): Promise<number> {
  const { document, signal } = run;
  const labels = new Map(run.approvedFeatures.map(({ name }) => [key(name), name]));
  const history: string[] = [];
  const used = new Set<HTMLElement>();
  const query = key(`${request} ${feature.name}`);
  const score = (label: string) => key(label).split(' ').reduce((sum, word) =>
    sum + Number(word.length > 2 && query.includes(word)), 0);
  const allowed = ({ action, element }: Candidate) => !run.draftOnly || action !== 'click' ||
    (element.matches('[role="tab"][aria-controls][aria-selected]') && !finalizesDemo(element));
  function check() {
    signal.throwIfAborted();
    if (!run.authorized()) throw new Error('The demo sandbox is no longer authorized.');
  }

  for (let step = 1; step <= 14; step++) {
    await run.whenReady(check);
    const available = candidates(document, labels, used)
      .filter(allowed)
      .sort((a, b) => score(b.label) - score(a.label)).slice(0, 48);
    if (!available.length) break;
    const controls = available.map(({ label, action }, index) => ({ id: `control-${index}`, label, action }));
    const choice = await bounded(signal, (abort) => run.provider.next({ featureId: feature.id,
      request, controls, completed: [...history] }, abort));
    if (choice.controlId === null) break;
    const candidate = available[controls.findIndex(({ id }) => id === choice.controlId)];
    if (!candidate || !choice.instruction) throw new Error('The selected demo control is unavailable.');
    const { element, label, action, sample } = candidate;
    const current = () => candidates(document, labels, used).find((item) => item.element === element &&
      item.label === label && item.action === action && item.sample === sample &&
      allowed(item));
    await run.whenReady(() => {
      check();
      if (!current()) throw new Error('The selected demo control changed.');
      run.highlight(element, choice.instruction!, step);
    });
    await run.say(choice.instruction);
    await run.whenReady(check);
    // Discovered labels do not carry an approved action risk classification.
    if (!(await run.confirm(`Allow Navigator to ${action} “${label}” in this sandbox?`))) {
      signal.throwIfAborted();
      run.stop();
      return history.length;
    }
    const before = await run.whenReady(() => {
      check();
      const verified = current();
      if (!verified) throw new Error('The selected demo control changed.');
      const snapshot = fingerprint(document, labels);
      apply(verified);
      return snapshot;
    });
    const changed = await waitForChange(document, signal, () => fingerprint(document, labels) !== before);
    check();
    await run.whenReady(run.clearHighlight);
    if (!changed) break;
    used.add(element);
    history.push(label);
  }
  return history.length;
}
