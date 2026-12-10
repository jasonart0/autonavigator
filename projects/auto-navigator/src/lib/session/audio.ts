const maxAudioBytes = 16 * 1024 * 1024;

export function canStreamAudio(): boolean {
  return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg');
}

export async function collectAudio(stream: ReadableStream<Uint8Array>): Promise<Blob> {
  const reader = stream.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return new Blob(chunks, { type: 'audio/mpeg' });
      bytes += value.length;
      if (bytes > maxAudioBytes) throw new Error('Navigator audio is too large.');
      chunks.push(new Uint8Array(value));
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** Play host-supplied audio, appending MP3 frames while they arrive where supported. */
export function playAudio(
  document: Document,
  audio: Blob | ReadableStream<Uint8Array>,
  signal: AbortSignal,
  speaking: () => void,
  blocked: (retry: () => void) => void,
  connect?: (player: HTMLAudioElement) => (() => void) | undefined,
  position?: { seconds: number },
  playbackRate = 1,
): Promise<void> {
  signal.throwIfAborted();
  const blob = audio instanceof Blob ? audio : undefined;
  if (blob && (!blob.type.startsWith('audio/') || !blob.size || blob.size > maxAudioBytes)) {
    return Promise.reject(new Error('The host did not return playable audio.'));
  }
  const player = document.createElement('audio');
  player.playbackRate = playbackRate;
  const disconnect = connect?.(player);
  const media = blob ? undefined : new MediaSource();
  const url = URL.createObjectURL(blob ?? media!);
  player.src = url;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const reader = audio instanceof Blob ? undefined : audio.getReader();
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', cancel);
      player.onended = null;
      player.onerror = null;
      if (error && position) position.seconds = player.currentTime;
      player.pause();
      player.removeAttribute('src');
      void reader?.cancel().catch(() => {});
      disconnect?.();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve();
    };
    const cancel = () => {
      if (position) position.seconds = player.currentTime;
      finish(signal.reason);
    };
    const play = () => {
      if (settled || signal.aborted) return;
      let playback: Promise<void>;
      try {
        if (position?.seconds) player.currentTime = position.seconds;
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
    if (media && reader) {
      media.addEventListener('sourceopen', async () => {
        if (settled) return;
        try {
          const buffer = media.addSourceBuffer('audio/mpeg');
          let bytes = 0;
          while (!settled) {
            const { done, value } = await reader.read();
            if (settled) return;
            if (done) {
              if (!bytes) throw new Error('Navigator returned empty audio.');
              media.endOfStream();
              return;
            }
            bytes += value.byteLength;
            if (bytes > maxAudioBytes) throw new Error('Navigator audio is too large.');
            await new Promise<void>((append, fail) => {
              const end = () => { cleanup(); append(); };
              const error = () => { cleanup(); fail(new Error('Navigator audio could not be decoded.')); };
              const cleanup = () => {
                buffer.removeEventListener('updateend', end);
                buffer.removeEventListener('error', error);
                buffer.removeEventListener('abort', error);
              };
              buffer.addEventListener('updateend', end, { once: true });
              buffer.addEventListener('error', error, { once: true });
              buffer.addEventListener('abort', error, { once: true });
              try { buffer.appendBuffer(new Uint8Array(value)); } catch (failure) { cleanup(); fail(failure); }
            });
          }
        } catch (error) {
          finish(error);
        }
      }, { once: true });
    }
    play();
  });
}
