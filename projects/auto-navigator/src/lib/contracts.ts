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
  manualKnowledge?: boolean;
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
  /** Static module label for disambiguating help. The backend must validate it against its catalogue. */
  moduleName?: string;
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
  manualKnowledge?: boolean;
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
    /** Authorized source relationships supplied for explanation, independent of live navigation. */
    sourceParents?: readonly string[];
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
  manualGrounded?: boolean;
  /** Title of the most relevant host manual section, useful for matching an approved workflow. */
  manualTopic?: string;
  manualSources?: readonly string[];
  /** Approved manual navigation labels; these are reference data, never selectors. */
  manualPath?: readonly string[];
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
  /** Optional progressive MP3 response from the authenticated host. */
  stream?(request: { text: string; language?: string }, signal: AbortSignal): Promise<Response>;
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
  /** Resolve a live element to a static label and ID from the host's approved control mapping. */
  describeManualNavigationControl?(element: HTMLElement): { id: string; label: string } | null;
  /** Execute an approved read-only manual navigation control. Recheck access and the live target in the host. */
  executeManualNavigation?(controlId: string, signal: AbortSignal): void | Promise<void>;
  navigate?(screenId: string, signal: AbortSignal): Promise<void>;
  execute?(action: NavigatorActionContext, signal: AbortSignal): Promise<void>;
  readCompletionRevision?(completionSignal: string): number;
  waitForCompletion?(
    action: NavigatorActionContext,
    signal: AbortSignal,
  ): Promise<NavigatorCompletion | null>;
  /** Fill a verified demo draft in-place without submitting it. Request values stay local. */
  fillDemoDraft?(workflowId: string, request: string, signal: AbortSignal): Promise<string | undefined>;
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
  /** Show the microphone picker by default. The component input can override this. */
  deviceSelection?: boolean;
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
  /** Host-approved container for main tabs in a read-only manual demo. */
  manualNavigationRoot?: () => HTMLElement | null;
  /** Allow read-only navigation of exact named ARIA tabs inside the configured EHR roots. */
  navigateNamedTabs?: boolean;
  /** Run verified live navigation without instruction-only answers or generated recaps. */
  liveNavigationOnly?: boolean;
  /** Observe registered controls within the current authorized SPA workspace. */
  observation?: NavigatorObservation;
  /** Preload knowledge and prepare eligible registered workflows after authentication. */
  preparation?: NavigatorPreparationOptions;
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
  /** Prepare one upcoming verified line for non-streaming voice providers. */
  prefetchNarration?: boolean;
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

export interface NavigatorControlState {
  id: string;
  visible: boolean;
  disabled: boolean;
  selected: boolean;
  expanded: boolean;
  required: boolean;
  role?: string;
  inputType?: string;
}

export interface NavigatorObservation {
  /** Return a stable host-owned ancestor or the current workspace. */
  root(): HTMLElement | null;
  onChange?(screenId: string | undefined, controls: readonly NavigatorControlState[]): void;
}

export interface NavigatorPreparationOptions {
  /** Non-secret namespace covering the app, package, manual, registry and access revisions. */
  revision(): string;
  /** Optional authenticated, host-owned store for prepared workflow references. */
  store?: {
    read(revision: string, signal: AbortSignal): Promise<unknown>;
    write(revision: string, entries: readonly NavigatorPreparedWorkflow[], signal: AbortSignal): Promise<void>;
  };
  onStatus?(status: NavigatorPreparationStatus): void;
}

export interface NavigatorPreparedWorkflow {
  featureId: string;
  workflowId: string;
}

export interface NavigatorCoverage {
  featureId: string;
  workflowId: string;
  verifiedStepIds: readonly string[];
  remainingStepIds: readonly string[];
  status: 'in-progress' | 'verified' | 'blocked' | 'stopped';
}

export interface NavigatorPreparationStatus {
  state: 'initializing' | 'indexing' | 'ready' | 'partially-ready' | 'limited';
  modules: number;
  features: number;
  controls: number;
  prepared: number;
  cacheHits: number;
  elapsedMs: number;
}
