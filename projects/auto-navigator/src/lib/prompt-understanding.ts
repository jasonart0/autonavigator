import type { NavigatorFeature, NavigatorIntent, NavigatorWorkflow } from './contracts';

export type NavigatorPromptLanguage = 'english' | 'urdu' | 'roman-urdu' | 'mixed';
export type NavigatorPromptIntent =
  'feature' | 'workflow' | 'location' | 'explanation' | 'recommendation' | 'test' | 'unknown';

export interface NavigatorPromptCandidate {
  featureId: string;
  confidence: number;
  score: number;
  matchedTerms: readonly string[];
}

export interface NavigatorPromptUnderstanding {
  normalized: string;
  language: NavigatorPromptLanguage;
  intent: NavigatorPromptIntent;
  confidence: number;
  featureId?: string;
  workflowId?: string;
  alternatives: readonly string[];
  clarificationRequired: boolean;
  candidates: readonly NavigatorPromptCandidate[];
}

const concepts: Readonly<Record<string, readonly string[]>> = {
  patient: ['patient', 'patients', 'pashent', 'pasent', 'peshent', 'mareez', 'mareezon', 'مریض', 'مریضوں'],
  form: ['form', 'forms', 'farms', 'فارم', 'فارمز'],
  appointment: ['appointment', 'appointments', 'apointment', 'apointments', 'appt', 'mulaqat', 'ملاقات', 'اپائنٹمنٹ'],
  create: ['create', 'add', 'make', 'new', 'banao', 'banaow', 'banow', 'banay', 'banana', 'بنائیں', 'بنانا'],
  how: ['how', 'kesy', 'kese', 'kaise', 'kesay', 'کیسے'],
  show: ['show', 'demo', 'demonstrate', 'dikhao', 'dikhayen', 'دکھاؤ', 'دکھائیں'],
  explain: ['explain', 'tell', 'samjhao', 'samjhayen', 'سمجھاؤ', 'بتائیں'],
  doctor: ['doctor', 'doctors', 'dr', 'ڈاکٹر'],
  note: ['note', 'notes', 'clinical-note', 'نوٹ', 'نوٹس'],
  automatic: ['automatic', 'automatically', 'automate', 'auto', 'khudkar', 'khud', 'خودکار'],
  scribe: ['scribe', 'scrib', 'scribee', 'سکرائب'],
  engagement: ['engagement', 'engage', 'interaction', 'رابطہ'],
  test: ['test', 'testing', 'verify', 'validate', 'check', 'qa', 'آزمائیں', 'جانچ'],
  all: ['all', 'every', 'complete', 'full', 'sab', 'saray', 'saare', 'tamam', 'سب', 'تمام'],
  module: ['module', 'modules', 'section', 'area', 'ماڈیول'],
  open: ['open', 'goto', 'navigate', 'کھولیں'],
  where: ['where', 'kahan', 'kaha', 'kidhar', 'کہاں'],
  problem: ['problem', 'issue', 'difficulty', 'help', 'masla', 'mushkil', 'مسئلہ', 'مشکل'],
};

const canonical = new Map<string, string>();
for (const [meaning, variants] of Object.entries(concepts))
  for (const variant of variants) canonical.set(variant, meaning);

const grammar = new Set([
  'a', 'an', 'the', 'i', 'me', 'my', 'you', 'please', 'can', 'could', 'would', 'do', 'does',
  'is', 'are', 'to', 'of', 'for', 'in', 'on', 'with', 'this', 'that', 'it', 'feature',
  'ka', 'ke', 'ki', 'ko', 'mein', 'main', 'se', 'aur', 'ya', 'mujhe', 'mujhay', 'mera',
  'ye', 'yeh', 'wo', 'woh', 'isko', 'usko', 'karo', 'do', 'hai', 'hain', 'ہै', 'ہے', 'کو',
]);
const actionTerms = new Set(['create', 'how', 'show', 'explain', 'test', 'all', 'open', 'where', 'problem']);
const contextual = new Set(['it', 'this', 'that', 'ye', 'yeh', 'isko', 'usko', 'same']);

function rawTokens(value: string): string[] {
  return value.normalize('NFKC').toLowerCase().replace(/[’'۔،؟]/g, ' ')
    .match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

function editDistance(left: string, right: string): number {
  if (left === right) return 0;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = [row];
    for (let column = 1; column <= right.length; column++)
      current[column] = Math.min(current[column - 1] + 1, previous[column] + 1,
        previous[column - 1] + Number(left[row - 1] !== right[column - 1]));
    previous = current;
  }
  return previous[right.length];
}

function canonicalToken(token: string): string {
  const known = canonical.get(token);
  if (known) return known;
  if (token.length < 4) return token;
  let match: string | undefined;
  let distance = 3;
  for (const [variant, meaning] of canonical) {
    if (variant.length < 4 || Math.abs(variant.length - token.length) > 2) continue;
    const next = editDistance(token, variant);
    const limit = Math.max(1, Math.floor(Math.max(token.length, variant.length) / 4));
    if (next <= limit && next < distance) { match = meaning; distance = next; }
  }
  return match ?? (token.length > 4 ? token.replace(/s$/, '') : token);
}

export function navigatorPromptTokens(value: string): string[] {
  return rawTokens(value).map(canonicalToken);
}

export function normalizeNavigatorPrompt(value: string): string {
  return navigatorPromptTokens(value).join(' ');
}

function language(value: string): NavigatorPromptLanguage {
  const urdu = /[\u0600-\u06ff]/u.test(value);
  const romanWords = new Set(['kesy', 'kese', 'kaise', 'dikhao', 'banao', 'banow', 'mareez', 'mujhe', 'mujhay', 'ka', 'ke', 'ki']);
  const roman = rawTokens(value).some((token) => romanWords.has(token));
  const english = rawTokens(value).some((token) => /^[a-z]+$/.test(token) && !grammar.has(token) && !romanWords.has(token));
  return urdu && (roman || english) ? 'mixed' : urdu ? 'urdu' : roman && english ? 'mixed' : roman ? 'roman-urdu' : 'english';
}

export function classifyNavigatorPrompt(value: string): NavigatorPromptIntent {
  const tokens = new Set(navigatorPromptTokens(value));
  if (tokens.has('test')) return 'test';
  if (tokens.has('where') || tokens.has('open')) return 'location';
  if (tokens.has('problem') || tokens.has('automatic')) return 'recommendation';
  if (tokens.has('create')) return 'workflow';
  if (tokens.has('how') || tokens.has('explain')) return 'explanation';
  return [...tokens].some((token) => !grammar.has(token) && !actionTerms.has(token)) ? 'feature' : 'unknown';
}

function similarity(query: string, candidate: string): number {
  if (query === candidate) return 1;
  if (query.length < 3 || candidate.length < 3) return 0;
  if (query.length >= 4 && (query.startsWith(candidate) || candidate.startsWith(query))) return .86;
  const longest = Math.max(query.length, candidate.length);
  const distance = editDistance(query, candidate);
  return distance <= Math.max(1, Math.floor(longest / 4)) ? 1 - distance / longest : 0;
}

function workflowText(workflow: NavigatorWorkflow): string[] {
  return [workflow.name ?? '', workflow.description, ...workflow.steps.map(({ instruction }) => instruction)];
}

export function rankNavigatorFeatures(
  value: string,
  features: readonly NavigatorFeature[],
  previousFeatureId?: string,
): NavigatorPromptCandidate[] {
  const raw = rawTokens(value);
  const tokens = navigatorPromptTokens(value);
  const meaningful = [...new Set(tokens.filter((token) => !grammar.has(token) && !actionTerms.has(token)))];
  const followUp = raw.some((token) => contextual.has(token)) || meaningful.length === 0;
  return features.map((feature) => {
    const fields: [string[], number][] = [
      [[feature.name], 12],
      [[...(feature.keywords ?? [])], 10],
      [[feature.benefit ?? ''], 6],
      [[feature.description], 5],
      [[...(feature.options ?? []), ...(feature.limitations ?? [])], 3],
      [[...(feature.workflows ?? []).flatMap(workflowText)], 7],
    ];
    const normalizedFields = fields.map(([values, weight]) => [
      [...new Set(values.flatMap(navigatorPromptTokens))], weight,
    ] as const);
    const phrase = normalizeNavigatorPrompt(value);
    const exact = [feature.name, ...(feature.keywords ?? [])]
      .map(normalizeNavigatorPrompt).some((name) => name && (` ${phrase} `.includes(` ${name} `) || phrase === name));
    let score = exact ? 80 : 0;
    const matched: string[] = [];
    for (const term of meaningful) {
      let best = 0;
      for (const [candidateTokens, weight] of normalizedFields)
        for (const candidate of candidateTokens) best = Math.max(best, similarity(term, candidate) * weight);
      if (best >= 2.5) { score += best; matched.push(term); }
    }
    const contextualMatch = followUp && feature.id === previousFeatureId;
    if (contextualMatch) score += 55;
    const coverage = meaningful.length ? matched.length / meaningful.length : Number(feature.id === previousFeatureId);
    const confidence = Math.min(.99, exact ? .96 : contextualMatch ? .9 :
      coverage * .68 + Math.min(score, 60) / 200);
    return { featureId: feature.id, score, confidence, matchedTerms: matched };
  }).filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || right.confidence - left.confidence)
    .slice(0, 60);
}

export function understandNavigatorPrompt(
  value: string,
  features: readonly NavigatorFeature[],
  previousFeatureId?: string,
): NavigatorPromptUnderstanding {
  const candidates = rankNavigatorFeatures(value, features, previousFeatureId);
  const [first, second] = candidates;
  const margin = first ? first.confidence - (second?.confidence ?? 0) : 0;
  const clear = !!first && (first.confidence >= .72 || (first.confidence >= .55 && margin >= .16));
  const ambiguous = !!first && !!second && first.confidence >= .48 && second.confidence >= .48 && margin < .16;
  const feature = clear && !ambiguous ? features.find(({ id }) => id === first.featureId) : undefined;
  const intent = classifyNavigatorPrompt(value);
  const workflow = feature && ['workflow', 'test'].includes(intent) && feature.workflows?.length === 1
    ? feature.workflows[0] : undefined;
  return {
    normalized: normalizeNavigatorPrompt(value), language: language(value), intent,
    confidence: first?.confidence ?? 0,
    featureId: feature?.id, workflowId: workflow?.id,
    alternatives: ambiguous ? candidates.slice(0, 3).map(({ featureId }) => featureId) : [],
    clarificationRequired: ambiguous,
    candidates,
  };
}

export function navigatorIntent(value: NavigatorPromptIntent): NavigatorIntent {
  if (value === 'location') return 'location';
  if (value === 'recommendation') return 'recommendation';
  if (value === 'workflow' || value === 'test') return 'workflow';
  return value === 'unknown' ? 'clarification' : 'explanation';
}
