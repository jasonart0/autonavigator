import { signal, type WritableSignal } from '@angular/core';
import { playAudio } from './audio';
import type { NavigatorVoiceProvider } from './contracts';
import { safeText } from './policy';
import { bounded } from './runtime';

export type SessionPhase = 'thinking' | 'speaking' | 'waiting' | 'paused';
const pausedPlayback = Symbol('paused playback');

export class SessionNarration {
  readonly text = signal('');
  readonly notice = signal('');
  readonly muted = signal(false);
  readonly audioReady = signal(false);
  private playback?: AbortController;
  private retry?: () => void;

  constructor(
    private readonly document: Document,
    private readonly phase: WritableSignal<SessionPhase>,
    private readonly provider?: NavigatorVoiceProvider,
    private readonly language?: string,
    private readonly connect?: (player: HTMLAudioElement) => (() => void) | undefined,
    private readonly enabled: () => boolean = () => true,
  ) {}

  async say(
    text: string,
    showText: boolean,
    session: AbortSignal,
    whenReady: <T>(operation: () => T) => Promise<Awaited<T>>,
  ): Promise<void> {
    await whenReady(() => this.text.set(text));
    const provider = this.provider;
    if (provider && safeText(text)) {
      while (true) {
        const controller = await whenReady(() => {
          if (this.muted() || !this.enabled()) return;
          this.phase.set('thinking');
          return (this.playback = new AbortController());
        });
        if (!controller) break;
        const signal = AbortSignal.any([session, controller.signal]);
        try {
          const blob = await bounded(
            signal,
            (cancel) => provider.synthesize({ text, language: this.language }, cancel),
            20000,
          );
          await playAudio(
            this.document,
            blob,
            signal,
            () => this.phase.set('speaking'),
            (retry) => {
              this.retry = retry;
              this.audioReady.set(true);
              this.phase.set('waiting');
            },
            this.connect,
          );
          await whenReady(() => this.phase.set('waiting'));
          return;
        } catch {
          session.throwIfAborted();
          if (controller.signal.reason === pausedPlayback) continue;
          if (!signal.aborted)
            this.notice.set('Voice is unavailable. The explanation is shown as text.');
          break;
        } finally {
          if (this.playback === controller) this.stop();
        }
      }
    }
    await whenReady(() => this.phase.set('waiting'));
    if (showText) {
      await bounded(
        session,
        (signal) =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(
              resolve,
              Math.min(3500, Math.max(850, text.split(/\s+/).length * 210)),
            );
            signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
          }),
        5000,
      );
      await whenReady(() => {});
    }
  }

  toggleSpeaker(): void {
    if (this.retry) {
      const play = this.retry;
      this.clearRetry();
      play();
      return;
    }
    this.muted.update((value) => !value);
    if (this.muted()) this.playback?.abort();
  }

  pause(): void {
    this.playback?.abort(pausedPlayback);
    this.clearRetry();
  }

  stop(): void {
    this.playback?.abort();
    this.playback = undefined;
    this.clearRetry();
  }

  private clearRetry(): void {
    this.retry = undefined;
    this.audioReady.set(false);
  }
}
