import type { NavigatorBrainDecision, NavigatorBrainRequest, NavigatorKnowledge } from 'auto-navigator';

export type NavigatorOpenAIErrorCode = 'NAVIGATOR_OPENAI_KEY_MISSING' |
  'NAVIGATOR_OPENAI_KEY_INVALID' | 'NAVIGATOR_BUDGET_EXCEEDED' | 'NAVIGATOR_RATE_LIMIT';

export class NavigatorOpenAIError extends Error {
  constructor(code: NavigatorOpenAIErrorCode, message: string);
  readonly code: NavigatorOpenAIErrorCode;
}

export interface NavigatorOpenAI {
  /** Input must be rebuilt from the authenticated user's approved host catalogue. */
  explain(
    approvedInput: NavigatorBrainRequest,
    signal?: AbortSignal,
  ): Promise<NavigatorBrainDecision>;
  /** Narrate only text approved under the host's data and usage policies. */
  speech(approvedText: string, signal?: AbortSignal): Promise<Response>;
  /** Accepts only host-authorized recordings of product questions. */
  transcribe(audio: Blob, signal?: AbortSignal): Promise<string>;
}

type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
type NavigatorOperation = 'responses' | 'audio/speech' | 'audio/transcriptions';

export interface NavigatorOpenAIOptions {
  /** Optional backend-owned dotenv path. Relative paths resolve from the backend working directory. */
  envFile?: string | URL;
  apiKey?: string;
  brainModel?: string;
  speechModel?: string;
  voice?: string;
  transcriptionModel?: string;
  reasoningEffort?: ReasoningEffort;
  workflowReasoningEffort?: ReasoningEffort;
  /** Use one strict function proposal instead of a Structured Outputs message. */
  useFunctionTool?: boolean;
  /** Reserve host-owned quota before any upstream request. Throw to deny the request. */
  beforeRequest?(
    operation: NavigatorOperation,
    signal: AbortSignal,
  ): void | Promise<void>;
  /** Reports available counts without the question, recording, response text, or credential. */
  onUsage?(usage: {
    operation: NavigatorOperation;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
    inputCharacters?: number;
    audioSeconds?: number;
    audioBytes?: number;
  }): void | Promise<void>;
}

/** Node backend only. Defaults to the dedicated Navigator environment configuration. */
export function createNavigatorOpenAI(options?: NavigatorOpenAIOptions): NavigatorOpenAI;

export interface NavigatorDiscoveredFeature {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'route' | 'component' | 'module' | 'area' | 'label';
}

export function createNavigatorProjectDiscovery(options: { projectRoot: string }): {
  loadKnowledge(
    allowFeature: (feature: NavigatorDiscoveredFeature, signal?: AbortSignal) => boolean | Promise<boolean>,
    signal?: AbortSignal,
  ): Promise<NavigatorKnowledge>;
};

export interface NavigatorProjectAssistantOptions<Caller> {
  projectRoot: string;
  applicationName: string;
  apiEndpoint?: string;
  openAI?: NavigatorOpenAIOptions;
  authenticate(request: Request, signal: AbortSignal): Caller | null | Promise<Caller | null>;
  allowFeature(
    feature: NavigatorDiscoveredFeature, caller: Caller, signal: AbortSignal,
  ): boolean | Promise<boolean>;
  sanitizeQuestion(
    text: string, caller: Caller, signal: AbortSignal,
  ): string | null | Promise<string | null>;
  approveNarration?(text: string, caller: Caller, signal: AbortSignal): boolean | Promise<boolean>;
  allowTranscription?(caller: Caller, signal: AbortSignal): boolean | Promise<boolean>;
}

export function createNavigatorProjectAssistant<Caller>(
  options: NavigatorProjectAssistantOptions<Caller>,
): { handle(request: Request): Promise<Response> };
