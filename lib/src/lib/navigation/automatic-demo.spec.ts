import { runAutomaticDemo } from './automatic-demo';
import type { NavigatorDemoProvider } from '../core/contracts';

const feature = (name: string) => ({ id: name.toLowerCase().replaceAll(' ', '-'), name, description: name });

afterEach(() => {
  document.querySelectorAll('[data-test-sandbox]').forEach((element) => element.remove());
  vi.restoreAllMocks();
});

function setupSandbox() {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.isConnected && !this.closest('[hidden]') ? [{ width: 100, height: 20 }] : []) as unknown as DOMRectList;
  });
  const sandbox = document.createElement('main');
  sandbox.dataset['testSandbox'] = '';
  document.body.append(sandbox);
  return sandbox;
}

it.each([true, false])('runs a synthetic demo using host-authorized values (submit approved: %s)', async (approveSubmit) => {
  const sandbox = setupSandbox();
  sandbox.innerHTML = `<button>Scheduler</button>
    <p>PRIVATE_FORM_VALUE</p><button>Delete</button><button>Delete</button>`;
  sandbox.querySelector('button')!.addEventListener('click', () => {
    sandbox.innerHTML = `<div role="dialog"><form>
      <label for="name">First Name *</label><input id="name" required>
      <button type="submit">Submit</button>
      </form></div>`;
    sandbox.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault();
      expect(sandbox.querySelector('input')?.value).toBe('SYNTHETIC_TEST_VALUE_001');
      sandbox.innerHTML = '<p role="status">Appointment confirmed</p>';
    });
  });
  const labels = ['Scheduler', 'First Name', 'Submit', 'Delete'].map(feature);
  const next = vi.fn<NavigatorDemoProvider['next']>(async ({ controls }) => {
    expect(controls.map(({ label }) => label)).not.toContain('Delete');
    expect(JSON.stringify(controls)).not.toMatch(/PRIVATE_FORM_VALUE|SYNTHETIC_TEST_VALUE_001/);
    const selected = controls[0];
    return { controlId: selected.id, instruction: `Use ${selected.label}.` };
  });
  const spoken = vi.fn(async () => {});
  const confirm = vi.fn(async (message: string) => approveSubmit || !message.includes('Submit'));
  const stop = vi.fn();
  const options = { document, authorized: () => true,
    signal: new AbortController().signal, approvedFeatures: labels, provider: { next },
    whenReady: async <T>(operation: () => T): Promise<Awaited<T>> => await operation(),
    highlight: vi.fn(), clearHighlight: vi.fn(), say: spoken, confirm, stop,
    resolveValue: async () => 'SYNTHETIC_TEST_VALUE_001',
  };
  expect(await runAutomaticDemo(options, labels[0], 'Demo Scheduler')).toBe(approveSubmit ? 3 : 2);
  expect(stop).toHaveBeenCalledTimes(approveSubmit ? 0 : 1);
  expect(sandbox.textContent?.includes('Appointment confirmed')).toBe(approveSubmit);
  expect(confirm).toHaveBeenCalledTimes(3);
  expect(spoken.mock.calls.flat()).toEqual(['Use Scheduler.', 'Use First Name.', 'Use Submit.']);
});

it('does not invent draft form values or offer a finalizing button without a host data provider', async () => {
  const sandbox = setupSandbox();
  sandbox.innerHTML = `<form><label for="draft-name">First Name</label><input id="draft-name">
    <button type="button" aria-label="Continue">Save</button></form>`;
  const commit = vi.fn();
  sandbox.querySelector('button')!.addEventListener('click', commit);
  const next = vi.fn<NavigatorDemoProvider['next']>(async ({ controls }) => {
    expect(controls).toEqual([]);
    return { controlId: null };
  });
  const labels = ['First Name', 'Continue'].map(feature);
  expect(await runAutomaticDemo({ document, authorized: () => true, draftOnly: true,
    signal: new AbortController().signal, approvedFeatures: labels, provider: { next },
    whenReady: async <T>(operation: () => T): Promise<Awaited<T>> => await operation(),
    highlight: vi.fn(), clearHighlight: vi.fn(), say: async () => {},
    confirm: async () => true, stop: vi.fn(),
  }, labels[0], 'Demo the draft')).toBe(0);
  expect(sandbox.querySelector('input')!.value).toBe('');
  expect(commit).not.toHaveBeenCalled();
});

it('fills validated fields and selects options only with host-authorized values', async () => {
  const sandbox = setupSandbox();
  sandbox.innerHTML = `<form>
    <label for="date">Appointment Date</label><input id="date" type="date" required>
    <label for="type">Appointment Type</label><select id="type" required>
      <option value="">Choose</option><option value="synthetic-type">Synthetic test</option>
    </select>
    <label for="confirm">Confirm Synthetic</label><input id="confirm" type="checkbox">
  </form>`;
  const expected = new Map([
    ['Appointment Date', 'fill'],
    ['Appointment Type', 'select'],
    ['Confirm Synthetic', 'check'],
  ]);
  const values = new Map<string, string | boolean>([
    ['Appointment Date', '2030-01-01'],
    ['Appointment Type', 'synthetic-type'],
    ['Confirm Synthetic', true],
  ]);
  const next = vi.fn<NavigatorDemoProvider['next']>(async ({ controls }) => {
    expect(JSON.stringify(controls)).not.toMatch(/2030-01-01|synthetic-type|true/);
    const control = controls.find(({ label }) => expected.has(label));
    if (!control) return { controlId: null };
    expect(control.action).toBe(expected.get(control.label));
    expected.delete(control.label);
    return { controlId: control.id, instruction: `Complete ${control.label}.` };
  });
  const confirm = vi.fn(async () => true);
  const labels = ['Appointment Date', 'Appointment Type', 'Confirm Synthetic'].map(feature);
  const result = await runAutomaticDemo({
    document, authorized: () => true, signal: new AbortController().signal,
    approvedFeatures: labels, provider: { next },
    resolveValue: async ({ label }) => values.get(label),
    whenReady: async <T>(operation: () => T): Promise<Awaited<T>> => await operation(),
    highlight: vi.fn(), clearHighlight: vi.fn(), say: async () => {},
    confirm, stop: vi.fn(),
  }, feature('Synthetic Test'), 'Demonstrate the synthetic test form');
  expect(result).toBe(3);
  expect(expected.size).toBe(0);
  expect((sandbox.querySelector('#date') as HTMLInputElement).value).toBe('2030-01-01');
  expect((sandbox.querySelector('#type') as HTMLSelectElement).value).toBe('synthetic-type');
  expect((sandbox.querySelector('#confirm') as HTMLInputElement).checked).toBe(true);
  expect(confirm).toHaveBeenCalledTimes(3);
});

it('rechecks sandbox authorization after narration before clicking the selected control', async () => {
  const sandbox = setupSandbox();
  sandbox.innerHTML = '<button>Submit</button>';
  const click = vi.fn();
  sandbox.querySelector('button')!.addEventListener('click', click);
  let authorized = true;
  await expect(runAutomaticDemo({ document, authorized: () => authorized,
    signal: new AbortController().signal, approvedFeatures: [feature('Submit')],
    provider: { next: async () => ({ controlId: 'control-0', instruction: 'Click Submit.' }) },
    whenReady: async <T>(operation: () => T): Promise<Awaited<T>> => await operation(),
    highlight: vi.fn(), clearHighlight: vi.fn(), say: async () => { authorized = false; },
    confirm: async () => true, stop: vi.fn(),
  }, feature('Submit'), 'Demo Submit')).rejects.toThrow('no longer authorized');
  expect(click).not.toHaveBeenCalled();
});
