import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundleFixture } from './bundle.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dist = realpathSync(join(root, 'dist'));

const chrome =
  process.env.NAVIGATOR_CHROME_PATH ||
  [
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean)
      .map((path) => join(path, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((path) => existsSync(path));
if (!chrome) throw new Error('Chrome not found. Set NAVIGATOR_CHROME_PATH to its executable.');

const preview = mkdtempSync(join(dist, '.navigator-browser-'));
const page = join(preview, 'index.html');
let passed = false;
try {
  writeFileSync(
    join(preview, 'bundle.js'),
    await bundleFixture(new URL(process.argv.includes('--spa') ? './spa-preview.ts' : './preview.ts', import.meta.url)),
  );
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><title>Auto Navigator smoke test</title>
<browser-smoke></browser-smoke><output id="results" data-status="running"></output>
<script src="bundle.js"></script>`,
  );

  const dom = process.env.NAVIGATOR_PLAYWRIGHT_MODULE
    ? await (async () => {
      const { chromium } = await import(pathToFileURL(process.env.NAVIGATOR_PLAYWRIGHT_MODULE).href);
      const browser = await chromium.launch({ executablePath: chrome, headless: true });
      try {
        const browserPage = await browser.newPage();
        await browserPage.goto(pathToFileURL(page).href);
        await browserPage.locator('#results[data-status="passed"], #results[data-status="failed"]').waitFor({
          state: 'attached', timeout: 35_000,
        });
        return await browserPage.content();
      } finally {
        await browser.close();
      }
    })()
    : execFileSync(
    chrome,
    [
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
      '--virtual-time-budget=25000',
      '--window-size=1000,720',
      `--user-data-dir=${join(preview, 'profile')}`,
      `--screenshot=${join(preview, 'result.png')}`,
      '--dump-dom',
      pathToFileURL(page).href,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 45_000, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const result = dom.match(/<output id="results" data-status="([^"]+)">([\s\S]*?)<\/output>/);
  if (result?.[2]) console.log(result[2]);
  if (result?.[1] !== 'passed')
    throw new Error(`Browser smoke test did not pass (${result?.[1] || 'no result'}).`);
  passed = true;
} finally {
  const resolved = realpathSync(preview);
  if (
    passed &&
    dirname(resolved) === dist &&
    basename(resolved).startsWith('.navigator-browser-')
  ) {
    rmSync(resolved, { recursive: true, force: true });
  } else if (!passed) {
    console.error(`Browser test files: ${preview}`);
  }
}
