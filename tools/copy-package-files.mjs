import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const workspace = resolve(import.meta.dirname, '..');
const output = resolve(workspace, 'dist/auto-navigator');
if (!existsSync(output)) throw new Error('Build dist/auto-navigator before copying package files.');
for (const file of ['README.md', 'LICENSE'])
  copyFileSync(resolve(workspace, file), resolve(output, file));
mkdirSync(resolve(output, 'server'), { recursive: true });
cpSync(resolve(workspace, 'server'), resolve(output, 'server'), {
  recursive: true,
  filter: (path) => !path.endsWith('.spec.mjs'),
});
