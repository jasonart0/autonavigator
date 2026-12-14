import type { NavigatorBrainRequest } from 'auto-navigator';
import { mountFixture } from './fixture';

const output = document.querySelector<HTMLOutputElement>('#results')!;
const checks: string[] = [];
const typedRequests: NavigatorBrainRequest[] = [];
let keyState: 'missing' | 'rejected' | 'accepted' = 'missing';
let capturedVoiceTurns = 0;
let spokenReplies = 0;
let openingGreeting = false;
let testVoice = false;

window.fetch = async (route, options) => {
  const path = String(route);
  if (path === '/api/navigator/speech') {
    if (!testVoice) return new Response(null, { status: 503 });
    if (JSON.parse(String(options?.body)).text === 'Hi! Which feature would you like me to show you?')
      openingGreeting = true;
    spokenReplies++;
    return new Response(new Blob(['fixture narration'], { type: 'audio/mpeg' }));
  }
  if (path === '/api/navigator/transcribe') {
    const clip = options?.body instanceof FormData && options.body.get('audio');
    if (!(clip instanceof Blob) || !clip.size || clip.type !== 'audio/webm')
      throw new Error('Expected a non-empty microphone recording in multipart form.');
    capturedVoiceTurns++;
    return Response.json({ text: 'Show me Leads' });
  }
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
  const fixture = await mountFixture(true, 'browser-smoke');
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
    if (keyState === 'missing') {
      const launcherStyle = getComputedStyle(launcher);
      check(launcherStyle.visibility === 'visible' && Number(launcherStyle.opacity) > 0,
        'the launcher stays visible after opening Navigator');
    }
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
    ['missing', 'Navigator intelligence is not configured'],
    ['rejected', 'host AI provider rejected its backend credential'],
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
  const addLead = await waitFor(
    () => root.querySelector<HTMLButtonElement>('button[aria-label="Add Leads to question"]'),
    'visible Leads feature',
  );
  const featureQuestion = root.querySelector<HTMLTextAreaElement>('textarea')!;
  featureQuestion.value = '';
  featureQuestion.dispatchEvent(new Event('input', { bubbles: true }));
  addLead.click();
  const composed = await waitFor(
    () => root.querySelector<HTMLTextAreaElement>('textarea')?.value ===
      'Show me how to use Leads' ? 'Show me how to use Leads' : undefined,
    'composed Leads question',
  );
  check(
    composed === 'Show me how to use Leads',
    'the visible Leads add button composes a Navigator question',
  );
  void fixture.startLeadWorkflow();
  const confirm = await waitFor(
    () => root.querySelector<HTMLButtonElement>('.anv-confirm .anv-primary'),
    'sample save confirmation',
  );
  check(
    openClicks === 1 && !form.hidden && saved.hidden,
    'explicit workflow opens the fixture form and waits for confirmation',
  );
  const callout = root.querySelector('.anv-step-callout');
  const calloutRect = callout?.getBoundingClientRect();
  const shield = root.querySelector('.anv-shield');
  check(
    shield && getComputedStyle(shield).cursor === 'none' &&
      getComputedStyle(launcher).visibility === 'visible' &&
      Number(getComputedStyle(launcher).opacity) > 0,
    'Demo hides the real cursor while the launcher remains available',
  );
  check(
    root.querySelectorAll('.anv-highlight i').length === 4 &&
      root.querySelector('.anv-cursor svg') &&
      callout?.querySelector('.anv-step-number')?.textContent?.trim() === '2' &&
      callout.querySelector('strong')?.textContent?.trim() === 'Select this option' &&
      calloutRect && calloutRect.left >= 0 && calloutRect.right <= innerWidth &&
      calloutRect.top >= 0 && calloutRect.bottom <= innerHeight,
    'the step callout and click highlight are visible and anchored within the viewport',
  );
  let captureOptions: DisplayMediaStreamOptions | undefined;
  let captureEnded = false;
  let narrationIncluded = false;
  let captureHandle: string | undefined;
  let capturedElement: Element | undefined;
  const restriction = {};
  Object.defineProperty(window, 'RestrictionTarget', {
    configurable: true,
    value: { fromElement: async (element: Element) => { capturedElement = element; return restriction; } },
  });
  const track = Object.assign(new EventTarget(), {
    readyState: 'live',
    getCaptureHandle: () => ({ handle: captureHandle }),
    restrictTo: async (target: object) => {
      if (target !== restriction) throw new Error('Unexpected restriction target.');
    },
    stop: () => { captureEnded = true; },
  });
  Object.defineProperty(navigator.mediaDevices, 'setCaptureHandleConfig', {
    configurable: true,
    value: ({ handle }: { handle?: string }) => { captureHandle = handle; },
  });
  Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
    configurable: true,
    value: async (options: DisplayMediaStreamOptions) => {
      captureOptions = options;
      const audioTracks: MediaStreamTrack[] = [];
      return {
        getTracks: () => [track, ...audioTracks],
        getVideoTracks: () => [track],
        getAudioTracks: () => [],
        addTrack: (audio: MediaStreamTrack) => {
          audioTracks.push(audio);
          narrationIncluded = audio.kind === 'audio';
        },
      };
    },
  });
  Object.defineProperty(window, 'MediaRecorder', {
    configurable: true,
    value: class {
      state = 'inactive';
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['test video'], { type: 'video/webm' }) });
        this.onstop?.();
      }
    },
  });
  const record = await waitFor(
    () => root.querySelector<HTMLButtonElement>('button[aria-label="Record screen"]'),
    'Record screen beside the walkthrough controls',
  );
  check(!captureOptions, 'screen sharing starts only after the Record screen button is clicked');
  record.click();
  const controls = await waitFor(
    () => document.querySelector('body > [data-auto-navigator]'),
    'Stop recording control outside the app',
  );
  const stop = controls.shadowRoot!.querySelector<HTMLButtonElement>('button')!;
  check(stop.textContent === 'Stop recording' && stop.getBoundingClientRect().width > 0 &&
    capturedElement === document.querySelector('browser-smoke') && !capturedElement.contains(controls) &&
    getComputedStyle(root.querySelector('.anv-toolbar')!).display === 'none',
  'Stop recording stays visible outside the captured app while its toolbar is hidden');
  await waitFor(() => confirm.disabled ? undefined : confirm, 'walkthrough resumes after capture approval');
  confirm.click();
  const save = await waitFor(
    () => root.querySelector<HTMLAnchorElement>('.anv-recording-panel a[download]'),
    'download link for the screen recording',
  );
  check(
    captureEnded && captureOptions?.audio === false && narrationIncluded &&
      save.href.startsWith('blob:') &&
      save.download.endsWith('.webm'),
    'completing the walkthrough offers a local video with a narration track and no display audio',
  );
  await waitFor(
    () => root.querySelector('.anv-feedback'),
    'verified save feedback',
  );
  check(
    form.hidden && !saved.hidden && openClicks === 1,
    'the sample save completes only after confirmation',
  );

  testVoice = true;
  const audio = new AudioContext();
  await audio.resume();
  const streams: MediaStream[] = [];
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    configurable: true,
    value: async () => {
      const stream = audio.createMediaStreamDestination().stream;
      streams.push(stream);
      return stream;
    },
  });
  Object.defineProperty(window, 'MediaRecorder', {
    configurable: true,
    value: class {
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['fixture audio'], { type: this.mimeType }) });
        this.onstop?.();
      }
    },
  });
  HTMLMediaElement.prototype.play = function () {
    queueMicrotask(() => this.dispatchEvent(new Event('ended')));
    return Promise.resolve();
  };

  launcher.click();
  const dictation = await waitFor(
    () => root.querySelector<HTMLButtonElement>('dialog:modal button[aria-label="Microphone"]'),
    'dictation control',
  );
  const requestCount = typedRequests.length;
  dictation.click();
  const finishDictation = await waitFor(
    () => root.querySelector<HTMLButtonElement>('button[aria-label="Finish voice question"]'),
    'finish dictation control',
  );
  const inputMeter = await waitFor(
    () => root.querySelector<HTMLMeterElement>('dialog:modal .anv-input-meter'),
    'live input meter',
  );
  check(inputMeter.value === 0, 'input meter shows silence from a silent microphone stream');
  finishDictation.click();
  const transcribed = await waitFor(
    () => root.querySelector<HTMLTextAreaElement>('dialog:modal textarea')?.value === 'Show me Leads',
    'dictation transcript visible for review',
  );
  check(
    transcribed && capturedVoiceTurns === 1 && typedRequests.length === requestCount,
    'dictation sends a recording and fills the prompt without submitting',
  );

  root.querySelector<HTMLButtonElement>('button[aria-label="Start voice call"]')!.click();
  const finishTurn = await waitFor(
    () => Array.from(root.querySelectorAll<HTMLButtonElement>('.anv-call-toolbar button'))
      .find((button) => button.textContent?.trim() === 'Finish speaking'),
    'voice call listening',
  );
  check(openingGreeting && spokenReplies === 1 && capturedVoiceTurns === 1,
    'voice call plays its opening greeting before accepting the first spoken turn');
  finishTurn.click();
  await waitFor(
    () => capturedVoiceTurns === 2 && spokenReplies >= 2 && streams.length >= 3 &&
      root.querySelector('.anv-call-status')?.textContent?.includes('Listening'),
    'voice call reply and next listening turn',
  );
  const endCall = Array.from(root.querySelectorAll<HTMLButtonElement>('.anv-call-toolbar button'))
    .find((button) => button.textContent?.trim() === 'End call')!;
  endCall.click();
  check(
    typedRequests.length === requestCount + 1 && openClicks === 1 &&
      streams.every((stream) => stream.getTracks().every((track) => track.readyState === 'ended')),
    'voice call submits a spoken request, plays its reply, listens again, and releases the mic on hangup',
  );
  await audio.close();
  output.dataset.status = 'passed';
  output.textContent = checks.join('\n');
}

void run().catch((error: unknown) => {
  output.dataset.status = 'failed';
  output.textContent = [...checks, String(error)].join('\n');
});
