import type { NavigatorBrainRequest } from 'auto-navigator';
import { mountFixture } from './fixture';

const output = document.querySelector<HTMLOutputElement>('#results')!;
const checks: string[] = [];
const typedRequests: NavigatorBrainRequest[] = [];
let keyState: 'missing' | 'rejected' | 'accepted' = 'missing';

window.fetch = async (route, options) => {
  const path = String(route);
  if (path === '/api/navigator/speech') return new Response(null, { status: 503 });
  if (path !== '/api/navigator/explain') throw new Error('Unexpected test endpoint.');
  const input: NavigatorBrainRequest = JSON.parse(String(options?.body));
  if (!input.selectedWorkflow) typedRequests.push(input);
  if (keyState === 'missing')
    return Response.json({ code: 'NAVIGATOR_OPENAI_KEY_MISSING' }, { status: 503 });
  if (keyState === 'rejected')
    return Response.json({ code: 'NAVIGATOR_OPENAI_KEY_INVALID' }, { status: 503 });
  return Response.json({
    intent: 'workflow',
    featureId: 'leads',
    workflowId: 'add-lead',
    explanation: 'Leads keeps track of potential customers.',
  });
};

function check(condition: unknown, description: string): void {
  if (!condition) throw new Error(description);
  checks.push(`PASS ${description}`);
}

async function waitFor<T>(read: () => T | null | undefined, description: string): Promise<T> {
  for (let attempt = 0; attempt < 350; attempt++) {
    const found = read();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out: ${description}`);
}

async function run(): Promise<void> {
  await mountFixture();
  const root = document.querySelector('auto-navigator')!.shadowRoot!;
  const launcher = root.querySelector<HTMLButtonElement>('.anv-launcher')!;
  const form = document.querySelector<HTMLElement>('#navigator-smoke-lead-form')!;
  const saved = document.querySelector<HTMLElement>('#navigator-smoke-lead-saved')!;
  const originalUrl = location.href;
  let openClicks = 0;
  document
    .querySelector('#navigator-smoke-open-lead')!
    .addEventListener('click', () => openClicks++);

  async function submitLead(): Promise<void> {
    if (!root.querySelector('dialog:modal')) launcher.click();
    const field = await waitFor(
      () => root.querySelector<HTMLTextAreaElement>('dialog:modal textarea'),
      'open request modal',
    );
    field.value = 'add lead';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    const submit = await waitFor(
      () => root.querySelector<HTMLButtonElement>('dialog button[type="submit"]:not(:disabled)'),
      'enabled Explain button',
    );
    submit.click();
  }

  const noAction = () =>
    openClicks === 0 && form.hidden && saved.hidden && location.href === originalUrl;
  for (const [state, message] of [
    ['missing', 'OpenAI API key is missing'],
    ['rejected', 'OpenAI rejected the Navigator API key'],
  ] as const) {
    keyState = state;
    await submitLead();
    await waitFor(
      () => root.querySelector('dialog:modal .anv-notice')?.textContent?.includes(message),
      message,
    );
    check(noAction(), `${state} key shows its modal error and leaves the host unchanged`);
  }

  keyState = 'accepted';
  await submitLead();
  await waitFor(
    () =>
      root
        .querySelector('.anv-feedback')
        ?.textContent?.includes('Leads keeps track of potential customers.'),
    'Leads explanation',
  );
  check(
    noAction() && typedRequests.length === 3,
    'typed Leads requests explain without navigation or workflow execution',
  );

  launcher.click();
  const workflow = await waitFor(
    () => root.querySelector('.anv-workflow-details'),
    'approved workflow',
  );
  workflow.closest('.anv-request-context')!.querySelector('summary')!.click();
  workflow.parentElement!.querySelector('summary')!.click();
  workflow.querySelector('summary')!.click();
  const button = workflow.querySelector<HTMLButtonElement>('.anv-primary')!;
  check(
    button.getBoundingClientRect().width > 0,
    'Run workflow is visible in the expanded catalogue',
  );
  button.click();
  const confirm = await waitFor(
    () => root.querySelector<HTMLButtonElement>('.anv-confirm .anv-primary'),
    'sample save confirmation',
  );
  check(
    openClicks === 1 && !form.hidden && saved.hidden,
    'explicit workflow opens the fixture form and waits for confirmation',
  );
  confirm.click();
  await waitFor(
    () =>
      root
        .querySelector('.anv-feedback')
        ?.textContent?.includes('The sample lead was saved for this page session.'),
    'verified save feedback',
  );
  check(
    form.hidden && !saved.hidden && openClicks === 1,
    'the sample save completes only after confirmation',
  );
  output.dataset.status = 'passed';
  output.textContent = checks.join('\n');
}

void run().catch((error: unknown) => {
  output.dataset.status = 'failed';
  output.textContent = [...checks, String(error)].join('\n');
});
