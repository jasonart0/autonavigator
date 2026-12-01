import type {
  NavigatorBrainDecision,
  NavigatorBrainProvider,
  NavigatorVoiceProvider,
} from './contracts';

/** Connects Navigator to its authenticated, same-origin host backend routes. */
export function createNavigatorHttpProviders(): {
  brain: NavigatorBrainProvider;
  voice: NavigatorVoiceProvider;
} {
  async function post(path: string, data: unknown, signal: AbortSignal): Promise<Response> {
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal,
    });
    if (response.ok) return response;
    const failure: unknown = await response.json().catch(() => null);
    const code =
      typeof failure === 'object' && failure !== null && 'code' in failure
        ? failure.code
        : undefined;
    const error = new Error('The host Navigator service is unavailable.');
    if (code === 'NAVIGATOR_OPENAI_KEY_MISSING' || code === 'NAVIGATOR_OPENAI_KEY_INVALID')
      throw Object.assign(error, { code });
    throw error;
  }

  return {
    brain: {
      async explain(request, signal) {
        const response = await post('/api/navigator/explain', request, signal);
        return response.json() as Promise<NavigatorBrainDecision>;
      },
    },
    voice: {
      async synthesize(request, signal) {
        return (await post('/api/navigator/speech', request, signal)).blob();
      },
    },
  };
}
