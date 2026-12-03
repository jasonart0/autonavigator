import { signal } from '@angular/core';

interface Capture {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  timer?: ReturnType<typeof setTimeout>;
  clearHandle?: () => void;
  narration?: RecordingNarration;
}

type TabCaptureDevices = MediaDevices & {
  setCaptureHandleConfig?: (config: { handle?: string; permittedOrigins: string[] }) => void;
};
type TabCaptureOptions = DisplayMediaStreamOptions & {
  preferCurrentTab: boolean;
  selfBrowserSurface: 'include';
  monitorTypeSurfaces: 'exclude';
  surfaceSwitching: 'exclude';
};
type CapturedTabTrack = MediaStreamTrack & { getCaptureHandle?: () => { handle: string } | null };

const maxDurationMs = 10 * 60_000;

class RecordingNarration {
  private readonly context = new AudioContext();
  readonly destination = this.context.createMediaStreamDestination();
  private finishRequested = false;
  private players = 0;

  prepare(): void {
    void this.context.resume().catch(() => {});
  }

  connect(player: HTMLAudioElement): () => void {
    const source = this.context.createMediaElementSource(player);
    source.connect(this.context.destination);
    source.connect(this.destination);
    this.players++;
    return () => {
      source.disconnect();
      this.players--;
      this.closeWhenIdle();
    };
  }

  finish(): void {
    this.finishRequested = true;
    this.destination.stream.getAudioTracks().forEach((track) => {
      if (track.readyState === 'live') track.stop();
    });
    this.closeWhenIdle();
  }

  private closeWhenIdle(): void {
    if (this.finishRequested && this.players === 0) void this.context.close().catch(() => {});
  }
}

export class NavigatorScreenRecording {
  readonly state = signal<'idle' | 'requesting' | 'recording' | 'stopping'>('idle');
  readonly file = signal<{ url: string; name: string } | null>(null);
  readonly notice = signal('');
  private capture?: Capture;

  get supported(): boolean {
    const media = globalThis.navigator?.mediaDevices as TabCaptureDevices | undefined;
    return typeof media?.getDisplayMedia === 'function' &&
      typeof media.setCaptureHandleConfig === 'function' &&
      typeof globalThis.MediaRecorder === 'function' &&
      typeof globalThis.crypto?.randomUUID === 'function';
  }

  async start(withNarration = false): Promise<void> {
    if (this.capture || this.file() || !this.supported) return;
    const capture: Capture = (this.capture = {});
    this.notice.set('');
    this.state.set('requesting');
    let selecting = true;
    try {
      const media = navigator.mediaDevices as TabCaptureDevices;
      const handle = crypto.randomUUID();
      if (withNarration && typeof AudioContext === 'function') {
        capture.narration = new RecordingNarration();
        capture.narration.prepare();
      }
      media.setCaptureHandleConfig!({ handle, permittedOrigins: [location.origin] });
      capture.clearHandle = () => media.setCaptureHandleConfig!({ permittedOrigins: [] });
      const options: TabCaptureOptions = {
        video: { displaySurface: 'browser', frameRate: { ideal: 24, max: 30 } },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        monitorTypeSurfaces: 'exclude',
        surfaceSwitching: 'exclude',
      };
      const stream = await media.getDisplayMedia(options);
      capture.stream = stream;
      if (this.capture !== capture) {
        this.release(capture);
        return;
      }
      selecting = false;
      const tracks = stream.getVideoTracks() as CapturedTabTrack[];
      const isCurrentTab = (track: CapturedTabTrack) => track.getCaptureHandle?.()?.handle === handle;
      if (tracks.length !== 1 || tracks[0].readyState !== 'live' || !isCurrentTab(tracks[0])) {
        this.clearCapture();
        this.notice.set('Only this app tab can be recorded. Confirm this tab in the browser prompt.');
        return;
      }
      stream.getAudioTracks().forEach((track) => {
        stream.removeTrack(track);
        track.stop();
      });
      for (const track of capture.narration?.destination.stream.getAudioTracks() ?? []) {
        stream.addTrack(track);
      }
      const recorder = (capture.recorder = new MediaRecorder(stream, { videoBitsPerSecond: 2_500_000 }));
      const chunks: Blob[] = [];
      recorder.ondataavailable = ({ data }) => {
        if (this.capture === capture && data.size) chunks.push(data);
      };
      recorder.onstop = () => {
        if (this.capture !== capture) return;
        this.clearCapture();
        if (!chunks.length) {
          this.notice.set('No video was captured. Try again and leave sharing on for a moment.');
          return;
        }
        const type = chunks[0].type || recorder.mimeType;
        const extension = type.startsWith('video/mp4') ? 'mp4' : 'webm';
        this.file.set({
          url: URL.createObjectURL(new Blob(chunks, { type })),
          name: `navigator-recording-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`,
        });
      };
      recorder.onerror = () => {
        if (this.capture !== capture) return;
        this.clearCapture();
        this.notice.set('Screen recording stopped because the browser could not capture the video.');
      };
      for (const track of tracks) {
        track.addEventListener('ended', () => {
          if (this.capture === capture) this.finish();
        }, { once: true });
        track.addEventListener('capturehandlechange', () => {
          if (this.capture !== capture || track.readyState !== 'live' || isCurrentTab(track)) return;
          this.clearCapture();
          this.notice.set('Recording was discarded because the captured tab changed.');
        });
      }
      recorder.start();
      this.state.set('recording');
      capture.timer = setTimeout(() => this.finish(), maxDurationMs);
    } catch (error) {
      if (this.capture !== capture) return;
      this.clearCapture();
      this.notice.set(selecting && (error as DOMException)?.name === 'NotAllowedError'
        ? 'Screen sharing was canceled or denied.'
        : 'Screen recording could not start.');
    }
  }

  connectNarration(player: HTMLAudioElement): (() => void) | undefined {
    if (this.state() === 'recording') return this.capture?.narration?.connect(player);
    return undefined;
  }

  finish(): void {
    if (this.state() === 'requesting') {
      this.clearCapture();
    } else if (this.state() === 'recording') {
      this.state.set('stopping');
      const recorder = this.capture?.recorder;
      if (recorder?.state === 'recording') recorder.stop();
    }
  }

  dismiss(): void {
    const file = this.file();
    if (file) URL.revokeObjectURL(file.url);
    this.file.set(null);
    this.notice.set('');
  }

  reset(): void {
    this.clearCapture();
    this.dismiss();
  }

  private clearCapture(): void {
    const capture = this.capture;
    this.capture = undefined;
    this.state.set('idle');
    if (capture) this.release(capture);
  }

  private release(capture: Capture): void {
    clearTimeout(capture.timer);
    const recorder = capture.recorder;
    if (recorder) {
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
      if (recorder.state !== 'inactive') recorder.stop();
    }
    capture.stream?.getTracks().forEach((track) => track.stop());
    capture.narration?.finish();
    const clearHandle = capture.clearHandle;
    capture.clearHandle = undefined;
    clearHandle?.();
  }
}
