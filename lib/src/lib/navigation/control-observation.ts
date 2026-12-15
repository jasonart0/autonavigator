import type {
  NavigatorControlState, NavigatorHostBridge, NavigatorKnowledge, NavigatorObservation,
} from '../core/contracts';
import { permitted } from '../core/policy';

const attributes = [
  'id', 'data-navigator-id', 'class', 'style', 'hidden', 'inert', 'disabled', 'required',
  'role', 'type', 'open', 'aria-hidden', 'aria-disabled', 'aria-selected', 'aria-expanded',
  'aria-current', 'aria-required',
];
const rolePattern = /^(?:button|checkbox|combobox|dialog|form|grid|group|link|listbox|menu|menuitem|option|popup|radio|radiogroup|region|searchbox|slider|spinbutton|switch|tab|table|tablist|tabpanel|textbox)$/;
const inputType = /^(?:button|checkbox|color|date|datetime-local|email|file|hidden|month|number|password|radio|range|reset|search|submit|tel|text|time|url|week)$/;

/** Observe state on controls from the authorized registry. Never read DOM text, values or raw markup. */
export function observeNavigatorControls(host: NavigatorHostBridge, observation: NavigatorObservation, signal: AbortSignal) {
  let registry: NavigatorKnowledge['controls'] = [];
  let byScreen = new Map<string, NavigatorKnowledge['controls'][number][]>();
  let scope: HTMLElement | null = null;
  let screenId: string | undefined;
  let states: NavigatorControlState[] = [];
  let signature: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let observer: MutationObserver | undefined;

  function refresh() {
    if (signal.aborted) return;
    const authenticated = host.isAuthenticated();
    const root = authenticated ? observation.root() : null;
    if (root !== scope) {
      observer?.disconnect();
      scope = root;
      const Mutation = root?.ownerDocument.defaultView?.MutationObserver;
      if (root && Mutation) {
        observer = new Mutation((records) => {
          if (timer !== undefined || records.every(({ target }) =>
            target instanceof Element && !!target.closest('[data-auto-navigator]'))) return;
          timer = setTimeout(() => {
            timer = undefined;
            refresh();
          }, 16);
        });
        observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: attributes });
      }
    }
    screenId = authenticated ? host.readContext().screenId : undefined;
    states = [];
    for (const item of (screenId && scope ? byScreen.get(screenId) : undefined) ?? []) {
      if (!permitted(host, item.permission)) continue;
      const element = host.getControl(item.id);
      if (!element?.isConnected || !scope?.contains(element) || element.closest('[data-auto-navigator]')) continue;
      const role = element.getAttribute('role') || element.localName;
      const type = element.localName === 'input' ? (element as HTMLInputElement).type : undefined;
      states.push({
        id: item.id,
        visible: element.getClientRects().length > 0 &&
          !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
          element.ownerDocument.defaultView?.getComputedStyle(element).visibility !== 'hidden',
        disabled: element.matches(':disabled, [aria-disabled="true"]'),
        selected: element.matches('[role="tab"][aria-selected="true"], a[aria-current="page"], [data-auto-navigator-view][aria-current="true"]'),
        expanded: element.matches('[open], [aria-expanded="true"]'),
        required: element.matches('[required], [aria-required="true"]'),
        ...(rolePattern.test(role) ? { role } : {}),
        ...(type && inputType.test(type) ? { inputType: type } : {}),
      });
    }
    const next = JSON.stringify([screenId, states]);
    if (signature !== next) {
      signature = next;
      observation.onChange?.(screenId, states.map((state) => ({ ...state })));
    }
  }

  signal.addEventListener('abort', () => {
    observer?.disconnect();
    if (timer !== undefined) clearTimeout(timer);
    scope = null;
    states = [];
    byScreen.clear();
  }, { once: true });
  return {
    update(knowledge: NavigatorKnowledge) {
      if (signal.aborted) return;
      if (registry !== knowledge.controls) {
        registry = knowledge.controls;
        byScreen = new Map();
        const counts = new Map<string, number>();
        for (const { id } of registry) counts.set(id, (counts.get(id) ?? 0) + 1);
        for (const control of registry) {
          if (counts.get(control.id) !== 1) continue;
          const group = byScreen.get(control.screenId);
          if (group) group.push(control);
          else byScreen.set(control.screenId, [control]);
        }
      }
      refresh();
    },
    refresh,
    visibleIds: () => states.flatMap(({ visible, id }) => visible ? [id] : []),
  };
}
