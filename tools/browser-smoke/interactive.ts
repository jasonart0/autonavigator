import type { NavigatorBrainRequest } from 'auto-navigator';
import { mountFixture } from './fixture';

const responseMode = document.querySelector<HTMLSelectElement>('#mock-response')!;

window.fetch = async (route, options) => {
  const path = String(route);
  if (path === '/api/navigator/speech') return new Response(null, { status: 503 });
  if (path !== '/api/navigator/explain') return new Response(null, { status: 404 });

  if (responseMode.value === 'missing')
    return Response.json({ code: 'NAVIGATOR_OPENAI_KEY_MISSING' }, { status: 503 });
  if (responseMode.value === 'rejected')
    return Response.json({ code: 'NAVIGATOR_OPENAI_KEY_INVALID' }, { status: 503 });

  const input: NavigatorBrainRequest = JSON.parse(String(options?.body));
  if (input.selectedWorkflow)
    return Response.json({ intent: 'workflow', ...input.selectedWorkflow });
  const featureId = /\bleads?\b/i.test(input.request)
    ? 'leads'
    : /\bsettings\b/i.test(input.request)
      ? 'settings'
      : undefined;
  const feature = input.features.find(({ id }) => id === featureId);
  return Response.json(
    feature
      ? { intent: 'explanation', featureId: feature.id, explanation: feature.description }
      : {
          intent: 'unsupported',
          explanation: 'Try asking about Leads or Settings in this preview.',
        },
  );
};

void mountFixture().catch(() => {
  const error = document.querySelector<HTMLElement>('#preview-error')!;
  error.hidden = false;
  error.textContent = 'The Navigator preview could not load.';
});
