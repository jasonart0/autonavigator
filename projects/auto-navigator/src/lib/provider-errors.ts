export function providerErrorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

export const missingBrainMessage =
  'OpenAI API key is missing. Set AUTO_NAVIGATOR_OPENAI_API_KEY in the host backend.';

export function brainErrorMessage(error: unknown): string {
  const code = providerErrorCode(error);
  if (code === 'NAVIGATOR_OPENAI_KEY_MISSING') return missingBrainMessage;
  if (code === 'NAVIGATOR_OPENAI_KEY_INVALID')
    return 'OpenAI rejected the Navigator API key or its permissions. Check AUTO_NAVIGATOR_OPENAI_API_KEY in the host backend.';
  return 'The host assistant is unavailable. Try again or contact your administrator.';
}
