export type NavigatorMode = 'guide' | 'demo';
export type NavigatorIntent =
  'location' | 'workflow' | 'recommendation' | 'explanation' | 'clarification' | 'unsupported';
export type NavigatorActionRisk = 'read' | 'record' | 'save' | 'submit' | 'send' | 'modify';

export interface NavigatorLocation {
  screenId: string;
  controlId: string;
}

export interface NavigatorStep extends NavigatorLocation {
  id: string;
  instruction: string;
  /** This transition must be confirmed by the host for both modes. */
  completionSignal: string;
  guideEvent?: 'click' | 'change' | 'input' | 'submit';
  allowDemo?: boolean;
  permission?: string;
  risk: NavigatorActionRisk;
  confirmation?: string;
}

export interface NavigatorWorkflow {
  id: string;
  /** Display title and an optional phrase for matching a request, such as Add a lead. */
  name?: string;
  description: string;
  steps: readonly NavigatorStep[];
  expectedResult?: string;
}

/** Host-authored speech. Use {applicationName} and {featureName} for labels. */
export interface NavigatorNarrationLines {
  intro?: string;
  outro?: string;
}

export interface NavigatorFeature {
  id: string;
  name: string;
  description: string;
  keywords?: readonly string[];
  benefit?: string;
  options?: readonly string[];
  limitations?: readonly string[];
  relatedFeatureIds?: readonly string[];
  permission?: string;
  location?: NavigatorLocation;
  workflows?: readonly NavigatorWorkflow[];
  presentation?: NavigatorNarrationLines & {
    /** Suppress the standard intro and outro for a standalone explanation or demo. */
    narration?: false;
    /** Approved demo for typed explanations. Every step must be read-only and allow Demo. */
    demoWorkflowId?: string;
  };
}

export interface NavigatorKnowledge {
  version: string;
  /** The authenticated backend has authorized its isolated demo environment. */
  automaticDemo?: boolean;
  modules: readonly { id: string; name: string; featureIds: readonly string[] }[];
  screens: readonly { id: string; name: string }[];
  controls: readonly { id: string; screenId: string; label: string; permission?: string }[];
  features: readonly NavigatorFeature[];
}

/** Public product metadata from the host's authorized module registry. */
export interface NavigatorModuleSummary {
  id: string;
  name: string;
  description?: string;
  keywords?: readonly string[];
  permission?: string;
  location?: NavigatorLocation;
  presentation?: NavigatorNarrationLines;
}

/** Identifiers only. The library intersects these with the approved catalogue. */
export interface NavigatorScreenContext {
  screenId?: string;
  focusedControlId?: string;
  visibleControlIds?: readonly string[];
}

export interface NavigatorBrainRequest {
  request: string;
  mode: NavigatorMode;
  applicationName: string;
  applicationDescription?: string;
  catalogueVersion?: string;
  context: NavigatorScreenContext;
  features: readonly {
    id: string;
    name: string;
    description: string;
    keywords?: readonly string[];
    benefit?: string;
    options?: readonly string[];
    limitations?: readonly string[];
    relatedFeatureIds?: readonly string[];
    moduleNames: readonly string[];
    workflows: readonly {
      id: string;
      name?: string;
      description: string;
      stepIds: readonly string[];
      /** Approved educational text, independent of the execution plan. */
      instructions?: readonly string[];
    }[];
    hasLocation: boolean;
  }[];
  previousFeatureId?: string;
  previousStepId?: string;
  /** Set only for an explicit workflow button selection. Typed requests are explanation-only. */
  selectedWorkflow?: { featureId: string; workflowId: string };
}

export interface NavigatorBrainDecision {
  intent: NavigatorIntent;
  explanation?: string;
  closing?: string;
  /** A module overview with an explicit request to explore all accessible features. */
  exploreAll?: boolean;
  featureId?: string;
  workflowId?: string;
  /** When supplied, the complete ordered list must match the selected approved workflow. */
  proposedStepIds?: readonly string[];
}

export interface NavigatorBrainProgress {
  featureId: string;
  workflowId: string;
  completedStepId: string;
  completionSignal: string;
  context: NavigatorScreenContext;
}

export interface NavigatorBrainProvider {
  explain(request: NavigatorBrainRequest, signal: AbortSignal): Promise<NavigatorBrainDecision>;
  observe?(
    progress: NavigatorBrainProgress,
    signal: AbortSignal,
  ): Promise<{ explanation?: string } | void>;
}

export interface NavigatorVoiceProvider {
  synthesize(request: { text: string; language?: string }, signal: AbortSignal): Promise<Blob>;
}

export interface NavigatorTranscriptionProvider {
  transcribe(audio: Blob, signal: AbortSignal): Promise<string>;
}

export interface NavigatorDemoRequest {
  featureId: string;
  request: string;
  controls: readonly { id: string; label: string; action: 'click' | 'fill' | 'select' }[];
  completed: readonly string[];
}

export interface NavigatorDemoProvider {
  next(request: NavigatorDemoRequest, signal: AbortSignal): Promise<{ controlId: string | null; instruction?: string }>;
}

export interface NavigatorActionContext {
  sessionId: string;
  featureId: string;
  workflowId: string;
  stepId: string;
  controlId: string;
  completionSignal: string;
  previousRevision: number;
  confirmed: boolean;
}

export interface NavigatorCompletion {
  signal: string;
  revision: number;
}

export interface NavigatorHostBridge {
  isAuthenticated(): boolean;
  hasPermission(permission: string): boolean;
  /** Return approved text or null. Implement domain-specific redaction here. */
  sanitizeRequest(request: string): string | null;
  loadKnowledge(signal: AbortSignal): Promise<NavigatorKnowledge>;
  readContext(): NavigatorScreenContext;
  getControl(controlId: string): HTMLElement | null;
  navigate?(screenId: string, signal: AbortSignal): Promise<void>;
  execute?(action: NavigatorActionContext, signal: AbortSignal): Promise<void>;
  readCompletionRevision?(completionSignal: string): number;
  waitForCompletion?(
    action: NavigatorActionContext,
    signal: AbortSignal,
  ): Promise<NavigatorCompletion | null>;
  cancel?(sessionId: string): void;
  onAccessChanged?(refresh: () => void): () => void;
  /** Notify Navigator when catalogue content or its version changes. */
  onKnowledgeChanged?(refresh: () => void): () => void;
}

export interface NavigatorConfig {
  applicationName: string;
  applicationDescription?: string;
  /** Same-origin base path for the authenticated backend. */
  apiEndpoint?: string;
  /** Requires an authorized transcription route and browser consent. */
  voiceInput?: boolean;
  /** Enables an opt-in, hands-free voice conversation using the host voice providers. */
  voiceCall?: boolean;
  /** Optional opening line. The host voice provider must approve this exact text. */
  voiceCallGreeting?: string;
  /** Optional short replies keyed by the exact approved transcript from the host. */
  voiceCallReplies?: Readonly<Record<string, string>>;
  /** Optional app element selector for recordings that exclude the Navigator controls. */
  recordingTarget?: string;
  /** Opt in to local, read-only guidance within the currently authorized app view. */
  screenGuideRoot?: () => HTMLElement | null;
  /** Allow typed location questions to navigate to registered targets. */
  navigateOnLocation?: boolean;
  /** Maximum duration of one explanation or walkthrough. */
  sessionTimeoutMs?: number;
  navigatorName?: string;
  launcherLabel?: string;
  submitLabel?: string;
  textareaLabel?: string;
  placeholder?: string;
  /** When supplied, only registered feature IDs explicitly set to true are available. */
  features?: Readonly<Record<string, boolean>>;
  locale?: string;
  preferredLanguage?: string;
  branding?: { primaryColor?: string; darkColor?: string; logoUrl?: string };
  /** Guide is the default. Demo requires explicit host action approval. */
  defaultMode?: NavigatorMode;
  /** Defaults for a narrated explanation, with opt-in read-only demos. */
  presentation?: NavigatorNarrationLines & { demoOnExplain?: boolean };
  /** Automated interaction runs only on the authorized, isolated demo deployment. */
  automaticDemo?: {
    sandboxOrigin: string;
    isAuthorized(): boolean;
    modes?: Readonly<Record<string, 'demo' | 'explain' | 'combo'>>;
  };
  hostBridge: NavigatorHostBridge;
  providers?: {
    brain?: NavigatorBrainProvider;
    voice?: NavigatorVoiceProvider;
    transcription?: NavigatorTranscriptionProvider;
    demo?: NavigatorDemoProvider;
  };
}
