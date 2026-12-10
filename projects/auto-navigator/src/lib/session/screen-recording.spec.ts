import { NavigatorScreenRecording } from './screen-recording';

afterEach(() => vi.unstubAllGlobals());

function fakeScreen(sameTab = true) {
  let handle: string | undefined;
  const track = Object.assign(new EventTarget(), {
    stop: vi.fn(),
    readyState: 'live',
    getCaptureHandle: () => sameTab ? { handle } : { handle: 'another-tab' },
  });
  const addedTracks: Array<{ stop: () => void }> = [];
  const stream = {
    getVideoTracks: () => [track],
    getAudioTracks: () => [],
    getTracks: () => [track, ...addedTracks],
    addTrack: vi.fn((audio: { stop: () => void }) => { addedTracks.push(audio); }),
  };
  const choose = vi.fn(async () => stream);
  const createObjectURL = vi.fn(() => 'blob:screen-video');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('crypto', { randomUUID: () => 'fixture-current-tab' });
  vi.stubGlobal('navigator', { mediaDevices: {
    getDisplayMedia: choose,
    setCaptureHandleConfig: (config: { handle?: string }) => { handle = config.handle; },
  } });
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  vi.stubGlobal('MediaRecorder', class {
    mimeType = 'video/webm';
    state = 'inactive';
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['screen'], { type: this.mimeType }) });
      this.onstop?.();
    }
  });
  return { track, stream, choose, createObjectURL, revokeObjectURL };
}

it('only requests visual capture on start and makes the finalized video downloadable', async () => {
  const { choose, track, createObjectURL, revokeObjectURL } = fakeScreen();
  const capture = new NavigatorScreenRecording();
  expect(choose).not.toHaveBeenCalled();
  await capture.start();
  expect(choose).toHaveBeenCalledWith(expect.objectContaining({
    audio: false, preferCurrentTab: true, surfaceSwitching: 'exclude',
  }));
  expect(capture.state()).toBe('recording');
  expect(capture.file()).toBeNull();
  capture.finish();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: 'video/webm', size: 6 }));
  expect(capture.file()).toEqual({ url: 'blob:screen-video', name: expect.stringMatching(/\.webm$/) });
  capture.dismiss();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:screen-video');
});

it('finalizes the video when the user stops sharing in the browser', async () => {
  const { track } = fakeScreen();
  const capture = new NavigatorScreenRecording();
  await capture.start();
  track.dispatchEvent(new Event('ended'));
  expect(capture.state()).toBe('idle');
  expect(capture.file()).not.toBeNull();
  capture.reset();
});

it('records only the injected narration and leaves its playback running when video capture stops', async () => {
  const { stream, choose } = fakeScreen();
  const audioTrack = { readyState: 'live', stop() { this.readyState = 'ended'; } };
  const output = {};
  const mix = { stream: { getAudioTracks: () => [audioTrack] } };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const link = vi.fn(() => source);
  const close = vi.fn(async () => {});
  vi.stubGlobal('AudioContext', class {
    destination = output;
    createMediaStreamDestination = () => mix;
    createMediaElementSource = link;
    resume = async () => {};
    close = close;
  });
  const capture = new NavigatorScreenRecording();
  await capture.start(true);
  expect(choose).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  expect(stream.addTrack).toHaveBeenCalledOnce();
  expect(stream.addTrack).toHaveBeenCalledWith(audioTrack);
  const player = document.createElement('audio');
  const disconnect = capture.connectNarration(player);
  expect(link).toHaveBeenCalledWith(player);
  expect(source.connect).toHaveBeenCalledWith(output);
  expect(source.connect).toHaveBeenCalledWith(mix);
  capture.finish();
  expect(audioTrack.readyState).toBe('ended');
  expect(close).not.toHaveBeenCalled();
  disconnect?.();
  expect(source.disconnect).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(capture.file()).not.toBeNull();
  capture.dismiss();
});

it('rejects another tab before starting MediaRecorder', async () => {
  const { track, createObjectURL } = fakeScreen(false);
  const capture = new NavigatorScreenRecording();
  await capture.start();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(capture.state()).toBe('idle');
  expect(capture.notice()).toContain('Only this app tab can be recorded');
  expect(createObjectURL).not.toHaveBeenCalled();
});

it('releases a stream granted after reset without creating a recording', async () => {
  const { choose, stream, track, createObjectURL } = fakeScreen();
  let grant!: (value: typeof stream) => void;
  choose.mockImplementation(() => new Promise((resolve) => (grant = resolve)));
  const capture = new NavigatorScreenRecording();
  const pending = capture.start();
  expect(capture.state()).toBe('requesting');
  capture.reset();
  grant(stream);
  await pending;
  expect(capture.state()).toBe('idle');
  expect(track.stop).toHaveBeenCalledOnce();
  expect(createObjectURL).not.toHaveBeenCalled();
});

it('allows a retry after screen sharing is denied', async () => {
  const { choose } = fakeScreen();
  choose.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  const capture = new NavigatorScreenRecording();
  await capture.start();
  expect(capture.notice()).toBe('Screen sharing was canceled or denied.');
  expect(capture.state()).toBe('idle');
  await capture.start();
  expect(capture.state()).toBe('recording');
  capture.reset();
  expect(capture.file()).toBeNull();
});

it('restricts the recording before starting and leaves a working Stop button outside capture', async () => {
  const { track } = fakeScreen();
  const restriction = {};
  const fromElement = vi.fn(async () => restriction);
  const restrictTo = vi.fn(async () => {});
  Object.assign(track, { restrictTo });
  vi.stubGlobal('RestrictionTarget', { fromElement });
  const target = document.createElement('main');
  const navigator = document.createElement('div');
  target.style.isolation = 'auto';
  target.append(navigator);
  document.body.append(target);
  const capture = new NavigatorScreenRecording();
  try {
    await capture.start(false, { target, navigator });
    expect(fromElement).toHaveBeenCalledWith(target);
    expect(restrictTo).toHaveBeenCalledWith(restriction);
    expect(capture.state()).toBe('recording');
    expect(navigator.hasAttribute('data-anv-clean-capture')).toBe(true);
    const controls = document.body.querySelector(':scope > [data-auto-navigator]')!;
    expect(target.contains(controls)).toBe(false);
    controls.shadowRoot!.querySelector('button')!.click();
    expect(capture.file()).not.toBeNull();
    expect(document.body.contains(controls)).toBe(false);
    expect(navigator.hasAttribute('data-anv-clean-capture')).toBe(false);
    expect(target.style.isolation).toBe('auto');
  } finally {
    capture.reset();
    target.remove();
  }
});

it('discards the stream when element capture fails', async () => {
  const { track, createObjectURL } = fakeScreen();
  Object.assign(track, { restrictTo: vi.fn().mockRejectedValue(new Error('Cannot restrict')) });
  vi.stubGlobal('RestrictionTarget', { fromElement: vi.fn(async () => ({})) });
  const target = document.createElement('main');
  document.body.append(target);
  const capture = new NavigatorScreenRecording();
  try {
    await capture.start(false, { target, navigator: target });
    expect(capture.state()).toBe('idle');
    expect(track.stop).toHaveBeenCalledOnce();
    expect(target.hasAttribute('data-anv-clean-capture')).toBe(false);
    expect(document.body.querySelector(':scope > [data-auto-navigator]')).toBeNull();
    expect(capture.notice()).toContain('could not be recorded without the Navigator controls');
    expect(createObjectURL).not.toHaveBeenCalled();
  } finally {
    capture.reset();
    target.remove();
  }
});
