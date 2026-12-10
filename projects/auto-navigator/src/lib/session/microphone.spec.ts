import { NavigatorMicrophone } from './microphone';

afterEach(() => vi.unstubAllGlobals());

function fakeRecorder() {
  const track = { stop: vi.fn() };
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })) },
  });
  vi.stubGlobal('MediaRecorder', class {
    mimeType = 'audio/webm';
    state = 'inactive';
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['sample']) });
      this.onstop?.();
    }
  });
  return track;
}

it('finishes recording, releases the microphone and returns transcribed text', async () => {
  const track = fakeRecorder();
  const microphone = new NavigatorMicrophone();
  const provider = { transcribe: vi.fn(async () => 'Explain Settings') };
  const pending = microphone.toggle(provider);
  await vi.waitFor(() => expect(microphone.state()).toBe('recording'));
  await microphone.toggle(provider);
  await expect(pending).resolves.toBe('Explain Settings');
  expect(provider.transcribe).toHaveBeenCalledTimes(1);
  expect(track.stop).toHaveBeenCalled();
  expect(microphone.state()).toBe('idle');
});

it('cancels recording without uploading it', async () => {
  const track = fakeRecorder();
  const microphone = new NavigatorMicrophone();
  const provider = { transcribe: vi.fn() };
  const pending = microphone.toggle(provider);
  await vi.waitFor(() => expect(microphone.state()).toBe('recording'));
  microphone.cancel();
  await expect(pending).resolves.toBeUndefined();
  expect(track.stop).toHaveBeenCalled();
  expect(provider.transcribe).not.toHaveBeenCalled();
});

it('uses the default input when device selection is disabled even after a manual choice', async () => {
  fakeRecorder();
  const microphone = new NavigatorMicrophone(() => false);
  microphone.deviceId.set('usb');
  const provider = { transcribe: vi.fn(async () => 'Show me Scheduler') };
  const pending = microphone.toggle(provider);
  await vi.waitFor(() => expect(microphone.state()).toBe('recording'));
  expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
    audio: { autoGainControl: true, echoCancellation: true, noiseSuppression: true },
  });
  await microphone.toggle(provider);
  await expect(pending).resolves.toBe('Show me Scheduler');
});

it('uses the chosen physical microphone and reports which device captured audio', async () => {
  fakeRecorder();
  const microphone = new NavigatorMicrophone();
  const track = { kind: 'audio', label: 'USB microphone', stop: vi.fn() };
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia,
      enumerateDevices: vi.fn(async () => [
        { kind: 'audioinput', deviceId: 'default', label: 'Default' },
        { kind: 'audioinput', deviceId: 'usb', label: 'USB microphone' },
        { kind: 'audiooutput', deviceId: 'speaker', label: 'Speaker' },
      ]),
    },
  });
  await microphone.refreshDevices();
  expect(microphone.devices().map(({ deviceId }) => deviceId)).toEqual(['usb']);
  microphone.deviceId.set('usb');
  const provider = { transcribe: vi.fn(async () => 'Show me Scheduler') };
  const pending = microphone.toggle(provider);
  await vi.waitFor(() => expect(microphone.state()).toBe('recording'));
  expect(microphone.deviceLabel()).toBe('USB microphone');
  expect(getUserMedia).toHaveBeenCalledWith({
    audio: { deviceId: { exact: 'usb' }, autoGainControl: true, echoCancellation: true, noiseSuppression: true },
  });
  await microphone.toggle(provider);
  await expect(pending).resolves.toBe('Show me Scheduler');
});

it('automatically finishes a call turn after speech followed by silence', async () => {
  const track = fakeRecorder();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  try {
    const microphone = new NavigatorMicrophone();
    let talking = true;
    const audio = {
      createMediaStreamSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
      createAnalyser: () => ({
        fftSize: 1024,
        getFloatTimeDomainData: (samples: Float32Array) => samples.fill(talking ? 0.08 : 0),
      }),
    } as unknown as AudioContext;
    const provider = { transcribe: vi.fn(async () => 'Show me Scheduler') };
    const pending = microphone.toggle(provider, audio);
    await vi.advanceTimersByTimeAsync(150);
    expect(microphone.level()).toBeGreaterThan(0);
    talking = false;
    await vi.advanceTimersByTimeAsync(1100);
    await expect(pending).resolves.toBe('Show me Scheduler');
    expect(track.stop).toHaveBeenCalled();
    expect(provider.transcribe).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
