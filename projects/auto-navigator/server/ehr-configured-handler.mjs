import { createHash } from 'node:crypto';
import { createConfiguredNarration } from './configured-narration.mjs';
import { manualFeature, wantsManualOverview } from './manual-knowledge.mjs';
import { sourceParents } from './project-discovery.mjs';

const voiceCallGreeting = 'Hi! Which feature would you like me to show you?';
const voiceCallReplies = new Set([
  voiceCallGreeting,
  'Hi! What would you like to look at together?',
  'You’re welcome! What else would you like to see?',
]);
const normalize = (text) =>
  text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/\bnotes\b/g, 'note');

// This authenticated help catalogue contains static product metadata only.
const mayExplain = () => true;

function subjectFromIntrospection(session, token) {
  const candidate = session.user_id ?? session.userId ?? session.sub;
  if (/^[1-9]\d{0,11}$/.test(String(candidate ?? ''))) return String(candidate);
  // Decode only the same access token that the EHR authority just validated.
  try {
    const segments = token.split('.');
    if (segments.length !== 3) return;
    const claims = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8'));
    const id = claims.user_id ?? claims.sub;
    if (/^[1-9]\d{0,11}$/.test(String(id ?? ''))) return String(id);
  } catch {
    // An opaque token without a subject cannot authorize restricted feature help.
  }
}

export function createEhrNavigatorHandler({
  apiBase, projectRoot, envFile, createNavigatorProjectAssistant,
  createNavigatorProjectDiscovery, catalogue, knowledge, applicationName = 'EHR',
  allowSandboxDemo = false, upstream = fetch,
}) {
  const title = applicationName;
  const discovery = createNavigatorProjectDiscovery({ projectRoot });
  const identify = new WeakMap();
  const narration = new Map();
  const configured = createConfiguredNarration(catalogue, title);
  const load = (caller, signal) =>
    caller.knowledge ??= discovery.loadKnowledge((entry) => mayExplain(entry, caller), signal);
  const assistant = createNavigatorProjectAssistant({
    projectRoot,
    applicationName: title,
    openAI: { envFile },
    knowledge,
    async authenticate(request, signal) {
      const authorization = request.headers.get('authorization') ?? '';
      const token = /^Bearer ([^\s]+)$/i.exec(authorization)?.[1];
      if (!token || token.length > 16384) return null;
      const headers = {
        Authorization: authorization,
        'X-Device-Id': request.headers.get('x-device-id') ?? '',
      };
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
      const verification = await upstream(new URL('auth/token/introspect', apiBase), {
        method: 'POST', headers, body: new URLSearchParams({ token }),
        signal: requestSignal, redirect: 'error',
      });
      if (!verification.ok) return null;
      const session = await verification.json();
      if (session?.active !== true) return null;
      const subject = new URL(request.url).pathname.endsWith('/speech')
        ? subjectFromIntrospection(session, token)
        : undefined;
      let rights = new Set();
      if (subject) {
        const endpoint = new URL('user/getUserRights', apiBase);
        endpoint.searchParams.set('user_id', subject);
        const entries = await upstream(endpoint, { headers, signal: requestSignal, redirect: 'error' })
          .then((result) => result.ok ? result.json() : null)
          .catch(() => null);
        if (Array.isArray(entries))
          rights = new Set(entries.flatMap(({ right_key }) => typeof right_key === 'string' ? [right_key] : []));
      }
      const caller = { rights, key: createHash('sha256').update(token).digest('hex') };
      identify.set(request, caller);
      return caller;
    },
    allowFeature: mayExplain,
    allowDemo: allowSandboxDemo ? () => true : undefined,
    async sanitizeQuestion(question, caller, signal, kind, context) {
      if (kind === 'transcribe') {
        const phrase = normalize(question);
        if (/^(?:hi|hello|hey|good morning|good afternoon|good evening)$/.test(phrase)) return 'hello';
        if (/^(?:thanks|thank you|thanks a lot|thank you very much)$/.test(phrase)) return 'thank you';
      }
      const entry = configured.findQuestion(question);
      const overview = wantsManualOverview(question);
      if (entry && !entry.preview && !overview) return `Explain ${entry.name}.`;
      const words = ' ' + normalize(question) + ' ';
      const knowledge = context?.knowledge ?? await load(caller, signal);
      const modules = knowledge.modules.filter(({ name }) => words.includes(' ' + normalize(name) + ' '))
        .sort((left, right) => right.name.length - left.name.length);
      const explicitModule = modules[0] && modules[0].name.length !== modules[1]?.name.length
        ? modules[0] : undefined;
      const subject = explicitModule ? words.replace(` ${normalize(explicitModule.name)} `, ' ') : words;
      const generic = subject.match(/\b(new|add|create|edit|save|delete|open|search|print|close)\b/)?.[1];
      const otherWords = normalize(subject).split(' ').filter((word) => word !== generic &&
        !/^(show|me|the|a|an|find|where|is|how|to|do|i|does|this|it|click|button|in|on|for|please|explain|work)$/.test(word));
      const module = explicitModule ?? context?.module;
      if (generic && !otherWords.length && module) {
        const label = knowledge.features.find(({ id, name }) => module.featureIds.includes(id) && normalize(name) === generic);
        if (label) return `Explain ${label.name} in ${module.name}.`;
        if (explicitModule) return `Explain ${explicitModule.name}.`;
      }
      const byId = new Map(knowledge.features.map((feature) => [feature.id, feature]));
      const matches = knowledge.features.filter(({ name }) => words.includes(' ' + normalize(name) + ' '));
      const ranked = matches.map((feature) => {
        const parents = sourceParents(feature, byId).filter(({ name }) =>
          normalize(name) !== normalize(feature.name) && words.includes(' ' + normalize(name) + ' '));
        const scoped = module?.featureIds.includes(feature.id) ?? false;
        return { feature, parents, score: feature.name.length + parents.length * 40 + (scoped ? 8 : 0) };
      }).sort((left, right) => right.score - left.score);
      const { feature, parents = [] } = ranked[0] ?? {};
      if (!feature) return undefined;
      // Forward an approved label and an intent, never the original clinical free text.
      const contextNames = [...new Set(parents.slice(0, 3).map(({ name }) => name))];
      const detail = contextNames.length ? `${feature.name} in ${contextNames.join(' within ')}` : feature.name;
      if (overview) return `Explain the inner tabs and sections in ${detail}.`;
      if (/\b(?:where|kahan|kidhar|kaha)\b/.test(words)) return `Where is ${detail}?`;
      if (/\b(?:how|kaise|kese)\b/.test(words)) return `How does ${detail} work?`;
      return `Explain ${detail}.`;
    },
    async approveNarration(text, caller, signal) {
      if (voiceCallReplies.has(text)) return true;
      const configuredLine = configured.approve(text, (permission) => caller.rights.has(permission));
      if (configuredLine !== undefined) return configuredLine;
      const approved = narration.get(caller.key);
      const separator = text.indexOf('\n\n');
      const manualOpening = approved?.manualText && separator > 0 &&
        text.slice(separator + 2) === approved.manualText &&
        configured.approve(text.slice(0, separator), (permission) => caller.rights.has(permission)) === true;
      return !!approved && approved.expires > Date.now() && (approved.texts.has(text) || manualOpening) &&
        ((knowledge && approved.id === manualFeature.id) ||
          (await load(caller, signal)).features.some(({ id }) => id === approved.id));
    },
    // This runner is for authenticated localhost testing with synthetic product questions.
    allowTranscription: () => true,
  });

  return async (request) => {
    const response = await assistant.handle(request);
    const caller = identify.get(request);
    if (caller && response.ok && new URL(request.url).pathname.endsWith('/explain')) {
      const decision = await response.clone().json();
      const { features } = await load(caller, request.signal);
      const feature = features.find(({ id }) => id === decision.featureId) ??
        (decision.manualGrounded && decision.featureId === manualFeature.id ? manualFeature : undefined);
      if (feature) {
        const explanation = decision.explanation?.trim() || feature.description;
        const closing = decision.closing?.trim();
        const texts = new Set([explanation, feature.description]);
        if (decision.manualGrounded && Array.isArray(decision.manualPath)) {
          for (const label of decision.manualPath) texts.add(`Next, go to ${label.replace(/\.$/, '')}.`);
        }
        if (closing) texts.add(closing);
        texts.add(`Here is how ${feature.name} works in ${title}.\n\n${explanation}`);
        texts.add(`Here is how ${feature.name} works in ${title}.\n\n${feature.description}`);
        texts.add(`That is how ${feature.name} fits into your work in ${title}.`);
        if (narration.size >= 100) narration.delete(narration.keys().next().value);
        narration.set(caller.key, { id: feature.id, texts, expires: Date.now() + 120000,
          manualText: decision.manualGrounded ? explanation : undefined });
      }
    }
    return response;
  };
}
