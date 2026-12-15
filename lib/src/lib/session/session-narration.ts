import { signal, type WritableSignal } from '@angular/core';
import { canStreamAudio, collectAudio, playAudio } from './audio';
import type { NavigatorVoiceProvider } from '../core/contracts';
import { providerErrorCode } from '../core/provider-errors';
import { safeText } from '../core/policy';
import { bounded } from '../core/runtime';

export type SessionPhase = 'thinking' | 'speaking' | 'waiting' | 'paused';
const pausedPlayback = Symbol('paused playback');

export class SessionNarration {
  readonly text = signal('');
  readonly notice = signal('');
  readonly muted = signal(false);
  readonly audioReady = signal(false);
  readonly rate = signal(1);
  private playback?: AbortController;
  private player?: HTMLAudioElement;
  private retry?: () => void;
  private prepared?: { text: string; session: AbortSignal; controller: AbortController; audio: Promise<Blob | undefined> };

  constructor(
    private readonly document: Document,
    private readonly phase: WritableSignal<SessionPhase>,
    private readonly provider?: NavigatorVoiceProvider,
    private readonly language?: string,
    private readonly connect?: (player: HTMLAudioElement) => (() => void) | undefined,
    private readonly enabled: () => boolean = () => true,
  ) {}

  prefetch(text: string, session: AbortSignal): void {
    if (!this.provider || !safeText(text) || this.muted() || !this.enabled() || session.aborted)
      return;
    if (this.prepared?.text === text && this.prepared.session === session) return;
    this.cancelPrefetch();
    const controller = new AbortController();
    const audio = bounded(AbortSignal.any([session, controller.signal]),
      (signal) => this.provider!.synthesize({ text, language: this.language }, signal), 20_000).catch(() => undefined);
    this.prepared = { text, session, controller, audio };
  }

  cancelPrefetch(): void {
    this.prepared?.controller.abort();
    this.prepared = undefined;
  }

  async say(
    text: string,
    showText: boolean,
    session: AbortSignal,
    whenReady: <T>(operation: () => T) => Promise<Awaited<T>>,
    onAudioStart?: () => void,
    demoStep = false,
  ): Promise<void> {
    await whenReady(() => this.text.set(text));
    const provider = this.provider;
    if (provider && safeText(text)) {
      let blob: Blob | undefined;
      let cachedStream: Promise<Blob> | undefined;
      const streamController = new AbortController();
      const position = { seconds: 0 };
      try {
        while (true) {
          const controller = await whenReady(() => {
            if (this.muted() || !this.enabled()) return;
            this.phase.set('thinking');
            return (this.playback = new AbortController());
          });
          if (!controller) break;
          const signal = AbortSignal.any([session, controller.signal]);
          let progressive = false;
          try {
            const request = { text, language: this.language };
            const prepared = this.prepared;
            if (!blob && prepared?.text === text && prepared.session === session) {
              blob = await bounded(signal, () => prepared.audio, 20_000);
              if (this.prepared === prepared) this.prepared = undefined;
            }
            let audio: Blob | ReadableStream<Uint8Array>;
            if (!cachedStream && !blob && provider.stream && canStreamAudio()) {
              const response = await bounded(
                AbortSignal.any([session, streamController.signal]),
                (cancel) => provider.stream!(request, cancel),
                20000,
              );
              if (
                response.body &&
                /^audio\/mpeg\b/i.test(response.headers.get('content-type') ?? '')
              ) {
                const [play, cache] = response.body.tee();
                cachedStream = collectAudio(cache);
                void cachedStream.catch(() => {});
                if (signal.aborted) void play.cancel().catch(() => {});
                audio = play;
                progressive = true;
              } else {
                blob = await response.blob();
                audio = blob;
              }
            } else {
              blob ??= await bounded(
                signal,
                (cancel) => cachedStream ?? provider.synthesize(request, cancel),
                20000,
              );
              audio = blob;
            }
            await playAudio(
              this.document,
              audio,
              signal,
              () => {
                this.phase.set('speaking');
                onAudioStart?.();
              },
              (retry) => {
                this.retry = retry;
                this.audioReady.set(true);
                this.phase.set('waiting');
              },
              (player) => {
                this.player = player;
                const disconnect = this.connect?.(player);
                return () => {
                  if (this.player === player) this.player = undefined;
                  disconnect?.();
                };
              },
              position,
              this.rate(),
            );
            await whenReady(() => this.phase.set('waiting'));
            return;
          } catch (error) {
            session.throwIfAborted();
            if (controller.signal.reason === pausedPlayback) continue;
            if (progressive && !signal.aborted && position.seconds === 0) continue;
            if (!signal.aborted) this.notice.set(
              providerErrorCode(error) === 'NAVIGATOR_FORBIDDEN'
                ? 'The host did not authorize voice narration for this step.'
                : 'Voice is unavailable. The explanation is shown as text.',
            );
            break;
          } finally {
            if (this.playback === controller) this.stop();
          }
        }
      } finally {
        streamController.abort();
      }
    }
    await whenReady(() => this.phase.set('waiting'));
    if (showText) {
      const words = text.trim().split(/\s+/).length;
      const captionDelay = demoStep
        ? Math.min(1000, Math.max(250, (words * 75) / this.rate()))
        : Math.min(3000, Math.max(650, (words * 150) / this.rate()));
      await bounded(
        session,
        (signal) =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, captionDelay);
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
    if (this.muted()) {
      this.playback?.abort();
      this.cancelPrefetch();
    }
  }

  setRate(rate: number): void {
    if (![0.75, 1, 1.5, 2].includes(rate)) return;
    this.rate.set(rate);
    if (this.player) this.player.playbackRate = rate;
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
