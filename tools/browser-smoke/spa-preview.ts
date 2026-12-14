import '@angular/compiler';
import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { AutoNavigatorComponent, provideAutoNavigator } from 'auto-navigator';
import type {
  NavigatorControlState, NavigatorCoverage, NavigatorFeature, NavigatorHostBridge,
  NavigatorKnowledge, NavigatorPreparationStatus,
} from 'auto-navigator';

const result = document.querySelector<HTMLOutputElement>('#results')!;
const workspace = document.body.appendChild(document.createElement('section'));
const cache = new Map<string, unknown>();
let revision = 0;
let registryEvent: (() => void) | undefined;
let status: NavigatorPreparationStatus | undefined;
let observed: readonly NavigatorControlState[] = [];
let coverage: NavigatorCoverage | undefined;
let opens = 0;
let brainCalls = 0;
let registry: NavigatorKnowledge = { version: '0', features: [], controls: [], modules: [],
  screens: [{ id: 'workspace', name: 'Synthetic workspace' }] };

function feature(name: string): NavigatorFeature {
  return { id: 'training-options', name, description: 'Inspect the synthetic training options.',
    workflows: [{
      id: 'read-options', description: 'Open the inner options and view details.', expectedResult: 'Both views are open.',
      steps: [
        { id: 'open', controlId: 'inner-tab', screenId: 'workspace', instruction: 'Open the inner options.',
          completionSignal: 'tab-open', risk: 'read', allowDemo: true },
        { id: 'details', controlId: 'inner-details', screenId: 'workspace', instruction: 'Read the option details.',
          completionSignal: 'details-open', risk: 'read', allowDemo: true },
      ],
    }] };
}

function publish(features: readonly NavigatorFeature[]) {
  registry = { ...registry, version: String(Number(registry.version) + 1), features,
    controls: features.flatMap(({ workflows }) => workflows![0].steps.map((step) =>
      ({ id: step.controlId, screenId: step.screenId, label: step.instruction }))) };
  workspace.replaceChildren();
  if (features.length) {
    const tab = document.createElement('button');
    tab.id = 'inner-tab';
    tab.textContent = 'Open inner options';
    tab.addEventListener('click', () => {
      revision++;
      opens++;
      const details = document.createElement('button');
      details.id = 'inner-details';
      details.textContent = 'View option details';
      details.addEventListener('click', () => {
        revision++;
        details.disabled = true;
      });
      workspace.append(details);
    }, { once: true });
    workspace.append(tab);
  }
  registryEvent?.();
}

const bridge: NavigatorHostBridge = {
  isAuthenticated: () => true, hasPermission: () => true,
  sanitizeRequest: (request) => request.trim() || null,
  loadKnowledge: async () => registry,
  onKnowledgeChanged: (refresh) => { registryEvent = refresh; return () => { registryEvent = undefined; }; },
  readContext: () => ({ screenId: 'workspace' }),
  getControl: (id) => registry.controls.some((control) => control.id === id) ? workspace.querySelector('#' + id) : null,
  readCompletionRevision: () => revision,
  execute: async (action, signal) => {
    signal.throwIfAborted();
    const selected = registry.features.find(({ id }) => id === action.featureId)
      ?.workflows?.find(({ id }) => id === action.workflowId)?.steps.find(({ id }) => id === action.stepId);
    const target = selected?.risk === 'read' && selected.controlId === action.controlId &&
      selected.completionSignal === action.completionSignal && bridge.getControl(action.controlId);
    if (!target) throw new Error('Synthetic control is unavailable.');
    target.click();
  },
  waitForCompletion: async (action) => revision > action.previousRevision
    ? { signal: action.completionSignal, revision } : null,
};

@Component({ selector: 'browser-smoke', imports: [AutoNavigatorComponent],
  template: '<auto-navigator [voice]="false" (coverageChanged)="record($event)" />' })
class SpaFixture {
  record(value: NavigatorCoverage) { coverage = value; }
}

async function eventually(test: () => boolean, message: string) {
  const end = performance.now() + 6000;
  while (performance.now() < end) {
    if (test()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(message);
}

async function run() {
  const initialUrl = location.href;
  await bootstrapApplication(SpaFixture, { providers: [provideAutoNavigator({
    applicationName: 'Synthetic SPA', defaultMode: 'demo', hostBridge: bridge,
    preparation: { revision: () => `synthetic-spa:${registry.version}`, onStatus: (value) => { status = value; },
      store: { read: async (key) => cache.get(key), write: async (key, value) => { cache.set(key, value); } } },
    observation: { root: () => workspace, onChange: (_, controls) => { observed = controls; } },
    providers: { brain: { explain: async () => { brainCalls++; return { intent: 'unsupported',
      explanation: 'This feature is unavailable.' }; } } },
  })] });
  const ui = document.querySelector('auto-navigator')!.shadowRoot!;
  const waitForPanel = async (message: string) => {
    ui.querySelector<HTMLButtonElement>('.anv-launcher')!.click();
    await eventually(() => !!ui.querySelector('textarea'), 'Ask panel did not open.');
    const input = ui.querySelector<HTMLTextAreaElement>('textarea')!;
    input.value = message;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.form!.requestSubmit();
  };
  await eventually(() => status?.state === 'limited', 'Empty registry was not initialized.');
  publish([feature('Training Options')]);
  await eventually(() => status?.prepared === 1, 'Dynamically registered workflow was not prepared.');
  const preparationMs = status!.elapsedMs;
  const started = performance.now();
  await waitForPanel('Show me Training Options');
  await eventually(() => coverage?.status === 'verified', 'Both registered steps were not verified.');
  const firstRunMs = performance.now() - started;
  if (!observed.some(({ id, disabled }) => id === 'inner-details' && disabled) ||
      coverage?.verifiedStepIds.length !== 2 || brainCalls !== 0)
    throw new Error('New inner control or completed demo was not resolved locally.');
  await eventually(() => !!ui.querySelector('.anv-feedback'), 'First demo did not finish.');
  registryEvent?.();
  await eventually(() => status?.cacheHits === 1, 'Prepared references were not reused.');
  coverage = undefined;
  publish([feature('Updated Training Options')]);
  await eventually(() => status?.prepared === 1 && status.cacheHits === 0, 'Updated registry was not prepared.');
  await waitForPanel('Show me Updated Training Options');
  await eventually(() => coverage?.status === 'verified' && !!ui.querySelector('.anv-feedback'), 'Renamed demo did not finish.');
  publish([]);
  await eventually(() => status?.state === 'limited' && status.prepared === 0, 'Removed feature stayed available.');
  await waitForPanel('Show me Updated Training Options');
  await eventually(() => brainCalls === 1 && !!ui.querySelector('.anv-assistant-reply'),
    'Removed feature did not fall back to conversational help.');
  if (opens !== 2 || location.href !== initialUrl) throw new Error('Unexpected navigation or duplicate click.');
  result.dataset['status'] = 'passed';
  result.textContent = JSON.stringify({ preparationMs, firstRunMs, verifiedSteps: 2, cacheHits: 1, opens,
    syntheticFeatureUpdatedAndRemoved: true, sameUrl: true });
}

void run().catch((error) => {
  result.dataset['status'] = 'failed';
  result.textContent = String(error);
});
