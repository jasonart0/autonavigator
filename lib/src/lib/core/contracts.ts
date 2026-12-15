/** Reusable execution strategy selected by a host or the `activeAs` component input. */
export type NavigatorActiveMode = 'demo' | 'explainer' | 'test';
/**
 * Public execution mode. `guide` is retained as a deprecated alias for `test` so existing
 * component integrations and provider contracts remain source compatible.
 */
export type NavigatorMode = NavigatorActiveMode | 'guide';
export type NavigatorTransportMode = 'guide' | 'demo';

export interface NavigatorExecutionStrategy {
  readonly mode: NavigatorActiveMode;
  /** Stable backend protocol used by older Navigator servers. */
  readonly transportMode: NavigatorTransportMode;
  readonly explanationOnly: boolean;
  readonly allowsNavigation: boolean;
  readonly allowsWorkflows: boolean;
  readonly allowsAutomaticActions: boolean;
}
export type NavigatorIntent =
  'location' | 'workflow' | 'recommendation' | 'explanation' | 'clarification' | 'unsupported';
export type NavigatorActionRisk = 'read' | 'record' | 'save' | 'submit' | 'send' | 'modify';
export type NavigatorTestLevel = 1 | 2 | 3;
export type NavigatorTestStatus = 'PASS' | 'FAIL' | 'SKIPPED' | 'BLOCKED' | 'NOT VERIFIED';
export type NavigatorSyntheticLifecycleStatus =
  'ACTIVE' | 'RETAINED' | 'CLEANUP PENDING' | 'CLEANED' | 'CLEANUP FAILED';
export type NavigatorEnvironmentKind = 'production' | 'demo' | 'test';
export type NavigatorEnvironmentCapability = 'read' | 'demo' | 'test';

export interface NavigatorEnvironmentIdentity {
  /** Stable non-secret deployment identifier. It must change when the environment changes. */
  id: string;
  kind: NavigatorEnvironmentKind;
  /** Exact browser origin, without credentials, paths, queries, or fragments. */
  origin: string;
}

/** Trusted host authority used to prevent automatic environment switching or capability escalation. */
export interface NavigatorEnvironmentAuthority {
  current(): NavigatorEnvironmentIdentity;
  isAuthorized(capability: NavigatorEnvironmentCapability, identity: NavigatorEnvironmentIdentity): boolean;
}
export type NavigatorFeatureStatus = 'discovered' | 'indexed' | 'verified' | 'restricted' | 'unavailable';
export type NavigatorFeatureKind =
  'module' | 'submodule' | 'feature' | 'side-menu' | 'button' | 'link' | 'tab' | 'accordion' |
  'dropdown' | 'menu' | 'input' | 'form' | 'settings' | 'dialog' | 'workflow';
export type NavigatorKnowledgeSourceKind =
  'catalogue' | 'control-api' | 'manual' | 'angular-metadata' | 'documentation' | 'host';

export interface NavigatorDocumentationReference {
  id: string;
  title: string;
  section?: string;
  source?: NavigatorKnowledgeSourceKind;
}

export interface NavigatorKnowledgeRelationship {
  fromFeatureId: string;
  toFeatureId: string;
  type: 'parent' | 'child' | 'related' | 'prerequisite';
}

export interface NavigatorPrerequisite {
  description: string;
  featureId?: string;
  permission?: string;
  controlId?: string;
}

export interface NavigatorLocation {
  screenId: string;
  controlId: string;
}

/** Host-authored state that must be observable through registered controls only. */
export interface NavigatorStateExpectation {
  screenId?: string;
  visibleControlIds?: readonly string[];
  hiddenControlIds?: readonly string[];
  selectedControlId?: string;
  expandedControlId?: string;
}

/** An approved alternative for the same workflow transition. */
export interface NavigatorStepAlternative extends NavigatorLocation {
  id: string;
  permission?: string;
  completionSignal?: string;
  expectedState?: NavigatorStateExpectation;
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
  /** Optional post-action state. Completion is not accepted until this state is also observed. */
  expectedState?: NavigatorStateExpectation;
  /** Approved controls that reach the same state when the primary control is unavailable. */
  alternatives?: readonly NavigatorStepAlternative[];
}

export interface NavigatorWorkflow {
  id: string;
  /** Display title and an optional phrase for matching a request, such as Add a lead. */
  name?: string;
  description: string;
  steps: readonly NavigatorStep[];
  expectedResult?: string;
  /** Other approved workflows that can reach the same outcome. */
  alternativeWorkflowIds?: readonly string[];
  /** Host-approved automated test metadata. Values are fixture descriptions, never real data. */
  test?: {
    level?: NavigatorTestLevel;
    syntheticData?: readonly string[];
    potentialFailures?: readonly string[];
    backendExpectation?: string;
    /** Keep positively identified synthetic records for an authorized later test. */
    retainSyntheticRecords?: boolean;
  };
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
  parentFeatureIds?: readonly string[];
  childFeatureIds?: readonly string[];
  controlIds?: readonly string[];
  prerequisites?: readonly NavigatorPrerequisite[];
  authorizedActions?: readonly NavigatorActionRisk[];
  expectedOutcomes?: readonly string[];
  documentation?: readonly NavigatorDocumentationReference[];
  kind?: NavigatorFeatureKind;
  status?: NavigatorFeatureStatus;
  sources?: readonly NavigatorKnowledgeSourceKind[];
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
  /** The authenticated host explicitly identifies this deployment as synthetic-test capable. */
  automaticTest?: boolean;
  manualKnowledge?: boolean;
  modules: readonly NavigatorModule[];
  screens: readonly NavigatorScreen[];
  controls: readonly NavigatorControl[];
  features: readonly NavigatorFeature[];
  relationships?: readonly NavigatorKnowledgeRelationship[];
  index?: NavigatorKnowledgeIndexSummary;
}

export interface NavigatorModule {
  id: string;
  name: string;
  featureIds: readonly string[];
  parentId?: string;
  permission?: string;
}

export interface NavigatorScreen {
  id: string;
  name: string;
  parentScreenId?: string;
}

export interface NavigatorControl {
  id: string;
  screenId: string;
  label: string;
  permission?: string;
  kind?: Exclude<NavigatorFeatureKind, 'module' | 'submodule' | 'feature' | 'workflow'>;
  parentControlId?: string;
  authorizedActions?: readonly ('click' | 'fill' | 'select' | 'expand' | 'navigate')[];
  prerequisiteControlIds?: readonly string[];
}

export interface NavigatorKnowledgeIndexSummary {
  revision: string;
  sourceRevisions: Readonly<Record<string, string>>;
  discovered: number;
  indexed: number;
  verified: number;
  restricted: number;
  unavailable: number;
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
  /** Approved state only; raw prior prompts are intentionally not retained. */
  previousIntent?: NavigatorIntent;
  /** Deterministic retrieval evidence. The backend must still validate every ID. */
  promptUnderstanding?: {
    language: 'english' | 'urdu' | 'roman-urdu' | 'mixed';
    intent: 'feature' | 'workflow' | 'location' | 'explanation' | 'recommendation' | 'test' | 'unknown';
    confidence: number;
    featureId?: string;
    workflowId?: string;
    alternatives: readonly string[];
    clarificationRequired: boolean;
  };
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
  controls: readonly { id: string; label: string; action: 'click' | 'fill' | 'select' | 'check' }[];
  completed: readonly string[];
}

export interface NavigatorDemoProvider {
  next(request: NavigatorDemoRequest, signal: AbortSignal): Promise<{ controlId: string | null; instruction?: string }>;
}

export interface NavigatorDemoField {
  featureId: string;
  label: string;
  type: string;
  required: boolean;
}

export interface NavigatorDemoDataProvider {
  /** Resolve only host-authorized or user-provided values. Values never go to the brain provider. */
  resolveValue(field: NavigatorDemoField, signal: AbortSignal): Promise<string | boolean | undefined>;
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
  executionMode?: NavigatorActiveMode;
  syntheticTest?: boolean;
}

export interface NavigatorCompletion {
  signal: string;
  revision: number;
}

export interface NavigatorSyntheticTestRequest {
  runId: string;
  featureId: string;
  workflowId: string;
  requirements: readonly string[];
}

export interface NavigatorSyntheticTestFixture {
  /** Opaque host-owned reference. It must not contain patient or credential data. */
  reference: string;
  /** Required for mutation/cleanup: exact created identifiers. Raw record values must never be returned. */
  records?: readonly { recordId: string; createdAt?: string }[];
}

export interface NavigatorOwnedTestRecord {
  recordId: string;
  sessionId: string;
  testRunId: string;
  featureId: string;
  creationTimestamp: string;
  verificationStatus: NavigatorTestStatus;
  lifecycleStatus: NavigatorSyntheticLifecycleStatus;
  cleanupStatus: NavigatorTestStatus;
}

export interface NavigatorTestVerificationRequest {
  runId: string;
  featureId: string;
  workflowId: string;
  completionSignals: readonly string[];
  expectation?: string;
  fixtureReference?: string;
}

export interface NavigatorTestVerification {
  verified: boolean;
  evidenceId?: string;
  message?: string;
  /** Exact positively identified records affected by cleanup. */
  cleanedRecordIds?: readonly string[];
}

/** Authentication and data-minimization boundary implemented by the consuming host. */
export interface NavigatorHostSecurityBridge {
  isAuthenticated(): boolean;
  hasPermission(permission: string): boolean;
  /** Return approved text or null. Implement domain-specific redaction here. */
  sanitizeRequest(request: string): string | null;
}

/** Authorized knowledge and discovery boundary implemented by the consuming host. */
export interface NavigatorHostKnowledgeBridge {
  loadKnowledge(signal: AbortSignal): Promise<NavigatorKnowledge>;
  readContext(): NavigatorScreenContext;
  onAccessChanged?(refresh: () => void): () => void;
  /** Notify Navigator when catalogue content or its version changes. */
  onKnowledgeChanged?(refresh: () => void): () => void;
}

/** Read-only host navigation boundary. Implementations must resolve approved IDs, never selectors from AI output. */
export interface NavigatorHostNavigationBridge {
  getControl(controlId: string): HTMLElement | null;
  /** Read state for one registered control without returning its value or other application data. */
  readControlState?(controlId: string): NavigatorControlState | undefined;
  /** Resolve a live element to a static label and ID from the host's approved control mapping. */
  describeManualNavigationControl?(element: HTMLElement): { id: string; label: string } | null;
  /** Execute an approved read-only manual navigation control. Recheck access and the live target in the host. */
  executeManualNavigation?(controlId: string, signal: AbortSignal): void | Promise<void>;
  navigate?(screenId: string, signal: AbortSignal): Promise<void>;
}

/** Verified workflow boundary. The host remains authoritative for permissions and completion. */
export interface NavigatorHostWorkflowBridge {
  execute?(action: NavigatorActionContext, signal: AbortSignal): Promise<void>;
  /** Return a monotonic revision scoped to both the session and completion signal. */
  readCompletionRevision?(completionSignal: string, sessionId?: string): number;
  waitForCompletion?(
    action: NavigatorActionContext,
    signal: AbortSignal,
  ): Promise<NavigatorCompletion | null>;
  /** Fill a verified demo draft in-place without submitting it. Request values stay local. */
  fillDemoDraft?(workflowId: string, request: string, signal: AbortSignal): Promise<string | undefined>;
  /** Create host-owned synthetic fixtures. Raw fixture values never enter Navigator. */
  prepareSyntheticTest?(
    request: NavigatorSyntheticTestRequest,
    signal: AbortSignal,
  ): Promise<NavigatorSyntheticTestFixture>;
  /** Level 3 verification through an authorized backend integration. */
  verifySyntheticTest?(
    request: NavigatorTestVerificationRequest,
    signal: AbortSignal,
  ): Promise<NavigatorTestVerification>;
  /** Remove only the exact Navigator-owned records supplied by the library. */
  cleanupSyntheticTest?(
    request: { runId: string; fixtureReference: string; ownedRecordIds: readonly string[] },
    signal: AbortSignal,
  ): Promise<NavigatorTestVerification>;
  cancel?(sessionId: string): void;
}

/** Complete secure host boundary consumed by the independent library. */
export interface NavigatorHostBridge extends NavigatorHostSecurityBridge, NavigatorHostKnowledgeBridge,
  NavigatorHostNavigationBridge, NavigatorHostWorkflowBridge {}

/** Reusable knowledge source for custom discovery adapters. */
export interface NavigatorKnowledgeSource {
  load(signal: AbortSignal): Promise<NavigatorKnowledge>;
}

/** Reusable live-context source for custom discovery adapters. */
export interface NavigatorDiscoverySource {
  read(): NavigatorScreenContext;
}

export interface NavigatorConfig {
  applicationName: string;
  applicationDescription?: string;
  /** Trusted deployment identity. Required whenever automatic Demo or autonomous Test is configured. */
  environment?: NavigatorEnvironmentAuthority;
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
  /** Allow read-only navigation of exact named ARIA tabs inside configured host roots. */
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
  /** Prefetch upcoming walkthrough narration for non-streaming voice providers; enabled by default. */
  prefetchNarration?: boolean;
  /** Pause after a verified walkthrough click before presenting the next step. */
  walkthroughStepPauseMs?: number;
  branding?: { primaryColor?: string; darkColor?: string; logoUrl?: string };
  /** `guide` remains accepted as a deprecated alias for the `test` strategy. */
  defaultMode?: NavigatorMode;
  /** Optional host overrides for the three reusable library strategies. */
  strategies?: Partial<Record<NavigatorActiveMode, NavigatorExecutionStrategy>>;
  /** Defaults for a narrated explanation, with opt-in read-only demos. */
  presentation?: NavigatorNarrationLines & { demoOnExplain?: boolean };
  /** Automated interaction runs only on the authorized, isolated demo deployment. */
  automaticDemo?: {
    sandboxOrigin: string;
    isAuthorized(): boolean;
    modes?: Readonly<Record<string, 'demo' | 'explain' | 'combo'>>;
  };
  /** Autonomous QA is restricted to this exact synthetic environment. */
  automatedTesting?: {
    sandboxOrigin: string;
    isAuthorized(): boolean;
    isSyntheticAccount(): boolean;
    maxLevel?: NavigatorTestLevel;
    allowMutations?: boolean;
    /** Authorized persistence boundary. The library stores sanitized reports and identifier-only ownership data. */
    history?: {
      read(signal: AbortSignal): Promise<unknown>;
      write(snapshot: unknown, signal: AbortSignal): Promise<void>;
    };
  };
  hostBridge: NavigatorHostBridge;
  providers?: {
    brain?: NavigatorBrainProvider;
    voice?: NavigatorVoiceProvider;
    transcription?: NavigatorTranscriptionProvider;
    demo?: NavigatorDemoProvider;
    demoData?: NavigatorDemoDataProvider;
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
  /** Optional maximum in-memory age when the host cannot provide revision-change events. */
  maxAgeMs?: number;
  /** Optional authenticated host store for workflow references and sanitized technical knowledge. */
  store?: {
    read(revision: string, signal: AbortSignal): Promise<unknown>;
    write(revision: string, entries: readonly NavigatorPreparedWorkflow[], signal: AbortSignal): Promise<void>;
    readKnowledge?(revision: string, signal: AbortSignal): Promise<unknown>;
    writeKnowledge?(revision: string, knowledge: NavigatorKnowledge, signal: AbortSignal): Promise<void>;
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
  discoveryMs?: number;
  indexingMs?: number;
  knowledgeCache?: 'hit' | 'miss' | 'unavailable';
  promptToDemoMs?: number;
  gptLatencyMs?: number;
  discoveryRequests?: number;
}
