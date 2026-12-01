import { TestBed } from '@angular/core/testing';
import { AutoNavigatorComponent, provideAutoNavigator } from '../public-api';
import type {
  NavigatorActionContext,
  NavigatorBrainProvider,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorMode,
  NavigatorSpeechInputProvider,
} from '../public-api';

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
    brain?: NavigatorBrainProvider;
    completion?: boolean;
    voiceFailure?: boolean;
    sensitive?: boolean;
    speechInput?: NavigatorSpeechInputProvider;
    catalogue?: NavigatorKnowledge;
    defaultMode?: NavigatorMode;
  } = {},
) {
  const knowledge = structuredClone(options.catalogue || catalogue);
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
    isAuthenticated: vi.fn(() => true),
    hasPermission: vi.fn(() => permitted),
    sanitizeRequest: vi.fn((request: string) => request.trim()),
    loadKnowledge: vi.fn(async () => knowledge),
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
  const voice = vi.fn(async () => {
    if (options.voiceFailure) throw new Error('Host budget limit');
    return new Blob(['synthetic test fixture'], { type: 'audio/mpeg' });
  });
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
        defaultMode: options.defaultMode,
        locale: 'en-US',
        branding: { primaryColor: '#1C75BC', darkColor: '#1B4060' },
        hostBridge: bridge,
        providers: {
          brain: options.brain,
          voice: { synthesize: voice },
          speechInput: options.speechInput,
        },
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
  return {
    fixture,
    component,
    bridge,
    playback,
    pauseMedia,
    voice,
    region,
    explain,
    completeUserAction: () => revision++,
    revoke: () => (permitted = false),
  };
}

afterEach(() => {
  document.querySelector('body > main')?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Auto Navigator public integration', () => {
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
      const { fixture, component, bridge, explain } = await setup({
        catalogue: leadCatalogue,
        defaultMode: 'demo',
      });
      if (entry === 'request') {
        await explain('How do I add lead?', 'demo');
        expect(component.narration()).toContain('2. Save the lead.');
        expect(bridge.execute).not.toHaveBeenCalled();
        void explain('Add Lead', 'demo');
      } else {
        component.open();
        const root = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(root.querySelector('.workflow-details ol')?.textContent).toContain(
            'Open the lead form.',
          );
        });
        expect(root.querySelector('.workflow-details')?.textContent).toContain(
          'The lead is saved.',
        );
        root.querySelector<HTMLButtonElement>('.workflow-details .primary')!.click();
      }
      await vi.waitFor(() => expect(component.confirmation()).toBe('Save this lead?'));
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
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h2')?.textContent).toBe('Maximus Navigator');
    expect(root.querySelector('textarea')?.placeholder).toBe(
      'What would you like to do in Maximus?',
    );
    expect(root.querySelectorAll('form button[type=submit]')).toHaveLength(1);
    expect(root.querySelector('.toolbar')).toBeNull();
    expect(
      root.querySelector<HTMLElement>('.navigator')?.style.getPropertyValue('--nav-primary'),
    ).toBe('#1C75BC');
  });

  for (const mode of ['demo', 'guide'] as const) {
    it('locates AI Scribe in ' + mode, async () => {
      const { bridge, explain, component } = await setup();
      await explain('Where can I find AI Scribe?', mode);
      expect(bridge.navigate).toHaveBeenCalledWith('scribe', expect.any(AbortSignal));
      expect(bridge.execute).not.toHaveBeenCalled();
      expect(component.feedback()).toBe(true);
    });

    for (const [scenario, request] of [
      ['usage', 'Show me how to generate clinical notes'],
      ['recommendation', 'I spend too much time writing notes. Can you help?'],
    ]) {
      it('handles AI Scribe ' + scenario + ' in ' + mode, async () => {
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
              listener({
                target: mock.region.querySelector('#draft'),
                isTrusted: true,
              } as unknown as Event);
              mock.completeUserAction();
              action();
            });
          }
        });
        await mock.explain(request, mode);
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
        if (scenario === 'recommendation')
          expect(mock.voice.mock.calls[0]).toEqual([
            expect.objectContaining({ text: expect.stringContaining('I recommend AI Scribe.') }),
            expect.any(AbortSignal),
          ]);
      });
    }
  }

  it('requires confirmation for a sensitive Demo action and rejects stale completion', async () => {
    const { component, bridge, explain } = await setup({ sensitive: true, completion: false });
    const pending = explain('AI Scribe', 'demo');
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
    expect(mock.bridge.navigate).toHaveBeenCalledTimes(1);
    expect(mock.component.session()).toBeNull();
    expect(mock.component.focus()).toBeNull();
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
    await mock.explain('Show AI Scribe', 'demo');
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
    await mock.explain('Where is AI Scribe?', 'demo');
    expect(mock.component.focus()).toBeNull();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.component.notice()).toContain('could not verify');
  });

  it('pauses audio and resumes before executing the approved action', async () => {
    const mock = await setup();
    mock.playback.mockResolvedValueOnce();
    const running = mock.explain('Generate clinical notes', 'demo');
    await vi.waitFor(() => expect(mock.playback).toHaveBeenCalledTimes(1));
    mock.component.togglePause();
    expect(mock.pauseMedia).toHaveBeenCalledOnce();
    expect(mock.bridge.execute).not.toHaveBeenCalled();
    expect(mock.component.phase()).toBe('paused');
    mock.component.togglePause();
    await running;
    expect(mock.bridge.execute).toHaveBeenCalledTimes(1);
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
    await mock.explain('Generate clinical notes', 'demo');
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

  it('requires microphone confirmation and releases tracks granted after Stop', async () => {
    const transcribe = vi.fn<NavigatorSpeechInputProvider['transcribe']>();
    const { component } = await setup({ speechInput: { transcribe } });
    const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    let grant!: (stream: MediaStream) => void;
    const capture = vi.fn(() => new Promise<MediaStream>((resolve) => (grant = resolve)));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: capture },
    });
    try {
      await component.recordQuestion(true);
      expect(capture).not.toHaveBeenCalled();
      component.requestMicrophone();
      const recording = component.recordQuestion(true);
      expect(capture).toHaveBeenCalledOnce();
      component.stop();
      const track = { stop: vi.fn() };
      grant({ getTracks: () => [track] } as unknown as MediaStream);
      await recording;
      expect(track.stop).toHaveBeenCalledOnce();
      expect(transcribe).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(navigator, 'mediaDevices', original);
      else Reflect.deleteProperty(navigator, 'mediaDevices');
    }
  });
});
