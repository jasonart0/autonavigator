export function providerErrorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

const voiceInputMessages = new Map([
  ['NAVIGATOR_NO_SPEECH', 'No speech was detected. Speak closer to the mic and try again.'],
  ['NAVIGATOR_UNMATCHED_TRANSCRIPT', 'Say the feature name, for example: Show me Scheduler.'],
  ['NAVIGATOR_PRIVATE_QUESTION', 'Use a product question without private information.'],
]);

export function retryableVoiceInputMessage(error: unknown): string | undefined {
  const code = providerErrorCode(error);
  return typeof code === 'string' ? voiceInputMessages.get(code) : undefined;
}

export const missingBrainMessage =
  'OpenAI API key is missing. Set AUTO_NAVIGATOR_OPENAI_API_KEY in the host backend.';

export function brainErrorMessage(error: unknown): string {
  const code = providerErrorCode(error);
  if (code === 'NAVIGATOR_OPENAI_KEY_MISSING') return missingBrainMessage;
  if (code === 'NAVIGATOR_OPENAI_KEY_INVALID')
    return 'OpenAI rejected the Navigator API key or its permissions. Check AUTO_NAVIGATOR_OPENAI_API_KEY in the host backend.';
  if (code === 'NAVIGATOR_BUDGET_EXCEEDED')
    return 'Navigator has reached its AI usage budget. Contact your administrator.';
  if (code === 'NAVIGATOR_RATE_LIMIT')
    return 'Navigator is receiving too many requests. Try again shortly.';
  return 'The host assistant is unavailable. Try again or contact your administrator.';
}
