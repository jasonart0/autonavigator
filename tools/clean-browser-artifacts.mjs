import { readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const dist = realpathSync(resolve(import.meta.dirname, '../dist'));
const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../projects/auto-navigator/package.json'), 'utf8'));
const retainedArchives = new Set([`auto-navigator-${version}.tgz`, `auto-navigator-${version}-ng19.0.tgz`]);
for (const entry of readdirSync(dist, { withFileTypes: true })) {
  if (entry.isFile() && /^auto-navigator-[0-9].*\.tgz$/.test(entry.name) && !retainedArchives.has(entry.name)) {
    const archive = realpathSync(join(dist, entry.name));
    if (dirname(archive) !== dist || !basename(archive).startsWith('auto-navigator-'))
      throw new Error(`Refusing to remove unexpected package artifact: ${archive}`);
    rmSync(archive);
    continue;
  }
  if (!entry.isDirectory() || !entry.name.startsWith('.navigator-browser-')) continue;
  const target = realpathSync(join(dist, entry.name));
  if (dirname(target) !== dist || !basename(target).startsWith('.navigator-browser-'))
    throw new Error(`Refusing to remove unexpected browser artifact: ${target}`);
  rmSync(target, { recursive: true, force: true });
}
