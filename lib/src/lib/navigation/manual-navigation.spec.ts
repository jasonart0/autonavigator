import { afterEach, expect, it, vi } from 'vitest';
import { runManualNavigation } from './manual-navigation';

function fixture(markup: string, semanticTabs = false) {
  const workspace = document.createElement('section');
  workspace.innerHTML = markup;
  document.body.append(workspace);
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
  const present = vi.fn();
  const say = vi.fn(async (_text: string) => {});
  return { workspace, present, say, run: (path: string[]) => runManualNavigation({
    document, root: () => workspace, workspace: () => workspace,
    signal: new AbortController().signal, authorized: () => true,
    semanticTabs,
    ...(semanticTabs ? {} : {
      describe: (control: HTMLElement) => ({ id: control.getAttribute('aria-controls')!, label: control.textContent ?? '' }),
      execute: (id: string) => workspace.querySelector<HTMLElement>(`[aria-controls="${id}"]`)?.click(),
    }),
    whenReady: (operation) => Promise.resolve(operation()), present, say,
  }, path) };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it.each([false, true])('verifies each nested panel with semantic mode %s', async (semanticTabs) => {
  const { workspace, run, say } = fixture(`
    <div role="tablist"><button id="main" type="button" role="tab" aria-controls="chart" aria-selected="false">Encounters</button></div>
    <section id="chart" role="tabpanel" hidden>
      <div role="tablist"><button id="inner" type="button" role="tab" aria-controls="notes" aria-selected="false">Notes</button></div>
      <section id="notes" role="tabpanel" hidden></section>
    </section>
  `, semanticTabs);
  for (const tab of workspace.querySelectorAll('button')) {
    tab.addEventListener('click', () => {
      tab.setAttribute('aria-selected', 'true');
      document.getElementById(tab.getAttribute('aria-controls')!)!.hidden = false;
    });
  }
  await expect(run(['Encounter', 'Notes'])).resolves.toBeUndefined();
  expect(say.mock.calls).toEqual([['Next, go to Encounter.'], ['Next, go to Notes.']]);
  expect(document.getElementById('notes')!.hidden).toBe(false);
  await expect(run(['Encounter', 'Notes'])).resolves.toBeUndefined();
  expect(say).toHaveBeenCalledTimes(2);
});

it('resumes from an already-open host-approved inner workspace', async () => {
  const { workspace, run, say } = fixture(`
    <div data-auto-navigator-view-scope>
      <button data-auto-navigator-view id="vitals-link" type="button" aria-controls="vitals" aria-current="false">Vitals</button>
      <section id="vitals"></section>
    </div>
  `);
  const control = workspace.querySelector('button')!;
  control.addEventListener('click', () => control.setAttribute('aria-current', 'true'));
  await expect(run(['Encounters', 'Open the encounter', 'Vitals'])).resolves.toBeUndefined();
  expect(say.mock.calls).toEqual([['Next, go to Vitals.']]);
  expect(control.getAttribute('aria-current')).toBe('true');
});

it('stops at record selection or ambiguous controls without clicking', async () => {
  const { workspace, run, present } = fixture(`
    <div role="tablist">
      <button type="button" role="tab" aria-controls="one" aria-selected="false">Encounters</button>
      <button type="button" role="tab" aria-controls="two" aria-selected="false">Encounters</button>
    </div>
  `);
  const clicked = vi.fn();
  workspace.addEventListener('click', clicked);
  await expect(run(['Search & Select Patient', 'Encounters'])).resolves.toBe('Search & Select Patient');
  await expect(run(['Encounters'])).resolves.toBe('Encounters');
  expect(clicked).not.toHaveBeenCalled();
  expect(present).not.toHaveBeenCalled();
});
