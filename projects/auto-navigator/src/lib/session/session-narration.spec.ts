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
