import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('@angular/build/package.json'))('esbuild');

export function bundleFixture(entryPoint) {
  return build({
    absWorkingDir: root,
    entryPoints: [fileURLToPath(entryPoint)],
    bundle: true,
    write: false,
    loader: { '.html': 'text' },
    alias: { 'auto-navigator': './dist/auto-navigator/fesm2022/auto-navigator.mjs' },
  }).then(({ outputFiles }) => outputFiles[0].contents);
}
