import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { navigateEhrScribeWithPlaywright } from '../../projects/auto-navigator/server/ehr-scribe-playwright.mjs';

const modulePath = process.env.NAVIGATOR_PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error('Set NAVIGATOR_PLAYWRIGHT_MODULE to your Playwright index.mjs.');
const { chromium } = await import(pathToFileURL(modulePath).href);
const browser = await chromium.launch({
  executablePath: process.env.NAVIGATOR_CHROME_PATH || undefined,
  headless: true,
});

const chart = `<patient-content><div class="status"><button type="button" aria-label="AI Assistant">
  <img src="/assets/images/icons/ico_ai.svg" width="16" height="16" alt="" />
</button></div></patient-content>`;
const behavior = `<script>
  const chart = document.querySelector('patient-content');
  const steps = document.querySelector('output');
  chart.querySelector('button').addEventListener('click', () => {
    steps.textContent += 'assistant ';
    chart.insertAdjacentHTML('beforeend', '<div class="aiq-panel"><ai-assistant-main-nav><div class="aim-main"><button type="button" class="mx-actioncard"><span class="mx-actioncard-title">Generate Clinical Notes</span></button></div></ai-assistant-main-nav></div>');
    const assistant = chart.querySelector('ai-assistant-main-nav');
    assistant.querySelector('button').addEventListener('click', () => {
      steps.textContent += 'notes ';
      assistant.innerHTML = '<ai-encounter-note-generator-main><button type="button" aria-label="Open AI Scribe">AI Scribe</button></ai-encounter-note-generator-main>';
      assistant.querySelector('button').addEventListener('click', () => steps.textContent += 'recording ');
    });
  });
</script>`;
try {
  const page = await browser.newPage();
  await page.route('https://localhost:4361/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path === '/chart' ? `<output></output>${chart}${behavior}`
      : path === '/ambiguous' ? chart + chart : '<main>Choose a chart</main>';
    await route.fulfill({ contentType: 'text/html', body: '<!doctype html>' + body });
  });
  for (const path of ['/no-chart', '/ambiguous']) {
    await page.goto('https://localhost:4361' + path);
    await assert.rejects(navigateEhrScribeWithPlaywright(page), /one authorized chart/);
  }
  await page.goto('https://localhost:4361/chart');
  const expected = ['assistant', 'notes', 'scribe-entry'];
  assert.deepEqual(await navigateEhrScribeWithPlaywright(page), expected);
  assert.deepEqual(await navigateEhrScribeWithPlaywright(page), expected);
  assert.equal((await page.locator('output').textContent()).trim(), 'assistant notes');
  console.log('PASS Playwright verifies the live EHR chooser path, skips reached views, and never clicks the recorder.');
} finally {
  await browser.close();
}
