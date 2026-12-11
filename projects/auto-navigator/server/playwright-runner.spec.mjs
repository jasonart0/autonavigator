import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNavigatorPlaywrightRunner } from './playwright-runner.mjs';

function fakePlaywright() {
  const calls = [];
  const locator = { count: async () => 1, click: async () => calls.push('click'),
    fill: async (value) => calls.push(['fill', value]), isVisible: async () => true,
    isEnabled: async () => true, isChecked: async () => false };
  const page = { goto: async (url) => calls.push(['goto', url]), getByTestId: (id) => {
    calls.push(['testId', id]); return locator;
  }, getByRole: () => locator, getByLabel: () => locator, locator: () => locator,
  screenshot: async () => undefined };
  const browser = { newContext: async () => ({ newPage: async () => page }), close: async () => calls.push('close') };
  return { playwright: { chromium: { launch: async () => browser } }, calls };
}

const request = { protocolVersion: 1, runId: 'run-1', origin: 'https://demo.example.test',
  featureId: 'feature', workflowId: 'workflow', stepId: 'step', controlId: 'open-search',
  completionSignal: 'opened', risk: 'read' };

test('executes only a host-registered locator and action', async () => {
  const { playwright, calls } = fakePlaywright();
  const runner = createNavigatorPlaywrightRunner({ playwright, baseURL: request.origin,
    controls: { 'open-search': { locator: { kind: 'testId', value: 'search-patient' }, action: { kind: 'click' } } },
    authorize: () => true, isSyntheticAccount: () => true, screenshot: 'off' });
  assert.deepEqual(await runner.executeAction({ ...request, selector: 'body', value: 'ignored' }), {
    protocolVersion: 1, runId: 'run-1', controlId: 'open-search', status: 'PASS',
    message: 'The registered browser action completed.' });
  assert.ok(calls.some((item) => Array.isArray(item) && item[0] === 'testId' && item[1] === 'search-patient'));
  await runner.cleanupSession('run-1');
  assert.ok(calls.includes('close'));
});

test('blocks unauthorized origins, accounts, controls and mutations', async () => {
  const { playwright } = fakePlaywright();
  const runner = createNavigatorPlaywrightRunner({ playwright, baseURL: request.origin,
    controls: { 'open-search': { locator: { kind: 'testId', value: 'search-patient' }, action: { kind: 'click' } } },
    authorize: () => true, isSyntheticAccount: () => true, screenshot: 'off' });
  assert.equal((await runner.executeAction({ ...request, controlId: 'unknown' })).status, 'BLOCKED');
  assert.equal((await runner.executeAction({ ...request, origin: 'https://production.example.test' })).status, 'BLOCKED');
  assert.equal((await runner.executeAction({ ...request, risk: 'save' })).status, 'BLOCKED');
  await runner.closeAll();
});
