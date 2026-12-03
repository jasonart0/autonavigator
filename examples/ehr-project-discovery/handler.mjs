import { createHash } from 'node:crypto';
import { findModuleDemo, moduleDemoLines } from './module-demos.mjs';

const title = 'Maximus EHR';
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
  createNavigatorProjectDiscovery, patientDemo, moduleDemos = [], upstream = fetch,
}) {
  const discovery = createNavigatorProjectDiscovery({ projectRoot });
  const identify = new WeakMap();
  const narration = new Map();
  const moduleSpeech = moduleDemos.map((demo) => {
    const copy = moduleDemoLines(demo);
    const lines = new Set([copy.intro, copy.description, copy.open, copy.overview, copy.result, copy.outro,
      ...copy.steps, `${copy.intro}\n\n${copy.description}`]);
    return { lines, permission: demo.permission };
  });
  const demoSpeech = patientDemo && new Set([
    patientDemo.intro,
    patientDemo.description,
    `${patientDemo.intro}\n\n${patientDemo.description}`,
    patientDemo.tabInstruction,
    patientDemo.instruction,
    patientDemo.formInstruction,
    patientDemo.result,
    patientDemo.outro,
  ]);
  const load = (caller, signal) =>
    caller.knowledge ??= discovery.loadKnowledge((entry) => mayExplain(entry, caller), signal);
  const assistant = createNavigatorProjectAssistant({
    projectRoot,
    applicationName: title,
    openAI: { envFile, reasoningEffort: 'none' },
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
    async sanitizeQuestion(question, caller, signal) {
      const command = normalize(question)
        .replace(/^(?:please |show me how to |how (?:do i|to) |explain )/, '')
        .replace(/ please$/, '');
      if (patientDemo?.aliases.includes(command)) return 'Add Patient';
      const module = findModuleDemo(moduleDemos, question);
      if (module && !module.preview && question !== `Explain ${module.name}.`) {
        return `Explain ${module.name}.`;
      }
      const words = ' ' + normalize(question) + ' ';
      const entries = (await load(caller, signal)).features;
      const feature = [...entries].sort((a, b) => b.name.length - a.name.length)
        .find(({ name }) => words.includes(' ' + normalize(name) + ' '));
      if (!feature) return null;
      // Forward an approved label and an intent, never the original clinical free text.
      if (/\bwhere\b/.test(words)) return `Where is ${feature.name}?`;
      if (/\bhow\b/.test(words)) return `How does ${feature.name} work?`;
      return `Explain ${feature.name}.`;
    },
    async approveNarration(text, caller, signal) {
      if (demoSpeech?.has(text)) return caller.rights.has(patientDemo.permission);
      if (moduleSpeech.some(({ lines, permission }) =>
        lines.has(text) && (!permission || caller.rights.has(permission)))) return true;
      const approved = narration.get(caller.key);
      return !!approved && approved.expires > Date.now() && approved.texts.has(text) &&
        (await load(caller, signal)).features.some(({ id }) => id === approved.id);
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
      const feature = features.find(({ id }) => id === decision.featureId);
      if (feature) {
        const explanation = decision.explanation?.trim() || feature.description;
        const closing = decision.closing?.trim();
        const texts = new Set([explanation, feature.description]);
        if (closing) texts.add(closing);
        texts.add(`Here is how ${feature.name} works in ${title}.\n\n${explanation}`);
        texts.add(`Here is how ${feature.name} works in ${title}.\n\n${feature.description}`);
        texts.add(`That is how ${feature.name} fits into your work in ${title}.`);
        if (narration.size >= 100) narration.delete(narration.keys().next().value);
        narration.set(caller.key, { id: feature.id, texts, expires: Date.now() + 120000 });
      }
    }
    return response;
  };
}
