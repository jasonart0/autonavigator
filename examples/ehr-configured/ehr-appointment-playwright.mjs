import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { bundleFixture } from '../../tools/browser-smoke/bundle.mjs';

const modulePath = process.env.NAVIGATOR_PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error('Set NAVIGATOR_PLAYWRIGHT_MODULE to your Playwright index.mjs.');
const { chromium } = await import(pathToFileURL(modulePath).href);
const bundle = Buffer.from(await bundleFixture(new URL('./ehr-appointment-preview.ts', import.meta.url)));
const browser = await chromium.launch({
  executablePath: process.env.NAVIGATOR_CHROME_PATH || undefined,
  headless: true,
});

try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.route('https://localhost:4361/**', (route) => {
    if (new URL(route.request().url()).pathname === '/bundle.js')
      return route.fulfill({ contentType: 'application/javascript', body: bundle });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><browser-smoke></browser-smoke><script src="/bundle.js"></script>' });
  });
  await page.goto('https://localhost:4361/fixture');
  await page.locator('ehr-navigator .anv-launcher').click();
  const prompt = page.locator('ehr-navigator textarea');
  const request = 'Add an Appointment from the Patient Record with date=2027-01-15, location=Test Clinic, provider=Test Provider, duration=30';
  await prompt.fill(request);
  await prompt.press('Shift+Enter');
  assert.equal(await prompt.inputValue(), request + '\n');
  await prompt.press('Enter');
  await page.getByRole('heading', { name: 'New Appointment', exact: true }).waitFor();
  await page.getByText('Appointment has not been submitted.', { exact: false }).waitFor();
  const popup = page.locator('appointment-popup');
  assert.equal(await popup.locator('[formcontrolname="dpAppDate"]').inputValue(), '01/15/2027');
  assert.equal(await popup.locator('[formcontrolname="cmbLocation"]').inputValue(), 'test-clinic');
  assert.equal(await popup.locator('[formcontrolname="cmbProvider"]').inputValue(), 'test-provider');
  assert.equal(await popup.locator('[formcontrolname="cmbDuration"]').inputValue(), '30');
  assert.equal(await page.locator('#submissions').textContent(), '0');
  console.log('PASS Playwright verifies Shift+Enter, Enter-to-send, four appointment draft fields, and zero submissions.');
} finally {
  await browser.close();
}
