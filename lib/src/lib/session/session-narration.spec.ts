import { signal } from '@angular/core';
import { expect, it, vi } from 'vitest';
import { SessionNarration, type SessionPhase } from './session-narration';

it('advances text-only demo steps sooner than regular explanations', async () => {
  vi.useFakeTimers();
  try {
    const phase = signal<SessionPhase>('thinking');
    const narration = new SessionNarration(document, phase);
    const session = new AbortController().signal;
    const whenReady = <T>(operation: () => T): Promise<Awaited<T>> => Promise.resolve(operation());
    const stepDone = vi.fn();
    const explanationDone = vi.fn();
    const caption = 'Open the appointment tab';
    const step = narration.say(caption, true, session, whenReady, undefined, true).then(stepDone);
    await vi.advanceTimersByTimeAsync(299);
    expect(stepDone).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(stepDone).toHaveBeenCalledOnce();

    const explanation = narration.say(caption, true, session, whenReady).then(explanationDone);
    await vi.advanceTimersByTimeAsync(649);
    expect(explanationDone).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(explanationDone).toHaveBeenCalledOnce();
    await Promise.all([step, explanation]);
  } finally {
    vi.useRealTimers();
  }
});

it('reuses prefetched narration instead of requesting the same audio after an action', async () => {
  const phase = signal<SessionPhase>('thinking');
  const synthesize = vi.fn(async () => new Blob(['voice'], { type: 'audio/mpeg' }));
  const stream = vi.fn(async () => new Response('unused', { headers: { 'Content-Type': 'audio/mpeg' } }));
  const session = new AbortController().signal;
  const narration = new SessionNarration(document, phase, { synthesize, stream });
  const playback = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    queueMicrotask(() => this.dispatchEvent(new Event('ended')));
    return Promise.resolve();
  });
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  try {
    narration.prefetch('The workflow is complete.', session);
    await Promise.resolve();
    await narration.say('The workflow is complete.', false, session,
      <T>(operation: () => T) => Promise.resolve(operation()));
    expect(synthesize).toHaveBeenCalledOnce();
    expect(stream).not.toHaveBeenCalled();
    expect(playback).toHaveBeenCalledOnce();
  } finally {
    playback.mockRestore();
    pause.mockRestore();
  }
});

it('reports when the host explicitly denies workflow narration', async () => {
  const phase = signal<SessionPhase>('thinking');
  const error = Object.assign(new Error('Host denied narration.'), { code: 'NAVIGATOR_FORBIDDEN' });
  const narration = new SessionNarration(document, phase, {
    synthesize: vi.fn().mockRejectedValue(error),
  });
  await narration.say('Open the Scheduler.', false, new AbortController().signal,
    <T>(operation: () => T) => Promise.resolve(operation()));
  expect(narration.notice()).toBe('The host did not authorize voice narration for this step.');
});
