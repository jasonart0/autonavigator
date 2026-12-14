import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createNavigatorPlaywrightRunner } from '../projects/auto-navigator/server/playwright-runner.mjs';

const modulePath = process.env.NAVIGATOR_PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error('Set NAVIGATOR_PLAYWRIGHT_MODULE to the host-owned Playwright module.');
const playwright = await import(pathToFileURL(modulePath).href);
const executablePath = process.env.NAVIGATOR_CHROME_PATH || [
  ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map((root) => join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
].find((candidate) => existsSync(candidate));
if (!executablePath) throw new Error('Chrome was not found.');

const server = createServer((_, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
  response.end('<!doctype html><button data-testid="open">Open</button><output data-testid="state">closed</output>' +
    '<script>document.querySelector("button").onclick=()=>document.querySelector("output").textContent="open"</script>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const runner = createNavigatorPlaywrightRunner({
  playwright, baseURL: origin, executablePath, authorize: () => true, isSyntheticAccount: () => true,
  controls: { open: { locator: { kind: 'testId', value: 'open' }, action: { kind: 'click' } } },
});

try {
  const browser = await playwright.chromium.launch({ executablePath, headless: true });
  let capabilities;
  try {
    const page = await browser.newPage();
    await page.goto(origin);
    capabilities = await page.evaluate(() => ({
      mediaRecorder: typeof MediaRecorder === 'function',
      getUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
      speechRecognition: typeof window.SpeechRecognition === 'function' ||
        typeof window.webkitSpeechRecognition === 'function',
      speechSynthesis: typeof window.speechSynthesis?.speak === 'function' &&
        typeof window.SpeechSynthesisUtterance === 'function',
    }));
  } finally {
    await browser.close();
  }
  const request = { protocolVersion: 1, runId: 'ai-smoke', featureId: 'smoke', workflowId: 'smoke',
    stepId: 'open', controlId: 'open', completionSignal: 'opened', origin, risk: 'read' };
  const receipt = await runner.executeAction(request);
  const current = await runner.verifyControl('ai-smoke', 'open', { visible: true, enabled: true });
  if (receipt.status !== 'PASS' || !current || !Object.values(capabilities).every(Boolean))
    throw new Error(JSON.stringify({ capabilities, receipt, current }));
  console.log(JSON.stringify({ chromium: true, playwrightAction: receipt.status, capabilities }));
} finally {
  await runner.closeAll();
  await new Promise((resolve) => server.close(resolve));
}
