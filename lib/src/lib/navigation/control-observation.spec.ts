import { expect, it, vi } from 'vitest';
import type { NavigatorHostBridge, NavigatorKnowledge } from '../core/contracts';
import { observeNavigatorControls } from './control-observation';

it('observes registered controls added, changed and removed at the same URL while ignoring form values', async () => {
  const root = document.body.appendChild(document.createElement('main'));
  const browserPath = document.location.href;
  const signal = new AbortController();
  const change = vi.fn();
  const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects')
    .mockReturnValue({ length: 1 } as DOMRectList);
  const knowledge: NavigatorKnowledge = {
    version: '1', modules: [], features: [], screens: [{ id: 'settings', name: 'Settings' }],
    controls: [{ id: 'setting', screenId: 'settings', label: 'Synthetic setting' }],
  };
  const host: NavigatorHostBridge = {
    isAuthenticated: () => true, hasPermission: () => true, sanitizeRequest: (request) => request,
    loadKnowledge: async () => knowledge, readContext: () => ({ screenId: 'settings' }),
    getControl: (id) => root.querySelector('#' + id),
  };
  try {
    const observation = observeNavigatorControls(host, { root: () => root, onChange: change }, signal.signal);
    observation.update(knowledge);
    expect(observation.visibleIds()).toEqual([]);
    root.innerHTML = '<form><input id="setting" type="text" required value="PRIVATE_SENTINEL"></form>';
    await vi.waitFor(() => expect(observation.visibleIds()).toEqual(['setting']));
    expect(change).toHaveBeenLastCalledWith('settings', [{
      id: 'setting', visible: true, disabled: false, required: true, expanded: false,
      selected: false, inputType: 'text',
    }]);
    root.querySelector('input')!.disabled = true;
    await vi.waitFor(() => expect(change.mock.lastCall?.[1][0].disabled).toBe(true));
    root.querySelector('input')!.value = 'ANOTHER_PRIVATE_SENTINEL';
    expect(JSON.stringify(change.mock.calls)).not.toContain('PRIVATE_SENTINEL');
    root.replaceChildren();
    await vi.waitFor(() => expect(observation.visibleIds()).toEqual([]));
    expect(document.location.href).toBe(browserPath);
    const count = change.mock.calls.length;
    signal.abort();
    observation.update(knowledge);
    root.innerHTML = '<button id="setting">Synthetic setting</button>';
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(change).toHaveBeenCalledTimes(count);
  } finally {
    signal.abort();
    root.remove();
    rects.mockRestore();
  }
});
