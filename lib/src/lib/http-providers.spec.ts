import { createNavigatorHttpProviders, type NavigatorBrainRequest } from '../public-api';

const input: NavigatorBrainRequest = {
  request: 'Where are settings?',
  mode: 'guide',
  applicationName: 'Host',
  context: {},
  features: [],
};

afterEach(() => vi.unstubAllGlobals());

it('forwards the host request and cancellation signal to the same-origin brain endpoint', async () => {
  const decision = { intent: 'unsupported', explanation: 'No matching feature.' };
  const fetch = vi.fn().mockResolvedValue(Response.json(decision));
  vi.stubGlobal('fetch', fetch);
  const { signal } = new AbortController();
  await expect(createNavigatorHttpProviders().brain.explain(input, signal)).resolves.toEqual(
    decision,
  );
  expect(fetch).toHaveBeenCalledWith(
    '/api/navigator/explain',
    expect.objectContaining({ credentials: 'same-origin', redirect: 'error', signal }),
  );
});

it('rejects malformed brain responses before passing them to the walkthrough', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ intent: 'workflow', proposedStepIds: [7] })),
  );
  const { signal } = new AbortController();
  await expect(createNavigatorHttpProviders().brain.explain(input, signal)).rejects.toThrow(
    'invalid Navigator decision',
  );
});

it('supports a same-origin endpoint and opt-in multipart transcription', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ text: 'Where are settings?' }));
  vi.stubGlobal('fetch', fetch);
  const providers = createNavigatorHttpProviders({ endpoint: '/api/auto-navigator/', voiceInput: true });
  await expect(providers.transcription!.transcribe(new Blob(['audio']), new AbortController().signal))
    .resolves.toBe('Where are settings?');
  expect(fetch.mock.calls[0][0]).toBe('/api/auto-navigator/transcribe');
  expect(fetch.mock.calls[0][1].body.get('audio').size).toBe(5);
  expect(() => createNavigatorHttpProviders({ endpoint: '//example.invalid/api' })).toThrow('same-origin');
});

it('provides both authenticated progressive speech and a buffered compatibility path', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('mp3 fixture', {
    headers: { 'Content-Type': 'audio/mpeg' },
  })));
  const provider = createNavigatorHttpProviders().voice;
  const response = await provider.stream!({ text: 'Explain Scheduler.' }, new AbortController().signal);
  expect(response.headers.get('content-type')).toBe('audio/mpeg');
  expect(response.bodyUsed).toBe(false);
  const audio = await provider.synthesize({ text: 'Explain Scheduler.' }, new AbortController().signal);
  expect(audio.type).toBe('audio/mpeg');
  expect(audio.size).toBeGreaterThan(0);
});

it.each([
  'NAVIGATOR_BUDGET_EXCEEDED',
  'NAVIGATOR_RATE_LIMIT',
  'NAVIGATOR_PROVIDER_TIMEOUT',
  'NAVIGATOR_PROVIDER_NETWORK',
  'NAVIGATOR_PROVIDER_INTERRUPTED',
])('preserves the backend provider failure code %s', async (code) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code }, { status: 503 })));
  const { signal } = new AbortController();
  await expect(createNavigatorHttpProviders().brain.explain(input, signal)).rejects.toMatchObject({ code });
});

it('preserves host speech authorization failures for truthful narration status', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(
    { code: 'NAVIGATOR_FORBIDDEN' }, { status: 403 },
  )));
  await expect(createNavigatorHttpProviders().voice.synthesize(
    { text: 'Open the Scheduler.' }, new AbortController().signal,
  )).rejects.toMatchObject({ code: 'NAVIGATOR_FORBIDDEN' });
});
