import type { NavigatorBrainDecision, NavigatorBrainRequest } from 'auto-navigator';

export class NavigatorOpenAIError extends Error {
  constructor(
    code: 'NAVIGATOR_OPENAI_KEY_MISSING' | 'NAVIGATOR_OPENAI_KEY_INVALID',
    message: string,
  );
  readonly code: 'NAVIGATOR_OPENAI_KEY_MISSING' | 'NAVIGATOR_OPENAI_KEY_INVALID';
}

export interface NavigatorOpenAI {
  /** Input must be rebuilt from the authenticated user's approved host catalogue. */
  explain(
    approvedInput: NavigatorBrainRequest,
    signal?: AbortSignal,
  ): Promise<NavigatorBrainDecision>;
  /** Narrate only text approved under the host's data and usage policies. */
  speech(approvedText: string, signal?: AbortSignal): Promise<Response>;
}

export interface NavigatorOpenAIOptions {
  apiKey?: string;
  brainModel?: string;
  speechModel?: string;
  voice?: string;
}

/** Node backend only. Defaults to the dedicated Navigator environment configuration. */
export function createNavigatorOpenAI(options?: NavigatorOpenAIOptions): NavigatorOpenAI;
