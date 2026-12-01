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
