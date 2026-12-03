import { runAutomaticDemo } from './automatic-demo';
import type { NavigatorDemoProvider } from './contracts';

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

it('discovers and runs a synthetic navigation, form fill, and submit without sending DOM values', async () => {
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
  const run = await runAutomaticDemo({ document, authorized: () => true,
    signal: new AbortController().signal, approvedFeatures: labels, provider: { next },
    whenReady: async <T>(operation: () => T): Promise<Awaited<T>> => await operation(),
    highlight: vi.fn(), clearHighlight: vi.fn(), say: spoken,
  }, labels[0], 'Demo Scheduler');
  expect(run).toBe(3);
  expect(spoken.mock.calls.flat()).toEqual(['Use Scheduler.', 'Use First Name.', 'Use Submit.']);
  expect(sandbox.textContent).toBe('Appointment confirmed');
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
  }, feature('Submit'), 'Demo Submit')).rejects.toThrow('no longer authorized');
  expect(click).not.toHaveBeenCalled();
});
