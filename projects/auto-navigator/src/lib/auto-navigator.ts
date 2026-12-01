import { DOCUMENT, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  ViewEncapsulation,
  afterRenderEffect,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type {
  NavigatorBrainDecision,
  NavigatorBrainRequest,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorMode,
} from './contracts';
import { NAVIGATOR_CONFIG } from './provider';
import { brainRequest, safeText } from './policy';
import { abortable, bounded } from './runtime';
import { SessionNarration, type SessionPhase } from './session-narration';
import { buildRequestContext, type RequestContext } from './feature-discovery';
import { planWalkthrough } from './walkthrough-plan';
import { runWalkthrough } from './walkthrough';
import { brainErrorMessage, missingBrainMessage } from './provider-errors';

interface Run {
  id: string;
  mode: NavigatorMode;
  controller: AbortController;
  started?: boolean;
}
type WorkflowSelection = NonNullable<NavigatorBrainRequest['selectedWorkflow']>;

@Component({
  selector: 'auto-navigator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.ShadowDom,
  host: {
    'data-auto-navigator': '',
    '[attr.lang]': 'locale',
    '[style.--anv-brand-primary]': 'primary',
    '[style.--anv-brand-dark]': 'dark',
  },
  imports: [NgTemplateOutlet],
  templateUrl: './auto-navigator.html',
  styleUrl: './auto-navigator.css',
})
export class AutoNavigatorComponent implements OnDestroy {
  private readonly config = inject(NAVIGATOR_CONFIG, { optional: true });
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly host = this.config?.hostBridge;
  private readonly requestDialog = viewChild<ElementRef<HTMLDialogElement>>('requestDialog');
  private readonly providers = this.config?.providers;
  protected readonly hasVoice = !!this.providers?.voice;
  private readonly lifetime = new AbortController();
  private readonly unsubscribe?: () => void;
  private requestContextLoad?: AbortController;
  private confirmResult?: (answer: boolean) => void;
  private resume?: () => void;
  private pauseWait?: Promise<void>;
  private previousFeature?: string;
  private previousStep?: string;
  private lastRun?: { request: string; mode: NavigatorMode };
  private target?: NavigatorLocation;
  private frame?: number;
  private sequence = 0;

  readonly session = signal<Run | null>(null);
  readonly prompt = signal('');
  readonly modal = signal(false);
  protected readonly requestContext = signal<RequestContext | null>(null);
  readonly feedback = signal(false);
  protected readonly canReplay = signal(false);
  readonly notice = signal('');
  readonly phase = signal<SessionPhase>('waiting');
  private readonly sessionNarration = new SessionNarration(
    this.document,
    this.phase,
    this.providers?.voice,
    this.config?.preferredLanguage,
  );
  readonly narration = this.sessionNarration.text;
  readonly voiceNotice = this.sessionNarration.notice;
  readonly muted = this.sessionNarration.muted;
  readonly paused = signal(false);
  readonly confirmation = signal('');
  readonly followUp = signal(false);
  readonly audioReady = this.sessionNarration.audioReady;
  readonly progress = signal('');
  readonly focus = signal<{ x: number; y: number; width: number; height: number } | null>(null);
  readonly controlled = signal(false);
  readonly available = signal(false);
  readonly markedHelpful = output<void>();
  readonly sessionStarted = output<NavigatorMode>();
  readonly sessionStopped = output<void>();
  readonly title =
    this.config?.navigatorName || (this.config?.applicationName || 'Auto') + ' Navigator';
  protected readonly launcherLabel = this.config?.launcherLabel?.trim() || 'Auto Navigator';
  protected readonly submitLabel = this.config?.submitLabel?.trim() || 'Explain';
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
    () => this.available() && !!this.providers?.brain && !!this.prompt().trim(),
  );
  protected readonly sessionStatus = computed(() => {
    if (this.paused()) return 'Paused';
    if (this.phase() === 'waiting' && this.progress()) return 'Waiting';
    return 'Explaining';
  });

  constructor() {
    if (!this.browser || !this.host) return;
    afterRenderEffect({
      write: () => {
        const dialog = this.requestDialog()?.nativeElement;
        if (!dialog?.isConnected || dialog.open) return;
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.open = true;
      },
    });
    this.available.set(this.host.isAuthenticated());
    this.unsubscribe = this.host.onAccessChanged?.(() => {
      this.close();
      this.previousFeature = undefined;
      this.previousStep = undefined;
      this.lastRun = undefined;
      this.prompt.set('');
      this.available.set(this.host!.isAuthenticated());
    });
    this.document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || (!this.session() && !this.modal() && !this.feedback()))
          return;
        event.preventDefault();
        this.close();
      },
      { capture: true, signal: this.lifetime.signal },
    );
  }

  open(): void {
    if (!this.host?.isAuthenticated() || this.session()) return;
    this.available.set(true);
    this.feedback.set(false);
    this.notice.set(this.providers?.brain ? '' : missingBrainMessage);
    this.modal.set(true);
    if (this.providers?.brain) void this.loadRequestContext();
  }

  close(): void {
    this.clearRequestContext();
    this.stop();
    this.dismissRequest();
    this.feedback.set(false);
  }

  private dismissRequest(): void {
    const dialog = this.requestDialog()?.nativeElement;
    if (dialog?.open) dialog.close?.();
    this.modal.set(false);
  }

  protected submitRequestShortcut(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
    event.preventDefault();
    if (this.canExplain()) void this.explain();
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

  private clearRequestContext(): void {
    this.requestContextLoad?.abort();
    this.requestContextLoad = undefined;
    this.requestContext.set(null);
  }

  explain(mode = this.config?.defaultMode || 'guide'): Promise<void> {
    return this.startRequest(mode);
  }

  protected startWorkflow(
    featureId: string,
    workflowId: string,
    mode: NavigatorMode,
  ): Promise<void> {
    return this.startRequest(mode, { featureId, workflowId });
  }

  private async startRequest(mode: NavigatorMode, selection?: WorkflowSelection): Promise<void> {
    const host = this.host;
    const config = this.config;
    if (!host || !config || !host.isAuthenticated() || this.session()) return;
    const brain = this.providers?.brain;
    if (!brain) {
      this.notice.set(missingBrainMessage);
      return;
    }
    const request = this.sanitize(selection ? 'Start the selected workflow.' : this.prompt());
    if (!request) {
      this.notice.set('Use a short request without private information.');
      return;
    }
    const run: Run = {
      id: globalThis.crypto?.randomUUID?.() || 'navigator-' + Date.now() + '-' + ++this.sequence,
      mode,
      controller: new AbortController(),
    };
    this.session.set(run);
    this.lastRun = undefined;
    this.canReplay.set(false);
    this.clearRequestContext();
    this.dismissRequest();
    this.feedback.set(false);
    this.narration.set('');
    this.voiceNotice.set('');
    this.progress.set('');
    this.phase.set('thinking');
    try {
      const knowledge = await this.knowledge(run);
      const input = brainRequest(
        request,
        mode,
        config.applicationName,
        knowledge,
        host,
        this.previousFeature,
        this.previousStep,
        selection,
      );
      let decision: NavigatorBrainDecision;
      try {
        decision = await bounded(run.controller.signal, (signal) => brain.explain(input, signal));
      } catch (error) {
        if (this.active(run)) this.fail(brainErrorMessage(error), false);
        return;
      }
      await this.assertActive(run);
      if (decision?.intent === 'clarification' || decision?.intent === 'unsupported') {
        this.fail(safeText(decision.explanation) || 'Which feature or task did you mean?');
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
      const latest = await this.knowledge(run);
      const plan = planWalkthrough(
        latest,
        host,
        selection
          ? decision
          : {
              intent: 'explanation',
              featureId: decision.featureId,
              workflowId: decision.workflowId,
              explanation: decision.explanation,
            },
      );
      if (
        selection &&
        mode === 'demo' &&
        (config.defaultMode !== 'demo' || !plan.workflow?.steps.every((step) => step.allowDemo))
      )
        throw new Error('The host has not enabled automatic execution for this workflow.');
      run.started = true;
      this.attachSessionEvents(run);
      this.sessionStarted.emit(mode);
      await this.assertActive(run);
      if (!this.active(run)) return;
      if (this.previousFeature !== plan.feature.id) this.previousStep = undefined;
      this.previousFeature = plan.feature.id;
      await this.say(run, plan.explanation, !plan.workflow);
      if (plan.workflow) {
        await runWalkthrough(
          {
            id: run.id,
            mode,
            signal: run.controller.signal,
            host,
            brain,
            document: this.document,
            knowledge: () => this.knowledge(run),
            whenReady: (operation) => this.whenReady(run, operation),
            control: (location) => this.control(location),
            presentStep: (step, index, total, auto) => {
              this.previousStep = step.id;
              this.setTarget(step);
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
            say: (text, showText) => this.say(run, text, showText),
            setPhase: (phase) => this.phase.set(phase),
            reportObservationFailure: () =>
              this.voiceNotice.set('The host assistant could not explain the latest result.'),
          },
          plan.feature,
          plan.workflow,
        );
      }
      if (!this.active(run)) return;
      if (!selection) {
        this.lastRun = { request, mode };
        this.canReplay.set(true);
      }
      this.stop();
      this.feedback.set(true);
    } catch {
      if (this.active(run))
        this.fail('The host could not verify this walkthrough. No further actions were taken.');
    }
  }

  private setTarget(location: NavigatorLocation | undefined): void {
    this.target = location;
    if (!location) {
      this.focus.set(null);
      return;
    }
    const control = this.control(location);
    if (!control) throw new Error('The approved control is unavailable.');
    control.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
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
    const rect = this.target && this.control(this.target)?.getBoundingClientRect();
    this.focus.set(
      rect ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : null,
    );
  }

  private attachSessionEvents(run: Run): void {
    const signal = run.controller.signal;
    const view = this.document.defaultView;
    const schedule = () => {
      if (!view || this.frame !== undefined || !this.target) return;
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

  private say(run: Run, text: string, showText = false): Promise<void> {
    return this.sessionNarration.say(text, showText, run.controller.signal, (operation) =>
      this.whenReady(run, operation),
    );
  }

  speaker(): void {
    this.sessionNarration.toggleSpeaker();
  }

  togglePause(): void {
    if (!this.session()) return;
    if (this.paused()) {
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
    if (!this.session()) return;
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
    void this.startRequest(last.mode);
  }

  markHelpful(): void {
    this.feedback.set(false);
    this.markedHelpful.emit();
  }

  stop(): void {
    const run = this.session();
    this.session.set(null);
    run?.controller.abort();
    this.sessionNarration.stop();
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
        this.host?.cancel?.(run.id);
      } catch {
        /* The local session is already closed. */
      }
      this.sessionStopped.emit();
    }
  }

  private fail(message: string, showContext = true): void {
    this.stop();
    this.modal.set(true);
    this.notice.set(message);
    if (showContext) void this.loadRequestContext();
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
    const result = await bounded(run.controller.signal, (signal) => this.loadCatalogue(signal));
    await this.assertActive(run);
    return result;
  }

  private async loadCatalogue(signal: AbortSignal): Promise<NavigatorKnowledge> {
    const knowledge = await this.host!.loadKnowledge(signal);
    const flags = this.config?.features;
    if (!flags) return knowledge;
    return {
      ...knowledge,
      features: knowledge.features.filter(
        ({ id }) => Object.hasOwn(flags, id) && flags[id] === true,
      ),
    };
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
    this.clearRequestContext();
    this.lifetime.abort();
    try {
      this.unsubscribe?.();
    } finally {
      this.stop();
    }
  }
}
