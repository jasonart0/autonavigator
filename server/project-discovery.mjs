import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

const scanTtlMs = 30_000;
const maxFileBytes = 256 * 1024;
const maxTotalBytes = 64 * 1024 * 1024;
const maxDirectoryEntries = 40_000;
const maxFeatures = 4_000;
const sourceFile = /(?:\.component|\.page|\.module|\.routes|[-.]routing(?:\.module)?)\.ts$/i;
const routeFile = /(?:\.routes|[-.]routing(?:\.module)?)\.ts$/i;
const excludedDirectory = /^(?:\..*|node_modules|environments?|config|scripts?|tools?|dist|coverage|assets|examples?|samples?|__tests__|tests?|fixtures?|mocks?|secrets?)$/i;
const directoryName = /^[a-z][a-z0-9_-]{0,63}$/i;
const excludedWords = /\b(?:password|passphrase|credentials?|secrets?|api key|access token|private key|mrn)\b/i;
const abbreviations = new Set(['ai', 'api', 'crm', 'ehr', 'emr', 'erp', 'hipaa', 'hr', 'id', 'pdf', 'qr', 'qa', 'ui', 'url', 'ux']);

function publicLabel(value) {
  const name = value.trim().replace(/\s+/g, ' ').replace(/\s*[:*]+$/, '');
  if (name.length > 90 || name.split(' ').length > 9 ||
      !/^\p{L}[\p{L}\p{M}\d &'’-]*$/u.test(name) || /\d{3}/.test(name) ||
      excludedWords.test(name)) return;
  return name;
}

function identifierLabel(value) {
  const words = value.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .trim().split(/\s+/);
  return publicLabel(words.map((word) => abbreviations.has(word.toLowerCase())
    ? word.toUpperCase()
    : word.charAt(0).toUpperCase() + word.slice(1)).join(' '));
}

function idFor(kind, key, name) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 38) || 'feature';
  const suffix = createHash('sha256').update(kind).update('\0').update(key).digest('hex').slice(0, 16);
  return `${kind === 'area' ? 'module-' : ''}project-${slug}-${suffix}`;
}

function within(root, path) {
  const remainder = relative(root, path);
  return remainder !== '..' && !remainder.startsWith(`..${sep}`) && !isAbsolute(remainder);
}

function sourceTokens(text) {
  const lexeme = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[A-Za-z_$][\w$]*|[@(),:{};\[\]]/g;
  return (text.match(lexeme) ?? []).filter((token) => !token.startsWith('/'));
}

function declaredComponents(tokens) {
  const declarations = [];
  for (let i = 0; i < tokens.length - 2; i++) {
    if (tokens[i] !== '@' || !['Component', 'NgModule'].includes(tokens[i + 1]) || tokens[i + 2] !== '(')
      continue;
    const kind = tokens[i + 1] === 'Component' ? 'component' : 'module';
    let level = 1;
    let end = i + 3;
    for (; level > 0 && end < tokens.length; end++) {
      if (tokens[end] === '(') level++;
      if (tokens[end] === ')') level--;
    }
    const metadata = {};
    if (kind === 'component') {
      let depth = 0;
      for (let index = i + 3; index < end - 1; index++) {
        const key = tokens[index];
        if (['{', '(', '['].includes(key)) depth++;
        if (['}', ')', ']'].includes(key)) depth--;
        if (depth !== 1 || !['selector', 'template', 'templateUrl'].includes(key) || tokens[index + 1] !== ':')
          continue;
        const value = tokens[index + 2];
        if (value && /^(['"`])[\s\S]*\1$/.test(value) && !value.includes('${'))
          metadata[key] = value.slice(1, -1);
      }
    }
    while (['export', 'default', 'abstract'].includes(tokens[end])) end++;
    const name = tokens[end] === 'class' ? tokens[end + 1] : undefined;
    if (name && /^[A-Za-z][A-Za-z0-9_]{1,100}$/.test(name)) declarations.push({ kind, name, ...metadata });
  }
  return declarations;
}

function declaredRoutes(tokens) {
  const names = new Set();
  if (!tokens.includes("'@angular/router'") && !tokens.includes('"@angular/router"')) return names;
  for (let i = 0; i < tokens.length - 2; i++) {
    if (!['path', "'path'", '"path"'].includes(tokens[i]) || tokens[i + 1] !== ':') continue;
    const value = tokens[i + 2];
    if (!/^(?:'[a-z][a-z0-9_/-]{0,100}'|"[a-z][a-z0-9_/-]{0,100}")$/i.test(value)) continue;
    const name = value.slice(1, -1).split('/').filter(Boolean).at(-1);
    if (name) names.add(name);
  }
  return names;
}

function inspectTemplate(html) {
  const text = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const labels = new Map();
  const children = new Map();
  const list = [];
  const content = [];
  const captionTags = /^(?:button|a|label|option|h[1-6]|legend|summary|input|textarea|select|form|dialog)$/;
  for (const match of text.matchAll(/<(\/?)([a-z][\w-]*)(?=\s|\/?>)((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi)) {
    const [opening, closing, rawTag, attributes] = match;
    const tag = rawTag.toLowerCase();
    if (closing) {
      if (tag === 'li') list.pop();
      if (tag === 'ng-template') content.pop();
      continue;
    }
    const item = list.at(-1);
    const parent = content.at(-1);
    const selfClosing = opening.endsWith('/>');
    if (tag === 'li' && !selfClosing) list.push(/\bngbNavItem\b/i.test(attributes) ? {} : undefined);
    if (tag === 'ng-template' && !selfClosing)
      content.push(/\bngbNavContent\b/i.test(attributes) ? item : parent);
    if (/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(tag) && !tag.startsWith('ng-') && children.size < 120) {
      const parents = children.get(tag) ?? new Set();
      parents.add(parent);
      children.set(tag, parents);
    }
    if (!captionTags.test(tag) && !/^mat-tab$/.test(tag)) continue;
    const label = /(?:^|\s)(?:aria-label|label|placeholder)\s*=\s*(['"])([^'"<>]{1,110})\1/i.exec(attributes)?.[2];
    const end = match.index + opening.length;
    const body = captionTags.test(tag) &&
      text.slice(end, end + 500).match(/^[\s\S]*?(?=<\/(?:button|a|label|option|h[1-6]|legend|summary)\s*>)/i)?.[0];
    // Static product copy only. An interpolated caption can contain record data.
    const staticBody = body && !body.includes('{{') ? body.replace(/<[^<>]*>/g, '') : '';
    const caption = publicLabel((label ?? staticBody).replace(/&amp;/g, '&'));
    if (!caption) continue;
    const tab = tag === 'mat-tab' || /\bngbNavLink\b|(?:^|\s)role\s*=\s*['"]tab['"](?=\s|\/|$)/i.test(attributes);
    if (tab && item) item.label = caption;
    const role = /(?:^|\s)role\s*=\s*(['"])([^'"]+)\1/i.exec(attributes)?.[2]?.toLowerCase();
    const kind = tab ? 'tab' : /settings?/i.test(caption) ? 'settings' :
      role === 'menuitem' ? 'menu' : role === 'dialog' || tag === 'dialog' ? 'dialog' :
      tag === 'button' ? 'button' : tag === 'a' ? 'link' : tag === 'summary' ? 'accordion' :
      ['select', 'option'].includes(tag) || role === 'combobox' || role === 'listbox' ? 'dropdown' :
      ['input', 'textarea', 'label'].includes(tag) ? 'input' : tag === 'form' || tag === 'legend' ? 'form' : 'feature';
    if (labels.has(caption) || labels.size < 30 || (tab && labels.size < 80))
      labels.set(caption, { parent, tab: tab || labels.get(caption)?.tab, kind });
  }
  return { labels, children };
}

const sourceDescriptions = {
  area: 'an application area inferred from the Angular source layout',
  route: 'a route declared in the Angular application',
  module: 'a module declared in the Angular application',
  component: 'a component declared in the Angular application',
  label: 'a fixed label found in an Angular component template',
};

async function scanProject(projectRoot) {
  const root = await realpath(projectRoot);
  const source = join(root, 'src');
  const app = join(source, 'app');
  for (const path of [source, app]) {
    const info = await lstat(path).catch(() => undefined);
    if (!info?.isDirectory() || info.isSymbolicLink())
      throw new Error('Navigator project discovery requires a local src/app directory.');
  }
  if (!within(root, await realpath(app))) throw new Error('Navigator source is outside the project.');

  const facts = new Map();
  const areas = new Map();
  const selectors = new Map();
  const references = [];
  let entries = 0;
  let bytes = 0;
  const add = (source, key, name, areaKeys, owners = [], kind) => {
    const id = idFor(source, key, name);
    const feature = Object.freeze({
      id,
      name,
      description: `${name} is ${sourceDescriptions[source]}.`,
      source,
      kind: kind ?? (source === 'area' ? 'module' : source === 'route' || source === 'module' ? 'submodule' : 'feature'),
      status: 'discovered',
      sources: ['angular-metadata'],
    });
    facts.set(id, { feature, areaKeys, owners });
    return id;
  };

  async function readSource(candidate) {
    let file;
    try {
      const info = await lstat(candidate);
      if (!info.isFile() || info.isSymbolicLink() || info.size > maxFileBytes) return;
      const actual = await realpath(candidate);
      if (!within(app, actual)) return;
      file = await open(actual, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const opened = await file.stat();
      if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino ||
          opened.size > maxFileBytes || await realpath(candidate) !== actual) return;
      bytes += opened.size;
      if (bytes > maxTotalBytes) throw new Error('Navigator project source read limit exceeded.');
      const buffer = Buffer.alloc(opened.size);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      return buffer.toString('utf8', 0, bytesRead);
    } catch (error) {
      if (!['ENOENT', 'ELOOP', 'ENOTDIR'].includes(error.code)) throw error;
    } finally {
      await file?.close();
    }
  }

  async function visit(directory, segments = []) {
    const actual = await realpath(directory);
    if (!within(app, actual)) return;
    for await (const entry of await opendir(directory)) {
      if (++entries > maxDirectoryEntries) throw new Error('Navigator project entry limit exceeded.');
      const path = join(directory, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink() &&
          segments.length < 18 && directoryName.test(entry.name) && !excludedDirectory.test(entry.name)) {
        await visit(path, [...segments, entry.name]);
      }
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      const plainName = /^[a-z][a-z0-9_-]*\.ts$/i.test(entry.name);
      const templatePath = join(directory, entry.name.replace(/\.ts$/i, '.html'));
      const plainAngularFile = plainName && (
        entry.name.toLowerCase() === `${basename(directory)}.ts`.toLowerCase() ||
        (await lstat(templatePath).catch(() => undefined))?.isFile()
      );
      if (!sourceFile.test(entry.name) && !plainAngularFile) continue;
      const text = await readSource(path);
      if (!text) continue;
      const tokens = sourceTokens(text);
      const declarations = declaredComponents(tokens);
      const routes = routeFile.test(entry.name) ? declaredRoutes(tokens) : [];
      const areaKeys = segments.map((segment, index) => [segments.slice(0, index + 1).join('/'), segment]);
      const managedAreas = [];
      for (const [key, segment] of areaKeys) {
        const name = identifierLabel(segment);
        if (!name || /^(?:App|Main|Modules?|Components?|Controls?|Views?|Pages?|Shared|Common|Helpers?|Utilities)$/i.test(name)) continue;
        managedAreas.push(key);
        if (!areas.has(key)) areas.set(key, { name, parents: managedAreas.slice(0, -1), files: 0 });
        if (declarations.length) areas.get(key).files++;
      }
      const key = [...segments, entry.name].join('/');
      for (const route of routes) {
        const name = identifierLabel(route);
        if (name) add('route', `${key}:${route}`, name, managedAreas);
      }
      for (const { kind, name: symbol, selector, template, templateUrl } of declarations) {
        const stem = entry.name.replace(/\.(?:(?:component|page|module)\.)?ts$/i, '');
        const title = symbol.replace(/(?:Component|Page|Module)$/, '').replace(/Main$/, '');
        const name = identifierLabel(title) ?? identifierLabel(stem);
        if (!name) continue;
        const id = add(kind, `${key}:${symbol}`, name, managedAreas);
        if (kind !== 'component') continue;
        if (/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(selector ?? ''))
          selectors.set(selector, selectors.has(selector) ? null : id);
        const external = /^\.\/[a-z0-9_.-]+\.html$/i.test(templateUrl ?? '')
          ? join(directory, templateUrl) : templatePath;
        const html = template ?? await readSource(external);
        if (!html) continue;
        const { labels, children } = inspectTemplate(html);
        const labelIds = new Map();
        for (const [label, { tab, kind }] of labels) {
          const labelId = add('label', `${key}:${symbol}:${label.toLowerCase()}`, label, managedAreas, [id], kind);
          facts.get(labelId).tab = tab;
          labelIds.set(label, labelId);
        }
        for (const [label, { parent }] of labels) {
          const tab = labelIds.get(parent?.label);
          if (tab && tab !== labelIds.get(label)) facts.get(labelIds.get(label)).owners = [tab];
        }
        for (const [tag, parents] of children) for (const parent of parents)
          references.push({ tag, owner: labelIds.get(parent?.label) ?? id });
      }
    }
  }

  await visit(app);
  for (const { tag, owner } of references) {
    const child = selectors.get(tag);
    if (child && child !== owner && !facts.get(child).owners.includes(owner) && facts.get(child).owners.length < 16)
      facts.get(child).owners.push(owner);
  }
  const areaIds = new Map();
  for (const [key, area] of areas) {
    if (area.files >= 2) areaIds.set(key, add('area', key, area.name, area.parents));
  }
  const order = ['area', 'route', 'module', 'component', 'label'];
  const sorted = [...facts.values()].sort(({ feature: a }, { feature: b }) =>
    order.indexOf(a.source) - order.indexOf(b.source) || a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id));
  return { facts: sorted, areaIds };
}

function knowledgeFrom(approved, areaIds) {
  // Fold repeated labels after authorization. Keep the authorized relationships from each occurrence.
  const labels = new Map();
  const compact = [];
  for (const entry of approved) {
    const { feature, areaKeys, owners } = entry;
    if (feature.source !== 'label' || entry.tab) {
      compact.push(entry);
      continue;
    }
    const key = feature.name.normalize('NFKC').toLowerCase();
    let label = labels.get(key);
    if (!label) {
      label = { feature, areaKeys: new Set(), owners: new Set() };
      labels.set(key, label);
    }
    for (const area of areaKeys) label.areaKeys.add(area);
    for (const owner of owners) label.owners.add(owner);
  }
  approved = compact.concat([...labels.values()].map((label) => ({
    feature: label.feature, areaKeys: [...label.areaKeys], owners: [...label.owners],
  })));
  if (approved.length > maxFeatures) throw new Error('Navigator approved feature limit exceeded.');
  const allowed = new Set(approved.map(({ feature }) => feature.id));
  const approvedAreas = new Map();
  const labelsById = new Map();
  const modulesById = new Map();
  for (const { feature, owners, areaKeys } of approved) {
    for (const id of owners) if (allowed.has(id)) {
      let labels = labelsById.get(id);
      if (!labels) labelsById.set(id, (labels = new Set()));
      labels.add(feature.name);
    }
    if (feature.source === 'area') modulesById.set(feature.id, {
      id: feature.id.replace(/^module-/, ''), name: feature.name, featureIds: [feature.id],
    });
    approvedAreas.set(feature.id, areaKeys.map((key) => areaIds.get(key)).filter((id) => allowed.has(id)));
  }
  for (const [id, areaList] of approvedAreas) {
    for (const area of areaList) {
      const related = modulesById.get(area).featureIds;
      if (related.length < 80) related.push(id);
    }
  }
  const byId = new Map(approved.map(({ feature }) => [feature.id, feature]));
  const features = approved.map(({ feature, owners }) => {
    const { id, name, description, source } = feature;
    const module = modulesById.get(id);
    const areaChildren = module?.featureIds.slice(1).map((child) => byId.get(child)) ?? [];
    const options = module
      ? [...areaChildren.filter((child) => child.source === 'label').map((child) => child.name),
          ...areaChildren.filter((child) => child.source === 'component').map((child) => child.name)]
      : [...(labelsById.get(id) ?? [])];
    const parents = uniqueIds([...owners.filter((owner) => allowed.has(owner)), ...(approvedAreas.get(id) ?? [])]);
    return {
      id, name, description, kind: feature.kind, status: 'discovered', sources: ['angular-metadata'],
      ...(options.length ? { options: [...new Set(options)].slice(0, 6) } : {}),
      ...(parents.length ? { parentFeatureIds: parents, relatedFeatureIds: parents } : {}),
      ...(source === 'area' ? { limitations: ['This inferred area does not verify runtime access or workflows.'] }
        : { limitations: ['The source index does not verify the steps required to use this feature.'] }),
    };
  });
  const children = new Map();
  for (const feature of features) for (const parent of feature.parentFeatureIds ?? []) {
    const ids = children.get(parent) ?? [];
    if (ids.length < 120) ids.push(feature.id);
    children.set(parent, ids);
  }
  for (const feature of features) if (children.has(feature.id)) feature.childFeatureIds = uniqueIds(children.get(feature.id));
  const relationships = features.flatMap((feature) => (feature.parentFeatureIds ?? []).map((parent) => ({
    fromFeatureId: feature.id, toFeatureId: parent, type: 'parent',
  })));
  const modules = [...modulesById.values()];
  const version = createHash('sha256').update(JSON.stringify([modules, features])).digest('hex').slice(0, 16);
  return { version: `project-${version}`, modules, features, relationships, screens: [], controls: [],
    index: { revision: version, sourceRevisions: { 'angular-metadata': version },
      discovered: features.length, indexed: 0, verified: 0, restricted: 0, unavailable: 0 } };
}

function uniqueIds(values) {
  return [...new Set(values)];
}

function waitForIndex(promise, signal) {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Walk only authorized links, nearest parent first, with a fixed evidence budget. */
export function sourceParents(feature, byId) {
  const seen = new Set([feature.id]);
  const parents = [];
  let ids = feature.relatedFeatureIds ?? [];
  for (let depth = 0; ids.length && depth < 6 && parents.length < 18; depth++) {
    const next = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const parent = byId.get(id);
      if (!parent) continue;
      parents.push(parent);
      if (parents.length === 18) break;
      next.push(...(parent.relatedFeatureIds ?? []));
    }
    ids = next;
  }
  return parents;
}

/** Builds a read-only index from approved Angular source facts. It never loads or executes host code. */
export function createNavigatorProjectDiscovery({ projectRoot } = {}) {
  if (typeof projectRoot !== 'string' || !projectRoot.trim())
    throw new TypeError('Navigator requires an Angular project root.');
  const root = resolve(projectRoot);
  let index;
  let expires = 0;

  return {
    invalidate() {
      index = undefined;
      expires = 0;
    },
    async loadKnowledge(allowFeature, signal) {
      if (typeof allowFeature !== 'function')
        throw new TypeError('Navigator requires an explicit feature authorization callback.');
      signal?.throwIfAborted();
      if (!index || Date.now() >= expires) {
        expires = Number.POSITIVE_INFINITY;
        index = scanProject(root).then((result) => {
          expires = Date.now() + scanTtlMs;
          return result;
        }, (error) => {
          index = undefined;
          throw new Error('Navigator could not index the configured Angular source directory.', { cause: error });
        });
      }
      const { facts, areaIds } = await waitForIndex(index, signal);
      const approved = [];
      for (const fact of facts) {
        signal?.throwIfAborted();
        if (await allowFeature(fact.feature, signal) === true) approved.push(fact);
      }
      signal?.throwIfAborted();
      return knowledgeFrom(approved, areaIds);
    },
  };
}
