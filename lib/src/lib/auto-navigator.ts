import { DOCUMENT, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  ViewEncapsulation,
  afterRenderEffect,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type {
  NavigatorBrainDecision,
  NavigatorBrainRequest,
  NavigatorActiveMode,
  NavigatorCoverage,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorMode,
  NavigatorPreparationOptions,
  NavigatorPreparationStatus,
} from './core/contracts';
import { NAVIGATOR_CONFIG, NAVIGATOR_RUNTIME } from './core/provider';
import { navigatorExecutionStrategy } from './core/infrastructure';
import { approvedContext, approvedFeatures, brainRequest, registered, safeText, verifiedPresentationDemo, verifiedWorkflow } from './core/policy';
import { abortable, bounded } from './core/runtime';
import { SessionNarration, type SessionPhase } from './session/session-narration';
import { buildRequestContext, relatedTopics, type RequestContext, type RequestOption } from './intelligence/feature-discovery';
import { planWalkthrough, presentationLines } from './navigation/walkthrough-plan';
import { runWalkthrough } from './navigation/walkthrough';
import { brainErrorMessage, knowledgeErrorMessage, missingBrainMessage, providerErrorCode, retryableVoiceInputMessage } from './core/provider-errors';
import { NavigatorMicrophone } from './session/microphone';
import { NavigatorScreenRecording } from './session/screen-recording';
import { NavigatorToolbarDrag } from './session/toolbar-drag';
import { runAutomaticDemo } from './navigation/automatic-demo';
import { runManualNavigation } from './navigation/manual-navigation';
import { screenGuideSteps, visibleGuideElement, type ScreenGuideStep } from './navigation/screen-guide';
import { observeNavigatorControls } from './navigation/control-observation';
import { NavigatorPreparation } from './navigation/preparation';
import { NavigatorNavigationEngine, type NavigatorNavigationProgress } from './navigation/navigation-engine';
import { NavigatorAutomatedTestingEngine, inferNavigatorTestLevel,
  type NavigatorAutomatedTestReport } from './testing/automated-testing';
import { createNavigatorQaReport, formatNavigatorQaReport, NavigatorQaHistory,
  type NavigatorQaHistorySnapshot, type NavigatorQaReport, type NavigatorQaReportScope } from './testing/qa-reporting';
import { AUTO_NAVIGATOR_VERSION } from './core/version';
import { NavigatorSecurityPolicy, type NavigatorEnvironmentSnapshot } from './core/security';

interface Run {
  id: string;
  mode: NavigatorMode;
  controller: AbortController;
  started?: boolean;
  performanceReported?: boolean;
  local?: boolean;
  observation?: ReturnType<typeof observeNavigatorControls>;
  coverage?: NavigatorCoverage;
}
type WorkflowSelection = NonNullable<NavigatorBrainRequest['selectedWorkflow']>;

const walkthroughVerificationMessage =
  'The host could not verify this walkthrough. No further actions were taken.';

function executionExplanation(
  feature: NavigatorKnowledge['features'][number],
  explanation: string,
  intent: NavigatorBrainDecision['intent'],
  mode: NavigatorActiveMode,
): string {
  if (intent === 'location') return explanation;
  const additions = mode === 'demo' || mode === 'explainer'
    ? [feature.benefit,
      feature.options?.length ? `Available options: ${feature.options.join(', ')}.` : undefined,
      feature.expectedOutcomes?.length
        ? `Expected results: ${feature.expectedOutcomes.join('; ')}.` : undefined]
    : [];
  const normalized = explanation.toLocaleLowerCase();
  return safeText([explanation, ...additions.filter((item) => item &&
    !normalized.includes(item.toLocaleLowerCase()))].filter(Boolean).join(' '), 2400) || explanation;
}

@Component({
  selector: 'auto-navigator, ehr-navigator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.ShadowDom,
  host: {
    'data-auto-navigator': '',
    '[attr.lang]': 'locale',
    '[style.--anv-brand-primary]': 'primary',
    '[style.--anv-brand-dark]': 'dark',
  },
  imports: [NgTemplateOutlet, NavigatorToolbarDrag],
  templateUrl: './auto-navigator.html',
  styleUrl: './auto-navigator.css',
})
export class AutoNavigatorComponent implements OnDestroy {
  readonly coverageChanged = output<NavigatorCoverage>();
  readonly navigationProgressChanged = output<NavigatorNavigationProgress>();
  readonly knowledgePreparationChanged = output<NavigatorPreparationStatus>();
  readonly testReportChanged = output<NavigatorAutomatedTestReport>();
  readonly qaReportChanged = output<NavigatorQaReport>();
  readonly qaHistoryChanged = output<NavigatorQaHistorySnapshot>();
  readonly recordingEnabled = input(true, { alias: 'recording', transform: booleanAttribute });
  readonly dialogEnabled = input(true, { alias: 'dialog', transform: booleanAttribute });
  readonly voiceEnabled = input(true, { alias: 'voice', transform: booleanAttribute });
  readonly microphoneEnabled = input(true, { alias: 'microphone', transform: booleanAttribute });
  readonly transcriptEnabled = input(true, { alias: 'transcript', transform: booleanAttribute });
  readonly speedEnabled = input(true, { alias: 'speed', transform: booleanAttribute });
  readonly deviceSelectionInput = input<boolean | undefined, unknown>(undefined, {
    alias: 'deviceSelection', transform: booleanAttribute,
  });
  readonly voiceCallEnabled = input(true, { alias: 'voiceCall', transform: booleanAttribute });
  readonly pauseEnabled = input(true, { alias: 'pause', transform: booleanAttribute });
  readonly stopEnabled = input(true, { alias: 'stop', transform: booleanAttribute });
  readonly screenGuideEnabled = input(true, { alias: 'screenGuide', transform: booleanAttribute });
  /** Selects one reusable library strategy. Omit it to preserve the legacy config-driven behavior. */
  readonly activeAs = input<NavigatorActiveMode | undefined>(undefined);
  private readonly configured = inject(NAVIGATOR_CONFIG, { optional: true });
  private readonly runtime = inject(NAVIGATOR_RUNTIME, { optional: true });
  private readonly config = this.runtime?.config ?? this.configured;
  protected readonly liveNavigationOnly = this.config?.liveNavigationOnly === true;
  protected readonly deviceSelectionEnabled = computed(
    () => this.deviceSelectionInput() ?? this.config?.deviceSelection ?? false,
  );
  private readonly document = inject(DOCUMENT);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly host = this.runtime?.workflows.host ?? this.config?.hostBridge;
  private readonly security = this.runtime?.security ?? new NavigatorSecurityPolicy(this.config?.environment);
  private readonly preparation?: NavigatorPreparation;
  private readonly requestDialog = viewChild<ElementRef<HTMLDialogElement>>('requestDialog');
  private readonly providers = this.config?.providers;
  protected readonly hasVoice = computed(() => this.voiceEnabled() && !!this.providers?.voice);
  private readonly canCaptureVoice = computed(
    () => this.voiceEnabled() && !!(this.config?.voiceInput && this.providers?.transcription),
  );
  protected readonly hasMicrophone = computed(
    () => this.microphoneEnabled() && this.transcriptEnabled() && this.canCaptureVoice(),
  );
  protected readonly canCall = computed(() => !!(
    this.voiceCallEnabled() && this.config?.voiceCall && this.canCaptureVoice() &&
    this.hasVoice() && this.providers?.brain
  ));
  protected readonly voiceCall = signal(false);
  protected readonly callLine = signal('');
  protected readonly toolbarPosition = signal<{ x: number; y: number } | null>(null);
  readonly knowledgePreparationStatus = signal<NavigatorPreparationStatus | undefined>(undefined);
  private callAudio?: AudioContext;
  private callSpeechAbort?: AbortController;
  protected readonly microphone = new NavigatorMicrophone(() => this.deviceSelectionEnabled());
  protected readonly screenRecording = new NavigatorScreenRecording();
  protected readonly recordButtonLabel = computed(() => {
    switch (this.screenRecording.state()) {
      case 'requesting': return 'Choose a screen';
      case 'recording': return 'Stop recording';
      case 'stopping': return 'Preparing video';
      default: return 'Record screen';
    }
  });
  private readonly lifetime = new AbortController();
  private readonly unsubscribe?: () => void;
  private readonly unsubscribeKnowledge?: () => void;
  private requestContextLoad?: AbortController;
  private confirmResult?: (answer: boolean) => void;
  private resume?: () => void;
  private pauseWait?: Promise<void>;
  private previousFeature?: string;
  private previousStep?: string;
  private previousIntent?: NavigatorBrainDecision['intent'];
  private lastRun?: { request: string; mode: NavigatorMode; topics: readonly string[];
    selection?: WorkflowSelection; moduleUnavailable?: readonly string[] };
  private discoveryRequests = 0;
  private target?: NavigatorLocation;
  private demoTarget?: HTMLElement;
  protected readonly workflowEnabled = computed(() => this.executionStrategy().allowsWorkflows);
  protected readonly screenGuideAvailable = computed(() =>
    this.screenGuideEnabled() && this.executionStrategy().allowsNavigation && !!this.config?.screenGuideRoot);
  protected readonly screenGuidePending = signal(false);
  protected readonly screenGuideMessage = signal('');
  protected readonly localGuide = signal(false);
  private screenGuide?: { root: HTMLElement; steps: ScreenGuideStep[]; path: string; next: number };
  private voiceMonitor?: Run;
  private resumeAfterQuestion = false;
  private frame?: number;
  private sequence = 0;
  private readonly qaHistory = new NavigatorQaHistory(this.config?.automatedTesting?.history);
  protected readonly testContinuation = signal<{ featureId: string; objective: string;
    workflowIds: readonly string[]; reportReference: string } | null>(null);
  private pendingTestWorkflowIds?: readonly string[];
  private continuationMode?: NavigatorActiveMode;

  readonly session = signal<Run | null>(null);
  readonly prompt = signal('');
  readonly modal = signal(false);
  protected readonly requestContext = signal<RequestContext | null>(null);
  readonly feedback = signal(false);
  protected readonly presentationRecap = signal('');
  protected readonly manualSources = signal<readonly string[]>([]);
  protected readonly manualExpected = signal(false);
  protected readonly topicChoices = signal<{ module: boolean; topics: RequestOption[] } | null>(null);
  protected readonly offeredWorkflow = signal<(WorkflowSelection & { demo: boolean }) | null>(null);
  protected readonly canReplay = signal(false);
  readonly notice = signal('');
  readonly assistantReply = signal('');
  readonly qaReport = signal<NavigatorQaReport | null>(null);
  protected readonly qaDetails = signal(false);
  protected readonly qaNotice = signal('');
  readonly phase = signal<SessionPhase>('waiting');
  private readonly sessionNarration = new SessionNarration(
    this.document,
    this.phase,
    this.providers?.voice,
    this.config?.preferredLanguage,
    (player) => this.screenRecording.connectNarration(player),
    () => this.voiceEnabled(),
  );
  readonly narration = this.sessionNarration.text;
  readonly voiceNotice = this.sessionNarration.notice;
  readonly muted = this.sessionNarration.muted;
  readonly paused = signal(false);
  readonly confirmation = signal('');
  readonly followUp = signal(false);
  readonly audioReady = this.sessionNarration.audioReady;
  protected readonly narrationRate = this.sessionNarration.rate;
  readonly progress = signal('');
  protected readonly stepNumber = computed(() => this.progress().split(' / ')[0]);
  readonly focus = signal<{
    x: number; y: number; width: number; height: number;
    calloutX: number; calloutY: number; calloutSide: 'left' | 'right' | 'above' | 'below';
    interactive: boolean;
  } | null>(null);
  readonly controlled = signal(false);
  readonly available = signal(false);
  readonly markedHelpful = output<void>();
  readonly sessionStarted = output<NavigatorMode>();
  readonly sessionStopped = output<void>();
  readonly title =
    this.config?.navigatorName || (this.config?.applicationName || 'Auto') + ' Navigator';
  protected readonly launcherLabel = this.config?.launcherLabel?.trim() || 'Auto Navigator';
  protected readonly submitLabel =
    this.config?.submitLabel?.trim() ||
    (this.config?.presentation?.demoOnExplain ? 'Explain & demo' : 'Explain');
  protected readonly customTextareaLabel = this.config?.textareaLabel?.trim();
  protected readonly subtitle = this.config?.applicationName
    ? `Ask anything about ${this.config.applicationName}.`
    : 'Ask anything about this app.';
  readonly placeholder =
    this.config?.placeholder ||
    (this.config
      ? 'What would you like to do in ' + this.config.applicationName + '?'
      : 'What would you like to do?');
  readonly locale = this.config?.locale || null;
  readonly primary = this.color(this.config?.branding?.primaryColor);
  readonly dark = this.color(this.config?.branding?.darkColor);
  readonly logo = this.logoUrl(this.config?.branding?.logoUrl);
  readonly canExplain = computed(
    () => this.available() && !!this.providers?.brain && !!this.prompt().trim() &&
      this.microphone.state() === 'idle',
  );
  protected readonly sessionStatus = computed(() => {
    if (this.paused()) return 'Paused';
    if (this.voiceCall() && this.phase() === 'thinking') return 'Thinking';
    if (this.voiceCall() && this.phase() === 'speaking') return 'Speaking';
    if (this.phase() === 'waiting' && this.progress()) return 'Waiting';
    return 'Explaining';
  });

  constructor() {
    if (!this.browser || !this.host) return;
    const configuredPreparation = this.config?.preparation;
    const defaultRevision = () => [
      this.document.location?.origin || 'unknown-origin',
      this.config?.applicationName || 'application',
      this.config?.apiEndpoint || '/api/navigator',
      AUTO_NAVIGATOR_VERSION,
    ].join(':');
    const preparationOptions: NavigatorPreparationOptions = {
      revision: configuredPreparation?.revision ?? defaultRevision,
      maxAgeMs: configuredPreparation?.maxAgeMs ?? 30_000,
      ...(configuredPreparation?.store ? { store: configuredPreparation.store } : {}),
      onStatus: (status) => {
        configuredPreparation?.onStatus?.(status);
        this.knowledgePreparationStatus.set(status);
        this.knowledgePreparationChanged.emit(status);
      },
    };
    this.preparation = new NavigatorPreparation(this.host, preparationOptions,
      (signal) => bounded(signal, (cancel) => this.loadCatalogue(cancel)));
    effect(() => {
      if (this.modal() && this.deviceSelectionEnabled() && (this.hasMicrophone() || this.canCall()))
        void this.microphone.refreshDevices();
    });
    effect(() => {
      const recording = this.recordingEnabled();
      const dialog = this.dialogEnabled();
      const voice = this.voiceEnabled();
      const microphone = this.hasMicrophone();
      const voiceCall = this.voiceCallEnabled();
      const screenGuide = this.screenGuideEnabled();
      untracked(() => {
        if (!recording) this.screenRecording.reset();
        if (!dialog) {
          this.clearRequestContext();
          this.dismissRequest();
          this.followUp.set(false);
          this.feedback.set(false);
          this.screenGuidePending.set(false);
        }
        if (!voice || !voiceCall) this.endVoiceCall();
        if (!screenGuide) {
          this.screenGuidePending.set(false);
          if (this.localGuide()) this.stop();
        }
        if (!voice || (!microphone && !this.voiceCall())) this.microphone.cancel();
        if (!voice) {
          this.sessionNarration.stop();
          this.sessionNarration.cancelPrefetch();
          this.voiceNotice.set('');
        }
      });
    });
    afterRenderEffect({
      write: () => {
        const dialog = this.requestDialog()?.nativeElement;
        if (!dialog?.isConnected || dialog.open) return;
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.open = true;
      },
    });
    this.available.set(this.host.isAuthenticated());
    void this.qaHistory.load(this.lifetime.signal).then((history) => {
      if (this.lifetime.signal.aborted) return;
      this.qaHistoryChanged.emit(history);
      this.qaReport.set(history.reports.at(-1) || null);
    }).catch(() => {
      if (!this.lifetime.signal.aborted) this.qaNotice.set('Saved QA history could not be loaded.');
    });
    this.preparation?.start();
    this.unsubscribe = this.host.onAccessChanged?.(() => {
      this.screenRecording.reset();
      this.close();
      this.previousFeature = undefined;
      this.previousStep = undefined;
      this.previousIntent = undefined;
      this.lastRun = undefined;
      this.prompt.set('');
      this.available.set(this.host!.isAuthenticated());
      this.preparation?.reset();
      this.preparation?.start();
    });
    this.unsubscribeKnowledge = this.host.onKnowledgeChanged?.(() => {
      const wasOpen = this.modal();
      this.close();
      this.lastRun = undefined;
      this.previousFeature = undefined;
      this.previousStep = undefined;
      this.previousIntent = undefined;
      this.preparation?.reset();
      this.preparation?.start();
      if (wasOpen) this.open();
    });
    this.document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' ||
            (!this.session() && !this.modal() && !this.feedback() && !this.voiceCall() && !this.screenGuidePending()))
          return;
        event.preventDefault();
        this.close();
      },
      { capture: true, signal: this.lifetime.signal },
    );
  }

  open(): void {
    if (!this.dialogEnabled() || !this.host?.isAuthenticated() || this.session()) return;
    this.available.set(true);
    this.feedback.set(false);
    this.screenGuidePending.set(false);
    this.notice.set(this.providers?.brain ? '' : missingBrainMessage);
    this.assistantReply.set('');
    this.modal.set(true);
    if (this.providers?.brain) void this.loadRequestContext();
  }

  close(): void {
    this.screenGuidePending.set(false);
    this.clearRequestContext();
    this.endVoiceCall();
    this.stop();
    this.dismissRequest();
    this.feedback.set(false);
    this.assistantReply.set('');
  }

  protected async startVoiceCall(): Promise<void> {
    const provider = this.providers?.transcription;
    if (!this.canCall() || !provider || !this.host?.isAuthenticated() ||
        this.voiceCall() || this.session()) return;
    let audio: AudioContext;
    try {
      audio = new AudioContext();
    } catch {
      this.notice.set('Voice calls are unavailable in this browser.');
      return;
    }
    this.microphone.cancel();
    this.callAudio = audio;
    this.voiceCall.set(true);
    this.feedback.set(false);
    this.notice.set('');
    this.clearRequestContext();
    this.dismissRequest();
    try {
      await audio.resume();
      const greeting = safeText(this.config?.voiceCallGreeting, 500);
      if (greeting && this.callAudio === audio && this.host.isAuthenticated())
        await this.speakCallLine(greeting);
      while (this.callAudio === audio && this.host.isAuthenticated()) {
        let transcript: string | undefined;
        try {
          transcript = await this.microphone.toggle(provider, audio);
        } catch (error) {
          const retry = retryableVoiceInputMessage(error);
          if (!retry) throw error;
          this.notice.set(retry);
          continue;
        }
        if (this.callAudio !== audio || !this.host.isAuthenticated()) return;
        if (!transcript?.trim()) continue;
        this.notice.set('');
        const replies = this.config?.voiceCallReplies;
        const phrase = transcript.trim().toLowerCase();
        const reply = replies && Object.hasOwn(replies, phrase) ? safeText(replies[phrase], 500) : undefined;
        if (reply) {
          await this.speakCallLine(reply);
          continue;
        }
        this.prompt.set(transcript);
        await this.explain();
        if (this.modal()) return;
      }
    } catch (error) {
      if (this.callAudio === audio && this.host.isAuthenticated()) {
        this.open();
        this.notice.set(this.microphoneError(error,
          'The voice call could not continue. You can call again or type a question.'));
      }
    } finally {
      if (this.callAudio === audio) this.endVoiceCall();
    }
  }

  private async speakCallLine(text: string): Promise<void> {
    const controller = new AbortController();
    this.callSpeechAbort = controller;
    this.voiceNotice.set('');
    this.callLine.set(text);
    try {
      await this.sessionNarration.say(text, false, controller.signal, async <T>(operation: () => T): Promise<Awaited<T>> => {
        controller.signal.throwIfAborted();
        return await operation();
      });
      if (this.voiceNotice()) this.notice.set('Audio playback is unavailable. You can still speak a request.');
    } finally {
      if (this.callSpeechAbort === controller) {
        this.callSpeechAbort = undefined;
        this.callLine.set('');
      }
    }
  }

  protected finishVoiceTurn(): void {
    const provider = this.providers?.transcription;
    if (provider && this.microphone.state() === 'recording') void this.microphone.toggle(provider);
  }

  protected askDuringVoiceDemo(): void {
    const run = this.voiceMonitor;
    if (run && this.active(run)) this.pauseForVoiceQuestion();
    else this.stop();
  }

  private pauseForVoiceQuestion(): void {
    if (!this.paused()) {
      this.resumeAfterQuestion = true;
      this.togglePause();
    }
  }

  private async monitorCallVoice(run: Run, audio: AudioContext): Promise<void> {
    const provider = this.providers?.transcription;
    const brain = this.providers?.brain;
    const config = this.config;
    const host = this.host;
    if (!provider || !brain || !config || !host) return;
    this.voiceMonitor = run;
    const signal = run.controller.signal;
    try {
      while (this.active(run) && this.callAudio === audio) {
        const transcript = await this.microphone.toggle(provider, audio, () => this.pauseForVoiceQuestion());
        if (!this.active(run) || this.callAudio !== audio) return;
        const question = transcript && this.sanitize(transcript);
        if (question) {
          this.pauseForVoiceQuestion();
          this.voiceNotice.set('Answering your question…');
          const previous = this.narration();
          const knowledge = await bounded(signal, (cancel) => this.loadCatalogue(cancel));
          const input = brainRequest(question, 'guide', config.applicationName, knowledge, host,
            this.previousFeature, this.previousStep, this.previousIntent);
          const answer = await bounded(signal, (cancel) => brain.explain(input, cancel), 25_000);
          const text = safeText(answer.explanation);
          this.voiceNotice.set('');
          if (text) await this.sessionNarration.say(text, true, signal, async <T>(operation: () => T): Promise<Awaited<T>> => {
            signal.throwIfAborted();
            if (!host.isAuthenticated()) throw new Error('The host session changed.');
            return await operation();
          });
          if (this.active(run)) this.narration.set(previous);
        }
        this.resumeVoiceDemo(run);
      }
    } catch {
      if (this.active(run)) {
        this.voiceNotice.set('The mic could not answer during the demo. You can still use the call after the demo.');
        this.resumeVoiceDemo(run);
      }
    } finally {
      if (this.voiceMonitor === run) this.voiceMonitor = undefined;
    }
  }

  private resumeVoiceDemo(run: Run): void {
    if (!this.active(run) || !this.resumeAfterQuestion) return;
    this.resumeAfterQuestion = false;
    if (this.paused()) this.togglePause();
  }

  protected endVoiceCall(): void {
    const audio = this.callAudio;
    if (!audio) return;
    this.callAudio = undefined;
    this.callSpeechAbort?.abort();
    this.callSpeechAbort = undefined;
    this.callLine.set('');
    this.voiceCall.set(false);
    this.stop();
    void audio.close().catch(() => {});
  }

  protected async toggleMicrophone(): Promise<void> {
    const provider = this.providers?.transcription;
    if (!provider || !this.hasMicrophone() || !this.host?.isAuthenticated()) return;
    const run = this.session();
    const status = run ? this.voiceNotice : this.notice;
    const starting = this.microphone.state() === 'idle';
    if (starting) {
      if (run && !this.followUp()) this.askFollowUp();
      status.set('');
    }
    try {
      const transcript = await this.microphone.toggle(provider);
      if (!transcript || (run ? !this.active(run) : !this.modal())) return;
      const request = this.sanitize(transcript);
      if (!request) throw new Error('Unsupported question.');
      this.prompt.set(request);
    } catch (error) {
      if (run ? this.active(run) : this.modal()) {
        status.set(this.microphoneError(error,
          'The microphone could not prepare a question. You can try again or type it.'));
      }
    }
  }

  protected cancelDictation(): void {
    this.microphone.cancel();
  }

  private microphoneError(error: unknown, fallback: string): string {
    if (error instanceof DOMException && error.name === 'NotAllowedError')
      return 'Allow microphone access in your browser to speak to Navigator.';
    if (error instanceof DOMException && error.name === 'NotFoundError')
      return 'Connect a microphone and try again.';
    if (error instanceof DOMException && error.name === 'NotReadableError')
      return 'The microphone could not start. Check the selected device and try again.';
    if (error instanceof DOMException && error.name === 'OverconstrainedError')
      return 'The selected microphone is no longer available. Choose another input or System default.';
    const retry = retryableVoiceInputMessage(error);
    if (retry) return retry;
    const code = providerErrorCode(error);
    if (code === 'NAVIGATOR_SIGN_IN') return 'Sign in to the host application again to use voice input.';
    if (code === 'NAVIGATOR_FORBIDDEN') return 'The host does not allow voice input for this session or site.';
    if (code === 'NAVIGATOR_REQUEST_TOO_LARGE') return 'The recording is too large. Try a shorter question.';
    if (code === 'NAVIGATOR_BAD_REQUEST') return 'The server could not read this recording. Try recording again.';
    if (code === 'NAVIGATOR_UNAVAILABLE') return 'The transcription service could not process this recording. Try again.';
    if (code === 'NAVIGATOR_OPENAI_KEY_MISSING' || code === 'NAVIGATOR_OPENAI_KEY_INVALID' ||
        code === 'NAVIGATOR_BUDGET_EXCEEDED' || code === 'NAVIGATOR_RATE_LIMIT')
      return brainErrorMessage(error);
    return fallback;
  }

  private dismissRequest(): void {
    const dialog = this.requestDialog()?.nativeElement;
    if (dialog?.open) dialog.close?.();
    this.modal.set(false);
  }

  protected submitRequestShortcut(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat && this.canExplain()) void this.explain();
  }

  private async loadRequestContext(): Promise<void> {
    const config = this.config;
    this.clearRequestContext();
    if (!this.browser || !config) return;

    const controller = new AbortController();
    this.requestContextLoad = controller;
    try {
      const knowledge = await bounded(controller.signal, (signal) => this.loadCatalogue(signal));
      if (controller.signal.aborted || !this.modal() || !config.hostBridge.isAuthenticated())
        return;

      const context = buildRequestContext(knowledge, config, (location) => this.control(location));
      if (!controller.signal.aborted) this.requestContext.set(context);
    } catch {
      // The free-text request is still available if the host catalogue fails to load.
    } finally {
      if (this.requestContextLoad === controller) this.requestContextLoad = undefined;
    }
  }

  protected topFeatures(context: RequestContext): RequestContext['features'] {
    return context.features.slice(-5).reverse();
  }

  protected addFeatureToPrompt(label: string): void {
    const feature = safeText(label, 120);
    if (!feature) return;
    this.clearStaleVerificationNotice();
    this.prompt.update((current) => {
      const value = safeText(current, 500);
      return safeText(value ? `${value} ${feature}` : `Show me how to use ${feature}`, 500) ?? current;
    });
  }

  protected updatePrompt(value: string): void {
    this.prompt.set(value);
    this.clearStaleVerificationNotice();
  }

  private clearStaleVerificationNotice(): void {
    if (!this.session() && this.notice() === walkthroughVerificationMessage) this.notice.set('');
  }

  private clearRequestContext(): void {
    this.requestContextLoad?.abort();
    this.requestContextLoad = undefined;
    this.requestContext.set(null);
  }

  explain(mode?: NavigatorMode): Promise<void> {
    return this.startRequest(this.executionMode(mode));
  }

  protected startWorkflow(
    featureId: string,
    workflowId: string,
    mode: NavigatorMode,
  ): Promise<void> {
    return this.startRequest(mode, { featureId, workflowId });
  }

  protected exploreTopics(topics: readonly RequestOption[]): Promise<void> {
    return this.startRequest('guide', undefined, topics.map(({ id }) => id));
  }

  private async startRequest(
    mode: NavigatorMode,
    selection?: WorkflowSelection,
    topics: readonly string[] = [],
    replayTopics = topics,
    moduleUnavailable?: readonly string[],
  ): Promise<void> {
    mode = this.executionMode(mode);
    const strategy = this.executionStrategy(mode);
    if (selection && !strategy.allowsWorkflows) {
      this.notice.set('The active Navigator strategy does not support workflows.');
      return;
    }
    const host = this.host;
    const config = this.config;
    if (!host || !config || !host.isAuthenticated() || this.session()) return;
    const brain = this.providers?.brain;
    if (!brain) {
      this.notice.set(missingBrainMessage);
      return;
    }
    let request = topics.length ? undefined :
      this.sanitize(selection ? 'Start the selected workflow.' : this.prompt());
    if (!request && !topics.length) {
      this.notice.set('Use a short request without private information.');
      return;
    }
    const requestStarted = globalThis.performance.now();
    const discoveryRequestsAtStart = this.discoveryRequests;
    let gptLatencyMs = 0;
    const run: Run = {
      id: globalThis.crypto?.randomUUID?.() || 'navigator-' + Date.now() + '-' + ++this.sequence,
      mode,
      controller: new AbortController(),
    };
    this.session.set(run);
    this.notice.set('');
    this.microphone.cancel();
    const timeoutMs = config.sessionTimeoutMs;
    if (typeof timeoutMs === 'number' && Number.isSafeInteger(timeoutMs) && timeoutMs > 0) {
      const timer = setTimeout(() => {
        if (this.active(run)) this.fail('This Navigator session reached its time limit.');
      }, Math.min(timeoutMs, 2_147_483_647));
      run.controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    }
    this.lastRun = undefined;
    this.canReplay.set(false);
    this.clearRequestContext();
    this.dismissRequest();
    this.feedback.set(false);
    this.narration.set('');
    this.assistantReply.set('');
    this.presentationRecap.set('');
    this.manualSources.set([]);
    this.manualExpected.set(false);
    this.topicChoices.set(null);
    this.offeredWorkflow.set(null);
    this.voiceNotice.set('');
    this.progress.set('');
    this.phase.set('thinking');
    try {
      const preparing = this.preparation?.start();
      const preparedIndex = preparing
        ? await abortable(() => preparing, run.controller.signal)
        : this.preparation?.ready();
      const knowledge = preparedIndex?.knowledge ?? await this.knowledge(run);
      if (config.observation) {
        run.observation = observeNavigatorControls(host, config.observation, run.controller.signal);
        run.observation.update(knowledge);
      }
      this.manualExpected.set(knowledge.manualKnowledge === true);
      const topicId = topics[0];
      const topic = topicId && approvedFeatures(knowledge, host).find(({ id }) => id === topicId);
      if (topic) request = this.sanitize(`Explain ${topic.name}`);
      if (!request) throw new Error('The requested topic is unavailable.');
      if (!selection && !topics.length && !knowledge.manualKnowledge) {
        const module = this.preparation?.module(preparedIndex, request);
        if (module?.ids.length) {
          this.clearSession();
          await this.startRequest('demo', undefined, module.ids, module.ids, module.unavailable);
          return;
        }
      }
      const input = brainRequest(
        request,
        strategy.transportMode,
        config.applicationName,
        topic ? { ...knowledge, features: [topic] } : knowledge,
        host,
        this.previousFeature,
        this.previousStep,
        this.previousIntent,
        selection,
      );
      input.applicationDescription = safeText(config.applicationDescription, 600);
      if (run.observation && input.context.screenId) {
        const relevant = approvedContext(topic ? { ...knowledge, features: [topic] } : knowledge, {
          ...host,
          readContext: () => ({ ...host.readContext(), visibleControlIds: run.observation!.visibleIds() }),
          isAuthenticated: () => host.isAuthenticated(),
          hasPermission: (permission) => host.hasPermission(permission),
        });
        input.context = relevant;
      }
      const legacyAutomatic = mode === 'guide' && !this.activeAs();
      const autonomousTest = strategy.mode === 'test' &&
        (this.activeAs() === 'test' || this.continuationMode === 'test');
      const automaticActions = strategy.mode !== 'explainer' && !autonomousTest &&
        (strategy.allowsAutomaticActions || legacyAutomatic);
      const prepared = automaticActions && !selection && !knowledge.manualKnowledge &&
        (mode === 'demo' || config.presentation?.demoOnExplain || /\b(?:show me|demonstrate|demo|dikhao)\b/i.test(request))
        ? this.preparation?.match(preparedIndex, request, moduleUnavailable && topicId || undefined) : undefined;
      if (moduleUnavailable && !prepared) throw new Error('The requested module workflow changed.');
      let decision: NavigatorBrainDecision;
      try {
        const gptStarted = globalThis.performance.now();
        try {
          decision = prepared
            ? { intent: 'workflow', ...prepared }
            : await bounded(run.controller.signal, (signal) => brain.explain(input, signal), 25_000);
        } finally {
          gptLatencyMs = prepared ? 0 : globalThis.performance.now() - gptStarted;
        }
      } catch (error) {
        if (this.active(run)) this.fail(brainErrorMessage(error), false);
        return;
      }
      await this.assertActive(run);
      if (decision?.intent === 'clarification' || decision?.intent === 'unsupported') {
        const message = safeText(decision.explanation, this.liveNavigationOnly ? 240 : undefined) ||
          'Which feature or task did you mean?';
        this.previousIntent = decision.intent;
        if (this.voiceCall()) await this.speakCallLine(message);
        else {
          if (this.voiceEnabled()) await this.say(run, message, false);
          this.stop();
          this.prompt.set('');
          this.notice.set('');
          this.assistantReply.set(message);
          this.modal.set(true);
          void this.loadRequestContext();
        }
        return;
      }
      if (
        selection &&
        (decision.intent !== 'workflow' ||
          decision.featureId !== selection.featureId ||
          decision.workflowId !== selection.workflowId)
      ) {
        throw new Error('The host assistant did not approve the selected workflow.');
      }
      if (topicId && decision.featureId !== topicId) throw new Error('The assistant returned an unapproved topic.');
      if (decision.manualGrounded) this.manualSources.set([...new Set((decision.manualSources ?? [])
        .flatMap((title) => safeText(title, 140) || []))].slice(0, 12));
      const latest = preparedIndex && this.preparation?.ready() === preparedIndex
        ? knowledge : await this.knowledge(run);
      const featurePresentation = latest.features.find(({ id }) => id === decision.featureId)?.presentation;
      const present = featurePresentation?.narration !== false && !!(
        config.presentation || safeText(decision.closing, 500) ||
        featurePresentation
      );
      const plan = planWalkthrough(
        latest,
        host,
        !strategy.explanationOnly && (selection || prepared ||
          (!!this.activeAs() && strategy.allowsWorkflows && decision.intent === 'workflow'))
          ? decision
          : {
              intent: 'explanation',
              featureId: decision.featureId,
              workflowId: decision.workflowId,
              explanation: decision.explanation,
            },
        !present && !featurePresentation?.demoWorkflowId,
      );
      if (prepared && (latest.manualKnowledge ||
        plan.feature.name !== knowledge.features.find(({ id }) => id === prepared.featureId)?.name ||
        !plan.workflow?.steps.every((step) => step.risk === 'read' && step.allowDemo === true)))
        throw new Error('The prepared demo changed.');
      const presentationDemo = automaticActions && config.presentation?.demoOnExplain
        ? verifiedPresentationDemo(latest, host, plan.feature) : undefined;
      const explainOnly = /\b(?:without (?:a )?demo|(?:just|only|sirf) explain|explain only)\b/i.test(request);
      const explicitPresentationDemo = !!(
        selection && mode === 'demo' && config.defaultMode !== 'demo' &&
        presentationDemo?.id === plan.workflow?.id && presentationDemo
      );
      if (selection && mode === 'demo' && !explicitPresentationDemo &&
        (config.defaultMode !== 'demo' || !plan.workflow?.steps.every((step) => step.allowDemo)))
        throw new Error('The host has not enabled automatic execution for this workflow.');
      const approvedDemo = presentationDemo && decision.intent === 'workflow' &&
        decision.workflowId === presentationDemo.id;
      const automaticDemo =
        !selection && !explainOnly && (!knowledge.manualKnowledge || decision.manualGrounded || approvedDemo) &&
          decision.intent !== 'location' && decision.intent !== 'recommendation'
          ? presentationDemo
          : undefined;
      const workflow = strategy.allowsWorkflows ? plan.workflow || automaticDemo : undefined;
      if (automaticDemo || prepared) run.mode = 'demo';
      const wantsManualDemo = mode === 'demo' || /\b(?:demo|demonstrate|show me|walk me through|dikhao)\b/i.test(request) ||
        (!!config.presentation?.demoOnExplain && !/^\s*(?:explain|what|where|tell me)\b/i.test(request));
      const navigationWords = (value: string) =>
        value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu)?.join(' ') ?? '';
      const featureName = navigationWords(plan.feature.name);
      const spokenRequest = ` ${navigationWords(request)} `;
      const named = (name: string | undefined) => {
        const normalized = name && navigationWords(name);
        return !!normalized && spokenRequest.includes(` ${normalized} `);
      };
      const namedTab = config.navigateNamedTabs && !!featureName && named(featureName);
      const namedDestination = config.navigateNamedTabs && named(decision.manualPath?.at(-1));
      const semanticTabs = config.navigateNamedTabs === true &&
        !host.describeManualNavigationControl && !host.executeManualNavigation;
      const manualPath = automaticActions && strategy.allowsNavigation &&
        !workflow && !selection && !explainOnly && config.manualNavigationRoot &&
        (semanticTabs || (host.describeManualNavigationControl && host.executeManualNavigation))
        ? decision.manualGrounded &&
          (decision.intent === 'location' || wantsManualDemo || namedTab || namedDestination) &&
          decision.manualPath?.length
          ? decision.manualPath : namedTab ? [plan.feature.name] : undefined
        : undefined;
      if (manualPath?.length) run.mode = 'demo';
      const automatic = config.automaticDemo;
      const demoProvider = this.providers?.demo;
      const modeForFeature = automatic?.modes?.[plan.feature.id] ?? automatic?.modes?.[plan.feature.name] ?? 'combo';
      let demoEnvironment: NavigatorEnvironmentSnapshot | undefined;
      const authorizedDemo = () => {
        const origin = this.document.location?.origin || '';
        if (!automatic || !host.isAuthenticated() || !automatic.isAuthorized() ||
            origin !== automatic.sandboxOrigin) return false;
        if (!config.environment) return true;
        if (!demoEnvironment) {
          try {
            demoEnvironment = this.security.capture('demo', origin);
          } catch {
            return false;
          }
        }
        return this.security.authorized('demo', origin, demoEnvironment);
      };
      const discoverDemo = automaticActions && !knowledge.manualKnowledge && !workflow && !selection && featurePresentation?.narration !== false &&
        !!demoProvider && latest.automaticDemo === true && authorizedDemo() &&
        modeForFeature !== 'explain' && decision.intent !== 'location' &&
        decision.intent !== 'recommendation' && !explainOnly &&
        !/^(?:new|add|create|edit|save|delete|open|search|print|close)$/i.test(plan.feature.name);
      if (discoverDemo) run.mode = 'demo';
      if (this.liveNavigationOnly && !workflow && !manualPath?.length && !discoverDemo) {
        this.fail(`No verified live demo is available for ${plan.feature.name} on this screen.`, false);
        return;
      }
      if (this.liveNavigationOnly && workflow?.steps.some(({ risk }) => risk !== 'read')) {
        this.fail('This workflow contains an action that cannot run in a draft-only demo.', false);
        return;
      }
      const lines = present && decision.intent !== 'location'
        ? presentationLines(config.applicationName, plan.feature, config.presentation, decision.closing)
        : undefined;
      const explanation = executionExplanation(plan.feature, plan.explanation, decision.intent, strategy.mode);
      run.started = true;
      this.attachSessionEvents(run);
      this.sessionStarted.emit(run.mode);
      await this.assertActive(run);
      if (!this.active(run)) return;
      if (this.previousFeature !== plan.feature.id) this.previousStep = undefined;
      this.previousFeature = plan.feature.id;
      this.previousIntent = decision.intent;
      if (this.callAudio && !this.liveNavigationOnly)
        void this.monitorCallVoice(run, this.callAudio);
      if (strategy.allowsNavigation && !workflow && !topicId && decision.intent === 'location' && config.navigateOnLocation) {
        await this.showLocation(run, plan.feature.id, plan.feature.location, automaticActions);
      }
      const opening = lines && safeText(`${lines.intro}\n\n${explanation}`);
      if (!this.liveNavigationOnly && !manualPath?.length && (!discoverDemo || modeForFeature !== 'demo')) {
        if (lines && !opening) await this.say(run, lines.intro, true);
        await this.say(run, opening || explanation, !workflow && !discoverDemo);
      }
      if (autonomousTest) {
        const testing = new NavigatorAutomatedTestingEngine({ host,
          knowledge: async () => this.knowledge(run), environment: config.automatedTesting,
          authority: config.environment,
          origin: this.document.location?.origin || '',
          onProgress: (current) => {
            if (this.active(run)) this.navigationProgressChanged.emit(current);
          },
          driver: {
            actionReady: async (action, index, total) => {
              await this.whenReady(run, () => {
                this.previousStep = action.step.id;
                this.setTarget({ screenId: action.screenId, controlId: action.controlId }, true);
                this.controlled.set(true);
                this.progress.set(`Test ${index} / ${total}`);
                this.narration.set(`Testing: ${action.step.instruction}`);
              });
              await this.say(run, `Testing: ${action.step.instruction}`, true, undefined, true);
            },
            actionCompleted: async () => {
              await this.whenReady(run, () => {
                this.controlled.set(false);
                this.setTarget(undefined);
                run.observation?.refresh();
              });
            },
          },
        });
        const requestedWorkflowIds = this.pendingTestWorkflowIds;
        this.pendingTestWorkflowIds = undefined;
        const testPlan = await testing.plan({ runId: run.id, request,
          featureId: plan.feature.id, workflowId: workflow?.id,
          workflowIds: requestedWorkflowIds,
          level: inferNavigatorTestLevel(request) }, run.controller.signal);
        const report = await testing.execute(testPlan, run.controller.signal);
        if (!this.active(run)) return;
        this.controlled.set(false);
        this.setTarget(undefined);
        this.testReportChanged.emit(report);
        const qaReport = createNavigatorQaReport(report, { hostName: config.applicationName,
          hostVersion: latest.version, libraryVersion: AUTO_NAVIGATOR_VERSION });
        this.qaReport.set(qaReport);
        this.qaDetails.set(false);
        this.testContinuation.set({ featureId: plan.feature.id, objective: request,
          workflowIds: [...new Set(testPlan.cases.flatMap(({ workflowId }) => workflowId || []))],
          reportReference: qaReport.reportReference });
        this.qaReportChanged.emit(qaReport);
        try {
          const history = await this.qaHistory.append(qaReport, run.controller.signal);
          this.qaHistoryChanged.emit(history);
        } catch {
          if (this.active(run)) this.qaNotice.set('The report is available, but authorized history persistence failed.');
        }
        const passed = report.summary.PASS;
        const failed = report.summary.FAIL;
        const blocked = report.summary.BLOCKED;
        const unverified = report.summary['NOT VERIFIED'];
        const summary = `Test ${report.status}. ${passed} passed, ${failed} failed, ${blocked} blocked, and ${unverified} not verified.`;
        await this.say(run, summary, true);
      } else if (manualPath?.length) {
        const blocked = await runManualNavigation({ document: this.document, signal: run.controller.signal,
          root: () => config.manualNavigationRoot!(), workspace: () => this.readGuideRoot(),
          authorized: () => this.active(run) && host.isAuthenticated(),
          describe: host.describeManualNavigationControl?.bind(host),
          execute: host.executeManualNavigation?.bind(host), semanticTabs,
          whenReady: (operation) => this.whenReady(run, operation),
          present: (element, instruction, index) => {
            this.demoTarget = element;
            this.progress.set(String(index));
            this.narration.set(instruction);
            this.controlled.set(true);
            element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            this.position();
          },
          say: (text) => this.say(run, text, true, undefined, true),
          refresh: () => run.observation?.refresh(),
        }, manualPath);
        if (!this.liveNavigationOnly) await this.say(run, explanation, true);
        else if (!blocked) this.narration.set('The live view is open.');
        if (blocked && this.active(run))
          this.voiceNotice.set(`Live navigation stopped at “${blocked}”. This step needs an available, verified control or manual access.`);
      } else if (discoverDemo) {
        const steps = await runAutomaticDemo({ document: this.document, signal: run.controller.signal,
          draftOnly: this.liveNavigationOnly,
          authorized: authorizedDemo, provider: demoProvider, approvedFeatures: approvedFeatures(latest, host),
          resolveValue: config.providers?.demoData
            ? (field, signal) => config.providers!.demoData!.resolveValue(field, signal)
            : undefined,
          whenReady: (operation) => this.whenReady(run, operation),
          highlight: (element, instruction, index) => {
            this.reportPreparationMetrics(run, requestStarted, discoveryRequestsAtStart, gptLatencyMs);
            this.demoTarget = element;
            this.progress.set(String(index));
            this.narration.set(instruction);
            this.controlled.set(true);
            element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            this.position();
          },
          clearHighlight: () => {
            this.demoTarget = undefined;
            this.controlled.set(false);
            this.focus.set(null);
          },
          say: (instruction) => this.say(run, instruction, true, undefined, true),
          confirm: (message) => this.whenReady(run, () => this.askConfirmation(run, message)),
          stop: () => this.stop(),
        }, plan.feature, request);
        if (!steps) {
          this.voiceNotice.set('Navigator could not verify a demo action on this screen.');
          await this.say(run, 'Which screen or action would you like to see?', true);
        }
      } else if (workflow) {
        run.coverage = { featureId: plan.feature.id, workflowId: workflow.id,
          verifiedStepIds: [], remainingStepIds: workflow.steps.map(({ id }) => id), status: 'in-progress' };
        this.coverageChanged.emit(run.coverage);
        const navigationResult = await runWalkthrough(
          {
            id: run.id,
            mode: run.mode,
            presentationDemo: !!automaticDemo || explicitPresentationDemo,
            signal: run.controller.signal,
            host,
            brain,
            document: this.document,
            knowledge: async () => {
              await this.assertActive(run);
              return preparedIndex && this.preparation?.ready() === preparedIndex ? latest : this.knowledge(run);
            },
            whenReady: (operation) => this.whenReady(run, operation),
            control: (location) => this.control(location),
            presentStep: (step, index, total, auto) => {
              this.reportPreparationMetrics(run, requestStarted, discoveryRequestsAtStart, gptLatencyMs);
              this.previousStep = step.id;
              this.setTarget(step, auto);
              this.progress.set(index + ' / ' + total);
              this.narration.set(step.instruction);
              this.controlled.set(auto);
            },
            clearStep: () => {
              this.controlled.set(false);
              this.setTarget(undefined);
            },
            confirm: (message) => this.whenReady(run, () => this.askConfirmation(run, message)),
            stop: () => this.stop(),
            canAcceptInput: () => this.active(run) && !this.paused(),
            say: (text, showText, onAudioStart, demoStep) =>
              this.say(run, text, showText, onAudioStart, demoStep),
            setPhase: (phase) => this.phase.set(phase),
            reportObservationFailure: () =>
              this.voiceNotice.set('The host assistant could not explain the latest result.'),
            refresh: () => run.observation?.refresh(),
            refreshTarget: (location) => this.setTarget(location, false),
            prefetch: config.prefetchNarration !== false
              ? (text) => this.sessionNarration.prefetch(text, run.controller.signal)
              : undefined,
            stepPauseMs: Math.max(0, Math.min(2000, config.walkthroughStepPauseMs ?? 0)),
            verified: (id) => {
              const coverage = run.coverage!;
              run.coverage = { ...coverage,
                verifiedStepIds: coverage.verifiedStepIds.includes(id)
                  ? coverage.verifiedStepIds : [...coverage.verifiedStepIds, id],
                remainingStepIds: coverage.remainingStepIds.filter((stepId) => stepId !== id) };
              if (this.active(run)) this.coverageChanged.emit(run.coverage);
            },
            navigationProgress: (progress) => {
              if (!this.active(run)) return;
              this.navigationProgressChanged.emit(progress);
              if (run.coverage?.status === 'in-progress' && progress.workflowId &&
                  progress.workflowId !== run.coverage.workflowId) {
                run.coverage = { featureId: progress.featureId, workflowId: progress.workflowId,
                  verifiedStepIds: [...progress.completedStepIds],
                  remainingStepIds: [...progress.remainingStepIds], status: 'in-progress' };
                this.coverageChanged.emit(run.coverage);
              }
            },
          },
          plan.feature,
          workflow,
        );
        if (this.active(run) && !run.coverage.remainingStepIds.length) {
          const status = run.mode === 'demo'
            ? await bounded(run.controller.signal, (signal) => host.fillDemoDraft?.(
                navigationResult.plan.workflow.id, request ?? '', signal)
                ?? Promise.resolve(undefined)) : undefined;
          if (status && this.active(run)) this.voiceNotice.set(status);
          this.finishCoverage(run, 'verified');
        }
      }
      if (!this.active(run)) return;
      if (!this.liveNavigationOnly && lines && !manualPath?.length) await this.say(run, lines.outro, true);
      if (!this.active(run)) return;
      if (!this.liveNavigationOnly && lines) this.presentationRecap.set(explanation);
      const options = relatedTopics(latest, host, plan.feature);
      if (!selection && !topicId && decision.intent === 'explanation' &&
          decision.exploreAll && options.module && options.topics.length) {
        this.clearSession();
        await this.exploreTopics(options.topics);
        return;
      }
      if (topics.length > 1) {
        this.clearSession();
        await this.startRequest(mode, undefined, topics.slice(1), replayTopics, moduleUnavailable);
        return;
      }
      if (moduleUnavailable?.length) {
        this.voiceNotice.set(`No verified demo is available for ${moduleUnavailable.join(', ')}.`);
      }
      if (!selection || workflow?.steps.every(({ risk }) => risk === 'read')) {
        this.lastRun = { request, mode, topics: replayTopics, selection, moduleUnavailable };
        this.canReplay.set(true);
      }
      if (!selection && !this.liveNavigationOnly) {
        if (options.topics.length) this.topicChoices.set(options);
        const recommended = decision.workflowId ||
          (decision.intent === 'recommendation' ? plan.feature.presentation?.demoWorkflowId ||
            plan.feature.workflows?.[0]?.id : undefined);
        const offered = !workflow && recommended &&
          verifiedWorkflow(latest, host, plan.feature, recommended);
        if (offered) {
          this.offeredWorkflow.set({
            featureId: plan.feature.id,
            workflowId: offered.id,
            demo: presentationDemo?.id === offered.id ||
              (config.defaultMode === 'demo' && offered.steps.every((step) => step.allowDemo)),
          });
        }
      }
      this.stop();
      if (!this.voiceCall()) this.feedback.set(true);
    } catch (error) {
      if (this.active(run)) {
        this.finishCoverage(run, 'blocked');
        const knowledgeMessage = knowledgeErrorMessage(error);
        this.fail(
          knowledgeMessage || walkthroughVerificationMessage,
          !knowledgeMessage,
        );
      }
    }
  }

  protected offerScreenGuide(message = ''): void {
    if (!this.screenGuideAvailable() || !this.host?.isAuthenticated() || this.session()) return;
    this.clearRequestContext();
    this.microphone.cancel();
    this.dismissRequest();
    this.screenGuideMessage.set(message);
    this.screenGuidePending.set(true);
  }

  private readGuideRoot(): HTMLElement | null {
    try {
      const root = this.config?.screenGuideRoot?.();
      return root?.ownerDocument === this.document && visibleGuideElement(root) ? root : null;
    } catch {
      return null;
    }
  }

  protected startScreenGuide(): void {
    if (!this.screenGuideAvailable() || !this.screenGuidePending() || !this.host?.isAuthenticated() || this.session()) return;
    const root = this.readGuideRoot();
    const steps = root ? screenGuideSteps(root) : [];
    if (!root || !steps.length) {
      this.screenGuideMessage.set('No supported controls are visible on this screen yet.');
      return;
    }
    const run: Run = {
      id: 'screen-guide-' + ++this.sequence,
      mode: this.executionMode('guide'),
      controller: new AbortController(),
      started: true,
      local: true,
    };
    this.screenGuidePending.set(false);
    this.localGuide.set(true);
    this.screenGuide = { root, steps, path: this.document.location.pathname, next: 0 };
    this.session.set(run);
    this.progress.set('');
    this.phase.set('waiting');
    this.attachSessionEvents(run);
    this.advanceScreenGuide();
    this.sessionStarted.emit(run.mode);
  }

  protected advanceScreenGuide(): void {
    const guide = this.screenGuide;
    if (!guide) return;
    if (!this.host?.isAuthenticated()) {
      this.close();
      return;
    }
    if (guide.root !== this.readGuideRoot() || guide.path !== this.document.location.pathname) {
      this.stop();
      this.offerScreenGuide('The screen changed. You can start a fresh guide here.');
      return;
    }
    while (guide.next < guide.steps.length) {
      const { element, instruction } = guide.steps[guide.next++];
      if (!guide.root.contains(element) || !visibleGuideElement(element) ||
          element.matches(':disabled, [aria-disabled="true"]')) continue;
      this.demoTarget = element;
      this.progress.set(guide.next + ' / ' + guide.steps.length);
      this.narration.set(instruction);
      element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      this.position();
      return;
    }
    this.stop();
    this.narration.set('That’s the end of the controls I can show on this screen.');
    this.feedback.set(true);
  }

  private async showLocation(
    run: Run,
    featureId: string,
    location?: NavigatorLocation,
    navigateAutomatically = false,
  ): Promise<void> {
    const host = this.host!;
    if (!location) return;
    const available = (knowledge: NavigatorKnowledge) =>
      approvedFeatures(knowledge, host).some((feature) =>
        feature.id === featureId && feature.location?.screenId === location.screenId &&
        feature.location.controlId === location.controlId,
      ) && registered(knowledge, host, location);
    if (!available(await this.knowledge(run))) return;
    const navigate = host.navigate;
    if (navigateAutomatically && navigate && host.readContext().screenId !== location.screenId) {
      await this.whenReady(run, () => bounded(run.controller.signal, (signal) =>
        navigate.call(host, location.screenId, signal)));
    }
    if (available(await this.knowledge(run)) && this.control(location)) this.setTarget(location);
  }

  private setTarget(location: NavigatorLocation | undefined, requireControl = true): void {
    this.target = location;
    if (!location) {
      this.focus.set(null);
      return;
    }
    const control = this.control(location);
    if (!control && requireControl) throw new Error('The approved control is unavailable.');
    control?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.position();
  }

  private control(location: NavigatorLocation): HTMLElement | null {
    if (this.host?.readContext().screenId !== location.screenId) return null;
    const element = this.host.getControl(location.controlId);
    return element?.ownerDocument === this.document &&
      element.isConnected &&
      element.tagName !== 'IFRAME'
      ? element
      : null;
  }

  private position(): void {
    const view = this.document.defaultView;
    const guide = this.screenGuide;
    if (guide && (!this.host?.isAuthenticated() || guide.root !== this.readGuideRoot() || guide.path !== this.document.location.pathname ||
      !this.demoTarget || !visibleGuideElement(this.demoTarget))) {
      this.focus.set(null);
      return;
    }
    const element = this.demoTarget?.isConnected ? this.demoTarget : this.target && this.control(this.target);
    const rect = element && element.getBoundingClientRect();
    if (!view || !element || !rect) {
      this.focus.set(null);
      return;
    }
    const margin = 12;
    const calloutWidth = Math.min(306, Math.max(0, view.innerWidth - margin * 2));
    const centeredX = Math.max(margin, Math.min(
      rect.left + (rect.width - calloutWidth) / 2,
      view.innerWidth - calloutWidth - margin,
    ));
    const centeredY = rect.top + rect.height / 2;
    const gap = 42;
    let placement: { calloutX: number; calloutY: number; calloutSide: 'left' | 'right' | 'above' | 'below' };
    if (rect.right + gap + calloutWidth <= view.innerWidth - margin) {
      placement = { calloutX: rect.right + gap, calloutY: centeredY, calloutSide: 'right' };
    } else if (rect.left - gap - calloutWidth >= margin) {
      placement = { calloutX: rect.left - gap - calloutWidth, calloutY: centeredY, calloutSide: 'left' };
    } else if (centeredY > view.innerHeight / 2) {
      placement = { calloutX: centeredX, calloutY: rect.top - 20, calloutSide: 'above' };
    } else {
      placement = { calloutX: centeredX, calloutY: rect.bottom + 20, calloutSide: 'below' };
    }
    this.focus.set({
      x: rect.left, y: rect.top, width: rect.width, height: rect.height,
      interactive: !this.localGuide() &&
        element.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"]'),
      ...placement,
    });
  }

  private attachSessionEvents(run: Run): void {
    const signal = run.controller.signal;
    const view = this.document.defaultView;
    const schedule = () => {
      if (!view || this.frame !== undefined || (!this.target && !this.demoTarget)) return;
      this.frame = view.requestAnimationFrame(() => {
        this.frame = undefined;
        if (this.active(run)) this.position();
      });
    };
    view?.addEventListener('scroll', schedule, { signal, passive: true, capture: true });
    view?.addEventListener('resize', schedule, { signal });
    const guard = (event: Event) => {
      const target = event.target as Element | null;
      if (!this.controlled() || !event.isTrusted || target?.closest?.('[data-auto-navigator]'))
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const type of ['pointerdown', 'click', 'keydown', 'wheel', 'touchmove', 'submit']) {
      this.document.addEventListener(type, guard, { signal, capture: true, passive: false });
    }
  }

  private say(run: Run, text: string, showText = false, onAudioStart?: () => void, demoStep = false): Promise<void> {
    return this.sessionNarration.say(text, showText, run.controller.signal, (operation) =>
      this.whenReady(run, operation), onAudioStart, demoStep,
    );
  }

  speaker(): void {
    if (this.voiceEnabled()) this.sessionNarration.toggleSpeaker();
  }

  protected setNarrationRate(rate: string): void {
    this.sessionNarration.setRate(Number(rate));
  }

  protected async toggleScreenRecording(): Promise<void> {
    if (!this.recordingEnabled()) return;
    if (this.screenRecording.state() === 'recording') {
      this.screenRecording.finish();
    } else if (this.screenRecording.state() === 'idle' && !this.screenRecording.file() &&
        this.session() && this.host?.isAuthenticated()) {
      const run = this.session();
      const selector = this.config?.recordingTarget;
      let target: HTMLElement | null = null;
      if (selector !== undefined) {
        try {
          const match = this.document.querySelector(selector);
          if (match instanceof HTMLElement) target = match;
        } catch {
          // The recorder reports an unavailable capture area.
        }
      }
      const resumeAfterPrompt = !this.paused();
      if (resumeAfterPrompt) this.togglePause();
      await this.screenRecording.start(
        this.hasVoice(),
        selector === undefined ? undefined : { target, navigator: this.element },
      );
      if (resumeAfterPrompt && this.session() === run && this.paused()) this.togglePause();
    }
  }

  protected stopFromToolbar(): void {
    if (this.voiceCall()) this.endVoiceCall();
    else this.stop();
  }

  togglePause(): void {
    if (!this.session()) return;
    if (this.paused()) {
      this.microphone.cancel();
      this.paused.set(false);
      this.resume?.();
      this.resume = undefined;
      this.pauseWait = undefined;
      this.phase.set('waiting');
    } else {
      this.paused.set(true);
      this.phase.set('paused');
      this.pauseWait = new Promise((resolve) => (this.resume = resolve));
      this.sessionNarration.pause();
    }
  }

  private askConfirmation(run: Run, message: string): Promise<boolean> {
    this.confirmation.set(message);
    return abortable(
      () => new Promise((resolve) => (this.confirmResult = resolve)),
      run.controller.signal,
    );
  }

  confirm(approved: boolean): void {
    const resolve = this.confirmResult;
    this.confirmResult = undefined;
    this.confirmation.set('');
    resolve?.(approved);
  }

  askFollowUp(): void {
    if (!this.dialogEnabled() || !this.session()) return;
    if (!this.paused()) this.togglePause();
    this.prompt.set('');
    this.followUp.set(true);
  }

  submitFollowUp(): void {
    if (!this.canExplain()) return;
    if (!this.sanitize(this.prompt())) {
      this.voiceNotice.set('Use a short question without private information.');
      return;
    }
    this.stop();
    void this.explain('guide');
  }

  replay(): void {
    const last = this.lastRun;
    if (!last || !this.host?.isAuthenticated()) return;
    this.feedback.set(false);
    this.prompt.set(last.request);
    void this.startRequest(last.mode, last.selection, last.topics, last.topics, last.moduleUnavailable);
  }

  markHelpful(): void {
    this.feedback.set(false);
    this.markedHelpful.emit();
  }

  protected toggleQaDetails(): void {
    this.qaDetails.update((value) => !value);
  }

  protected showQaReport(): void {
    if (this.qaReport() && !this.session()) this.feedback.set(true);
  }

  protected async copyQaReport(scope: NavigatorQaReportScope): Promise<void> {
    const report = this.qaReport();
    const clipboard = this.document.defaultView?.navigator.clipboard;
    if (!report || !clipboard?.writeText) {
      this.qaNotice.set('Clipboard access is unavailable. Open detailed results to copy manually.');
      return;
    }
    try {
      await clipboard.writeText(formatNavigatorQaReport(report, 'markdown', scope));
      this.qaNotice.set(scope === 'full' ? 'Full report copied.' : scope === 'failed'
        ? 'Failed cases copied.' : 'Test summary copied.');
    } catch {
      this.qaNotice.set('The browser did not allow clipboard access.');
    }
  }

  protected continueTestAs(mode: 'demo' | 'explainer'): void {
    void this.continueFromTest(mode);
  }

  protected rerunFailedTests(): void {
    const report = this.qaReport();
    const ids = report?.failures.flatMap(({ workflowId }) => workflowId || []) || [];
    if (!ids.length) {
      this.qaNotice.set('There are no failed workflows to rerun.');
      return;
    }
    void this.continueFromTest('test', [...new Set(ids)]);
  }

  protected rerunCompleteWorkflow(): void {
    void this.continueFromTest('test', this.testContinuation()?.workflowIds);
  }

  private async continueFromTest(mode: 'demo' | 'explainer' | 'test', workflowIds?: readonly string[]): Promise<void> {
    const continuation = this.testContinuation();
    const host = this.host;
    if (!continuation || !host?.isAuthenticated() || this.session()) return;
    if (this.qaReport()?.reportReference !== continuation.reportReference) {
      this.qaNotice.set('The selected report is no longer the active continuation context.');
      return;
    }
    const controller = new AbortController();
    try {
      const knowledge = await host.loadKnowledge(controller.signal);
      const feature = approvedFeatures(knowledge, host).find(({ id }) => id === continuation.featureId);
      if (!feature) throw new Error('The original feature is no longer available.');
      const requested = workflowIds?.length ? workflowIds : continuation.workflowIds;
      for (const workflowId of requested)
        if (!verifiedWorkflow(knowledge, host, feature, workflowId))
          throw new Error('A workflow from the test report is no longer authorized.');
      await new NavigatorNavigationEngine({ host, knowledge: (signal) => host.loadKnowledge(signal),
        mode }).detectState(controller.signal);
      this.qaNotice.set('Host state revalidated.');
      this.feedback.set(false);
      this.prompt.set(continuation.objective);
      this.continuationMode = mode;
      try {
        if (mode === 'test') {
          this.pendingTestWorkflowIds = requested;
          await this.startRequest('test');
        } else {
          const workflowId = requested[0];
          await this.startRequest(mode, workflowId ? { featureId: feature.id, workflowId } : undefined);
        }
      } finally {
        this.continuationMode = undefined;
      }
    } catch (error) {
      this.pendingTestWorkflowIds = undefined;
      this.qaNotice.set(safeText(error instanceof Error ? error.message : undefined, 300) ||
        'The current host state could not be revalidated.');
    }
  }

  stop(): void {
    this.screenRecording.finish();
    this.clearSession();
  }

  private clearSession(): void {
    const run = this.session();
    this.session.set(null);
    run?.controller.abort();
    if (run) this.finishCoverage(run, 'stopped');
    this.voiceMonitor = undefined;
    this.resumeAfterQuestion = false;
    this.demoTarget = undefined;
    this.localGuide.set(false);
    this.screenGuide = undefined;
    this.microphone.cancel();
    this.sessionNarration.stop();
    this.sessionNarration.cancelPrefetch();
    this.confirm(false);
    this.resume?.();
    this.resume = undefined;
    this.pauseWait = undefined;
    this.paused.set(false);
    this.followUp.set(false);
    this.controlled.set(false);
    this.phase.set('waiting');
    this.setTarget(undefined);
    if (this.frame !== undefined) this.document.defaultView?.cancelAnimationFrame(this.frame);
    this.frame = undefined;
    if (run?.started) {
      try {
        if (!run.local) this.host?.cancel?.(run.id);
      } catch {
        /* The local session is already closed. */
      }
      this.sessionStopped.emit();
    }
  }

  private finishCoverage(run: Run, status: NavigatorCoverage['status']): void {
    if (run.coverage?.status !== 'in-progress') return;
    run.coverage = { ...run.coverage, status };
    this.coverageChanged.emit(run.coverage);
  }

  private fail(message: string, showContext = true): void {
    this.stop();
    this.notice.set(message);
    if (this.dialogEnabled()) {
      this.modal.set(true);
      if (showContext) void this.loadRequestContext();
    }
  }
  private active(run: Run): boolean {
    return this.session() === run && !run.controller.signal.aborted;
  }
  private sanitize(request: string): string | undefined {
    const input = safeText(request, 500);
    if (!input) return;
    try {
      return safeText(this.host?.sanitizeRequest(input), 500);
    } catch {
      return;
    }
  }
  private async assertActive(run: Run): Promise<void> {
    while (this.pauseWait) {
      const waiting = this.pauseWait;
      await abortable(() => waiting, run.controller.signal);
    }
    if (!this.active(run) || !this.host?.isAuthenticated())
      throw new Error('The host session changed.');
  }
  private async whenReady<T>(run: Run, operation: () => T): Promise<Awaited<T>> {
    do {
      await this.assertActive(run);
      run.controller.signal.throwIfAborted();
    } while (this.paused());
    return await operation();
  }

  private async knowledge(run: Run): Promise<NavigatorKnowledge> {
    await this.assertActive(run);
    const prepared = this.preparation?.ready();
    const preparing = prepared ? undefined : this.preparation?.start();
    const result = prepared?.knowledge ?? (preparing
      ? (await abortable(() => preparing, run.controller.signal)).knowledge
      : await bounded(run.controller.signal, (signal) => this.loadCatalogue(signal)));
    await this.assertActive(run);
    run.observation?.update(result);
    return result;
  }

  private reportPreparationMetrics(
    run: Run,
    requestStarted: number,
    discoveryRequestsAtStart: number,
    gptLatencyMs: number,
  ): void {
    if (run.performanceReported) return;
    run.performanceReported = true;
    const current = this.knowledgePreparationStatus();
    const status: NavigatorPreparationStatus = {
      state: current?.state ?? 'limited',
      modules: current?.modules ?? 0,
      features: current?.features ?? 0,
      controls: current?.controls ?? 0,
      prepared: current?.prepared ?? 0,
      cacheHits: current?.cacheHits ?? 0,
      elapsedMs: current?.elapsedMs ?? 0,
      discoveryMs: current?.discoveryMs,
      indexingMs: current?.indexingMs,
      knowledgeCache: current?.knowledgeCache,
      promptToDemoMs: globalThis.performance.now() - requestStarted,
      gptLatencyMs,
      discoveryRequests: this.discoveryRequests - discoveryRequestsAtStart,
    };
    this.knowledgePreparationStatus.set(status);
    this.knowledgePreparationChanged.emit(status);
  }

  private async loadCatalogue(signal: AbortSignal): Promise<NavigatorKnowledge> {
    this.discoveryRequests++;
    const knowledge = this.runtime
      ? await this.runtime.knowledge.load(signal)
      : await this.host!.loadKnowledge(signal);
    const flags = this.config?.features;
    if (!flags) return knowledge;
    return {
      ...knowledge,
      features: knowledge.features.filter(
        ({ id }) => Object.hasOwn(flags, id) && flags[id] === true,
      ),
    };
  }
  private executionMode(requested?: NavigatorMode): NavigatorMode {
    return this.continuationMode ?? this.activeAs() ?? requested ?? this.config?.defaultMode ?? 'guide';
  }
  private executionStrategy(mode = this.executionMode()): ReturnType<typeof navigatorExecutionStrategy> {
    return this.runtime?.strategy(mode) ?? navigatorExecutionStrategy(mode, this.config?.strategies);
  }
  private color(value?: string): string | null {
    return value && /^#[\da-f]{6}$/i.test(value) ? value : null;
  }
  private logoUrl(value?: string): string | null {
    if (!value || !this.browser) return null;
    try {
      const url = new URL(value, this.document.baseURI);
      return url.origin === this.document.location?.origin &&
        !url.username &&
        !url.password &&
        /^https?:$/.test(url.protocol)
        ? url.href
        : null;
    } catch {
      return null;
    }
  }

  ngOnDestroy(): void {
    this.screenRecording.reset();
    this.clearRequestContext();
    this.lifetime.abort();
    this.preparation?.reset();
    try {
      this.unsubscribe?.();
    } finally {
      try {
        this.unsubscribeKnowledge?.();
      } finally {
        this.endVoiceCall();
        this.stop();
      }
    }
  }
}
