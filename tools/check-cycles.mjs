import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';

const source = resolve(import.meta.dirname, '../projects/auto-navigator/src');
const walk = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]);
const files = walk(source).filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'));
const known = new Set(files.map(normalize));
const graph = new Map(files.map((file) => [normalize(file), [
  ...readFileSync(file, 'utf8').matchAll(/(?:from|import\s*\()\s*['"](\.[^'"]+)['"]/g),
].map((match) => {
  const path = resolve(dirname(file), match[1]);
  return known.has(normalize(`${path}.ts`)) ? normalize(`${path}.ts`) :
    known.has(normalize(join(path, 'index.ts'))) ? normalize(join(path, 'index.ts')) : undefined;
}).filter(Boolean)]));

const state = new Map();
const stack = [];
const cycles = [];
function visit(file) {
  state.set(file, 'visiting');
  stack.push(file);
  for (const dependency of graph.get(file) ?? []) {
    if (!state.has(dependency)) visit(dependency);
    else if (state.get(dependency) === 'visiting')
      cycles.push([...stack.slice(stack.indexOf(dependency)), dependency]);
  }
  stack.pop();
  state.set(file, 'visited');
}
for (const file of files.map(normalize)) if (!state.has(file)) visit(file);

if (cycles.length) {
  console.error(cycles.map((cycle) => cycle.map((file) => relative(source, file)).join(' -> ')).join('\n'));
  process.exitCode = 1;
} else {
  console.log(`No production TypeScript circular imports across ${files.length} files.`);
}
