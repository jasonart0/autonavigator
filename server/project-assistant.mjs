import { createNavigatorProjectDiscovery, sourceParents } from './project-discovery.mjs';
import { createManualKnowledge, manualFeature, matchesManualView, wantsManualOverview } from './manual-knowledge.mjs';
import { analyzePrompt, rankPromptFeatures } from './prompt-understanding.mjs';

const maxJsonBytes = 64 * 1024;
const maxProviderFeatures = 12;
const maxAudioBodyBytes = 4 * 1024 * 1024 + 16 * 1024;
const privateHeaders = { 'Cache-Control': 'private, no-store' };
const providerCodes = new Set([
  'NAVIGATOR_OPENAI_KEY_MISSING',
  'NAVIGATOR_OPENAI_KEY_INVALID',
  'NAVIGATOR_VOICE_KEY_MISSING',
  'NAVIGATOR_VOICE_KEY_INVALID',
  'NAVIGATOR_BUDGET_EXCEEDED',
  'NAVIGATOR_RATE_LIMIT',
  'NAVIGATOR_PROVIDER_TIMEOUT',
  'NAVIGATOR_PROVIDER_NETWORK',
  'NAVIGATOR_PROVIDER_INTERRUPTED',
  'NAVIGATOR_MANUAL_UNAVAILABLE',
]);
const noFallbackProviderCodes = new Set([
  'NAVIGATOR_OPENAI_KEY_MISSING',
  'NAVIGATOR_OPENAI_KEY_INVALID',
  'NAVIGATOR_BUDGET_EXCEEDED',
  'NAVIGATOR_RATE_LIMIT',
  'NAVIGATOR_PROVIDER_TIMEOUT',
  'NAVIGATOR_PROVIDER_INTERRUPTED',
]);
const privateQuestion =
  /\bsk-(?:proj-|svcacct-|admin-)?[\w-]{16,}|\bBearer\s+\S+|\b(?:password|secret|api[-_ ]key|token|mrn|patient name|date of birth)\s*[:=]|\b\d{3}-\d{2}-\d{4}\b|[\w.+-]+@[\w.-]+\.\w+/i;

function reply(value, status = 200) {
  return Response.json(value, { status, headers: privateHeaders });
}

const tooLarge = Symbol('Navigator request body exceeded its limit');

async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) throw tooLarge;
  if (!request.body) return new Blob();
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      request.signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks);
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw tooLarge;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

const words = (text) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
const ignoredWords = new Set([
  'a', 'an', 'app', 'can', 'do', 'does', 'explain', 'find', 'for', 'how', 'i', 'in', 'is', 'it',
  'me', 'of', 'show', 'the', 'to', 'use', 'what', 'where', 'with', 'within', 'work', 'works',
]);
const stem = (word) => word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word;
const moduleKey = (name) => words(name).join(' ');

function editDistance(left, right) {
  if (left === right) return 0;
  if (!left.length || !right.length) return Math.max(left.length, right.length);
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = [row];
    for (let column = 1; column <= right.length; column++) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function closeWord(left, right) {
  if (left.length < 4 || right.length < 4) return false;
  const longest = Math.max(left.length, right.length);
  return Math.abs(left.length - right.length) <= Math.max(1, Math.floor(longest / 4)) &&
    editDistance(left, right) <= Math.max(1, Math.floor(longest / 4));
}

function helpModule(input, knowledge) {
  const hint = input.context?.moduleName;
  const matches = typeof hint === 'string' && hint.length <= 120
    ? knowledge.modules.filter(({ name }) => moduleKey(name) === moduleKey(hint)) : [];
  if (matches.length === 1) return matches[0];
  const previous = input.previousFeatureId;
  const related = typeof previous === 'string'
    ? knowledge.modules.filter(({ featureIds }) => featureIds.includes(previous)) : [];
  return related.length === 1 ? related[0] : undefined;
}

const demoInstruction = {
  click: (label) => `Click ${label}.`,
  fill: (label) => `Enter the authorized value in ${label}.`,
  select: (label) => `Choose the authorized option in ${label}.`,
  check: (label) => `Select ${label}.`,
};

function demoControls(input, knowledge) {
  const labels = new Set(knowledge.features.map(({ name }) => name));
  const entries = new Map();
  for (const control of input.controls.slice(0, 48)) {
    if (typeof control?.id !== 'string' || !/^control-[0-9]+$/.test(control.id) ||
        typeof control.action !== 'string' || !labels.has(control.label) ||
        !Object.hasOwn(demoInstruction, control.action) || entries.has(control.id))
      continue;
    entries.set(control.id, { id: control.id, label: control.label, action: control.action });
  }
  return [...entries.values()];
}

function mayNarrateDemo(text, knowledge) {
  return text === 'Which screen or action would you like to see?' ||
    knowledge.features.some(({ name }) => Object.values(demoInstruction).some((render) => render(name) === text));
}

function toProviderFeatures(knowledge, question, hintedId, activeModule, previousFeatureId) {
  const query = words(question);
  const phrase = ` ${query.join(' ')} `;
  const terms = new Set(query.filter((term) => !ignoredWords.has(term)).map(stem));
  const modules = new Map();
  for (const { name, featureIds } of knowledge.modules) {
    for (const id of featureIds) {
      const entries = modules.get(id) ?? [];
      entries.push(name);
      modules.set(id, entries);
    }
  }
  const scope = hintedId && knowledge.features.find(({ id }) => id === hintedId);
  const byId = new Map(knowledge.features.map((feature) => [feature.id, feature]));
  const semantic = new Map(rankPromptFeatures(question, knowledge.features.map((feature) => ({ ...feature,
    moduleNames: modules.get(feature.id) ?? [],
    sourceParents: sourceParents(feature, byId).map(({ name }) => name),
  })), previousFeatureId).map((match) => [match.featureId, match]));
  return (scope ? [scope] : knowledge.features)
    .map((feature) => {
      const moduleNames = modules.get(feature.id) ?? [];
      const title = words(feature.name);
      const titleTerms = new Set(title.map(stem));
      const parentNames = [...new Set(sourceParents(feature, byId).map(({ name }) => name))]
        .filter((name) => name !== feature.name);
      const aliases = new Set(
        [...(feature.keywords ?? []), ...(feature.options ?? []), ...moduleNames, ...parentNames, feature.description]
          .flatMap(words).map(stem),
      );
      let score = title.length && phrase.includes(` ${title.join(' ')} `) ? 100 : 0;
      if (score) score += parentNames.filter((name) => phrase.includes(` ${moduleKey(name)} `)).length * 20;
      if (activeModule?.featureIds.includes(feature.id)) score += 1;
      score += (semantic.get(feature.id)?.score ?? 0) * 2;
      for (const term of terms) {
        if (titleTerms.has(term)) score += 10;
        else if (aliases.has(term)) score += 2;
        else if ([...titleTerms].some((candidate) => closeWord(term, candidate))) score += 7;
        else if ([...aliases].some((candidate) => closeWord(term, candidate))) score += 1;
      }
      const featureMetadata = {
        id: feature.id,
        name: feature.name,
        description: feature.description,
        keywords: feature.keywords,
        options: feature.options,
        limitations: feature.limitations,
        moduleNames,
        ...(parentNames.length ? { sourceParents: parentNames.slice(0, 8) } : {}),
        workflows: [],
        hasLocation: false,
      };
      const match = semantic.get(feature.id);
      return { score, featureMetadata: { ...featureMetadata, ...(match ? {
        matchConfidence: match.confidence, matchedTerms: match.matchedTerms,
      } : {}) } };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxProviderFeatures)
    .map(({ featureMetadata }) => featureMetadata);
}

function localExplanation(features, question, manualSections, overview) {
  if (manualSections?.length) {
    const explanation = manualSections.slice(0, overview ? 5 : 1).map(({ heading, text }) => {
      const lines = text.split('\n').filter((line) => !/^\**(?:navigation(?: path)?|menu path):/i.test(line));
      const excerpt = lines.slice(0, overview ? 2 : 4).join('\n');
      return excerpt ? `${heading}\n${excerpt}` : heading;
    }).join('\n\n').slice(0, 1800);
    return { intent: 'recommendation', featureId: manualFeature.id, explanation };
  }
  const phrase = ` ${moduleKey(question)} `;
  const [match, other] = features.filter(({ name }) => phrase.includes(` ${moduleKey(name)} `));
  if (!match || (other && moduleKey(match.name) === moduleKey(other.name) &&
      !match.sourceParents?.some((name) => phrase.includes(` ${moduleKey(name)} `) &&
        !other.sourceParents?.includes(name)))) return;
  const parents = match.sourceParents?.slice(0, 3).join(', ');
  const options = match.options?.slice(0, 6).join(', ');
  return { intent: 'explanation', featureId: match.id, explanation: [
    match.description,
    parents && `Related areas in the app source: ${parents}.`,
    options && `Indexed tabs or controls: ${options}.`,
    'Live availability depends on your current screen and access.',
  ].filter(Boolean).join(' ') };
}

function withManualIndex(knowledge, manualIndex) {
  if (!manualIndex?.references?.length) return knowledge;
  const documentation = new Map();
  for (const reference of manualIndex.references) {
    const match = analyzePrompt(reference.title, knowledge.features).featureId;
    if (!match) continue;
    const entries = documentation.get(match) ?? [];
    if (entries.length < 24) entries.push(reference);
    documentation.set(match, entries);
  }
  const features = knowledge.features.map((feature) => documentation.has(feature.id) ? {
    ...feature, status: feature.status === 'verified' ? 'verified' : 'indexed',
    sources: [...new Set([...(feature.sources ?? ['angular-metadata']), 'manual'])],
    documentation: [...(feature.documentation ?? []), ...documentation.get(feature.id)],
  } : feature);
  const approvedReferences = [...documentation.values()].flat().slice(0, 200);
  const manualEntry = { ...manualFeature, kind: 'feature', status: 'indexed', sources: ['manual'],
    ...(approvedReferences.length ? { documentation: approvedReferences } : {}) };
  const combined = [...features, manualEntry];
  const status = (value) => combined.filter((feature) => feature.status === value).length;
  const revision = `${knowledge.index?.revision ?? knowledge.version}-${manualIndex.revision.slice(0, 12)}`;
  return { ...knowledge, version: `${knowledge.version}-manual-${manualIndex.revision.slice(0, 12)}`,
    features: combined, index: { revision,
      sourceRevisions: { ...(knowledge.index?.sourceRevisions ?? {}), manual: manualIndex.revision },
      discovered: status('discovered'), indexed: status('indexed'), verified: status('verified'),
      restricted: knowledge.index?.restricted ?? 0, unavailable: status('unavailable') } };
}

export function createProjectAssistant(options, openAI) {
  const { authenticate, allowFeature, sanitizeQuestion } = options;
  if ([authenticate, allowFeature, sanitizeQuestion].some((callback) => typeof callback !== 'function'))
    throw new Error('Project discovery requires host authentication, feature access and question sanitization.');
  const endpoint = (options.apiEndpoint ?? '/api/navigator').replace(/\/$/, '');
  if (!/^(?:\/[a-zA-Z0-9_-]+)+$/.test(endpoint))
    throw new Error('Navigator requires a same-origin API path.');
  const applicationName = options.applicationName?.trim();
  if (!applicationName || applicationName.length > 120)
    throw new Error('Project discovery requires a short application name.');
  const discovery = createNavigatorProjectDiscovery({ projectRoot: options.projectRoot });
  const authorizedDiscovery = {
    invalidate: () => discovery.invalidate(),
    loadKnowledge: (caller, signal) =>
      discovery.loadKnowledge((feature, cancel) => allowFeature(feature, caller, cancel), signal),
  };
  const manual = options.knowledge && createManualKnowledge(options.knowledge);

  return {
    discovery: authorizedDiscovery,
    async prepare(signal) {
      const started = performance.now();
      const result = await manual?.prepare(signal);
      return { manualSections: result?.sections ?? 0, manualRevision: result?.revision,
        elapsedMs: performance.now() - started };
    },
    async handle(request) {
      const path = new URL(request.url).pathname;
      if (!path.startsWith(endpoint + '/')) return reply({ code: 'NAVIGATOR_NOT_FOUND' }, 404);
      const route = path.slice(endpoint.length + 1);
      if (
        !['knowledge', 'explain', 'speech', 'transcribe', 'demo'].includes(route) ||
        (route === 'demo' && !options.allowDemo) ||
        (route === 'speech' && !options.approveNarration && !options.allowDemo) ||
        (route === 'transcribe' && !options.allowTranscription)
      ) return reply({ code: 'NAVIGATOR_NOT_FOUND' }, 404);
      if (request.method !== (route === 'knowledge' ? 'GET' : 'POST'))
        return reply({ code: 'NAVIGATOR_METHOD_NOT_ALLOWED' }, 405);
      const site = request.headers.get('sec-fetch-site');
      if (site === 'cross-site' || site === 'same-site')
        return reply({ code: 'NAVIGATOR_FORBIDDEN' }, 403);

      const signal = request.signal;
      try {
        const caller = await authenticate(request, signal);
        if (caller == null || caller === false) return reply({ code: 'NAVIGATOR_SIGN_IN' }, 401);
        signal.throwIfAborted();
        const load = () => authorizedDiscovery.loadKnowledge(caller, signal);
        if (route === 'knowledge') {
          const [base, manualIndex] = await Promise.all([load(), manual?.index(signal).catch(() => undefined)]);
          const knowledge = manualIndex ? withManualIndex(base, manualIndex) : base;
          const automaticDemo = await options.allowDemo?.(caller, request) === true;
          return reply({ ...knowledge,
            ...(automaticDemo ? { automaticDemo } : {}),
            ...(manual ? { manualKnowledge: true,
              ...(!manualIndex ? { features: [...knowledge.features, manualFeature] } : {}) } : {}),
          });
        }

        const contentType = request.headers.get('content-type') ?? '';
        if (route === 'transcribe') {
          if ((await options.allowTranscription(caller, signal)) !== true)
            return reply({ code: 'NAVIGATOR_FORBIDDEN' }, 403);
          if (!/^multipart\/form-data\s*;/i.test(contentType))
            return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
          let recording;
          try {
            const bytes = await readBody(request, maxAudioBodyBytes);
            const form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
            recording = form.get('audio');
          } catch (error) {
            if (error === tooLarge) throw error;
            return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
          }
          if (!(recording instanceof Blob) || !recording.size || recording.size > 4 * 1024 * 1024)
            return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
          const transcript = await openAI().transcribe(recording, signal);
          if (!transcript) return reply({ code: 'NAVIGATOR_NO_SPEECH' }, 422);
          if (privateQuestion.test(transcript))
            return reply({ code: 'NAVIGATOR_PRIVATE_QUESTION' }, 400);
          const safe = await sanitizeQuestion(transcript, caller, signal, 'transcribe');
          return typeof safe === 'string' && safe.trim() && !privateQuestion.test(safe)
            ? reply({ text: safe.trim().slice(0, 500) })
            : reply({ code: 'NAVIGATOR_UNMATCHED_TRANSCRIPT' }, 422);
        }

        if (!/^application\/json(?:\s*;|$)/i.test(contentType))
          return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
        const bytes = await readBody(request, maxJsonBytes);
        let input;
        try {
          input = JSON.parse(await bytes.text());
        } catch {
          return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
        }
        if (route === 'speech') {
          const text = input?.text;
          if (typeof text !== 'string' || !text.trim() || text.length > 2500 || privateQuestion.test(text))
            return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
          const approved = await options.approveNarration?.(text, caller, signal);
          if (approved !== true && !(await options.allowDemo?.(caller, request) === true && mayNarrateDemo(text, await load())))
            return reply({ code: 'NAVIGATOR_FORBIDDEN' }, 403);
          return await openAI().speech(text, signal);
        }

        if (typeof input?.request !== 'string' || !input.request.trim() || input.request.length > 500 ||
            input.selectedWorkflow != null)
          return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
        if (privateQuestion.test(input.request)) return reply({ code: 'NAVIGATOR_PRIVATE_QUESTION' }, 400);
        const knowledge = await load();
        const activeModule = route === 'explain' ? helpModule(input, knowledge) : undefined;
        const manualOverview = route === 'explain' && wantsManualOverview(input.request);
        let approved = await sanitizeQuestion(input.request, caller, signal, undefined, { knowledge, module: activeModule });
        let manualSections;
        if (route === 'explain' && manual && (typeof approved === 'string' || approved === undefined)) {
          try { manualSections = await manual(`${input.request} ${approved ?? ''}`, signal, manualOverview); }
          catch {
            signal.throwIfAborted();
            return reply({ code: 'NAVIGATOR_MANUAL_UNAVAILABLE' }, 503);
          }
        }
        const manualOnly = route === 'explain' && approved === undefined && !!manualSections?.length;
        if (manualOnly) approved = `Explain the documented topic: ${manualSections[0].heading}.`;
        const documented = manualSections?.[0];
        const view = documented?.path?.at(-1);
        if (view && typeof approved === 'string' && !manualOverview &&
            !matchesManualView(view, approved) && matchesManualView(view, input.request)) {
          const target = `${view} in the documented section ${documented.heading}`;
          approved = /^where\b/i.test(approved) ? `Where is ${target}?` : `Explain ${target}.`;
        }
        if (route === 'explain' && approved === undefined)
          return reply(manualOverview && manual
            ? { intent: 'clarification', explanation: 'Which module should I cover, including its inner tabs and options?' }
            : { intent: 'unsupported', explanation: 'I could not find that feature.' });
        if (typeof approved !== 'string' || !approved.trim() || approved.length > 500 ||
            privateQuestion.test(approved))
          return reply({ code: 'NAVIGATOR_PRIVATE_QUESTION' }, 400);
        if (route === 'demo') {
          if ((await options.allowDemo(caller, request)) !== true)
            return reply({ code: 'NAVIGATOR_FORBIDDEN' }, 403);
          const feature = knowledge.features.find(({ id }) => input.featureId === id);
          if (!feature || !Array.isArray(input.controls) || input.controls.length > 48)
            return reply({ code: 'NAVIGATOR_BAD_REQUEST' }, 400);
          const controls = demoControls(input, knowledge);
          if (!controls.length) return reply({ controlId: null });
          const labels = new Set(knowledge.features.map(({ name }) => name));
          const completed = Array.isArray(input.completed) ? input.completed.slice(0, 16)
            .filter((label) => labels.has(label)) : [];
          const controlId = await openAI().pickDemoControl({ request: approved.trim(), feature: feature.name,
            controls, completed }, signal);
          const control = controls.find(({ id }) => id === controlId);
          return reply(control ? { controlId, instruction: demoInstruction[control.action](control.label) }
            : { controlId: null });
        }
        if (!knowledge.features.length && !manualSections?.length) {
          return reply({ intent: 'unsupported', explanation: 'No project features are available to explain for this account.' });
        }
        const hint = Array.isArray(input.features) && input.features.length === 1
          ? input.features[0]?.id : undefined;
        const previous = knowledge.features.find(({ id }) => id === input.previousFeatureId);
        const previousIntent = ['location', 'workflow', 'recommendation', 'explanation', 'clarification', 'unsupported']
          .includes(input.previousIntent) ? input.previousIntent : undefined;
        const manualOption = { ...manualFeature, moduleNames: [], workflows: [], hasLocation: false };
        const features = manualOnly ? [manualOption] : toProviderFeatures(knowledge, approved, hint, activeModule, previous?.id);
        if (!manualOnly && manualSections?.length) features.push(manualOption);
        const promptUnderstanding = analyzePrompt(approved, features, previous?.id);
        if (!manualSections?.length && !activeModule && !previous && promptUnderstanding.clarificationRequired) {
          const alternatives = promptUnderstanding.alternatives.flatMap((id) =>
            features.find((feature) => feature.id === id)?.name ?? []).slice(0, 3);
          if (alternatives.length > 1)
            return reply({ intent: 'clarification', explanation: `Did you mean ${alternatives.join(' or ')}?` });
        }
        let decision;
        try {
          decision = await openAI().explain({
            request: approved.trim(),
            applicationName,
            applicationDescription: 'Help users learn how to use the app. Base your answers on the supplied product information.',
            catalogueVersion: knowledge.version,
            mode: 'demo',
            context: activeModule ? { moduleName: activeModule.name } : {},
            previousFeatureId: previous?.id,
            previousIntent,
            promptUnderstanding,
            manualSections: manualSections?.map(({ heading, text }) => ({ heading, text })),
            manualOverview,
            features,
          }, signal);
        } catch (error) {
          signal.throwIfAborted();
          if (noFallbackProviderCodes.has(error?.code)) throw error;
          decision = localExplanation(features, approved, manualSections, manualOverview);
          if (!decision) throw error;
        }
        if (decision.intent === 'clarification' && promptUnderstanding.featureId) {
          const understood = features.find(({ id }) => id === promptUnderstanding.featureId);
          if (understood) decision = {
            intent: 'explanation', featureId: understood.id, explanation: understood.description,
          };
        }
        return reply(manualSections?.length && decision.explanation &&
          (decision.intent === 'explanation' || decision.intent === 'recommendation') ? {
          ...decision, manualGrounded: true, manualTopic: manualSections[0].heading,
          manualSources: manualSections.map(({ heading }) => heading),
          manualPath: manualSections[0].path ?? [],
          ...(decision.featureId === manualFeature.id && decision.intent === 'explanation' ? { intent: 'recommendation' } : {}),
        } : decision);
      } catch (error) {
        if (error === tooLarge) return reply({ code: 'NAVIGATOR_REQUEST_TOO_LARGE' }, 413);
        if (signal.aborted) return reply({ code: 'NAVIGATOR_REQUEST_CANCELLED' }, 400);
        if (providerCodes.has(error?.code)) {
          const status = ['NAVIGATOR_RATE_LIMIT', 'NAVIGATOR_BUDGET_EXCEEDED'].includes(error.code)
            ? 429 : 503;
          return reply({ code: error.code }, status);
        }
        return reply({ code: 'NAVIGATOR_UNAVAILABLE' }, 503);
      }
    },
  };
}
