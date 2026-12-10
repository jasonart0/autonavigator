import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { promptTokens } from './prompt-understanding.mjs';

const common = new Set('a an the of in within how to do does i is it for and show me explain use work works can you please what where all every inner deep nested full complete feature features tab tabs option options section sections module modules available detail details demo demonstrate through overview ka ke ki mein andr andar dikhao karo kahan kaha kidhar kese kaise sab sare saare tamam'.split(' '));
const tokens = (text) => promptTokens(text.toLowerCase()
  .replace(/\b[a-z](?:\.[a-z]){2,}\b/g, (value) => value.replace(/\./g, '')));
const searchTokens = (text) => tokens(text).filter((word) => word.length > 1 && !common.has(word))
  .map((word) => /^(?:add|adding|create|creating|new)$/.test(word) ? 'create' : word.length > 4 ? word.replace(/s$/, '') : word);
const terms = (text) => new Set(searchTokens(text));

function differsByOne(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  const offset = [...left].findIndex((char, index) => char !== right[index]);
  if (offset < 0) return right.length === left.length + 1;
  return left.slice(offset + Number(left.length >= right.length)) ===
    right.slice(offset + Number(right.length >= left.length)) ||
    (left.length === right.length && left[offset] === right[offset + 1] &&
      left[offset + 1] === right[offset] && left.slice(offset + 2) === right.slice(offset + 2));
}
const sensitive = /\b(?:sk-(?:proj-)?[\w-]{16,}|Bearer\s+\S+|\d{3}-\d{2}-\d{4}\b)|[\w.+-]+@[\w.-]+\.\w+/i;

export const manualFeature = { id: 'navigator-manual-help', name: 'User Manual',
  description: 'Product guidance from the host application manual.' };

/** Scope signals only. The raw question stays on the host. */
export function wantsManualOverview(question) {
  return /\b(?:all|every|full|complete|deep|in-depth|overview)\b/i.test(question) ||
    /\b(?:inner|nested|sab|sare|saare|tamam)\s+(?:tabs|views|sections|modules|options|features)\b/i.test(question);
}

const words = (value) => ' ' + tokens(value).join(' ') + ' ';
const namedViews = (text) => [...text.matchAll(/^\d+\.\s+([^\n]{2,80}?)\s+[-–—]\s+/gm)]
  .map((match) => match[1].replace(/[*`]/g, '').trim()).filter((label) => words(label) !== '  ');

export function matchesManualView(label, question) {
  const labelTerms = searchTokens(label);
  return !!labelTerms.length && (words(question).includes(words(label)) ||
    (labelTerms.length === 1 && labelTerms[0].length >= 5 &&
      searchTokens(question).some((term) => differsByOne(term, labelTerms[0]))));
}

export function manualNavigation(text, question = '') {
  const path = /^[ \t]*\**(?:navigation(?: path)?|menu path):\**[ \t]*(.+)$/im.exec(text)?.[1];
  if (!path) return [];
  const labels = path.split(/>|→/).map((label) => label.replace(/[*`]/g, '').trim().slice(0, 140))
    .filter(Boolean).slice(0, 8);
  // A numbered glossary may document child views under a shared path.
  const items = namedViews(text).filter((label) => matchesManualView(label, question));
  const matches = [...new Set(items)].filter((label) => !items.some((other) =>
    other !== label && words(other).includes(words(label))));
  const [child] = matches;
  if (labels.length < 8 && matches.length === 1 && !labels.some((label) => words(label) === words(child)))
    labels.push(child);
  return labels;
}

function index(markdown) {
  const sections = [];
  const parents = [];
  let section;
  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) { fenced = !fenced; continue; }
    if (fenced || sensitive.test(line)) continue;
    const match = /^(#{2,6})\s+(.+)$/.exec(line);
    if (match) {
      const level = match[1].length;
      const heading = match[2].trim();
      while (parents.at(-1)?.level >= level) parents.pop();
      sections.push(section = { heading, parents: parents.map((item) => item.heading), lines: [] });
      parents.push({ heading, level });
    } else if (section && line.trim()) {
      const text = line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').trim();
      if (text) section.lines.push(text);
    }
  }
  return sections.filter(({ lines }) => lines.length).map(({ heading, parents, lines }, position) => {
    const text = lines.join('\n');
    return { heading, parents, text, position, titleTerms: terms(heading), parentTerms: terms(parents.join(' ')),
      bodyTerms: terms(text), views: namedViews(text).filter((label) => terms(label).size).map(words) };
  });
}

/** Index a host-owned educational manual. Paths and model responses never come from the browser. */
export function createManualKnowledge({ source, autoRefresh = true }) {
  let cached;
  let pending;
  async function load() {
    if (cached && !autoRefresh) return cached.sections;
    if (pending) return pending;
    pending = (async () => {
      const file = await stat(source);
      if (!file.isFile() || file.size > 2 * 1024 * 1024) throw new Error('Invalid Navigator manual size.');
      const stamp = `${file.mtimeMs}:${file.size}`;
      if (cached?.stamp === stamp) return cached.sections;
      const content = await readFile(source, 'utf8');
      const hash = createHash('sha256').update(content).digest('hex');
      const sections = cached?.hash === hash ? cached.sections : index(content);
      cached = { stamp, hash, sections };
      return sections;
    })();
    try { return await pending; } finally { pending = undefined; }
  }

  const search = async (question, signal, overview = wantsManualOverview(question)) => {
    signal.throwIfAborted();
    const requested = terms(question);
    if (!requested.size) return [];
    const sections = await load();
    signal.throwIfAborted();
    const titleWords = new Set(sections.flatMap(({ titleTerms }) => [...titleTerms]));
    const query = new Set([...requested].map((word) => {
      if (word.length < 5 || titleWords.has(word) || sections.some(({ bodyTerms }) => bodyTerms.has(word))) return word;
      const matches = [...titleWords].filter((candidate) => differsByOne(word, candidate));
      return matches.length === 1 ? matches[0] : word;
    }));
    const titleFrequency = [...query].map((term) => ({ term,
      count: sections.filter(({ titleTerms }) => titleTerms.has(term)).length,
    })).filter(({ count }) => count > 0).sort((a, b) => a.count - b.count);
    const focus = overview ? titleFrequency[0]?.term : undefined;
    const structural = /\b(?:overview|modules?|tabs?|sections?|setting[s]?|panels?)\b/i;
    const request = words(question);
    const phrase = [...query].join(' ');
    const ranked = sections.filter(({ titleTerms, parentTerms }) => !focus || titleTerms.has(focus) || parentTerms.has(focus))
      .flatMap(({ heading, text, position, titleTerms, parentTerms, bodyTerms, views }) => {
        const headingHits = [...query].filter((term) => titleTerms.has(term) || parentTerms.has(term));
        const named = views.some((label) => request.includes(label) || matchesManualView(label, question));
        const shared = [...query].filter((term) => titleTerms.has(term) || parentTerms.has(term) || bodyTerms.has(term));
        const exactHitsRequired = Math.min(query.size, 2) - Number(named);
        if ((!headingHits.length && !named) || shared.length < exactHitsRequired) return [];
        if (query.size > 1 && headingHits.length < 2 && !named && !(focus && structural.test(heading)) &&
            !` ${searchTokens(text).join(' ')} `.includes(` ${phrase} `)) return [];
        const score = shared.reduce((total, term) => total +
          (titleTerms.has(term) ? 5 : parentTerms.has(term) ? 3 : 1), 0) +
          (named ? 8 : 0) + (focus && structural.test(heading) ? 7 : 0) +
          (query.size > 1 && ` ${[...titleTerms].join(' ')} `.includes(` ${phrase} `) ? 8 : 0);
        return [{ heading, text, position, score }];
      }).sort((a, b) => b.score - a.score || a.position - b.position)
      .slice(0, overview ? 12 : 3);
    const [lead, ...related] = ranked;
    const selected = overview && lead ? [lead, ...related.sort((a, b) => a.position - b.position)] : ranked;
    return selected.map(({ heading, text }, index) => {
      const path = index === 0 ? manualNavigation(text, question) : [];
      return { heading: heading.slice(0, 140), text: text.slice(0, overview ? 650 : 1200),
        ...(path.length ? { path } : {}) };
    });
  };
  search.prepare = async (signal) => {
    signal?.throwIfAborted();
    const sections = await load();
    signal?.throwIfAborted();
    return { sections: sections.length, revision: cached.hash };
  };
  /** Safe title-only references for the project index. Manual body text remains backend-only. */
  search.index = async (signal) => {
    signal?.throwIfAborted();
    const sections = await load();
    signal?.throwIfAborted();
    return { revision: cached.hash, references: sections.slice(0, 2_000).map(({ heading, parents, position }) => ({
      id: `manual-${createHash('sha256').update(`${position}\0${parents.join('/')}\0${heading}`).digest('hex').slice(0, 20)}`,
      title: heading.slice(0, 140),
      ...(parents.length ? { section: parents.join(' > ').slice(0, 140) } : {}),
      source: 'manual',
    })) };
  };
  return search;
}
