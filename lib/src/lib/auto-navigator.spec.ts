import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigatorMicrophone } from './session/microphone';
import {
  AutoNavigatorComponent,
  EhrNavigatorComponent,
  createNavigatorProjectBridge,
  extendNavigatorKnowledge,
  provideAutoNavigator,
} from '../public-api';
import type {
  NavigatorActionContext,
  NavigatorBrainProvider,
  NavigatorConfig,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorMode,
  NavigatorVoiceProvider,
} from '../public-api';

@Component({
  imports: [EhrNavigatorComponent],
  template: `<ehr-navigator speed="false" stop="true" pause="false"
    recording="false" voiceCall="true" transcript="false" deviceSelection="false" />`,
})
class LibraryEhrMount {}

const catalogue: NavigatorKnowledge = {
  version: '1',
  modules: [{ id: 'documentation', name: 'Documentation', featureIds: ['scribe'] }],
  screens: [
    { id: 'home', name: 'Home' },
    { id: 'scribe', name: 'Training workspace' },
  ],
  controls: [
    { id: 'scribe-title', screenId: 'scribe', label: 'AI Scribe' },
    { id: 'draft', screenId: 'scribe', label: 'Generate synthetic sample' },
  ],
  features: [
    {
      id: 'scribe',
      name: 'AI Scribe',
      description: 'Generate a synthetic draft for review.',
      keywords: ['notes', 'documentation', 'clinical'],
      permission: 'training:view',
      location: { screenId: 'scribe', controlId: 'scribe-title' },
      workflows: [
        {
          id: 'generate',
          description: 'Generate a sample.',
          expectedResult: 'The synthetic draft is available.',
          steps: [
            {
              id: 'generate-sample',
              controlId: 'draft',
              screenId: 'scribe',
              instruction: 'Generate the synthetic note.',
              completionSignal: 'draft-visible',
              risk: 'read',
              allowDemo: true,
            },
          ],
        },
      ],
    },
  ],
};

async function setup(
  options: {
    brain?: NavigatorBrainProvider | false;
    completion?: boolean;
    voiceFailure?: boolean;
    voiceCall?: boolean;
    sensitive?: boolean;
    catalogue?: NavigatorKnowledge;
    defaultMode?: NavigatorMode;
    loadKnowledgeGate?: Promise<void>;
    manualNavigation?: Pick<NavigatorHostBridge, 'describeManualNavigationControl' | 'executeManualNavigation'>;
    onKnowledgeChanged?: NavigatorHostBridge['onKnowledgeChanged'];
    display?: Pick<
      NavigatorConfig,
      'navigatorName' | 'launcherLabel' | 'submitLabel' | 'textareaLabel' | 'features' |
      'presentation' | 'navigateOnLocation' | 'automaticDemo' | 'screenGuideRoot' | 'manualNavigationRoot' |
      'automatedTesting' | 'environment' | 'preparation' | 'observation' | 'deviceSelection' | 'navigateNamedTabs' | 'liveNavigationOnly'
    >;
  } = {},
) {
  let knowledge = structuredClone(options.catalogue || catalogue);
  if (options.sensitive) {
    const step = knowledge.features[0].workflows![0].steps[0];
    step.risk = 'save';
    step.confirmation = 'Save this synthetic sample?';
  }
  let screenId = 'home';
  let revision = 0;
  let permitted = true;
  const region = document.createElement('main');
  region.innerHTML =
    '<h2 id="scribe-title">AI Scribe</h2><button id="draft">Generate synthetic sample</button>';
  document.body.append(region);
  const bridge = {
    ...options.manualNavigation,
    onKnowledgeChanged: options.onKnowledgeChanged,
    isAuthenticated: vi.fn(() => true),
    hasPermission: vi.fn((_permission: string) => permitted),
    sanitizeRequest: vi.fn((request: string) => request.trim()),
    loadKnowledge: vi.fn<NavigatorHostBridge['loadKnowledge']>(async () => {
      await options.loadKnowledgeGate;
      return knowledge;
    }),
    readContext: () => ({ screenId, visibleControlIds: ['draft', 'unregistered-record'] }),
    getControl: vi.fn((id: string) => region.querySelector<HTMLElement>('#' + id)),
    navigate: vi.fn(async (id: string) => {
      screenId = id;
    }),
    execute: vi.fn(async () => {
      if (options.completion !== false) revision++;
    }),
    readCompletionRevision: () => revision,
    waitForCompletion: vi.fn(async (action: NavigatorActionContext) => ({
      signal: action.completionSignal,
      revision,
    })),
    cancel: vi.fn(),
  } satisfies NavigatorHostBridge;
  const voice = vi.fn<NavigatorVoiceProvider['synthesize']>(async () => {
    if (options.voiceFailure) throw new Error('Host budget limit');
    return new Blob(['synthetic test fixture'], { type: 'audio/mpeg' });
  });
  const brain =
    options.brain === false
      ? undefined
      : options.brain ||
        ({
          async explain(input) {
            if (input.selectedWorkflow) return { intent: 'workflow', ...input.selectedWorkflow };
            const feature = input.features[0];
            if (!feature)
              return {
                intent: 'unsupported',
                explanation: 'I could not match an available feature.',
              };
            const workflow = feature.workflows[0];
            return {
              intent: workflow ? 'workflow' : 'explanation',
              featureId: feature.id,
              workflowId: workflow?.id,
            };
          },
        } satisfies NavigatorBrainProvider);
  class TestURL extends URL {
    static override createObjectURL(): string {
      return 'blob:navigator-test';
    }
    static override revokeObjectURL(): void {}
  }
  vi.stubGlobal('URL', TestURL);
  const pauseMedia = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const playback = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    queueMicrotask(() => this.dispatchEvent(new Event('ended')));
    return Promise.resolve();
  });
  await TestBed.configureTestingModule({
    imports: [AutoNavigatorComponent],
    providers: [
      provideAutoNavigator({
        applicationName: 'Maximus',
        navigatorName: 'Maximus Navigator',
        defaultMode: options.defaultMode || 'demo',
        locale: 'en-US',
        branding: { primaryColor: '#1C75BC', darkColor: '#1B4060' },
        hostBridge: bridge,
        voiceInput: options.voiceCall,
        voiceCall: options.voiceCall,
        providers: {
          brain,
          voice: { synthesize: voice },
          transcription: options.voiceCall ? { transcribe: async () => '' } : undefined,
        },
        ...options.display,
      }),
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(AutoNavigatorComponent);
  fixture.detectChanges();
  const component = fixture.componentInstance;
  const explain = (request: string, mode: NavigatorMode) => {
    component.open();
    component.prompt.set(request);
    return component.explain(mode);
  };
  const runWorkflow = (mode: NavigatorMode, featureId = 'scribe', workflowId = 'generate') => {
    const testComponent = component as unknown as {
      startWorkflow(featureId: string, workflowId: string, mode: NavigatorMode): Promise<void>;
    };
    return testComponent.startWorkflow(featureId, workflowId, mode);
  };
  return {
    fixture,
    component,
    bridge,
    playback,
    pauseMedia,
    voice,
    region,
    explain,
    runWorkflow,
    openScreen: (id: string) => (screenId = id),
    completeUserAction: () => revision++,
    revoke: () => (permitted = false),
    setKnowledge: (current: NavigatorKnowledge) => { knowledge = structuredClone(current); },
  };
}

afterEach(() => {
  document.querySelector('body > main')?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Auto Navigator public integration', () => {
  it('preloads knowledge without blocking initialization and shares the in-flight discovery with a prompt', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const mock = await setup({ loadKnowledgeGate: gate });
    const status = mock.component.knowledgePreparationStatus();
    expect(status?.state).toBe('initializing');
    await vi.waitFor(() => expect(mock.bridge.loadKnowledge).toHaveBeenCalledOnce());

    const request = mock.explain('Show me AI Scribe', 'demo');
    expect(mock.bridge.loadKnowledge).toHaveBeenCalledOnce();
    release();
    await request;

    expect(mock.bridge.loadKnowledge).toHaveBeenCalledOnce();
    expect(mock.component.knowledgePreparationStatus()).toMatchObject({ state: 'ready', prepared: 1 });
  });

  it('never executes a workflow whose indexed feature is unavailable', async () => {
    const unavailable = structuredClone(catalogue);
    unavailable.features[0].status = 'unavailable';
    const mock = await setup({ catalogue: unavailable, defaultMode: 'guide' });

    await mock.runWorkflow('guide');

    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.component.notice()).toContain('could not verify');
  });

  it('preserves approved feature and intent context across conversational turns', async () => {
    const brain = vi.fn<NavigatorBrainProvider['explain']>(async () => ({
      intent: 'explanation', featureId: 'scribe', explanation: 'Approved AI Scribe explanation.',
    }));
    const mock = await setup({ brain: { explain: brain }, defaultMode: 'guide' });

    await mock.explain('ai scrib', 'guide');
    await mock.explain('how does it work?', 'guide');

    expect(brain).toHaveBeenCalledTimes(2);
    expect(brain.mock.calls[1][0]).toMatchObject({
      previousFeatureId: 'scribe', previousIntent: 'explanation',
      promptUnderstanding: { featureId: 'scribe', intent: 'explanation', clarificationRequired: false },
    });
  });

  it('handles an ambiguous misspelling as an in-composer conversation', async () => {
    const brain = vi.fn<NavigatorBrainProvider['explain']>(async () => ({
      intent: 'clarification',
      explanation: 'Did you mean AI Scribe? Tell me whether you want an overview or a walkthrough.',
    }));
    const mock = await setup({ brain: { explain: brain }, defaultMode: 'guide' });

    await mock.explain('ai scrb', 'guide');
    mock.fixture.detectChanges();
    const root = (mock.fixture.nativeElement as HTMLElement).shadowRoot!;

    expect(mock.component.assistantReply()).toContain('Did you mean AI Scribe?');
    expect(root.querySelector('.anv-assistant-reply')?.textContent).toContain('walkthrough');
    expect(root.querySelector('.anv-notice')).toBeNull();
    expect(root.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('');
    expect(mock.bridge.execute).not.toHaveBeenCalled();
  });

  it('uses activeAs explainer without navigating or executing a workflow', async () => {
    const brain = vi.fn<NavigatorBrainProvider['explain']>(async (input) => ({
      intent: 'explanation', featureId: input.features[0]?.id, explanation: 'Approved explanation.',
    }));
    const mock = await setup({ brain: { explain: brain } });
    mock.fixture.componentRef.setInput('activeAs', 'explainer');
    mock.fixture.detectChanges();
    const started = vi.fn();
    mock.component.sessionStarted.subscribe(started);

    await mock.explain('Explain AI Scribe', 'demo');

    expect(brain).toHaveBeenCalledWith(expect.objectContaining({ mode: 'guide' }), expect.any(AbortSignal));
    expect(mock.bridge.navigate).not.toHaveBeenCalled();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(started).toHaveBeenCalledWith('explainer');
  });

  it('runs an activeAs Explainer workflow only from the trusted highlighted user control', async () => {
    const mock = await setup();
    mock.fixture.componentRef.setInput('activeAs', 'explainer');
    mock.fixture.detectChanges();
    mock.openScreen('scribe');
    let listener!: EventListener;
    let listening!: () => void;
    const ready = new Promise<void>((resolve) => (listening = resolve));
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((name, candidate, options) => {
      add(name, candidate, options);
      if (name === 'click' && typeof candidate === 'function' && typeof options === 'object' &&
          options?.signal && !('passive' in options)) {
        listener = candidate;
        listening();
      }
    });

    const running = mock.explain('How do I generate an AI Scribe sample?', 'demo');
    await ready;
    mock.fixture.detectChanges();
    const root = (mock.fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(mock.component.controlled()).toBe(false);
    expect(root.querySelector('.anv-highlight')).not.toBeNull();
    expect(root.querySelector('.anv-shield')).toBeNull();
    expect(root.querySelector('.anv-cursor')).toBeNull();
    listener({ target: mock.region.querySelector('#draft'), isTrusted: true } as unknown as Event);
    mock.completeUserAction();
    await running;

    expect(mock.bridge.navigate).not.toHaveBeenCalled();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.bridge.waitForCompletion).toHaveBeenCalledOnce();
  });

  it('shows Demo cursor ownership and Stop immediately clears pending work and overlays', async () => {
    const mock = await setup();
    mock.fixture.componentRef.setInput('activeAs', 'demo');
    mock.fixture.detectChanges();
    mock.bridge.waitForCompletion.mockImplementation(() => new Promise(() => {}));

    const running = mock.explain('Show me how to generate an AI Scribe sample', 'explainer');
    await vi.waitFor(() => expect(mock.bridge.waitForCompletion).toHaveBeenCalledOnce());
    mock.fixture.detectChanges();
    const root = (mock.fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(mock.component.controlled()).toBe(true);
    expect(root.querySelector('.anv-shield')).not.toBeNull();
    expect(root.querySelector('.anv-cursor')).not.toBeNull();

    mock.component.stop();
    await running;
    mock.fixture.detectChanges();
    expect(mock.component.session()).toBeNull();
    expect(mock.component.controlled()).toBe(false);
    expect(root.querySelector('.anv-shield')).toBeNull();
    expect(root.querySelector('.anv-cursor')).toBeNull();
    expect(root.querySelector('.anv-highlight')).toBeNull();
    expect(mock.bridge.cancel).toHaveBeenCalledOnce();
  });

  it('narrates approved Demo benefits, options, expected outcomes and final result', async () => {
    const enriched = structuredClone(catalogue);
    enriched.features[0].benefit = 'Reduces documentation effort.';
    enriched.features[0].options = ['Synthetic sample', 'Review first'];
    enriched.features[0].expectedOutcomes = ['A draft is ready for review'];
    const mock = await setup({ catalogue: enriched });
    mock.fixture.componentRef.setInput('activeAs', 'demo');
    mock.fixture.detectChanges();
    mock.openScreen('scribe');

    await mock.explain('How do I generate an AI Scribe sample?', 'explainer');

    const narration = mock.voice.mock.calls.map(([request]) => request.text).join(' ');
    expect(narration).toContain('Reduces documentation effort.');
    expect(narration).toContain('Available options: Synthetic sample, Review first.');
    expect(narration).toContain('Expected results: A draft is ready for review.');
    expect(narration).toContain('The synthetic draft is available.');
  });

  it('runs activeAs Test autonomously only in the authorized synthetic environment', async () => {
    const synthetic = structuredClone(catalogue);
    synthetic.automaticTest = true;
    const mock = await setup({ catalogue: synthetic, display: { automatedTesting: {
      sandboxOrigin: document.location.origin, isAuthorized: () => true,
      isSyntheticAccount: () => true, maxLevel: 2,
    }, environment: { current: () => ({ id: 'component-test', kind: 'test', origin: document.location.origin }),
      isAuthorized: () => true } } });
    mock.fixture.componentRef.setInput('activeAs', 'test');
    mock.fixture.detectChanges();
    mock.openScreen('scribe');
    const reports = vi.fn();
    const qaReports = vi.fn();
    mock.component.testReportChanged.subscribe(reports);
    mock.component.qaReportChanged.subscribe(qaReports);

    await mock.explain('Test AI Scribe', 'demo');

    expect(mock.bridge.execute).toHaveBeenCalledWith(expect.objectContaining({
      executionMode: 'test', syntheticTest: true,
    }), expect.any(AbortSignal));
    expect(reports).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'PASS',
      summary: expect.objectContaining({ PASS: 1, FAIL: 0 }) }));
    expect(qaReports).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'PASS',
      totalTestCases: 1, coverage: expect.objectContaining({ percentage: 100 }) }));
    mock.fixture.detectChanges();
    const labels = [...(mock.fixture.nativeElement as HTMLElement).shadowRoot!.querySelectorAll('button')]
      .map((button) => button.textContent?.trim());
    expect(labels).toEqual(expect.arrayContaining(['Copy Full Report', 'Copy Failed Cases',
      'Copy Test Summary', 'View Detailed Results', 'Continue with Demo', 'Continue with Explainer',
      'Rerun Failed Tests', 'Rerun Complete Workflow']));
    const continuationModes: NavigatorMode[] = [];
    mock.component.sessionStarted.subscribe((mode) => continuationModes.push(mode));
    (mock.component as unknown as { continueTestAs(mode: 'demo' | 'explainer'): void })
      .continueTestAs('explainer');
    await vi.waitFor(() => expect(continuationModes).toContain('explainer'));
    expect(mock.bridge.loadKnowledge).toHaveBeenCalled();
    expect(mock.bridge.execute).toHaveBeenCalledOnce();
    mock.component.stop();
  });

  it('reports Test as BLOCKED without host synthetic-test authorization', async () => {
    const mock = await setup({ display: { automatedTesting: {
      sandboxOrigin: document.location.origin, isAuthorized: () => true,
      isSyntheticAccount: () => true, maxLevel: 2,
    }, environment: { current: () => ({ id: 'component-test', kind: 'test', origin: document.location.origin }),
      isAuthorized: () => true } } });
    mock.fixture.componentRef.setInput('activeAs', 'test');
    mock.fixture.detectChanges();
    mock.openScreen('scribe');
    const reports = vi.fn();
    mock.component.testReportChanged.subscribe(reports);

    await mock.explain('Test AI Scribe', 'demo');

    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(reports).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'BLOCKED' }));
  });

  it('mounts the library EHR selector with literal true and false attributes', () => {
    TestBed.configureTestingModule({ imports: [LibraryEhrMount] });
    const fixture = TestBed.createComponent(LibraryEhrMount);
    fixture.detectChanges();
    const navigator = fixture.debugElement.query(By.directive(EhrNavigatorComponent))
      .componentInstance as EhrNavigatorComponent;
    expect(navigator.speedEnabled()).toBe(false);
    expect(navigator.stopEnabled()).toBe(true);
    expect(navigator.pauseEnabled()).toBe(false);
    expect(navigator.recordingEnabled()).toBe(false);
    expect(navigator.voiceCallEnabled()).toBe(true);
    expect(navigator.transcriptEnabled()).toBe(false);
    expect(navigator.deviceSelectionInput()).toBe(false);
  });

  it('prepares, reuses, updates and removes host workflow knowledge without changing the library', async () => {
    let changed: (() => void) | undefined;
    const journal = new Map<string, unknown>();
    let revision = 'fixture:app1:navigator1:manual1:access1';
    const onStatus = vi.fn();
    const ask = vi.fn<NavigatorBrainProvider['explain']>().mockResolvedValue({
      intent: 'unsupported', explanation: 'No verified feature matches.',
    });
    const host = await setup({
      brain: { explain: ask },
      onKnowledgeChanged: (refresh) => { changed = refresh; return () => { changed = undefined; }; },
      display: { preparation: {
        revision: () => revision, onStatus,
        store: {
          read: async (key) => journal.get(key),
          write: async (key, entries) => { journal.set(key, entries); },
        },
      } },
    });
    const coverage = vi.fn();
    host.component.coverageChanged.subscribe(coverage);
    host.openScreen('scribe');
    await vi.waitFor(() => expect(onStatus.mock.lastCall?.[0]).toMatchObject({ state: 'ready', prepared: 1 }));
    await host.explain('Show me AI Scribe', 'demo');
    expect(ask).not.toHaveBeenCalled();
    expect(coverage).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'verified', verifiedStepIds: ['generate-sample'], remainingStepIds: [],
    }));
    changed!();
    await vi.waitFor(() => expect(onStatus.mock.lastCall?.[0]).toMatchObject({ cacheHits: 1, prepared: 1 }));
    const updated = structuredClone(catalogue);
    updated.features = [{ ...updated.features[0], name: 'Training Notes' }];
    host.setKnowledge(updated);
    revision = 'fixture:app2:navigator1:manual1:access1';
    changed!();
    await vi.waitFor(() => expect(onStatus.mock.lastCall?.[0]).toMatchObject({ cacheHits: 0, prepared: 1, state: 'ready' }));
    await host.explain('Show me Training Notes', 'demo');
    expect(ask).not.toHaveBeenCalled();
    revision = 'fixture:app3:navigator1:manual1:access1';
    host.setKnowledge({ ...updated, modules: [], features: [], controls: [] });
    changed!();
    await vi.waitFor(() => expect(onStatus.mock.lastCall?.[0]).toMatchObject({ state: 'limited', prepared: 0 }));
    await host.explain('Show me Training Notes', 'demo');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(host.bridge.execute).toHaveBeenCalledTimes(2);
  });

  it('runs every prepared demo in a requested module and reports a documented feature without a plan', async () => {
    const source = structuredClone(catalogue);
    source.features = [
      source.features[0],
      { ...source.features[0], id: 'review', name: 'Draft Review' },
      { id: 'history', name: 'History', description: 'View the history of synthetic drafts.' },
    ];
    source.modules = [{ ...source.modules[0], featureIds: ['scribe', 'review', 'history'] }];
    const onStatus = vi.fn();
    const ask = vi.fn<NavigatorBrainProvider['explain']>();
    const host = await setup({ catalogue: source, brain: { explain: ask },
      display: { preparation: { revision: () => 'module-fixture', onStatus } } });
    const coverage = vi.fn();
    host.component.coverageChanged.subscribe(coverage);
    host.openScreen('scribe');
    await vi.waitFor(() => expect(onStatus.mock.lastCall?.[0]).toMatchObject({ state: 'partially-ready', prepared: 2 }));
    await host.explain('Show me all Documentation features', 'demo');
    expect(ask).not.toHaveBeenCalled();
    expect(coverage.mock.calls.flatMap(([value]) => value.status === 'verified' ? [value.featureId] : []))
      .toEqual(['scribe', 'review']);
    expect(host.component.voiceNotice()).toContain('No verified demo is available for History');
  });

  it('completes an approved demo with manual knowledge enabled and no manual decision', async () => {
    const source = structuredClone(catalogue);
    source.features = [{ ...source.features[0], presentation: { demoWorkflowId: 'generate' } }];
    const { component, explain, fixture, openScreen, bridge } = await setup({
      catalogue: { ...source, manualKnowledge: true },
      display: { presentation: { demoOnExplain: true } },
    });
    const coverage = vi.fn();
    component.coverageChanged.subscribe(coverage);
    openScreen('home');
    await explain('Show me AI Scribe end to end', 'guide');
    expect(bridge.navigate).toHaveBeenCalledWith('scribe', expect.anything());
    expect(bridge.execute).toHaveBeenCalledTimes(1);
    expect(coverage).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'verified', verifiedStepIds: ['generate-sample'], remainingStepIds: [],
    }));
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(root.querySelector('section[aria-label="Screen guide setup"]')).toBeNull();
  });

  it('does not present an instruction-only answer in live navigation mode', async () => {
    const feature = { id: 'reports', name: 'Reports', description: 'Review the available reports.' };
    const { component, explain, bridge, voice } = await setup({
      catalogue: { ...catalogue, features: [feature], modules: [] },
      display: { liveNavigationOnly: true },
      brain: { explain: async () => ({ intent: 'explanation', featureId: feature.id,
        explanation: 'You should click this menu and enter a report.' }) },
    });
    await explain('Reports', 'guide');
    expect(component.notice()).toContain('No verified live demo');
    expect(component.narration()).not.toContain('click this menu');
    expect(bridge.execute).not.toHaveBeenCalled();
    expect(voice).not.toHaveBeenCalled();
  });

  it('navigates to an exact named tab even when the prompt asks where it is', async () => {
    let workspace: HTMLElement | null = null;
    const feature = { id: 'reports', name: 'Reports', description: 'Review the available reports.' };
    const { explain, region } = await setup({
      catalogue: { ...catalogue, features: [feature], modules: [] },
      display: { manualNavigationRoot: () => workspace, navigateNamedTabs: true },
      brain: { explain: async () => ({ intent: 'explanation', featureId: feature.id }) },
    });
    workspace = region;
    region.innerHTML = `<div role="tablist">
      <button type="button" role="tab" aria-selected="false" aria-controls="reports-panel">Reports</button>
    </div><section id="reports-panel" role="tabpanel" hidden>Report options</section>`;
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    const tab = region.querySelector('button')!;
    tab.addEventListener('click', () => {
      tab.setAttribute('aria-selected', 'true');
      region.querySelector<HTMLElement>('#reports-panel')!.hidden = false;
    });
    await explain('Reports kahan hai?', 'guide');
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(region.querySelector<HTMLElement>('#reports-panel')!.hidden).toBe(false);
  });

  it('turns a manual-grounded Show me request into a verified inner demo', async () => {
    let workspace: HTMLElement | null = null;
    const manual = { id: 'manual', name: 'User Manual', description: 'Host product guidance.' };
    const { explain, fixture, region, voice } = await setup({
      catalogue: { ...catalogue, features: [manual], modules: [], manualKnowledge: true },
      manualNavigation: {
        describeManualNavigationControl: (element) => element.id === 'vitals-navigation'
          ? { id: 'vitals-navigation', label: 'Vitals' } : null,
        executeManualNavigation: (id) => workspace?.querySelector<HTMLElement>('#' + id)?.click(),
      },
      display: {
        manualNavigationRoot: () => workspace, screenGuideRoot: () => workspace,
        presentation: { demoOnExplain: true },
      },
      brain: { explain: async () => ({
        intent: 'recommendation', featureId: manual.id, explanation: 'Vitals shows visit measurements.',
        manualGrounded: true, manualSources: ['Encounter Modules - Examination'],
        manualPath: ['Encounters', 'Open the encounter', 'Vitals'],
      }) },
    });
    region.innerHTML = `
      <div data-auto-navigator-view-scope>
        <button id="vitals-navigation" type="button" data-auto-navigator-view aria-controls="manual-vitals" aria-current="false">Vitals</button>
        <section id="manual-vitals"></section>
      </div>
    `;
    workspace = region;
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
    const inner = region.querySelector('button')!;
    inner.addEventListener('click', () => inner.setAttribute('aria-current', 'true'));
    await explain('Vitals', 'guide');
    fixture.detectChanges();
    expect(inner.getAttribute('aria-current')).toBe('true');
    expect(voice.mock.calls.map(([input]) => input.text)).toEqual([
      'Next, go to Vitals.', 'Vitals shows visit measurements.',
    ]);
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(root.querySelector('.anv-feedback')?.textContent).toContain('Encounter Modules - Examination');
  });

  it('uses a GPT-resolved manual location when the typed feature name is misspelled', async () => {
    let workspace: HTMLElement | null = null;
    const manual = { id: 'manual', name: 'User Manual', description: 'Host product guidance.' };
    const { explain, region } = await setup({
      catalogue: { ...catalogue, features: [manual], modules: [], manualKnowledge: true },
      display: { manualNavigationRoot: () => workspace, navigateNamedTabs: true },
      brain: { explain: async () => ({
        intent: 'location', featureId: manual.id, manualGrounded: true,
        manualPath: ['AI Scribe'], explanation: 'AI Scribe is in the clinical tools area.',
      }) },
    });
    workspace = region;
    region.innerHTML = `<div role="tablist">
      <button type="button" role="tab" aria-selected="false" aria-controls="scribe-panel">AI Scribe</button>
    </div><section id="scribe-panel" role="tabpanel" hidden>AI Scribe</section>`;
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    const tab = region.querySelector('button')!;
    tab.addEventListener('click', () => {
      tab.setAttribute('aria-selected', 'true');
      region.querySelector<HTMLElement>('#scribe-panel')!.hidden = false;
    });
    await explain('where is ai scrib', 'guide');
    expect(tab.getAttribute('aria-selected')).toBe('true');
  });

  it.each([
    [404, 'Navigator service is not connected to this app URL'],
    [200, 'Navigator service is not connected to this app URL'],
    [401, 'Sign in again on this app URL'],
    [403, 'Your current session does not have access to Navigator'],
  ])('explains a Navigator knowledge response (%i) without starting a walkthrough', async (status, message) => {
    const brain = vi.fn<NavigatorBrainProvider['explain']>();
    const mock = await setup({ brain: { explain: brain } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', {
      status, headers: { 'Content-Type': 'text/html' },
    })));
    const bridge = createNavigatorProjectBridge({ isAuthenticated: () => true });
    mock.bridge.loadKnowledge.mockImplementation(bridge.loadKnowledge);

    await mock.explain('add patien', 'guide');

    expect(mock.component.notice()).toContain(message);
    expect(brain).not.toHaveBeenCalled();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
  });
  it('offers a read-only guide for an unknown feature after the user opens its screen', async () => {
    let activeRoot: HTMLElement | null = null;
    const brain = { explain: vi.fn<NavigatorBrainProvider['explain']>().mockResolvedValue({
      intent: 'unsupported', explanation: 'I could not find that feature.',
    }) };
    const { fixture, explain, region, bridge, voice } = await setup({
      brain, display: { screenGuideRoot: () => activeRoot },
    });
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    await explain('Where is the internal queue?', 'guide');
    fixture.detectChanges();
    const ready = root.querySelector<HTMLButtonElement>('.anv-actions button')!;
    expect(root.querySelector('dialog')).not.toBeNull();
    expect(root.querySelector('.anv-assistant-reply')?.textContent).toContain(
      'I could not find that feature.',
    );
    expect(ready.textContent).toContain('Guide me on this screen');
    region.innerHTML = `
      <section id="queue">
        <button type="button" role="tab">Synthetic private record title</button>
        <input type="search" value="private search value">
        <button type="submit">Delete</button>
        <table><tbody><tr><td><button type="button">Search</button></td></tr></tbody></table>
      </section>`;
    activeRoot = region.querySelector('#queue');
    const click = vi.fn();
    activeRoot!.addEventListener('click', click);
    ready.click();
    fixture.detectChanges();
    const start = root.querySelector<HTMLButtonElement>(
      'section[aria-label="Screen guide setup"] button',
    )!;
    expect(start.textContent).toContain('Continue');
    start.click();
    fixture.detectChanges();
    expect(root.querySelector('.anv-highlight')).not.toBeNull();
    expect(root.querySelector('.anv-caption')?.textContent).toContain('switches to another view');
    const next = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.anv-toolbar button'))
      .find((button) => button.textContent?.trim() === 'Next')!;
    next().click();
    fixture.detectChanges();
    expect(root.querySelector('.anv-caption')?.textContent).toContain('search within this view');
    expect(root.textContent).not.toContain('private search value');
    expect(root.textContent).not.toContain('Synthetic private record title');
    next().click();
    fixture.detectChanges();
    expect(root.querySelector('.anv-feedback')?.textContent).toContain('end of the controls');
    expect(click).not.toHaveBeenCalled();
    expect(brain.explain).toHaveBeenCalledOnce();
    expect(bridge.execute).not.toHaveBeenCalled();
    expect(bridge.cancel).not.toHaveBeenCalled();
    expect(voice).toHaveBeenCalledTimes(1);
  });

  it('prepares host knowledge but stays inactive without a brain provider', async () => {
    const { bridge, component, explain, runWorkflow } = await setup({ brain: false });
    const started = vi.fn();
    component.sessionStarted.subscribe(started);
    await explain('Add Lead', 'demo');
    await runWorkflow('demo');
    expect(component.notice()).toContain('Navigator intelligence is not configured');
    expect(component.canExplain()).toBe(false);
    await vi.waitFor(() => expect(bridge.loadKnowledge).toHaveBeenCalledOnce());
    expect(bridge.navigate).not.toHaveBeenCalled();
    expect(bridge.execute).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
  });

  it('blocks a selected workflow when OpenAI rejects the key', async () => {
    const brain = vi
      .fn<NavigatorBrainProvider['explain']>()
      .mockRejectedValue({ code: 'NAVIGATOR_OPENAI_KEY_INVALID' });
    const { bridge, component, runWorkflow, voice } = await setup({ brain: { explain: brain } });
    await runWorkflow('demo');
    expect(component.notice()).toContain('host AI provider rejected its backend credential');
    expect(bridge.navigate).not.toHaveBeenCalled();
    expect(bridge.execute).not.toHaveBeenCalled();
    expect(voice).not.toHaveBeenCalled();
  });

  it.each([
    ['NAVIGATOR_BUDGET_EXCEEDED', 'reached its AI usage budget'],
    ['NAVIGATOR_RATE_LIMIT', 'too many requests'],
    ['NAVIGATOR_PROVIDER_TIMEOUT', 'took too long to respond'],
    ['NAVIGATOR_PROVIDER_NETWORK', 'could not be reached'],
    ['NAVIGATOR_PROVIDER_INTERRUPTED', 'interrupted before it completed'],
  ])('stops safely and reports provider failure %s', async (code, message) => {
    const brain = vi.fn<NavigatorBrainProvider['explain']>().mockRejectedValue({ code });
    const { bridge, component, explain, voice } = await setup({ brain: { explain: brain } });
    await explain('Where is AI Scribe?', 'guide');
    expect(component.notice()).toContain(message);
    expect(component.session()).toBeNull();
    expect(bridge.navigate).not.toHaveBeenCalled();
    expect(bridge.execute).not.toHaveBeenCalled();
    expect(voice).not.toHaveBeenCalled();
  });

  it('opens the request dialog and resets the launcher on Escape', async () => {
    const { fixture } = await setup();
    const host = fixture.nativeElement as HTMLElement;
    const root = host.shadowRoot!;
    const launcher = root.querySelector<HTMLButtonElement>('.anv-launcher')!;
    launcher.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('dialog.anv-request')?.hasAttribute('open')).toBe(true);
    });
    expect(host.querySelector('.anv-launcher')).toBeNull();
    const classNames = Array.from(root.querySelectorAll('[class]')).flatMap((element) =>
      Array.from(element.classList),
    );
    expect(classNames.every((name) => name.startsWith('anv-'))).toBe(true);
    expect(launcher.getAttribute('aria-expanded')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(root.querySelector('dialog.anv-request')).toBeNull();
    expect(launcher.getAttribute('aria-expanded')).toBe('false');
  });

  it('removes the launcher and closes an open request when the dialog input is disabled', async () => {
    const { component, fixture } = await setup();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    component.open();
    fixture.detectChanges();
    expect(root.querySelector('dialog.anv-request')).not.toBeNull();
    fixture.componentRef.setInput('dialog', false);
    fixture.detectChanges();
    expect(root.querySelector('.anv-launcher')).toBeNull();
    expect(root.querySelector('dialog.anv-request')).toBeNull();
    component.open();
    expect(component.modal()).toBe(false);
    fixture.componentRef.setInput('dialog', true);
    fixture.detectChanges();
    expect(root.querySelector('.anv-launcher')).not.toBeNull();
  });

  it('keeps text explanations while the voice input disables speech and voice call controls', async () => {
    const { component, fixture, voice, explain } = await setup({
      voiceCall: true,
      brain: { explain: async () => ({ intent: 'explanation', featureId: 'scribe', explanation: 'Sample draft.' }) },
    });
    fixture.componentRef.setInput('voice', false);
    component.open();
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(root.querySelector('.anv-mic-icon')).toBeNull();
    expect(root.querySelector('.anv-request .anv-call-button')).toBeNull();
    await explain('Explain AI Scribe', 'guide');
    expect(voice).not.toHaveBeenCalled();
    expect(component.narration()).toContain('Sample draft.');
  });

  it('shows dictation and voice call next to the question and controls each independently', async () => {
    const { component, fixture } = await setup({ voiceCall: true });
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    component.open();
    fixture.detectChanges();
    const composer = root.querySelector('.anv-composer')!;
    const microphone = () => composer.querySelector('button[aria-label="Microphone"]');
    const call = () => composer.querySelector('button[aria-label="Start voice call"]');
    expect(microphone()).not.toBeNull();
    expect(call()).not.toBeNull();

    fixture.componentRef.setInput('transcript', false);
    fixture.detectChanges();
    expect(microphone()).toBeNull();
    expect(call()).not.toBeNull();

    fixture.componentRef.setInput('transcript', true);
    fixture.componentRef.setInput('microphone', false);
    fixture.detectChanges();
    expect(microphone()).toBeNull();
    expect(call()).not.toBeNull();

    fixture.componentRef.setInput('microphone', true);
    fixture.componentRef.setInput('voiceCall', false);
    fixture.detectChanges();
    expect(microphone()).not.toBeNull();
    expect(call()).toBeNull();
  });

  it('updates the microphone picker in an open dialog as the host toggles device selection', async () => {
    const { component, fixture } = await setup({ voiceCall: true, display: { deviceSelection: true } });
    const enumerateDevices = vi.fn(async () => [
      { kind: 'audioinput', deviceId: 'usb', label: 'USB microphone' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });
    component.open();
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    const picker = () => root.querySelector<HTMLSelectElement>('.anv-input-device select');
    expect(picker()?.value).toBe('');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(picker()?.options[1]?.text).toBe('USB microphone');
    });
    fixture.componentRef.setInput('deviceSelection', false);
    fixture.detectChanges();
    expect(picker()).toBeNull();
    fixture.componentRef.setInput('deviceSelection', true);
    fixture.detectChanges();
    expect(picker()).not.toBeNull();
    expect(enumerateDevices).toHaveBeenCalledTimes(2);
  });

  it('removes the Record screen control when the recording input is turned off', async () => {
    const { component, fixture } = await setup();
    vi.stubGlobal('navigator', { mediaDevices: {
      getDisplayMedia: vi.fn(),
      setCaptureHandleConfig: vi.fn(),
    } });
    vi.stubGlobal('MediaRecorder', class {});
    vi.stubGlobal('crypto', { randomUUID: () => 'test' });
    component.session.set({ id: 'test', mode: 'demo', controller: new AbortController() });
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(root.querySelector('button[aria-label="Record screen"]')).not.toBeNull();
    fixture.componentRef.setInput('recording', false);
    fixture.detectChanges();
    expect(root.querySelector('button[aria-label="Record screen"]')).toBeNull();
    expect(root.querySelector('button[aria-label="Stop"]')).not.toBeNull();
  });

  it('lets the host hide speed, Pause, workflow Stop, and the screen guide individually', async () => {
    const { component, fixture } = await setup({ display: { screenGuideRoot: () => null } });
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    component.open();
    fixture.detectChanges();
    const guide = () => Array.from(root.querySelectorAll('dialog button'))
      .find((button) => button.textContent?.trim() === 'Guide me on this screen');
    expect(guide()).toBeTruthy();
    fixture.componentRef.setInput('screenGuide', false);
    fixture.detectChanges();
    expect(guide()).toBeUndefined();

    component.close();
    component.session.set({ id: 'test', mode: 'demo', controller: new AbortController() });
    fixture.detectChanges();
    expect(root.querySelector('button[aria-label="Pause"]')).not.toBeNull();
    expect(root.querySelector('button[aria-label="Stop"]')).not.toBeNull();
    expect(root.querySelector('select[aria-label="Narration speed"]')).not.toBeNull();
    fixture.componentRef.setInput('speed', false);
    fixture.componentRef.setInput('pause', false);
    fixture.componentRef.setInput('stop', false);
    fixture.detectChanges();
    expect(root.querySelector('button[aria-label="Pause"]')).toBeNull();
    expect(root.querySelector('button[aria-label="Stop"]')).toBeNull();
    expect(root.querySelector('select[aria-label="Narration speed"]')).toBeNull();
    expect(component.session()).not.toBeNull();
  });

  it('uses host form labels and excludes disabled features from typed requests', async () => {
    const { bridge, component, fixture } = await setup({
      display: {
        navigatorName: 'Host Navigator',
        launcherLabel: 'Open help',
        submitLabel: 'Get help',
        textareaLabel: 'Your question',
        features: { scribe: false },
      },
    });
    component.open();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('.anv-request-screen strong')?.textContent).toBe('Home');
    });
    const launcher = root.querySelector('.anv-launcher');
    expect(launcher?.getAttribute('aria-label')).toBe('Open help');
    expect(launcher?.textContent?.trim()).toBe('');
    expect(launcher?.querySelector('.anv-badge svg')).toBeTruthy();
    expect(root.querySelector('.anv-request h2')?.textContent).toBe('Host Navigator');
    expect(root.querySelector('label[for="anv-request"]')?.textContent?.trim()).toBe(
      'Your question',
    );
    expect(root.querySelector('.anv-request button[type="submit"]')?.textContent?.trim()).toBe(
      'Get help',
    );
    expect(root.querySelector('.anv-feature-details')).toBeNull();

    component.prompt.set('Generate clinical notes');
    await component.explain('demo');
    expect(component.assistantReply()).toContain('could not match');
    expect(bridge.execute).not.toHaveBeenCalled();
  });

  for (const entry of ['request', 'catalogue'] as const) {
    it(`completes Add Lead through the ${entry} after a confirmed save`, async () => {
      const leadCatalogue: NavigatorKnowledge = {
        ...catalogue,
        features: [
          {
            id: 'leads',
            name: 'Leads',
            description: 'Manage sales leads.',
            workflows: [
              {
                id: 'add-lead',
                name: 'Add a lead',
                description: 'Save a lead using the host form.',
                expectedResult: 'The lead is saved.',
                steps: [
                  {
                    id: 'open',
                    screenId: 'scribe',
                    controlId: 'scribe-title',
                    instruction: 'Open the lead form.',
                    completionSignal: 'lead-form-open',
                    risk: 'read',
                    allowDemo: true,
                  },
                  {
                    id: 'save',
                    screenId: 'scribe',
                    controlId: 'draft',
                    instruction: 'Save the lead.',
                    completionSignal: 'lead-created',
                    risk: 'save',
                    allowDemo: true,
                    confirmation: 'Save this lead?',
                  },
                ],
              },
            ],
          },
        ],
      };
      const { fixture, component, bridge, explain, runWorkflow } = await setup({
        catalogue: leadCatalogue,
        defaultMode: 'demo',
      });
      if (entry === 'request') {
        await explain('How do I add lead?', 'demo');
        expect(component.narration()).toContain('2. Save the lead.');
        expect(bridge.execute).not.toHaveBeenCalled();
        await explain('Add Lead', 'demo');
        expect(bridge.navigate).not.toHaveBeenCalled();
        expect(bridge.execute).not.toHaveBeenCalled();
        void runWorkflow('demo', 'leads', 'add-lead');
      } else {
        component.open();
        const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(root.querySelector('button[aria-label="Add Leads to question"]')).not.toBeNull();
        });
        root.querySelector<HTMLButtonElement>('button[aria-label="Add Leads to question"]')!.click();
        fixture.detectChanges();
        expect(root.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(
          'Show me how to use Leads',
        );
        void runWorkflow('demo', 'leads', 'add-lead');
      }
      await vi.waitFor(() => expect(component.confirmation()).toBe('Save this lead?'));
      fixture.detectChanges();
      const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
      expect(root.querySelector('.anv-step-copy > span')?.textContent?.trim()).toBe(component.narration());
      expect(root.querySelector('.anv-step-number')?.textContent?.trim()).toBe('2');
      expect(root.querySelector('.anv-caption p')?.textContent?.trim()).toBe(component.narration());
      expect(bridge.execute).toHaveBeenCalledTimes(1);
      expect(bridge.execute).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ stepId: 'open' }),
        expect.any(AbortSignal),
      );
      component.confirm(true);
      await vi.waitFor(() => expect(component.feedback()).toBe(true));
      expect(bridge.execute).toHaveBeenLastCalledWith(
        expect.objectContaining({ stepId: 'save', confirmed: true, previousRevision: 1 }),
        expect.any(AbortSignal),
      );
      expect(component.narration()).toBe('The lead is saved.');
      component.replay();
      expect(component.session()).toBeNull();
      expect(bridge.execute).toHaveBeenCalledTimes(2);
    });
  }

  it('renders one Explain action and host branding before a session', async () => {
    const { fixture, component } = await setup();
    component.open();
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(root.querySelector('h2')?.textContent).toBe('Maximus Navigator');
    expect(root.querySelector('textarea')?.placeholder).toBe(
      'What would you like to do in Maximus?',
    );
    expect(root.querySelectorAll('form button[type=submit]')).toHaveLength(1);
    expect(root.querySelector('.anv-toolbar')).toBeNull();
    const host = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.anv-navigator')).toBeNull();
    expect(host.style.getPropertyValue('--anv-brand-primary')).toBe('#1C75BC');
    expect(host.lang).toBe('en-US');
  });

  it('sends a prompt with Enter and preserves multiline input and IME composition', async () => {
    const { fixture, component } = await setup();
    const explain = vi.spyOn(component, 'explain').mockResolvedValue(undefined);
    component.open();
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    const input = root.querySelector('textarea')!;
    const pressEnter = (options: KeyboardEventInit = {}) =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...options }));

    expect(pressEnter()).toBe(false);
    expect(explain).not.toHaveBeenCalled();
    input.value = 'Show me Scheduler';
    input.dispatchEvent(new Event('input'));
    expect(pressEnter({ shiftKey: true })).toBe(true);
    expect(pressEnter({ isComposing: true })).toBe(true);
    expect(pressEnter({ repeat: true })).toBe(false);
    expect(explain).not.toHaveBeenCalled();

    expect(pressEnter()).toBe(false);
    expect(explain).toHaveBeenCalledOnce();
    expect(pressEnter({ ctrlKey: true })).toBe(false);
    expect(pressEnter({ metaKey: true })).toBe(false);
    expect(explain).toHaveBeenCalledTimes(3);
  });

  it('puts dictation in the input for review without submitting a request', async () => {
    const explain = vi.fn<NavigatorBrainProvider['explain']>();
    const listen = vi.spyOn(NavigatorMicrophone.prototype, 'toggle').mockResolvedValue('Show me Scheduler');
    const { fixture, component } = await setup({ voiceCall: true, brain: { explain } });
    component.open();
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    root.querySelector<HTMLButtonElement>('button[aria-label="Microphone"]')!.click();
    await vi.waitFor(() => expect(component.prompt()).toBe('Show me Scheduler'));
    fixture.detectChanges();
    expect(root.querySelector('textarea')?.value).toBe('Show me Scheduler');
    expect(listen).toHaveBeenCalledOnce();
    expect(explain).not.toHaveBeenCalled();
  });

  it('stays in the call through quiet and unclear turns, then narrates a supported question', async () => {
    const close = vi.fn(async () => {});
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = close;
    });
    const listen = vi.spyOn(NavigatorMicrophone.prototype, 'toggle');
    let finishListening!: () => void;
    let clarifyListening!: (transcript: string) => void;
    listen.mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'NAVIGATOR_UNMATCHED_TRANSCRIPT' })
      .mockImplementationOnce(() => new Promise((resolve) => { clarifyListening = resolve; }))
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockImplementationOnce(
        () => new Promise((resolve) => { finishListening = () => resolve(undefined); }),
      );
    const explain = vi.fn<NavigatorBrainProvider['explain']>()
      .mockResolvedValueOnce({ intent: 'explanation', featureId: 'scribe', explanation: 'Here is AI Scribe.' });
    const { fixture, component, voice, bridge } = await setup({ voiceCall: true, brain: { explain } });
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    try {
      component.open();
      fixture.detectChanges();
      root.querySelector<HTMLButtonElement>('.anv-request .anv-call-button')!.click();
      await vi.waitFor(() => expect(listen).toHaveBeenCalledTimes(3));
      fixture.detectChanges();
      expect(root.querySelector('.anv-call-status')?.textContent).toContain('Say the name of an available feature');
      clarifyListening('Explain AI Scribe');
      await vi.waitFor(() => expect(listen).toHaveBeenCalledTimes(5));
      expect(listen.mock.calls[3][2]).toEqual(expect.any(Function));
      expect(voice).toHaveBeenCalled();
      expect(bridge.execute).not.toHaveBeenCalled();
      fixture.detectChanges();
      expect(root.querySelector('.anv-call-toolbar [aria-label="Move controls"]')).not.toBeNull();
      root.querySelector<HTMLButtonElement>('.anv-call-toolbar .anv-call-button')!.click();
      expect(close).toHaveBeenCalledOnce();
      finishListening();
    } finally {
      listen.mockRestore();
    }
  });

  it('answers a spoken follow-up before resuming the same demo action', async () => {
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
    });
    const listen = vi.spyOn(NavigatorMicrophone.prototype, 'toggle')
      .mockResolvedValueOnce('Demo AI Scribe')
      .mockImplementationOnce(async (_provider, _audio, onSpeech) => {
        onSpeech?.();
        return 'What happens to the draft?';
      })
      .mockImplementation(() => new Promise(() => {}));
    const knowledge = structuredClone(catalogue);
    knowledge.features[0].presentation = { demoWorkflowId: 'generate' };
    const brain = { explain: vi.fn<NavigatorBrainProvider['explain']>(async ({ request }) => ({
      intent: 'explanation', featureId: 'scribe',
      explanation: request.includes('draft?') ? 'You can review the draft.' : 'You can generate a sample.',
    })) };
    const { fixture, component, bridge, voice } = await setup({ voiceCall: true, catalogue: knowledge, brain,
      display: { presentation: { demoOnExplain: true } },
    });
    try {
      component.open();
      fixture.detectChanges();
      const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
      root.querySelector<HTMLButtonElement>('[aria-label="Start voice call"]')!.click();
      await vi.waitFor(() => expect(bridge.execute).toHaveBeenCalledOnce());
      const reply = voice.mock.calls.findIndex(([speech]) => speech.text === 'You can review the draft.');
      expect(reply).toBeGreaterThanOrEqual(0);
      expect(voice.mock.invocationCallOrder[reply]).toBeLessThan(bridge.execute.mock.invocationCallOrder[0]);
      expect(brain.explain).toHaveBeenCalledOnce();
      expect(brain.explain.mock.calls[0][0].request).toContain('draft?');
    } finally {
      component.close();
      listen.mockRestore();
    }
  });

  it('narrates the intro, explanation, approved read-only demo, and closing in order', async () => {
    const knowledge = structuredClone(catalogue);
    knowledge.features[0].presentation = {
      intro: 'Welcome to {applicationName}. Here is {featureName}.',
      outro: '{featureName} gives you a draft to review in {applicationName}.',
      demoWorkflowId: 'generate',
    };
    const brain = {
      explain: vi.fn<NavigatorBrainProvider['explain']>(async () => ({
        intent: 'explanation',
        featureId: 'scribe',
        explanation: 'AI Scribe prepares a synthetic draft for review.',
      })),
    };
    const { bridge, component, explain, voice, fixture, playback } = await setup({
      catalogue: knowledge,
      defaultMode: 'guide',
      display: { presentation: { demoOnExplain: true } },
      brain,
    });
    playback.mockImplementation(function (this: HTMLMediaElement) {
      setTimeout(() => this.dispatchEvent(new Event('ended')), 0);
      return Promise.resolve();
    });
    component.open();
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(root.querySelector('.anv-explain')?.textContent).toContain('Explain & demo');
    await explain('How does AI Scribe work?', 'guide');

    expect(brain.explain.mock.calls[0][0].selectedWorkflow).toBeUndefined();
    expect(bridge.execute).toHaveBeenCalledTimes(1);
    expect(voice.mock.calls.map(([request]) => request.text)).toEqual([
      'Welcome to Maximus. Here is AI Scribe.\n\nAI Scribe prepares a synthetic draft for review.',
      'Generate the synthetic note.',
      'The synthetic draft is available.',
      'AI Scribe gives you a draft to review in Maximus.',
    ]);
    expect(voice.mock.invocationCallOrder[0]).toBeLessThan(bridge.execute.mock.invocationCallOrder[0]);
    expect(voice.mock.invocationCallOrder[2]).toBeLessThan(bridge.execute.mock.invocationCallOrder[0]);
    expect(voice.mock.invocationCallOrder[3]).toBeGreaterThan(
      bridge.waitForCompletion.mock.invocationCallOrder[0],
    );
    fixture.detectChanges();
    expect(root.querySelector('.anv-feedback')?.textContent).toContain(
      'AI Scribe prepares a synthetic draft for review.',
    );
  });

  it('explains a feature without executing a configured demo that would save data', async () => {
    const knowledge = structuredClone(catalogue);
    knowledge.features[0].presentation = { demoWorkflowId: 'generate' };
    const { bridge, explain, voice, component } = await setup({
      catalogue: knowledge,
      display: { presentation: { demoOnExplain: true } },
      sensitive: true,
    });

    await explain('How does AI Scribe work?', 'demo');

    expect(bridge.navigate).not.toHaveBeenCalled();
    expect(bridge.execute).not.toHaveBeenCalled();
    expect(voice).toHaveBeenCalledTimes(2);
    expect(component.feedback()).toBe(true);
  });

  it('explains an accessible module beyond the first 60 entries without selecting or opening it', async () => {
    const modules = [
      ...Array.from({ length: 62 }, (_, index) => ({
        id: `training-${index}`,
        name: `Training module ${index}`,
      })),
      {
        id: 'scheduler',
        name: 'Scheduler',
        description: 'Scheduler manages appointments.',
        keywords: ['booking'],
      },
      { id: 'restricted', name: 'Booking Admin', permission: 'booking:admin' },
    ];
    const fullCatalogue = extendNavigatorKnowledge(catalogue, modules);
    const reply = vi.fn<NavigatorBrainProvider['explain']>(async (input) => ({
      intent: 'explanation',
      featureId: input.features[0].id,
    }));
    const { bridge, component, explain } = await setup({
      catalogue: fullCatalogue,
      brain: { explain: reply },
    });
    bridge.hasPermission.mockImplementation((permission) => permission !== 'booking:admin');
    await explain('What can I do with booking?', 'guide');

    const input = reply.mock.calls[0][0];
    expect(input.selectedWorkflow).toBeUndefined();
    expect(input.features.length).toBeLessThanOrEqual(12);
    expect(input.features.some(({ id }) => id === 'module-restricted')).toBe(false);
    expect(input.features[0]).toMatchObject({ id: 'module-scheduler', moduleNames: ['Scheduler'] });
    expect(input.features[0].workflows).toEqual([]);
    expect(input.features[0].hasLocation).toBe(false);
    expect(input.features.some(({ id }) => id === 'scribe')).toBe(false);
    expect(component.narration()).toBe('Scheduler manages appointments.');
    expect(bridge.navigate).not.toHaveBeenCalled();
    expect(bridge.execute).not.toHaveBeenCalled();
  });

  it('opens a registered location without executing a workflow', async () => {
    const brain: NavigatorBrainProvider = {
      explain: async () => ({
        intent: 'location', featureId: 'scribe', explanation: 'AI Scribe opens in the training workspace.',
      }),
    };
    const { bridge, component, explain } = await setup({
      brain, display: { navigateOnLocation: true },
    });
    await explain('Where is AI Scribe?', 'guide');
    expect(bridge.navigate).toHaveBeenCalledWith('scribe', expect.any(AbortSignal));
    expect(bridge.execute).not.toHaveBeenCalled();
    expect(component.focus()).toBeNull();
    expect(component.feedback()).toBe(true);
  });

  it('offers only accessible module topics and explains all selected topics in order', async () => {
    const base = structuredClone(catalogue);
    const knowledge = extendNavigatorKnowledge({
      ...base,
      modules: [{ id: 'documentation', name: 'Documentation', featureIds: ['scribe', 'templates', 'restricted'] }],
      features: [
        ...base.features,
        { id: 'templates', name: 'Templates', description: 'Templates provide a starting point.' },
        { id: 'restricted', name: 'Restricted', description: 'Hidden.', permission: 'restricted' },
      ],
    }, [{ id: 'documentation', name: 'Documentation' }]);
    const reply = vi.fn<NavigatorBrainProvider['explain']>(async (input) => ({
      intent: 'explanation',
      featureId: input.features.length === 1 ? input.features[0].id : 'module-documentation',
    }));
    const { bridge, component, explain, fixture } = await setup({
      catalogue: knowledge, brain: { explain: reply },
    });
    bridge.hasPermission.mockImplementation((permission) => permission !== 'restricted');
    await explain('Explain Documentation', 'guide');
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    const actions = [...root.querySelectorAll<HTMLButtonElement>('.anv-topic-actions button')];
    expect(actions.map((button) => button.textContent?.trim())).toEqual([
      'All features', 'AI Scribe', 'Templates', 'Ask another question',
    ]);
    actions[0].click();
    await vi.waitFor(() => expect(component.feedback()).toBe(true));
    expect(reply.mock.calls.slice(1).map(([input]) => input.features.map(({ id }) => id))).toEqual([
      ['scribe'], ['templates'],
    ]);
    expect(bridge.execute).not.toHaveBeenCalled();
  });

  for (const mode of ['demo', 'guide'] as const) {
    it('explains AI Scribe without navigating in ' + mode, async () => {
      const { bridge, explain, component } = await setup();
      await explain('Where can I find AI Scribe?', mode);
      expect(bridge.navigate).not.toHaveBeenCalled();
      expect(bridge.execute).not.toHaveBeenCalled();
      expect(component.feedback()).toBe(true);
    });

    it('runs the explicitly selected AI Scribe workflow in ' + mode, async () => {
      const mock = await setup();
      const action = vi.fn();
      const add = document.addEventListener.bind(document);
      vi.spyOn(document, 'addEventListener').mockImplementation((name, listener, options) => {
        add(name, listener, options);
        if (
          name === 'click' &&
          typeof listener === 'function' &&
          typeof options === 'object' &&
          options?.signal &&
          !('passive' in options)
        ) {
          queueMicrotask(() => {
            expect(mock.bridge.navigate).not.toHaveBeenCalled();
            mock.openScreen('scribe');
            listener({
              target: mock.region.querySelector('#draft'),
              isTrusted: true,
            } as unknown as Event);
            mock.completeUserAction();
            action();
          });
        }
      });
      await mock.runWorkflow(mode);
      expect(mock.bridge.execute).toHaveBeenCalledTimes(mode === 'demo' ? 1 : 0);
      expect(action).toHaveBeenCalledTimes(mode === 'guide' ? 1 : 0);
      expect(mock.bridge.waitForCompletion).toHaveBeenCalledWith(
        expect.objectContaining({
          completionSignal: 'draft-visible',
          previousRevision: 0,
        }),
        expect.any(AbortSignal),
      );
      expect(mock.component.feedback()).toBe(true);
    });
  }

  it('requires confirmation for a sensitive Demo action and rejects stale completion', async () => {
    const { component, bridge, runWorkflow } = await setup({ sensitive: true, completion: false });
    const pending = runWorkflow('demo');
    await vi.waitFor(() => expect(component.confirmation()).toBe('Save this synthetic sample?'));
    expect(bridge.execute).not.toHaveBeenCalled();
    component.confirm(true);
    await pending;
    expect(bridge.execute).toHaveBeenCalledWith(
      expect.objectContaining({ confirmed: true }),
      expect.any(AbortSignal),
    );
    expect(component.feedback()).toBe(false);
    expect(component.controlled()).toBe(false);
  });

  it('revalidates permissions before Replay and stops late provider work', async () => {
    let finish!: (value: { intent: 'location'; featureId: string }) => void;
    const explain = vi.fn<NavigatorBrainProvider['explain']>();
    explain.mockResolvedValueOnce({ intent: 'location', featureId: 'scribe' });
    explain.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const mock = await setup({ brain: { explain } });
    await mock.explain('Where is AI Scribe?', 'demo');
    mock.revoke();
    mock.component.replay();
    await vi.waitFor(() => expect(explain).toHaveBeenCalledTimes(2));
    const [payload, signal] = explain.mock.calls[1];
    expect(payload.features).toEqual([]);
    expect(payload.context).toEqual({});
    mock.component.stop();
    expect(signal.aborted).toBe(true);
    finish({ intent: 'location', featureId: 'scribe' });
    await Promise.resolve();
    expect(mock.bridge.navigate).not.toHaveBeenCalled();
    expect(mock.component.session()).toBeNull();
    expect(mock.component.focus()).toBeNull();
  });

  it('replays an explicitly selected workflow and rechecks its permissions', async () => {
    const mock = await setup();
    await mock.runWorkflow('demo');
    expect(mock.bridge.execute).toHaveBeenCalledOnce();
    mock.component.replay();
    await vi.waitFor(() => expect(mock.bridge.execute).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(mock.component.feedback()).toBe(true));
    mock.revoke();
    mock.component.replay();
    await vi.waitFor(() => expect(mock.component.notice()).toContain('could not verify'));
    expect(mock.bridge.execute).toHaveBeenCalledTimes(2);
  });

  it('stops immediately when the host handles sessionStarted by stopping the session', async () => {
    const mock = await setup();
    mock.component.sessionStarted.subscribe(() => mock.component.stop());
    await mock.runWorkflow('demo');
    expect(mock.bridge.cancel).toHaveBeenCalledOnce();
    expect(mock.bridge.navigate).not.toHaveBeenCalled();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.voice).not.toHaveBeenCalled();
    expect(mock.component.narration()).toBe('');
    expect(mock.component.feedback()).toBe(false);
  });

  it('blocks sensitive input and provider-proposed actions outside the approved workflow', async () => {
    const brain = vi.fn<NavigatorBrainProvider['explain']>().mockResolvedValue({
      intent: 'workflow',
      featureId: 'scribe',
      workflowId: 'generate',
      proposedStepIds: ['unregistered-action'],
    });
    const mock = await setup({ brain: { explain: brain } });
    await mock.explain('Patient name: Private Example', 'demo');
    expect(brain).not.toHaveBeenCalled();
    await mock.runWorkflow('demo');
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.component.notice()).toContain('could not verify');
  });

  it('leaves failed voice output in text and refuses controls from other documents', async () => {
    const mock = await setup({ voiceFailure: true });
    await mock.explain('What does AI Scribe do?', 'guide');
    expect(mock.component.voiceNotice()).toContain('shown as text');
    expect(mock.playback).not.toHaveBeenCalled();
    const foreign = document.implementation.createHTMLDocument('Embedded app');
    const button = foreign.createElement('button');
    foreign.body.append(button);
    mock.bridge.getControl.mockReturnValue(button);
    await mock.runWorkflow('demo');
    expect(mock.component.focus()).toBeNull();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.component.notice()).toContain('could not verify');
  });

  it('pauses audio and resumes before executing the approved action', async () => {
    const mock = await setup();
    mock.playback.mockResolvedValueOnce();
    const running = mock.runWorkflow('demo');
    await vi.waitFor(() => expect(mock.playback).toHaveBeenCalledTimes(1));
    mock.component.togglePause();
    expect(mock.pauseMedia).toHaveBeenCalledOnce();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.component.phase()).toBe('paused');
    mock.component.togglePause();
    await running;
    expect(mock.bridge.execute).toHaveBeenCalledTimes(1);
    const pausedScript = mock.voice.mock.calls[0][0].text;
    expect(mock.voice.mock.calls.filter(([line]) => line.text === pausedScript)).toHaveLength(1);
  });

  it('moves the toolbar with the move handle and keeps it on screen', async () => {
    const { fixture, component, playback, runWorkflow } = await setup();
    playback.mockResolvedValueOnce();
    const running = runWorkflow('demo');
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    try {
      await vi.waitFor(() => expect(playback).toHaveBeenCalledTimes(1));
      fixture.detectChanges();
      const toolbar = root.querySelector<HTMLElement>('[aria-label="Navigator session controls"]')!;
      vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 12, 430, 60));
      const pointer = (target: Element, type: string, clientX: number, clientY: number) =>
        target.dispatchEvent(new PointerEvent(type, { clientX, clientY, pointerId: 1, bubbles: true }));

      const pause = toolbar.querySelector<HTMLButtonElement>('[aria-label="Pause"]')!;
      pointer(pause, 'pointerdown', 320, 32);
      pointer(toolbar, 'pointermove', 440, 112);
      fixture.detectChanges();
      expect(toolbar.style.left).toBe('');

      const handle = toolbar.querySelector<HTMLButtonElement>('[aria-label="Move controls"]')!;
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      fixture.detectChanges();
      expect(toolbar.style.left).toBe('316px');

      pointer(handle.querySelector('path')!, 'pointerdown', 320, 32);
      pointer(toolbar, 'pointermove', 440, 112);
      fixture.detectChanges();
      expect(toolbar.style.left).toBe('420px');
      expect(toolbar.style.top).toBe('92px');

      pointer(toolbar, 'pointermove', 3000, -100);
      pointer(toolbar, 'pointerup', 3000, -100);
      pointer(toolbar, 'pointermove', 440, 112);
      fixture.detectChanges();
      expect(toolbar.style.left).toBe(`${window.innerWidth - 430}px`);
      expect(toolbar.style.top).toBe('0px');
      expect(toolbar.classList.contains('anv-toolbar-dragging')).toBe(false);

      pause.click();
      expect(component.phase()).toBe('paused');
    } finally {
      component.stop();
      await running;
    }
  });

  it('restarts interrupted narration even when Pause and Resume happen in the same turn', async () => {
    const mock = await setup();
    mock.playback.mockResolvedValueOnce();
    const running = mock.runWorkflow('demo');
    await vi.waitFor(() => expect(mock.playback).toHaveBeenCalledTimes(1));
    mock.component.togglePause();
    mock.component.togglePause();
    await running;
    expect(mock.voice).toHaveBeenCalledTimes(3);
    expect(mock.playback).toHaveBeenCalledTimes(4);
    expect(mock.bridge.execute).toHaveBeenCalledOnce();
  });

  it('returns approved context to the brain only after host verification', async () => {
    const explain = vi.fn<NavigatorBrainProvider['explain']>().mockResolvedValue({
      intent: 'workflow',
      featureId: 'scribe',
      workflowId: 'generate',
      proposedStepIds: ['generate-sample'],
      explanation: 'Practice a synthetic draft.',
    });
    const observe = vi.fn<NonNullable<NavigatorBrainProvider['observe']>>().mockResolvedValue({
      explanation: 'The sample is ready for review.',
    });
    const mock = await setup({ brain: { explain, observe } });
    await mock.runWorkflow('demo');
    expect(observe).toHaveBeenCalledOnce();
    expect(observe).toHaveBeenCalledWith(
      {
        featureId: 'scribe',
        workflowId: 'generate',
        completedStepId: 'generate-sample',
        completionSignal: 'draft-visible',
        context: { screenId: 'scribe', focusedControlId: undefined, visibleControlIds: ['draft'] },
      },
      expect.any(AbortSignal),
    );
    expect(mock.bridge.waitForCompletion.mock.invocationCallOrder[0]).toBeLessThan(
      observe.mock.invocationCallOrder[0],
    );
  });
});
