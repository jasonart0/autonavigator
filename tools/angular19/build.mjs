import { transformAsync } from '@babel/core';
import linker from '@angular/compiler-cli/linker/babel';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ngPackagr } from 'ng-packagr';

const toolchain = realpathSync(dirname(fileURLToPath(import.meta.url)));
const root = resolve(toolchain, '../..');
const library = join(root, 'projects', 'auto-navigator');
const dist = join(root, 'dist');
const stage = mkdtempSync(join(toolchain, '.pack-'));
const output = join(stage, 'output');
const manifest = JSON.parse(readFileSync(join(library, 'package.json'), 'utf8'));
const serverFiles = [
  'index.mjs', 'index.d.mts', 'project-discovery.mjs', 'project-assistant.mjs',
  'prompt-understanding.mjs', 'configured-narration.mjs', 'manual-knowledge.mjs', 'provider-budget.mjs',
  'playwright-runner.mjs', 'playwright-runner.d.mts',
];

function writeJson(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
}

try {
  cpSync(join(library, 'src'), join(stage, 'src'), {
    recursive: true,
    filter: (path) => !path.endsWith('.spec.ts'),
  });
  cpSync(join(root, 'README.md'), join(stage, 'README.md'));
  cpSync(join(root, 'LICENSE'), join(stage, 'LICENSE'));
  mkdirSync(join(stage, 'server'), { recursive: true });
  for (const file of serverFiles) {
    cpSync(join(library, 'server', file), join(stage, 'server', file));
  }
  writeJson(join(stage, 'package.json'), {
    ...manifest,
    version: manifest.version + '-ng19.0',
    peerDependencies: { '@angular/common': '~19.2.0', '@angular/core': '~19.2.0' },
    private: false,
  });
  const packageConfig = join(stage, 'ng-package.json');
  const tsconfig = join(stage, 'tsconfig.json');
  writeJson(packageConfig, {
    dest: './output',
    assets: serverFiles.map((file) => 'server/' + file),
    lib: { entryFile: 'src/public-api.ts' },
  });
  writeJson(tsconfig, {
    compilerOptions: {
      strict: true,
      target: 'ES2022',
      module: 'ES2022',
      moduleResolution: 'bundler',
      declaration: true,
      resolveJsonModule: true,
      experimentalDecorators: true,
      skipLibCheck: true,
      importHelpers: true,
    },
    angularCompilerOptions: { compilationMode: 'partial', strictTemplates: true },
    include: ['src/**/*.ts'],
  });
  await ngPackagr().forProject(packageConfig).withTsConfig(tsconfig).build();
  cpSync(join(root, 'README.md'), join(output, 'README.md'));
  cpSync(join(root, 'LICENSE'), join(output, 'LICENSE'));

  // Use the Angular 19 application linker on the actual package bundle before packing.
  const bundle = join(output, 'fesm2022', 'auto-navigator.mjs');
  const linked = await transformAsync(readFileSync(bundle, 'utf8'), {
    filename: bundle,
    babelrc: false,
    configFile: false,
    plugins: [linker],
  });
  if (
    !linked?.code?.includes('ɵɵdefineComponent') ||
    linked.code.includes('ɵɵngDeclareComponent')
  ) {
    throw new Error('Angular 19 did not link the packaged component.');
  }
  console.log('Angular 19 application linker accepted the package.');

  if (!process.argv.includes('--check-only')) {
    mkdirSync(dist, { recursive: true });
    execFileSync(
      process.execPath,
      [process.env.npm_execpath, 'pack', output, '--pack-destination', dist],
      { stdio: 'inherit' },
    );
  }
} finally {
  const resolvedStage = realpathSync(stage);
  if (dirname(resolvedStage) === toolchain && basename(resolvedStage).startsWith('.pack-')) {
    rmSync(resolvedStage, { recursive: true, force: true });
  }
}
