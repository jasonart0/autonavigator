import type {
  NavigatorBrainDecision,
  NavigatorBrainProvider,
  NavigatorVoiceProvider,
} from './contracts';
import { providerErrorCode } from './provider-errors';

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
    const code = providerErrorCode(failure);
    const error = new Error('The host Navigator service is unavailable.');
    if (code === 'NAVIGATOR_OPENAI_KEY_MISSING' || code === 'NAVIGATOR_OPENAI_KEY_INVALID')
      throw Object.assign(error, { code });
    throw error;
  }

  return {
    brain: {
      async explain(request, signal) {
        const response = await post('/api/navigator/explain', request, signal);
        return readDecision(await response.json());
      },
    },
    voice: {
      async synthesize(request, signal) {
        return (await post('/api/navigator/speech', request, signal)).blob();
      },
    },
  };
}

const intents: ReadonlySet<unknown> = new Set<NavigatorBrainDecision['intent']>([
  'location',
  'workflow',
  'recommendation',
  'explanation',
  'clarification',
  'unsupported',
]);

function readDecision(value: unknown): NavigatorBrainDecision {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('intent' in value) ||
    !intents.has(value.intent)
  ) {
    throw new Error('The host returned an invalid Navigator decision.');
  }
  for (const field of ['explanation', 'featureId', 'workflowId'] as const) {
    if (field in value && typeof (value as Record<string, unknown>)[field] !== 'string')
      throw new Error('The host returned an invalid Navigator decision.');
  }
  if (
    'proposedStepIds' in value &&
    (!Array.isArray(value.proposedStepIds) ||
      !value.proposedStepIds.every((id: unknown) => typeof id === 'string'))
  ) {
    throw new Error('The host returned an invalid Navigator decision.');
  }
  return value as NavigatorBrainDecision;
}
