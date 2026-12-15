import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNavigatorPlaywrightRunner } from './playwright-runner.mjs';

function fakePlaywright(fields = []) {
  const calls = [];
  const makeLocator = (field) => {
    const element = field ? {
      tagName: field.type === 'select' ? 'SELECT' : field.type === 'textarea' ? 'TEXTAREA' : 'INPUT',
      type: field.type, required: field.required, disabled: false, value: field.type === 'checkbox' ? 'on' : '',
      checked: false, labels: [{ textContent: field.label }],
      ownerDocument: { getElementById: () => undefined },
      options: (field.options ?? []).map((value) => ({ value, disabled: false, closest: () => null })),
      getAttribute(name) { return name === 'type' ? this.type : null; },
      checkValidity() { return !this.required || (this.type === 'checkbox' ? this.checked : !!this.value); },
    } : undefined;
    return {
      count: async () => 1,
      click: async () => calls.push('click'),
      fill: async (value) => { if (element) element.value = value; calls.push(['fill', value]); },
      selectOption: async (value) => { if (element) element.value = value; calls.push(['selectOption', value]); },
      check: async () => { if (element) element.checked = true; calls.push('check'); },
      uncheck: async () => { if (element) element.checked = false; calls.push('uncheck'); },
      isVisible: async () => true,
      isEnabled: async () => true,
      isChecked: async () => !!element?.checked,
      getAttribute: async (name) => element?.getAttribute(name) ?? null,
      inputValue: async () => element?.value ?? '',
      evaluate: async (callback) => callback(element ?? { tagName: 'DIV', getAttribute: () => null }),
    };
  };
  const locator = makeLocator();
  const fieldsLocator = {
    count: async () => fields.length,
    nth: (index) => makeLocator(fields[index]),
  };
  const page = { goto: async (url) => calls.push(['goto', url]), getByTestId: (id) => {
    calls.push(['testId', id]); return locator;
  }, getByRole: () => locator, getByLabel: () => locator,
  locator: (selector) => selector === 'input, textarea, select' ? fieldsLocator : locator,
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

test('discovers labeled synthetic form fields and verifies authorized entries without exposing values', async () => {
  const { playwright, calls } = fakePlaywright([
    { type: 'date', label: 'Appointment Date', required: true },
    { type: 'select', label: 'Appointment Type', required: true, options: ['synthetic-type'] },
    { type: 'checkbox', label: 'Confirm Synthetic', required: false },
  ]);
  const runner = createNavigatorPlaywrightRunner({ playwright, baseURL: request.origin, controls: {},
    authorize: () => true, isSyntheticAccount: () => true, allowMutations: true,
    confirmAction: () => true,
    resolveFormValue: (field) => field.type === 'checkbox' ? true :
      field.type === 'select' ? 'synthetic-type' : '2030-01-01',
    screenshot: 'off' });
  const discovered = await runner.discoverForm({ ...request, controlId: 'form-discovery' });
  assert.deepEqual(discovered.map(({ label, type, required }) => ({ label, type, required })), [
    { label: 'Appointment Date', type: 'date', required: true },
    { label: 'Appointment Type', type: 'select', required: true },
    { label: 'Confirm Synthetic', type: 'checkbox', required: false },
  ]);
  assert.equal(JSON.stringify(discovered).includes('synthetic-type'), false);
  for (const field of discovered) {
    const result = await runner.executeAction({ ...request, controlId: field.controlId, risk: 'modify' });
    assert.equal(result.status, 'PASS');
    assert.equal(await runner.verifyControl(request.runId, field.controlId, {
      ...(field.type === 'checkbox' ? { checked: true } :
        { value: field.type === 'date' ? '2030-01-01' : 'synthetic-type' }),
      valid: true,
    }), true);
  }
  assert.equal(calls.filter((call) => Array.isArray(call) &&
    ['fill', 'selectOption'].includes(call[0])).length, 2);
  assert.equal(calls.filter((call) => call === 'check').length, 1);
  await runner.closeAll();
});

test('blocks form submission or mutation without explicit host confirmation', async () => {
  const { playwright, calls } = fakePlaywright();
  const runner = createNavigatorPlaywrightRunner({ playwright, baseURL: request.origin,
    controls: { 'open-search': { locator: { kind: 'testId', value: 'search-patient' },
      action: { kind: 'click' } } },
    authorize: () => true, isSyntheticAccount: () => true, allowMutations: true,
    screenshot: 'off' });
  const result = await runner.executeAction({ ...request, risk: 'submit' });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(calls.includes('click'), false);
  await runner.closeAll();
});
