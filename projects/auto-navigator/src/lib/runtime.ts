export function abortable<T>(operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    void Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return operation();
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', cancel));
  });
}

export async function bounded<T>(
  signal: AbortSignal,
  operation: (signal: AbortSignal) => Promise<T>,
  ms = 15000,
): Promise<T> {
  const timeout = new AbortController();
  const combined = AbortSignal.any([signal, timeout.signal]);
  const timer = setTimeout(() => timeout.abort(new Error('The host did not respond in time.')), ms);
  try {
    return await abortable(() => operation(combined), combined);
  } finally {
    clearTimeout(timer);
  }
}

export function waitForTrustedAction(
  document: Document,
  eventName: string,
  control: () => HTMLElement | null,
  revision: () => number,
  active: () => boolean,
  signal: AbortSignal,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener('abort', cancel, { once: true });
    const listener = (event: Event) => {
      if (
        !event.isTrusted ||
        !active() ||
        !event.target ||
        !control()?.contains(event.target as Node)
      )
        return;
      try {
        resolve(revision());
      } catch (error) {
        reject(error);
      } finally {
        signal.removeEventListener('abort', cancel);
        document.removeEventListener(eventName, listener, true);
      }
    };
    document.addEventListener(eventName, listener, { signal, capture: true });
  });
}
