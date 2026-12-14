import type { NavigatorBrainDecision, NavigatorBrainRequest, NavigatorKnowledge } from 'auto-navigator';

export type NavigatorOpenAIErrorCode = 'NAVIGATOR_OPENAI_KEY_MISSING' |
  'NAVIGATOR_OPENAI_KEY_INVALID' | 'NAVIGATOR_BUDGET_EXCEEDED' | 'NAVIGATOR_RATE_LIMIT';

export class NavigatorOpenAIError extends Error {
  constructor(code: NavigatorOpenAIErrorCode, message: string);
  readonly code: NavigatorOpenAIErrorCode;
}

export type NavigatorDeepgramErrorCode = 'NAVIGATOR_VOICE_KEY_MISSING' |
  'NAVIGATOR_VOICE_KEY_INVALID' | 'NAVIGATOR_RATE_LIMIT' |
  'NAVIGATOR_PROVIDER_TIMEOUT' | 'NAVIGATOR_PROVIDER_NETWORK';

export class NavigatorDeepgramError extends Error {
  constructor(code: NavigatorDeepgramErrorCode, message: string);
  readonly code: NavigatorDeepgramErrorCode;
}

export interface NavigatorDeepgramOptions {
  /** Optional backend-owned dotenv path. Relative paths resolve from the backend working directory. */
  envFile?: string | URL;
  apiKey?: string;
  /** Set false to keep OpenAI speech when this adapter is attached to the project assistant. */
  speech?: boolean;
  /** Set false to keep OpenAI transcription when this adapter is attached to the project assistant. */
  transcription?: boolean;
  /** Deepgram Aura REST voice model. Defaults to aura-2-thalia-en. */
  speechModel?: string;
  /** Compatibility alias for speechModel. */
  model?: string;
  /** Deepgram speech-to-text model. Defaults to nova-3. */
  transcriptionModel?: string;
  speechTimeoutMs?: number;
  transcriptionTimeoutMs?: number;
  /** Compatibility alias for speechTimeoutMs. */
  timeoutMs?: number;
}

export function createNavigatorDeepgram(options?: NavigatorDeepgramOptions): {
  speech(approvedText: string, signal?: AbortSignal): Promise<Response>;
  transcribe(audio: Blob, signal?: AbortSignal): Promise<string>;
};

export interface NavigatorOpenAI {
  pickDemoControl(input: { feature: string; request: string; controls: readonly {
    id: string; label: string; action: 'click' | 'fill' | 'select';
  }[]; completed: readonly string[] }, signal?: AbortSignal): Promise<string | null>;
  /** Input must be rebuilt from the authenticated user's approved host catalogue. */
  explain(
    approvedInput: NavigatorBrainRequest & { manualSections?: readonly { heading: string; text: string }[]; manualOverview?: boolean },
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
  /** Optional delivery instructions for a speech model that supports them. */
  speechInstructions?: string;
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
  readonly kind: import('auto-navigator').NavigatorFeatureKind;
  readonly status: 'discovered';
  readonly sources: readonly ['angular-metadata'];
}

export function createNavigatorProjectDiscovery(options: { projectRoot: string }): {
  invalidate(): void;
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
  /** Uses Deepgram for speech and transcription by default; OpenAI remains responsible for reasoning. */
  deepgram?: NavigatorDeepgramOptions;
  knowledge?: { source: string | URL; format?: 'markdown'; autoRefresh?: boolean };
  authenticate(request: Request, signal: AbortSignal): Caller | null | Promise<Caller | null>;
  allowFeature(
    feature: NavigatorDiscoveredFeature, caller: Caller, signal: AbortSignal,
  ): boolean | Promise<boolean>;
  sanitizeQuestion(
    text: string, caller: Caller, signal: AbortSignal, kind?: 'transcribe',
    context?: { knowledge: NavigatorKnowledge; module?: NavigatorKnowledge['modules'][number] },
  ): string | null | undefined | Promise<string | null | undefined>;
  approveNarration?(text: string, caller: Caller, signal: AbortSignal): boolean | Promise<boolean>;
  allowTranscription?(caller: Caller, signal: AbortSignal): boolean | Promise<boolean>;
  /** Authorize automated UI actions only against an independently isolated sandbox. */
  allowDemo?(caller: Caller, request: Request): boolean | Promise<boolean>;
}

export function createNavigatorProjectAssistant<Caller>(
  options: NavigatorProjectAssistantOptions<Caller>,
): {
  /** Shared authorized project discovery used internally by GPT reasoning and available to host policy callbacks. */
  discovery: {
    invalidate(): void;
    loadKnowledge(caller: Caller, signal?: AbortSignal): Promise<NavigatorKnowledge>;
  };
  handle(request: Request): Promise<Response>;
  prepare(signal?: AbortSignal): Promise<{ manualSections: number; manualRevision?: string; elapsedMs: number }>;
};

type ConfiguredNarrationCopy = {
  id: string; name: string; description: string; permission?: string; aliases?: readonly string[];
};

export function createConfiguredNarration(config: {
  demos?: readonly (ConfiguredNarrationCopy & {
    result: string; steps: readonly { instruction: string }[]; preview?: object;
  })[];
  explainers?: readonly ConfiguredNarrationCopy[];
  combos?: readonly { demoId: string; explainerId?: string; intro: string; outro: string }[];
}, applicationName: string): {
  findQuestion(question: string): { name: string; preview: boolean } | undefined;
  approve(text: string, hasPermission: (permission: string) => boolean): boolean | undefined;
};

