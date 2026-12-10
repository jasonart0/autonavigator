export function providerErrorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

const voiceInputMessages = new Map([
  ['NAVIGATOR_NO_SPEECH', 'No speech was detected. Speak closer to the mic and try again.'],
  ['NAVIGATOR_UNMATCHED_TRANSCRIPT', 'Say the name of an available feature.'],
  ['NAVIGATOR_PRIVATE_QUESTION', 'Use a product question without private information.'],
]);

export function retryableVoiceInputMessage(error: unknown): string | undefined {
  const code = providerErrorCode(error);
  return typeof code === 'string' ? voiceInputMessages.get(code) : undefined;
}

export const missingBrainMessage =
  'Navigator intelligence is not configured on the secure host backend.';

export function knowledgeErrorMessage(error: unknown): string | undefined {
  switch (providerErrorCode(error)) {
    case 'NAVIGATOR_KNOWLEDGE_ROUTE_MISSING':
      return 'Navigator service is not connected to this app URL. Open the Navigator-enabled app or contact your administrator.';
    case 'NAVIGATOR_KNOWLEDGE_SIGN_IN':
      return 'Sign in again on this app URL to use Navigator.';
    case 'NAVIGATOR_KNOWLEDGE_FORBIDDEN':
      return 'Your current session does not have access to Navigator. Contact your administrator.';
    default:
      return undefined;
  }
}

export function brainErrorMessage(error: unknown): string {
  const code = providerErrorCode(error);
  if (code === 'NAVIGATOR_OPENAI_KEY_MISSING') return missingBrainMessage;
  if (code === 'NAVIGATOR_OPENAI_KEY_INVALID')
    return 'The host AI provider rejected its backend credential or permissions. Contact your administrator.';
  if (code === 'NAVIGATOR_VOICE_KEY_MISSING')
    return 'Navigator voice is not configured on the secure host backend.';
  if (code === 'NAVIGATOR_VOICE_KEY_INVALID')
    return 'The host voice provider rejected its backend credential or permissions. Contact your administrator.';
  if (code === 'NAVIGATOR_BUDGET_EXCEEDED')
    return 'Navigator has reached its AI usage budget. Contact your administrator.';
  if (code === 'NAVIGATOR_RATE_LIMIT')
    return 'Navigator is receiving too many requests. Try again shortly.';
  if (code === 'NAVIGATOR_PROVIDER_TIMEOUT')
    return 'The AI service took too long to respond. The session was stopped safely; try again.';
  if (code === 'NAVIGATOR_PROVIDER_NETWORK')
    return 'The AI service could not be reached. Check the backend connection and try again.';
  if (code === 'NAVIGATOR_PROVIDER_INTERRUPTED')
    return 'The AI response was interrupted before it completed. No result was applied; try again.';
  if (code === 'NAVIGATOR_MANUAL_UNAVAILABLE')
    return 'The host manual could not be loaded. Check the backend manual configuration and try again.';
  if (code === 'NAVIGATOR_SIGN_IN') return 'Sign in again on this app URL to use Navigator.';
  if (code === 'NAVIGATOR_FORBIDDEN') return 'Your current session does not have access to this Navigator request.';
  if (code === 'NAVIGATOR_PRIVATE_QUESTION') return 'Use a product question without private information.';
  if (code === 'NAVIGATOR_REQUEST_TOO_LARGE') return 'Navigator could not send this request. Try a shorter question.';
  return 'The host assistant is unavailable. Try again or contact your administrator.';
}
