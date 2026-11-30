import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  PLATFORM_ID,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import type {
  NavigatorActionContext,
  NavigatorBrainDecision,
  NavigatorFeature,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorMode,
  NavigatorStep,
  NavigatorWorkflow,
} from './contracts';
import { NAVIGATOR_CONFIG } from './provider';
import {
  approvedContext,
  approvedFeatures,
  brainRequest,
  localDecision,
  permitted,
  registered,
  safeText,
  verifiedWorkflow,
} from './policy';
import { abortable, bounded, waitForTrustedAction } from './runtime';
import { playAudio } from './audio';

type Phase = 'thinking' | 'speaking' | 'listening' | 'waiting' | 'paused';
interface Run {
  id: string;
  mode: NavigatorMode;
  controller: AbortController;
}
interface Plan {
  feature: NavigatorFeature;
  explanation: string;
  location?: NavigatorLocation;
  workflow?: NavigatorWorkflow;
}

@Component({
  selector: 'auto-navigator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-auto-navigator': '' },
  templateUrl: './auto-navigator.html',
  styleUrl: './auto-navigator.css',
})
export class AutoNavigatorComponent implements OnDestroy {
  private readonly config = inject(NAVIGATOR_CONFIG, { optional: true });
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly host = this.config?.hostBridge;
  private readonly providers = this.config?.providers;
  private readonly lifetime = new AbortController();
  private readonly unsubscribe?: () => void;
  private voice?: AbortController;
  private microphone?: AbortController;
  private confirmResult?: (answer: boolean) => void;
  private resume?: () => void;
  private pauseWait?: Promise<void>;
  private retryVoice?: () => void;
  private previousFeature?: string;
  private previousStep?: string;
  private lastRun?: { request: string; mode: NavigatorMode };
  private target?: NavigatorLocation;
  private frame?: number;
  private sequence = 0;

  readonly session = signal<Run | null>(null);
  readonly prompt = signal('');
  readonly modal = signal(false);
  readonly feedback = signal(false);
  readonly notice = signal('');
  readonly narration = signal('');
  readonly voiceNotice = signal('');
  readonly phase = signal<Phase>('waiting');
  readonly muted = signal(false);
  readonly paused = signal(false);
  readonly micConfirmation = signal(false);
  readonly confirmation = signal('');
  readonly followUp = signal(false);
  readonly audioReady = signal(false);
  readonly progress = signal('');
  readonly focus = signal<{ x: number; y: number; width: number; height: number } | null>(null);
  readonly controlled = signal(false);
  readonly available = signal(false);
  readonly markedHelpful = output<void>();
  readonly sessionStarted = output<NavigatorMode>();
  readonly sessionStopped = output<void>();
  readonly title =
    this.config?.navigatorName || (this.config?.applicationName || 'Auto') + ' Navigator';
  readonly placeholder =
    this.config?.placeholder ||
    (this.config
      ? 'What would you like to do in ' + this.config.applicationName + '?'
      : 'What would you like to do?');
  readonly locale = this.config?.locale || null;
  readonly primary = this.color(this.config?.branding?.primaryColor);
  readonly dark = this.color(this.config?.branding?.darkColor);
  readonly logo = this.logoUrl(this.config?.branding?.logoUrl);
  readonly canRecord = computed(() => this.available() && !!this.providers?.speechInput);
  readonly canExplain = computed(
    () => this.available() && !!this.prompt().trim() && this.phase() !== 'listening',
  );

  constructor() {
    if (!this.browser || !this.host) return;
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
    this.notice.set('');
    this.modal.set(true);
  }

  close(): void {
    this.stop();
    this.modal.set(false);
    this.feedback.set(false);
  }

  async explain(mode = this.config?.defaultMode || 'guide'): Promise<void> {
    const host = this.host;
    const config = this.config;
    if (!host || !config || !host.isAuthenticated() || this.session()) return;
    const entered = safeText(this.prompt(), 500);
    const request = entered && this.sanitize(entered);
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
    this.modal.set(false);
    this.feedback.set(false);
    this.narration.set('');
    this.voiceNotice.set('');
    this.progress.set('');
    this.phase.set('thinking');
    this.attachSessionEvents(run);
    this.sessionStarted.emit(mode);

    try {
      const knowledge = await this.knowledge(run);
      const features = approvedFeatures(knowledge, host);
      const local = () => localDecision(request, features, this.previousFeature);
      let decision: NavigatorBrainDecision;
      if (this.providers?.brain) {
        const input = brainRequest(
          request,
          mode,
          config.applicationName,
          knowledge,
          host,
          this.previousFeature,
          this.previousStep,
        );
        try {
          decision = await bounded(run.controller.signal, (signal) =>
            this.providers!.brain!.explain(input, signal),
          );
        } catch {
          if (!this.active(run)) return;
          const fallback = features.find((feature) => feature.id === local().featureId);
          this.fail(
            'The host assistant is unavailable. ' +
              (safeText(fallback?.description) || 'Please try again.'),
          );
          return;
        }
      } else decision = local();
      await this.assertActive(run);
      if (decision?.intent === 'clarification' || decision?.intent === 'unsupported') {
        this.fail(safeText(decision.explanation) || 'Which feature or task did you mean?');
        return;
      }
      const plan = this.plan(await this.knowledge(run), decision);
      if (this.previousFeature !== plan.feature.id) this.previousStep = undefined;
      this.previousFeature = plan.feature.id;
      if (plan.location) await this.showLocation(run, plan.location, plan.feature.id);
      await this.say(run, plan.explanation, !plan.workflow);
      if (plan.workflow) await this.walk(run, plan.feature, plan.workflow);
      if (!this.active(run)) return;
      this.lastRun = { request, mode };
      this.stop();
      this.feedback.set(true);
    } catch {
      if (this.active(run))
        this.fail('The host could not verify this walkthrough. No further actions were taken.');
    }
  }

  private plan(knowledge: NavigatorKnowledge, decision: NavigatorBrainDecision): Plan {
    const host = this.host!;
    const feature = approvedFeatures(knowledge, host).find(
      (item) => item.id === decision?.featureId,
    );
    if (!feature) throw new Error('Unknown feature.');
    const suggested = safeText(decision.explanation);
    const prematureResult =
      suggested &&
      /\b(?:was|were|has been|have been|successfully)\s+(?:saved|submitted|sent|recorded|deleted|generated|completed)\b/i.test(
        suggested,
      );
    const explanation =
      (!prematureResult && suggested) ||
      [
        decision.intent === 'recommendation' ? 'I recommend ' + feature.name + '.' : '',
        safeText(feature.description),
        safeText(feature.benefit),
      ]
        .filter(Boolean)
        .join(' ');
    if (!safeText(explanation)) throw new Error('No approved explanation.');
    const noActions =
      decision.proposedStepIds === undefined ||
      (Array.isArray(decision.proposedStepIds) && decision.proposedStepIds.length === 0);
    if (decision.intent === 'explanation' && noActions) return { feature, explanation };
    if (
      decision.intent === 'location' &&
      noActions &&
      feature.location &&
      registered(knowledge, host, feature.location)
    ) {
      return { feature, explanation, location: { ...feature.location } };
    }
    if (decision.intent !== 'workflow' && decision.intent !== 'recommendation')
      throw new Error('Unapproved intent.');
    const workflow = verifiedWorkflow(knowledge, host, feature, decision.workflowId || '');
    const proposals = decision.proposedStepIds;
    if (
      !workflow ||
      (proposals !== undefined &&
        (!Array.isArray(proposals) ||
          proposals.length !== workflow.steps.length ||
          !workflow.steps.every((step, i) => step.id === proposals[i])))
    ) {
      throw new Error('Unapproved steps.');
    }
    return {
      feature: { ...feature, location: feature.location && { ...feature.location } },
      explanation,
      workflow: { ...workflow, steps: workflow.steps.map((step) => ({ ...step })) },
    };
  }

  private async walk(
    run: Run,
    feature: NavigatorFeature,
    workflow: NavigatorWorkflow,
  ): Promise<void> {
    const host = this.host!;
    for (const [index, step] of workflow.steps.entries()) {
      await this.verifyStep(run, feature.id, workflow.id, step);
      this.previousStep = step.id;
      if (
        index === 0 &&
        feature.location?.screenId === step.screenId &&
        host.readContext().screenId !== step.screenId
      ) {
        await this.showLocation(run, feature.location, feature.id);
      }
      this.setTarget(step);
      this.progress.set(index + 1 + ' / ' + workflow.steps.length);
      this.narration.set(step.instruction);
      const auto = run.mode === 'demo' && step.allowDemo === true;
      this.controlled.set(auto);
      if (step.risk !== 'read' && !(await this.askConfirmation(run, step.confirmation!))) {
        this.stop();
        return;
      }
      const revision = () => host.readCompletionRevision!(step.completionSignal);
      let before: number;
      if (auto) {
        await this.say(run, step.instruction, true);
        before = revision();
      } else {
        const user = waitForTrustedAction(
          this.document,
          step.guideEvent || 'click',
          () => this.control(step),
          revision,
          () => this.active(run) && !this.paused() && permitted(host, step.permission),
          run.controller.signal,
        );
        [before] = await Promise.all([user, this.say(run, step.instruction)]);
      }
      await this.verifyStep(run, feature.id, workflow.id, step);
      if (!Number.isSafeInteger(before) || before < 0 || (auto && !this.control(step)))
        throw new Error('The control changed.');
      const action: NavigatorActionContext = {
        sessionId: run.id,
        featureId: feature.id,
        workflowId: workflow.id,
        stepId: step.id,
        controlId: step.controlId,
        completionSignal: step.completionSignal,
        previousRevision: before,
        confirmed: step.risk !== 'read',
      };
      this.phase.set('waiting');
      if (auto) await bounded(run.controller.signal, (signal) => host.execute!(action, signal));
      const result = await bounded(run.controller.signal, (signal) =>
        host.waitForCompletion!(action, signal),
      );
      if (
        result?.signal !== step.completionSignal ||
        !Number.isSafeInteger(result.revision) ||
        result.revision <= before
      ) {
        throw new Error('The host did not confirm the result.');
      }
      await this.assertActive(run);
      this.controlled.set(false);
      this.setTarget(undefined);
      const brain = this.providers?.brain;
      if (brain?.observe) {
        const latest = await this.knowledge(run);
        if (!approvedFeatures(latest, host).some((item) => item.id === feature.id))
          throw new Error('Permission changed.');
        this.phase.set('thinking');
        try {
          const response = await bounded(run.controller.signal, (signal) =>
            brain.observe!(
              {
                featureId: feature.id,
                workflowId: workflow.id,
                completedStepId: step.id,
                completionSignal: result.signal,
                context: approvedContext(latest, host),
              },
              signal,
            ),
          );
          const explanation = safeText(response?.explanation);
          if (explanation) await this.say(run, explanation);
        } catch {
          await this.assertActive(run);
          this.voiceNotice.set('The host assistant could not explain the latest result.');
        }
      }
    }
    const expected = safeText(workflow.expectedResult);
    if (expected) await this.say(run, expected, true);
  }

  private async verifyStep(
    run: Run,
    featureId: string,
    workflowId: string,
    step: NavigatorStep,
  ): Promise<void> {
    const knowledge = await this.knowledge(run);
    const host = this.host!;
    const feature = approvedFeatures(knowledge, host).find((item) => item.id === featureId);
    const latest =
      feature &&
      verifiedWorkflow(knowledge, host, feature, workflowId)?.steps.find(
        (item) => item.id === step.id,
      );
    if (
      !latest ||
      latest.screenId !== step.screenId ||
      latest.controlId !== step.controlId ||
      latest.completionSignal !== step.completionSignal ||
      latest.allowDemo !== step.allowDemo ||
      latest.risk !== step.risk ||
      latest.confirmation !== step.confirmation ||
      latest.instruction !== step.instruction ||
      latest.permission !== step.permission ||
      latest.guideEvent !== step.guideEvent
    )
      throw new Error('The workflow changed.');
  }

  private async showLocation(
    run: Run,
    location: NavigatorLocation,
    featureId: string,
  ): Promise<void> {
    const host = this.host!;
    const latest = await this.knowledge(run);
    const current = approvedFeatures(latest, host).find((item) => item.id === featureId);
    if (
      !registered(latest, host, location) ||
      current?.location?.screenId !== location.screenId ||
      current.location.controlId !== location.controlId
    )
      throw new Error('The location changed.');
    if (host.readContext().screenId !== location.screenId && host.navigate) {
      this.controlled.set(run.mode === 'demo');
      await bounded(run.controller.signal, (signal) => host.navigate!(location.screenId, signal));
    }
    await this.assertActive(run);
    this.setTarget(location);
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

  private async say(run: Run, text: string, showText = false): Promise<void> {
    this.narration.set(text);
    const provider = this.providers?.voice;
    do {
      await this.assertActive(run);
      if (!provider || !safeText(text) || this.muted()) break;
      const controller = new AbortController();
      this.voice = controller;
      const signal = AbortSignal.any([run.controller.signal, controller.signal]);
      this.phase.set('thinking');
      try {
        const blob = await bounded(
          signal,
          (cancel) =>
            provider.synthesize({ text, language: this.config?.preferredLanguage }, cancel),
          20000,
        );
        await playAudio(
          this.document,
          blob,
          signal,
          () => this.phase.set('speaking'),
          (retry) => {
            this.retryVoice = retry;
            this.audioReady.set(true);
            this.phase.set('waiting');
          },
        );
        this.phase.set('waiting');
        return;
      } catch {
        if (!this.active(run)) throw run.controller.signal.reason;
        if (!signal.aborted)
          this.voiceNotice.set('Voice is unavailable. The explanation is shown as text.');
      } finally {
        if (this.voice === controller) {
          this.voice = undefined;
          this.retryVoice = undefined;
          this.audioReady.set(false);
        }
      }
    } while (this.paused());
    this.phase.set(this.paused() ? 'paused' : 'waiting');
    if (showText) {
      await bounded(
        run.controller.signal,
        (signal) =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(
              resolve,
              Math.min(3500, Math.max(850, text.split(/\s+/).length * 210)),
            );
            signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
          }),
        5000,
      );
    }
    await this.assertActive(run);
  }

  speaker(): void {
    if (this.retryVoice) {
      const play = this.retryVoice;
      this.retryVoice = undefined;
      this.audioReady.set(false);
      play();
      return;
    }
    this.muted.update((value) => !value);
    if (this.muted()) this.voice?.abort();
  }

  togglePause(): void {
    if (!this.session() || this.microphone) return;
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
      this.voice?.abort();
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

  requestMicrophone(): void {
    if (!this.canRecord()) return;
    if (this.microphone) {
      this.microphone.abort();
      return;
    }
    this.micConfirmation.set(true);
  }

  async recordQuestion(approved: boolean): Promise<void> {
    const requested = this.micConfirmation();
    this.micConfirmation.set(false);
    const provider = this.providers?.speechInput;
    const host = this.host;
    const media = this.document.defaultView?.navigator.mediaDevices;
    if (
      !requested ||
      !approved ||
      this.microphone ||
      !provider ||
      !media ||
      !host?.isAuthenticated()
    )
      return;
    if (this.session() && !this.paused()) this.togglePause();
    const controller = new AbortController();
    const { signal } = controller;
    this.microphone = controller;
    this.phase.set('listening');
    let stream: MediaStream | undefined;
    const release = () => stream?.getTracks().forEach((track) => track.stop());
    signal.addEventListener('abort', release, { once: true });
    try {
      stream = await media.getUserMedia({ audio: true });
      signal.throwIfAborted();
      if (!host.isAuthenticated()) return;
      const transcript = await bounded(
        signal,
        (cancel) =>
          provider.transcribe(
            {
              stream: stream!,
              language: this.config?.preferredLanguage,
            },
            cancel,
          ),
        45000,
      );
      const clean = safeText(transcript, 500);
      const request = clean && this.sanitize(clean);
      if (!request) {
        this.voiceNotice.set('No eligible question was captured. Type your request to continue.');
        this.notice.set(this.voiceNotice());
        return;
      }
      release();
      stream = undefined;
      this.prompt.set(request);
      this.microphone = undefined;
      this.phase.set(this.paused() ? 'paused' : 'waiting');
      if (this.session()) this.submitFollowUp();
      else this.modal.set(true);
    } catch {
      if (!signal.aborted) {
        this.voiceNotice.set('The host could not capture a question. You can type it instead.');
        this.notice.set(this.voiceNotice());
      }
    } finally {
      release();
      controller.abort();
      if (this.microphone === controller) {
        this.microphone = undefined;
        this.phase.set(this.paused() ? 'paused' : 'waiting');
      }
    }
  }

  replay(): void {
    const last = this.lastRun;
    if (!last || !this.host?.isAuthenticated()) return;
    this.feedback.set(false);
    this.prompt.set(last.request);
    void this.explain(last.mode);
  }

  markHelpful(): void {
    this.feedback.set(false);
    this.markedHelpful.emit();
  }

  stop(): void {
    const run = this.session();
    this.session.set(null);
    run?.controller.abort();
    this.voice?.abort();
    this.microphone?.abort();
    this.voice = this.microphone = undefined;
    this.confirm(false);
    this.micConfirmation.set(false);
    this.retryVoice = undefined;
    this.audioReady.set(false);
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
    if (run) {
      try {
        this.host?.cancel?.(run.id);
      } catch {
        /* The local session is already closed. */
      }
      this.sessionStopped.emit();
    }
  }

  private fail(message: string): void {
    this.stop();
    this.modal.set(true);
    this.notice.set(message);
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
  private async knowledge(run: Run): Promise<NavigatorKnowledge> {
    await this.assertActive(run);
    const result = await bounded(run.controller.signal, (signal) =>
      this.host!.loadKnowledge(signal),
    );
    await this.assertActive(run);
    return result;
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
    this.lifetime.abort();
    this.unsubscribe?.();
    this.stop();
  }
}
