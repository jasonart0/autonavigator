import type {
  NavigatorBrainDecision,
  NavigatorBrainProvider,
  NavigatorDemoProvider,
  NavigatorTranscriptionProvider,
  NavigatorVoiceProvider,
} from './core/contracts';
import { providerErrorCode } from './core/provider-errors';
import { assertNavigatorBrowserHeaders } from './core/security';

/** Shared by the request providers and project knowledge reader. */
export function navigatorApiPath(endpoint = '/api/navigator'): string {
  const path = endpoint.replace(/\/$/, '');
  if (!/^(?:\/[a-zA-Z0-9_-]+)+$/.test(path))
    throw new Error('Navigator requires a same-origin API path.');
  return path;
}

/** Connects Navigator to its authenticated, same-origin host backend routes. */
export function createNavigatorHttpProviders(
  options: { endpoint?: string; voiceInput?: boolean; automaticDemo?: boolean; headers?: () => HeadersInit } = {},
): {
  brain: NavigatorBrainProvider;
  voice: NavigatorVoiceProvider;
  transcription?: NavigatorTranscriptionProvider;
  demo?: NavigatorDemoProvider;
} {
  const endpoint = navigatorApiPath(options.endpoint);

  async function post(route: string, data: unknown, signal: AbortSignal): Promise<Response> {
    const form = data instanceof FormData;
    const headers = new Headers(options.headers?.());
    assertNavigatorBrowserHeaders(headers);
    if (form) headers.delete('Content-Type');
    else headers.set('Content-Type', 'application/json');
    const response = await fetch(`${endpoint}/${route}`, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers,
      body: form ? data : JSON.stringify(data),
      signal,
    });
    if (response.ok) return response;
    const failure: unknown = await response.json().catch(() => null);
    const code = providerErrorCode(failure);
    const error = new Error('The host Navigator service is unavailable.');
    if (code === 'NAVIGATOR_OPENAI_KEY_MISSING' || code === 'NAVIGATOR_OPENAI_KEY_INVALID' ||
        code === 'NAVIGATOR_VOICE_KEY_MISSING' || code === 'NAVIGATOR_VOICE_KEY_INVALID' ||
        code === 'NAVIGATOR_BUDGET_EXCEEDED' || code === 'NAVIGATOR_RATE_LIMIT' ||
        code === 'NAVIGATOR_PROVIDER_TIMEOUT' || code === 'NAVIGATOR_PROVIDER_NETWORK' ||
        code === 'NAVIGATOR_PROVIDER_INTERRUPTED' ||
        code === 'NAVIGATOR_MANUAL_UNAVAILABLE')
      throw Object.assign(error, { code });
    if (route === 'transcribe') {
      if (code === 'NAVIGATOR_NO_SPEECH' || code === 'NAVIGATOR_UNMATCHED_TRANSCRIPT' ||
          code === 'NAVIGATOR_PRIVATE_QUESTION' || code === 'NAVIGATOR_BAD_REQUEST' ||
          code === 'NAVIGATOR_UNAVAILABLE')
        throw Object.assign(error, { code });
      if (response.status === 401) throw Object.assign(error, { code: 'NAVIGATOR_SIGN_IN' });
      if (response.status === 403) throw Object.assign(error, { code: 'NAVIGATOR_FORBIDDEN' });
      if (response.status === 413) throw Object.assign(error, { code: 'NAVIGATOR_REQUEST_TOO_LARGE' });
    }
    if (route === 'speech') {
      if (response.status === 401) throw Object.assign(error, { code: 'NAVIGATOR_SIGN_IN' });
      if (response.status === 403) throw Object.assign(error, { code: 'NAVIGATOR_FORBIDDEN' });
    }
    if (route === 'explain') {
      if (code === 'NAVIGATOR_PRIVATE_QUESTION') throw Object.assign(error, { code });
      if (response.status === 401) throw Object.assign(error, { code: 'NAVIGATOR_SIGN_IN' });
      if (response.status === 403) throw Object.assign(error, { code: 'NAVIGATOR_FORBIDDEN' });
      if (response.status === 413) throw Object.assign(error, { code: 'NAVIGATOR_REQUEST_TOO_LARGE' });
    }
    if (response.status === 429) throw Object.assign(error, { code: 'NAVIGATOR_RATE_LIMIT' });
    throw error;
  }

  return {
    brain: {
      async explain(request, signal) {
        const response = await post('explain', request, signal);
        return readDecision(await response.json());
      },
    },
    voice: {
      async synthesize(request, signal) {
        return (await post('speech', request, signal)).blob();
      },
      async stream(request, signal) {
        return post('speech', request, signal);
      },
    },
    transcription: options.voiceInput ? {
      async transcribe(audio, signal) {
        const form = new FormData();
        form.append('audio', audio, 'question');
        const value: unknown = await (await post('transcribe', form, signal)).json();
        if (!value || typeof value !== 'object' || !('text' in value) || typeof value.text !== 'string')
          throw new Error('The host returned an invalid transcript.');
        return value.text;
      },
    } : undefined,
    demo: options.automaticDemo ? {
      async next(request, signal) {
        const value: unknown = await (await post('demo', request, signal)).json();
        if (!value || typeof value !== 'object' || !('controlId' in value))
          throw new Error('The host returned an invalid demo action.');
        if (value.controlId === null) return { controlId: null };
        if (typeof value.controlId !== 'string' || !('instruction' in value) ||
            typeof value.instruction !== 'string')
          throw new Error('The host returned an invalid demo action.');
        return { controlId: value.controlId, instruction: value.instruction };
      },
    } : undefined,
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
  for (const field of ['explanation', 'closing', 'featureId', 'workflowId', 'manualTopic'] as const) {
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
  if ('exploreAll' in value && typeof value.exploreAll !== 'boolean')
    throw new Error('The host returned an invalid Navigator decision.');
  if ('manualGrounded' in value && typeof value.manualGrounded !== 'boolean')
    throw new Error('The host returned an invalid Navigator decision.');
  if ('manualPath' in value && (!Array.isArray(value.manualPath) || value.manualPath.length > 8 ||
      value.manualPath.some((label: unknown) => typeof label !== 'string' || label.length > 140)))
    throw new Error('The host returned an invalid Navigator decision.');
  if ('manualSources' in value && (!Array.isArray(value.manualSources) || value.manualSources.length > 12 ||
      value.manualSources.some((label: unknown) => typeof label !== 'string' || label.length > 140)))
    throw new Error('The host returned an invalid Navigator decision.');
  return value as NavigatorBrainDecision;
}
