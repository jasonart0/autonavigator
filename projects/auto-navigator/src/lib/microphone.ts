import { signal } from '@angular/core';
import type { NavigatorTranscriptionProvider } from './contracts';
import { bounded } from './runtime';

const maxBytes = 4 * 1024 * 1024;
const maxRecordingMs = 20_000;

export class NavigatorMicrophone {
  readonly state = signal<'idle' | 'requesting' | 'recording' | 'transcribing'>('idle');
  private controller?: AbortController;
  private finish?: () => void;

  cancel(): void {
    this.controller?.abort();
    this.controller = undefined;
    this.finish = undefined;
    this.state.set('idle');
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
    try {
      stream = await media.getUserMedia({
        audio: callAudio ? { echoCancellation: true, noiseSuppression: true } : true,
      });
      signal.throwIfAborted();
      const tracks = stream.getTracks();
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
          if (callAudio) {
            source = callAudio.createMediaStreamSource(stream!);
            const meter = callAudio.createAnalyser();
            meter.fftSize = 1024;
            source.connect(meter);
            const samples = new Float32Array(meter.fftSize);
            const started = performance.now();
            let lastSpeech = started;
            let loudFrames = 0;
            silenceCheck = setInterval(() => {
              meter.getFloatTimeDomainData(samples);
              const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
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
          }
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
      stream?.getTracks().forEach((track) => track.stop());
      if (this.controller === controller) this.cancel();
    }
  }
}
