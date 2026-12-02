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
