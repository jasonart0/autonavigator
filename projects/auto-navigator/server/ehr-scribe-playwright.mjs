import liveScribe from '../../../examples/ehr-configured/ehr-scribe-live.json' with { type: 'json' };

const ehrOrigin = 'https://localhost:4361';
const timeout = 5000;

/** Navigate within a manually selected, authorized chart in a local Playwright session. */
export async function navigateEhrScribeWithPlaywright(page) {
  const chart = page.locator(liveScribe.availableWhen.selector + ':visible');
  async function checkChart() {
    if (new URL(page.url()).origin !== ehrOrigin || await chart.count() !== 1)
      throw new Error('Open one authorized chart in the local EHR Playwright session before navigating.');
  }
  const locate = ({ selector, contains }) => {
    const target = page.locator(selector + ':visible');
    return contains ? target.filter({
      has: page.locator(`${contains.selector}:text-is(${JSON.stringify(contains.text)})`),
    }) : target;
  };
  const verified = [];
  for (const { id, target, opens } of liveScribe.steps) {
    await checkChart();
    const destination = locate(opens ?? target);
    if (opens && await destination.count() === 0) {
      const control = locate(target);
      await control.waitFor({ state: 'visible', timeout });
      await checkChart();
      await control.click({ timeout });
    }
    await destination.waitFor({ state: 'visible', timeout });
    await checkChart();
    verified.push(id);
  }
  return verified;
}
