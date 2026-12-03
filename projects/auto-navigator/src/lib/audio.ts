/** Play a host-supplied audio blob. The browser never needs a provider URL or credential. */
export function playAudio(
  document: Document,
  blob: Blob,
  signal: AbortSignal,
  speaking: () => void,
  blocked: (retry: () => void) => void,
  connect?: (player: HTMLAudioElement) => (() => void) | undefined,
): Promise<void> {
  signal.throwIfAborted();
  if (!blob.type.startsWith('audio/') || !blob.size || blob.size > 16 * 1024 * 1024) {
    return Promise.reject(new Error('The host did not return playable audio.'));
  }
  const player = document.createElement('audio');
  const disconnect = connect?.(player);
  const url = URL.createObjectURL(blob);
  player.src = url;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', cancel);
      player.onended = null;
      player.onerror = null;
      player.pause();
      player.removeAttribute('src');
      disconnect?.();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve();
    };
    const cancel = () => finish(signal.reason);
    const play = () => {
      if (settled || signal.aborted) return;
      let playback: Promise<void>;
      try {
        playback = player.play();
      } catch (error) {
        finish(error);
        return;
      }
      void playback.then(
        () => {
          if (!settled && !signal.aborted) speaking();
        },
        (error) => {
          if (settled || signal.aborted) return;
          if (error instanceof DOMException && error.name === 'NotAllowedError') blocked(play);
          else finish(error);
        },
      );
    };
    signal.addEventListener('abort', cancel, { once: true });
    player.onended = () => finish();
    player.onerror = () => finish(new Error('The host audio could not be played.'));
    play();
  });
}
