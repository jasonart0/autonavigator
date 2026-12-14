import { DOCUMENT } from '@angular/common';
import { inject, isDevMode } from '@angular/core';
import { createNavigatorHttpProviders, provideAutoNavigator } from 'auto-navigator';
import type { NavigatorHostBridge, NavigatorKnowledge } from 'auto-navigator';

const screenId = 'navigator-smoke-home';
const settings = 'navigator-smoke-settings';
const openLead = 'navigator-smoke-open-lead';
const saveLead = 'navigator-smoke-save-lead';
const permission = 'navigator:smoke-test';
const revisions = new Map([
  ['lead-form-open', 'navigator-smoke-open-revision'],
  ['lead-created', 'navigator-smoke-save-revision'],
]);

const catalogue: NavigatorKnowledge = {
  version: '2',
  modules: [
    { id: 'preferences', name: 'Preferences', featureIds: ['settings'] },
    { id: 'sales', name: 'Sales', featureIds: ['leads'] },
  ],
  screens: [{ id: screenId, name: 'Home' }],
  controls: [
    { id: settings, screenId, label: 'Settings', permission },
    { id: openLead, screenId, label: 'Add Lead', permission },
    { id: saveLead, screenId, label: 'Save sample lead', permission },
  ],
  features: [
    {
      id: 'settings',
      name: 'Settings',
      description: 'Settings is where you manage app preferences.',
      keywords: ['preferences', 'configuration'],
      permission,
      location: { screenId, controlId: settings },
    },
    {
      id: 'leads',
      name: 'Leads',
      description: 'Use a sample lead to test the Add Lead workflow.',
      permission,
      presentation: { demoWorkflowId: 'add-lead' },
      location: { screenId, controlId: openLead },
      workflows: [
        {
          id: 'add-lead',
          name: 'Add a lead',
          description: 'Open the sample form, review the sample lead, and save it.',
          expectedResult: 'The sample lead was saved for this page session.',
          steps: [
            {
              id: 'open-form',
              screenId,
              controlId: openLead,
              instruction: 'Open the Add Lead form.',
              completionSignal: 'lead-form-open',
              risk: 'read',
              allowDemo: true,
            },
            {
              id: 'save-lead',
              screenId,
              controlId: saveLead,
              instruction: 'Review the prefilled sample lead and save it.',
              completionSignal: 'lead-created',
              risk: 'save',
              confirmation: 'Save the sample lead?',
              allowDemo: true,
              permission,
            },
          ],
        },
      ],
    },
  ],
};

/** Development-only fixture. Its actions only update the sample HTML fragment. */
function createNavigatorSmokeBridge(document: Document): NavigatorHostBridge {
  const fixture = () => document.getElementById('navigator-smoke-fixture');
  const getControl = (id: string) => {
    if (!catalogue.controls.some((control) => control.id === id)) return null;
    const element = document.getElementById(id);
    return element && fixture()?.contains(element) && !element.closest('[hidden]') ? element : null;
  };
  const readRevision = (completionSignal: string) => {
    const id = revisions.get(completionSignal);
    return id ? (fixture()?.querySelector<HTMLInputElement>(`#${id}`)?.valueAsNumber ?? -1) : -1;
  };

  return {
    isAuthenticated: () => isDevMode(),
    hasPermission: (requested) => isDevMode() && requested === permission,
    sanitizeRequest: (request) => request.trim() || null,
    loadKnowledge: async (signal) => {
      signal.throwIfAborted();
      return catalogue;
    },
    readContext: () => ({
      screenId,
      visibleControlIds: catalogue.controls.map(({ id }) => id).filter((id) => getControl(id)),
    }),
    getControl,
    readCompletionRevision: readRevision,
    execute: async (action, signal) => {
      signal.throwIfAborted();
      const step = catalogue.features
        .find(({ id }) => id === 'leads')
        ?.workflows?.[0].steps.find(({ id }) => id === action.stepId);
      if (
        !isDevMode() ||
        action.featureId !== 'leads' ||
        action.workflowId !== 'add-lead' ||
        !step ||
        step.controlId !== action.controlId ||
        step.completionSignal !== action.completionSignal ||
        (step.risk !== 'read' && !action.confirmed)
      )
        throw new Error('Unapproved smoke-test action.');
      const control = getControl(step.controlId);
      if (!control || control.tagName !== 'BUTTON')
        throw new Error('Sample control is unavailable.');
      control.click();
    },
    waitForCompletion: async (action, signal) => {
      signal.throwIfAborted();
      const revision = readRevision(action.completionSignal);
      return revision > action.previousRevision
        ? { signal: action.completionSignal, revision }
        : null;
    },
  };
}

export function provideNavigatorSmoke(voiceInput = false, recordingTarget?: string) {
  return provideAutoNavigator(() => ({
    applicationName: 'Test App',
    navigatorName: 'Auto Navigator',
    placeholder: 'What would you like to do in Test App?',
    features: { settings: true, leads: true },
    branding: { primaryColor: '#1C75BC', darkColor: '#1B4060' },
    defaultMode: 'demo',
    hostBridge: createNavigatorSmokeBridge(inject(DOCUMENT)),
    voiceInput,
    voiceCall: voiceInput,
    voiceCallGreeting: voiceInput ? 'Hi! Which feature would you like me to show you?' : undefined,
    recordingTarget,
    presentation: { demoOnExplain: true },
    providers: createNavigatorHttpProviders({ voiceInput }),
  }));
}

export const navigatorProvider = provideNavigatorSmoke();
