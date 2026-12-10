import { signal } from '@angular/core';
import type { NavigatorTranscriptionProvider } from '../core/contracts';
import { bounded } from '../core/runtime';

const maxBytes = 4 * 1024 * 1024;
const maxRecordingMs = 20_000;

export class NavigatorMicrophone {
  readonly state = signal<'idle' | 'requesting' | 'recording' | 'transcribing'>('idle');
  readonly devices = signal<readonly MediaDeviceInfo[]>([]);
  readonly deviceId = signal('');
  readonly deviceLabel = signal('');
  readonly level = signal<number | null>(null);
  private controller?: AbortController;
  private finish?: () => void;

  constructor(private readonly canSelectDevice: () => boolean = () => true) {}

  async refreshDevices(): Promise<void> {
    if (!this.canSelectDevice()) return;
    try {
      const devices = await globalThis.navigator?.mediaDevices?.enumerateDevices?.();
      if (!devices) return;
      this.devices.set(devices.filter(({ kind, deviceId }) =>
        kind === 'audioinput' && !!deviceId && deviceId !== 'default' && deviceId !== 'communications'));
    } catch {
      // Default capture remains available when the browser cannot list inputs.
    }
  }

  cancel(): void {
    this.controller?.abort();
    this.controller = undefined;
    this.finish = undefined;
    this.state.set('idle');
    this.level.set(null);
  }

  async toggle(
    provider: NavigatorTranscriptionProvider,
    callAudio?: AudioContext,
    onSpeech?: () => void,
  ): Promise<string | undefined> {
    if (this.controller) {
      if (this.state() === 'recording') this.finish?.();
      else this.cancel();
      return;
    }
    const media = globalThis.navigator?.mediaDevices;
    if (!media?.getUserMedia || typeof MediaRecorder === 'undefined')
      throw new Error('Microphone recording is unavailable in this browser.');

    const controller = (this.controller = new AbortController());
    const { signal } = controller;
    this.state.set('requesting');
    let stream: MediaStream | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let silenceCheck: ReturnType<typeof setInterval> | undefined;
    let dictationAudio: AudioContext | undefined;
    let meterReady: Promise<void> | undefined;
    try {
      if (!callAudio && typeof AudioContext !== 'undefined') {
        try {
          dictationAudio = new AudioContext();
          meterReady = dictationAudio.resume().catch(() => {});
        } catch {
          // Dictation can still record without an input meter.
        }
      }
      const deviceId = this.canSelectDevice() ? this.deviceId() : '';
      stream = await media.getUserMedia({
        audio: {
          echoCancellation: true, noiseSuppression: true, autoGainControl: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
      });
      signal.throwIfAborted();
      const tracks = stream.getTracks();
      this.deviceLabel.set(tracks.find(({ kind }) => kind === 'audio')?.label ?? '');
      void this.refreshDevices();
      signal.addEventListener('abort', () => tracks.forEach((track) => track.stop()), { once: true });
      const recorder = new MediaRecorder(stream);
      let detectedSpeech = !callAudio;
      const audio = await new Promise<Blob>((resolve, reject) => {
        const chunks: Blob[] = [];
        let bytes = 0;
        const stop = () => {
          if (recorder.state !== 'inactive') recorder.stop();
        };
        const timer = setTimeout(stop, maxRecordingMs);
        const fail = (error: unknown) => {
          clearTimeout(timer);
          reject(error);
          stop();
        };
        signal.addEventListener('abort', () => fail(signal.reason), { once: true });
        recorder.onerror = () => fail(new Error('Unable to record the question.'));
        recorder.ondataavailable = ({ data }) => {
          bytes += data.size;
          if (bytes > maxBytes) fail(new Error('The recording exceeds the size limit.'));
          else if (data.size) chunks.push(data);
        };
        recorder.onstop = () => {
          clearTimeout(timer);
          clearInterval(silenceCheck);
          resolve(new Blob(chunks, { type: recorder.mimeType }));
        };
        this.finish = () => {
          detectedSpeech = true;
          stop();
        };
        try {
          recorder.start(250);
          this.state.set('recording');
          const context = callAudio ?? dictationAudio;
          const startMeter = () => {
            if (!context || signal.aborted || recorder.state !== 'recording') return;
            source = context.createMediaStreamSource(stream!);
            const meter = context.createAnalyser();
            meter.fftSize = 1024;
            source.connect(meter);
            const samples = new Float32Array(meter.fftSize);
            const started = performance.now();
            let lastSpeech = started;
            let loudFrames = 0;
            silenceCheck = setInterval(() => {
              meter.getFloatTimeDomainData(samples);
              const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
              this.level.set(Math.min(100, Math.round(level * 500)));
              if (!callAudio) return;
              const now = performance.now();
              if (level >= 0.018) {
                loudFrames += 1;
                if (!detectedSpeech && loudFrames >= 2) {
                  detectedSpeech = true;
                  onSpeech?.();
                }
                if (detectedSpeech) lastSpeech = now;
              } else {
                loudFrames = 0;
              }
              if (detectedSpeech ? now - lastSpeech >= 1000 : now - started >= 12_000) stop();
            }, 50);
          };
          if (callAudio) startMeter();
          else if (meterReady) void meterReady.then(startMeter).catch(() => {});
        } catch (error) {
          fail(error);
        }
      });
      tracks.forEach((track) => track.stop());
      signal.throwIfAborted();
      if (!audio.size || !detectedSpeech) return;
      this.state.set('transcribing');
      return await bounded(signal, (cancel) => provider.transcribe(audio, cancel), 20_000);
    } catch (error) {
      if (!signal.aborted) throw error;
      return;
    } finally {
      clearInterval(silenceCheck);
      source?.disconnect();
      if (dictationAudio) void dictationAudio.close().catch(() => {});
      stream?.getTracks().forEach((track) => track.stop());
      if (this.controller === controller) this.cancel();
    }
  }
}
