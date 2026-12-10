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

it.each([true, false])('runs a synthetic demo without sending DOM values (submit approved: %s)', async (approveSubmit) => {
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
      expect(sandbox.querySelector('input')?.value).toBe('Sample');
      sandbox.innerHTML = '<p role="status">Appointment confirmed</p>';
    });
  });
  const labels = ['Scheduler', 'First Name', 'Submit', 'Delete'].map(feature);
  const next = vi.fn<NavigatorDemoProvider['next']>(async ({ controls }) => {
    expect(controls.map(({ label }) => label)).not.toContain('Delete');
    expect(JSON.stringify(controls)).not.toMatch(/PRIVATE_FORM_VALUE|Sample/);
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
  };
  expect(await runAutomaticDemo(options, labels[0], 'Demo Scheduler')).toBe(approveSubmit ? 3 : 2);
  expect(stop).toHaveBeenCalledTimes(approveSubmit ? 0 : 1);
  expect(sandbox.textContent?.includes('Appointment confirmed')).toBe(approveSubmit);
  expect(confirm).toHaveBeenCalledTimes(3);
  expect(spoken.mock.calls.flat()).toEqual(['Use Scheduler.', 'Use First Name.', 'Use Submit.']);
});

it('offers a draft field but never offers an unverified finalizing button', async () => {
  const sandbox = setupSandbox();
  sandbox.innerHTML = `<form><label for="draft-name">First Name</label><input id="draft-name">
    <button type="button" aria-label="Continue">Save</button></form>`;
  const commit = vi.fn();
  sandbox.querySelector('button')!.addEventListener('click', commit);
  const next = vi.fn<NavigatorDemoProvider['next']>(async ({ controls }) => {
    expect(controls).toEqual([{ id: 'control-0', label: 'First Name', action: 'fill' }]);
    return { controlId: 'control-0', instruction: 'Fill the draft field.' };
  });
  const labels = ['First Name', 'Continue'].map(feature);
  expect(await runAutomaticDemo({ document, authorized: () => true, draftOnly: true,
    signal: new AbortController().signal, approvedFeatures: labels, provider: { next },
    whenReady: async <T>(operation: () => T): Promise<Awaited<T>> => await operation(),
    highlight: vi.fn(), clearHighlight: vi.fn(), say: async () => {},
    confirm: async () => true, stop: vi.fn(),
  }, labels[0], 'Demo the draft')).toBe(1);
  expect(sandbox.querySelector('input')!.value).toBe('Sample');
  expect(commit).not.toHaveBeenCalled();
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
