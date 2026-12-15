const concepts = {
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
const canonical = new Map(Object.entries(concepts).flatMap(([meaning, variants]) =>
  variants.map((variant) => [variant, meaning])));
const grammar = new Set('a an the i me my you please can could would do does is are to of for in on with this that it feature ka ke ki ko mein main se aur ya mujhe mujhay mera ye yeh wo woh isko usko karo hai hain ہے کو'.split(' '));
const actions = new Set(['create', 'how', 'show', 'explain', 'test', 'all', 'open', 'where', 'problem']);
const contextual = new Set(['it', 'this', 'that', 'ye', 'yeh', 'isko', 'usko', 'same']);

const rawTokens = (value) => value.normalize('NFKC').toLowerCase().replace(/[’'۔،؟]/g, ' ')
  .match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

function distance(left, right) {
  if (left === right) return 0;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = [row];
    for (let column = 1; column <= right.length; column++) current[column] = Math.min(
      current[column - 1] + 1, previous[column] + 1,
      previous[column - 1] + Number(left[row - 1] !== right[column - 1]));
    previous = current;
  }
  return previous[right.length];
}

function canonicalToken(token) {
  if (canonical.has(token)) return canonical.get(token);
  if (token.length < 4) return token;
  let result;
  let best = 3;
  for (const [variant, meaning] of canonical) {
    if (variant.length < 4 || Math.abs(variant.length - token.length) > 2) continue;
    const next = distance(token, variant);
    if (next <= Math.max(1, Math.floor(Math.max(token.length, variant.length) / 4)) && next < best)
      [result, best] = [meaning, next];
  }
  return result ?? (token.length > 4 ? token.replace(/s$/, '') : token);
}

export const promptTokens = (value) => rawTokens(value).map(canonicalToken);
export const normalizePrompt = (value) => promptTokens(value).join(' ');

function similarity(left, right) {
  if (left === right) return 1;
  if (left.length < 3 || right.length < 3) return 0;
  if (left.length >= 4 && (left.startsWith(right) || right.startsWith(left))) return .86;
  const longest = Math.max(left.length, right.length);
  const edit = distance(left, right);
  return edit <= Math.max(1, Math.floor(longest / 4)) ? 1 - edit / longest : 0;
}

function intent(tokens) {
  const terms = new Set(tokens);
  if (terms.has('test')) return 'test';
  if (terms.has('where') || terms.has('open')) return 'location';
  if (terms.has('problem') || terms.has('automatic')) return 'recommendation';
  if (terms.has('create')) return 'workflow';
  if (terms.has('how') || terms.has('explain')) return 'explanation';
  return [...terms].some((term) => !grammar.has(term) && !actions.has(term)) ? 'feature' : 'unknown';
}

function language(value) {
  const raw = rawTokens(value);
  const romanWords = new Set(['kesy', 'kese', 'kaise', 'dikhao', 'banao', 'banow', 'mareez', 'mujhe', 'mujhay', 'ka', 'ke', 'ki']);
  const urdu = /[\u0600-\u06ff]/u.test(value);
  const roman = raw.some((word) => romanWords.has(word));
  const english = raw.some((word) => /^[a-z]+$/.test(word) && !grammar.has(word) && !romanWords.has(word));
  return urdu && (roman || english) ? 'mixed' : urdu ? 'urdu' : roman && english ? 'mixed' : roman ? 'roman-urdu' : 'english';
}

export function rankPromptFeatures(value, features, previousFeatureId) {
  const raw = rawTokens(value);
  const tokens = promptTokens(value);
  const query = [...new Set(tokens.filter((term) => !grammar.has(term) && !actions.has(term)))];
  const followUp = raw.some((term) => contextual.has(term)) || !query.length;
  return features.map((feature) => {
    const fields = [
      [[feature.name], 12], [feature.keywords ?? [], 10], [feature.moduleNames ?? [], 8],
      [feature.sourceParents ?? [], 7], [[feature.benefit ?? ''], 6], [[feature.description ?? ''], 5],
      [[...(feature.options ?? []), ...(feature.limitations ?? [])], 3],
      [[...(feature.workflows ?? []).flatMap((workflow) => [workflow.name ?? '', workflow.description ?? '', ...(workflow.instructions ?? [])])], 7],
    ].map(([values, weight]) => [[...new Set(values.flatMap(promptTokens))], weight]);
    const phrase = normalizePrompt(value);
    const exact = [feature.name, ...(feature.keywords ?? [])].map(normalizePrompt)
      .some((name) => name && (` ${phrase} `.includes(` ${name} `) || phrase === name));
    let score = exact ? 80 : 0;
    const matchedTerms = [];
    for (const term of query) {
      let best = 0;
      for (const [candidateTokens, weight] of fields)
        for (const candidate of candidateTokens) best = Math.max(best, similarity(term, candidate) * weight);
      if (best >= 2.5) { score += best; matchedTerms.push(term); }
    }
    const contextualMatch = followUp && feature.id === previousFeatureId;
    if (contextualMatch) score += 55;
    const coverage = query.length ? matchedTerms.length / query.length : Number(feature.id === previousFeatureId);
    const confidence = Math.min(.99, exact ? .96 : contextualMatch ? .9 :
      coverage * .68 + Math.min(score, 60) / 200);
    return { featureId: feature.id, score, confidence, matchedTerms };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || b.confidence - a.confidence).slice(0, 60);
}

export function analyzePrompt(value, features, previousFeatureId) {
  const candidates = rankPromptFeatures(value, features, previousFeatureId);
  const [first, second] = candidates;
  const margin = first ? first.confidence - (second?.confidence ?? 0) : 0;
  const clear = !!first && (first.confidence >= .72 || (first.confidence >= .55 && margin >= .16));
  const firstName = first && features.find(({ id }) => id === first.featureId)?.name;
  const secondName = second && features.find(({ id }) => id === second.featureId)?.name;
  const materiallyDifferent = !!firstName && !!secondName && normalizePrompt(firstName) !== normalizePrompt(secondName);
  const ambiguous = materiallyDifferent && !!first && !!second && first.confidence >= .48 &&
    second.confidence >= .48 && margin < .16;
  return {
    normalized: normalizePrompt(value), language: language(value), intent: intent(promptTokens(value)),
    confidence: first?.confidence ?? 0,
    ...((clear && !ambiguous) ? { featureId: first.featureId } : {}),
    alternatives: ambiguous ? candidates.slice(0, 3).map(({ featureId }) => featureId) : [],
    clarificationRequired: ambiguous, candidates,
  };
}
