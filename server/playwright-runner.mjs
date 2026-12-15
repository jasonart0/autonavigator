import { mkdir, realpath } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/;
const actions = new Set(['click', 'fill', 'selectOption', 'check', 'uncheck', 'press', 'formField']);
const supportedFields = new Set([
  'text', 'search', 'email', 'tel', 'url', 'number', 'date', 'time', 'datetime-local', 'month', 'week',
  'textarea', 'select', 'checkbox', 'radio',
]);

/**
 * Node-only Playwright adapter. The host owns authorization, registered locator mappings,
 * synthetic values, and evidence storage. No locator or value is accepted from the browser client.
 */
export function createNavigatorPlaywrightRunner(options) {
  const playwright = options?.playwright;
  if (!playwright?.chromium?.launch) throw new Error('A Playwright chromium implementation is required.');
  const baseURL = exactOrigin(options.baseURL);
  const controls = registeredControls(options.controls);
  const sessions = new Map();
  const evidenceDirectory = options.evidenceDirectory ? resolve(options.evidenceDirectory) : undefined;
  const headless = options.headless !== false;

  async function session(request, signal) {
    validateRequest(request);
    signal?.throwIfAborted?.();
    if (request.origin !== baseURL) throw blocked('The requested origin is not authorized.');
    if (!await options.authorize?.(request, signal)) throw blocked('The QA run is not authorized.');
    if (!await options.isSyntheticAccount?.(request, signal)) throw blocked('A synthetic demo account is required.');
    let current = sessions.get(request.runId);
    if (current) return current;
    const browser = await playwright.chromium.launch({ headless });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const start = new URL(options.startPath || '/', baseURL);
      if (start.origin !== baseURL) throw blocked('The QA start path is not authorized.');
      await page.goto(start.href);
      current = { browser, context, page, evidence: 0, dynamicControls: new Map() };
      sessions.set(request.runId, current);
      return current;
    } catch (error) {
      await browser.close();
      throw error;
    }
  }

  return {
    async executeAction(request, signal = new AbortController().signal) {
      validateRequest(request);
      let current = sessions.get(request?.runId);
      let mapping = controls.get(request?.controlId) ?? current?.dynamicControls.get(request?.controlId);
      if (!mapping) return receipt(request, 'BLOCKED', 'The control is not registered with the QA runner.');
      try {
        current = await session(request, signal);
        mapping = controls.get(request.controlId) ?? current.dynamicControls.get(request.controlId);
        if (!mapping) return receipt(request, 'BLOCKED', 'The control is no longer available.');
        if (request.risk !== 'read' && options.allowMutations !== true)
          return receipt(request, 'BLOCKED', 'Mutating browser actions are disabled for this QA runner.');
        if (request.risk !== 'read' && await options.confirmAction?.(request, signal) !== true)
          return receipt(request, 'BLOCKED', 'Explicit confirmation is required for this browser action.');
        const locator = mapping.resolvedLocator ?? resolveLocator(current.page, mapping.locator);
        if (await locator.count() !== 1) throw new Error('The registered control did not resolve to exactly one element.');
        await perform(locator, mapping.action, request, signal);
        const evidenceIds = options.screenshot === 'always'
          ? [await screenshot(current, request, evidenceDirectory)] : undefined;
        return receipt(request, 'PASS', 'The registered browser action completed.', evidenceIds);
      } catch (error) {
        const status = error?.name === 'NavigatorQaBlockedError' ? 'BLOCKED' : 'FAIL';
        let evidenceIds;
        if (current && evidenceDirectory && options.screenshot !== 'off') {
          try { evidenceIds = [await screenshot(current, request, evidenceDirectory)]; } catch { /* preserve original error */ }
        }
        return receipt(request, status, safeError(error), evidenceIds);
      }
    },

    async discoverForm(request, signal = new AbortController().signal) {
      validateRequest(request);
      const current = await session(request, signal);
      const inputs = current.page.locator('input, textarea, select');
      const count = Math.min(await inputs.count(), 200);
      const fields = [];
      for (let index = 0; index < count; index++) {
        signal.throwIfAborted();
        const locator = inputs.nth(index);
        if (!await locator.isVisible() || !await locator.isEnabled()) continue;
        const details = await locator.evaluate((element) => {
          const labelText = Array.from(element.labels ?? [], (label) => label.textContent ?? '').join(' ')
            || element.getAttribute('aria-label')
            || (element.getAttribute('aria-labelledby') || '').split(/\s+/)
              .map((id) => element.ownerDocument.getElementById(id)?.textContent ?? '').join(' ');
          const tag = element.tagName.toLowerCase();
          const type = tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' :
            (element.getAttribute('type') || 'text').toLowerCase();
          return {
            label: labelText.replace(/\s+/g, ' ').trim().slice(0, 120),
            type,
            required: element.required === true || element.getAttribute('aria-required') === 'true',
            readOnly: element.readOnly === true,
            disabled: element.disabled === true || element.getAttribute('aria-disabled') === 'true',
            valid: typeof element.checkValidity === 'function' ? element.checkValidity() :
              element.getAttribute('aria-invalid') !== 'true',
            optionCount: tag === 'select' ? element.options.length : 0,
          };
        });
        if (!details.label || !supportedFields.has(details.type) || details.disabled || details.readOnly) continue;
        const controlId = `form-field-${index}`;
        if (controls.has(controlId)) continue;
        const field = { controlId, label: details.label, type: details.type, required: details.required,
          valid: details.valid, optionCount: details.optionCount };
        current.dynamicControls.set(controlId, {
          resolvedLocator: locator,
          action: { kind: 'formField', value: (action, cancel) =>
            options.resolveFormValue?.(field, action, cancel) },
          field,
        });
        fields.push(field);
      }
      return fields;
    },

    async verifyControl(runId, controlId, expectation = {}) {
      const current = sessions.get(validId(runId, 'run ID'));
      const id = validId(controlId, 'control ID');
      const mapping = controls.get(id) ?? current?.dynamicControls.get(id);
      if (!current || !mapping) throw new Error('The QA session or control is not registered.');
      const locator = mapping.resolvedLocator ?? resolveLocator(current.page, mapping.locator);
      if (await locator.count() !== 1) return false;
      if (expectation.visible !== undefined && await locator.isVisible() !== expectation.visible) return false;
      if (expectation.enabled !== undefined && await locator.isEnabled() !== expectation.enabled) return false;
      if (expectation.checked !== undefined && await locator.isChecked() !== expectation.checked) return false;
      if (expectation.value !== undefined && await locator.inputValue() !== expectation.value) return false;
      if (expectation.valid !== undefined &&
          await locator.evaluate((element) => typeof element.checkValidity === 'function'
            ? element.checkValidity() : element.getAttribute('aria-invalid') !== 'true') !== expectation.valid) return false;
      return true;
    },

    async navigate(runId, destination) {
      const current = sessions.get(validId(runId, 'run ID'));
      if (!current) throw new Error('The QA session is not active.');
      const target = new URL(destination, baseURL);
      if (target.origin !== baseURL) throw blocked('Cross-origin navigation is not authorized.');
      await current.page.goto(target.href);
    },

    async cleanupSession(runId) {
      const id = validId(runId, 'run ID');
      const current = sessions.get(id);
      sessions.delete(id);
      if (current) await current.browser.close();
    },

    async closeAll() {
      const active = [...sessions.values()];
      sessions.clear();
      await Promise.allSettled(active.map(({ browser }) => browser.close()));
    },
  };
}

function registeredControls(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Registered QA controls are required.');
  const result = new Map();
  for (const [id, mapping] of Object.entries(value)) {
    validId(id, 'control ID');
    if (!mapping || !actions.has(mapping.action?.kind)) throw new Error(`Control ${id} has an invalid action.`);
    validateLocator(mapping.locator);
    if (mapping.action.kind === 'press' && !/^[a-zA-Z0-9+_-]{1,40}$/.test(mapping.action.key || ''))
      throw new Error(`Control ${id} has an invalid key.`);
    if (['fill', 'selectOption', 'formField'].includes(mapping.action.kind) &&
        typeof mapping.action.value !== 'string' && typeof mapping.action.value !== 'function')
      throw new Error(`Control ${id} requires a host-owned synthetic value.`);
    result.set(id, mapping);
  }
  return result;
}

function validateLocator(locator) {
  if (!locator || !['testId', 'role', 'label', 'css'].includes(locator.kind) ||
      typeof locator.value !== 'string' || !locator.value.trim() || locator.value.length > 300)
    throw new Error('A registered control has an invalid locator.');
  if (locator.kind === 'role' && locator.name !== undefined &&
      (typeof locator.name !== 'string' || !locator.name.trim() || locator.name.length > 200))
    throw new Error('A registered role locator has an invalid accessible name.');
}

function resolveLocator(page, locator) {
  if (locator.kind === 'testId') return page.getByTestId(locator.value);
  if (locator.kind === 'role') return page.getByRole(locator.value, locator.name ? { name: locator.name, exact: true } : undefined);
  if (locator.kind === 'label') return page.getByLabel(locator.value, { exact: true });
  return page.locator(locator.value);
}

async function perform(locator, action, request, signal) {
  signal?.throwIfAborted?.();
  const value = typeof action.value === 'function' ? await action.value(request, signal) : action.value;
  if (action.kind === 'formField') {
    if (typeof value === 'string') {
      const tag = await locator.evaluate((element) => element.tagName.toLowerCase());
      if (tag === 'select') await locator.selectOption(syntheticValue(value));
      else if (tag === 'input' && ['checkbox', 'radio'].includes(await locator.getAttribute('type'))) {
        if (value !== 'true') throw new Error('A synthetic checkbox or radio value must be boolean.');
        await locator.check();
      } else await locator.fill(syntheticValue(value));
    } else if (typeof value === 'boolean') {
      const type = await locator.getAttribute('type');
      if (type === 'checkbox') {
        if (value) await locator.check();
        else await locator.uncheck();
      } else if (type === 'radio' && value) await locator.check();
      else throw new Error('The authorized form selection is invalid.');
    } else throw new Error('No host-authorized form value is available.');
    const valid = await locator.evaluate((element) => typeof element.checkValidity !== 'function' || element.checkValidity());
    if (!valid) throw new Error('The authorized form value did not pass field validation.');
    return;
  }
  if (action.kind === 'click') return locator.click();
  if (action.kind === 'fill') return locator.fill(syntheticValue(value));
  if (action.kind === 'selectOption') return locator.selectOption(syntheticValue(value));
  if (action.kind === 'check') return locator.check();
  if (action.kind === 'uncheck') return locator.uncheck();
  return locator.press(action.key);
}

async function screenshot(current, request, directory) {
  if (!directory) throw new Error('No evidence directory is configured.');
  await mkdir(directory, { recursive: true });
  const root = await realpath(directory);
  current.evidence += 1;
  const name = `${request.runId}-${request.controlId}-${current.evidence}.png`;
  const path = resolve(join(root, name));
  if (resolve(path).slice(0, root.length) !== root || basename(path) !== name) throw new Error('Invalid evidence path.');
  await current.page.screenshot({ path, fullPage: false });
  return name;
}

function validateRequest(value) {
  if (!value || value.protocolVersion !== 1) throw new Error('Unsupported QA runner protocol.');
  for (const [key, label] of [['runId', 'run ID'], ['featureId', 'feature ID'], ['workflowId', 'workflow ID'],
    ['stepId', 'step ID'], ['controlId', 'control ID'], ['completionSignal', 'completion signal']]) validId(value[key], label);
  exactOrigin(value.origin);
  if (!['read', 'record', 'save', 'submit', 'send', 'modify'].includes(value.risk))
    throw new Error('The QA action risk is invalid.');
}

function receipt(request, status, message, evidenceIds) {
  return { protocolVersion: 1, runId: request?.runId || 'invalid-run', controlId: request?.controlId || 'invalid-control',
    status, message: String(message).slice(0, 500), ...(evidenceIds?.length ? { evidenceIds } : {}) };
}

function exactOrigin(value) {
  const url = new URL(value);
  if (url.origin !== value || url.username || url.password || !/^https?:$/.test(url.protocol))
    throw new Error('The QA origin must be an exact HTTP(S) origin.');
  return value;
}

function validId(value, label) {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new Error(`The QA ${label} is invalid.`);
  return value;
}

function syntheticValue(value) {
  if (typeof value !== 'string' || !value || value.length > 500) throw new Error('The synthetic control value is invalid.');
  return value;
}

function blocked(message) {
  const error = new Error(message);
  error.name = 'NavigatorQaBlockedError';
  return error;
}

function safeError(error) {
  const value = error instanceof Error ? error.message : 'The browser action failed.';
  return value.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[redacted]')
    .replace(/\b(?:password|token|secret|credential)\s*[:=]\s*\S+/gi, '$1: [redacted]').slice(0, 500);
}
