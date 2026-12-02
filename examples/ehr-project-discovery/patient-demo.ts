import type { NavigatorHostBridge, NavigatorKnowledge, NavigatorStep } from 'auto-navigator';
import demo from './patient-demo.json';
import { ehrNavigationScreen } from './module-demo-bridge';

export const patientDemo = demo;
const workflowId = 'ehr-open-patient-form';
const screenId = ehrNavigationScreen;
const steps: NavigatorStep[] = [
  {
    id: 'open-patient-tab', controlId: 'ehr-patient-tab', completionSignal: 'ehr-patient-tab-visible',
    screenId, instruction: demo.tabInstruction, permission: demo.permission, risk: 'read', allowDemo: true,
  },
  {
    id: 'open-new-patient', controlId: 'ehr-create-patient', completionSignal: 'ehr-new-patient-visible',
    screenId, instruction: demo.instruction, permission: demo.permission, risk: 'read', allowDemo: true,
  },
  {
    id: 'explain-patient-form', controlId: 'ehr-new-patient-form', completionSignal: 'ehr-new-patient-reviewed',
    screenId, instruction: demo.formInstruction, permission: demo.permission, risk: 'read', allowDemo: true,
  },
];
const [tabStep, createStep, formStep] = steps;

export const patientWorkflowId = workflowId;

export function isPatientDemoRequest(question: string): boolean {
  const command = question.normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(?:please |show me how to |how (?:do i|to) |explain )/, '')
    .replace(/ please$/, '');
  return demo.aliases.includes(command);
}

export function withPatientDemo(
  bridge: NavigatorHostBridge,
  document: Document,
  canCreate: () => boolean,
): NavigatorHostBridge {
  let revision = 0;
  const visible = (selector: string): HTMLElement | null => {
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .find((element) => element.getClientRects().length > 0) ?? null;
  };
  const search = () => visible('[data-ehr-navigator="create-patient"]:not(:disabled)');
  const form = () => visible('[data-ehr-navigator="new-patient"]');
  const tab = () => visible('[data-ehr-navigator="patient-tab"]');
  const permitted = () => bridge.isAuthenticated() && canCreate();

  function waitUntil<T>(read: () => T | null, signal: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const observer = new MutationObserver(check);
      const abort = () => {
        cleanup();
        reject(signal.reason);
      };
      function cleanup() {
        observer.disconnect();
        signal.removeEventListener('abort', abort);
      }
      function check() {
        if (!permitted()) {
          cleanup();
          reject(new Error('Patient registration access changed.'));
          return;
        }
        const value = read();
        if (value === null) return;
        cleanup();
        resolve(value);
      }
      signal.addEventListener('abort', abort, { once: true });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
      check();
    });
  }

  return {
    ...bridge,
    hasPermission: (permission) => permission === demo.permission && permitted(),
    async loadKnowledge(signal): Promise<NavigatorKnowledge> {
      const knowledge = await bridge.loadKnowledge(signal);
      if (!permitted()) return knowledge;
      return {
        ...knowledge,
        screens: [...knowledge.screens, { id: screenId, name: 'Find/Open Patient' }],
        controls: [
          ...knowledge.controls,
          { id: tabStep.controlId, screenId, label: 'Find/Open Patient', permission: demo.permission },
          { id: createStep.controlId, screenId, label: 'Create Patient', permission: demo.permission },
          { id: formStep.controlId, screenId, label: 'New Patient form', permission: demo.permission },
        ],
        features: [...knowledge.features, {
          id: demo.featureId,
          name: demo.name,
          description: demo.description,
          keywords: demo.aliases,
          permission: demo.permission,
          presentation: { demoWorkflowId: workflowId, intro: demo.intro, outro: demo.outro },
          workflows: [{
            id: workflowId, name: demo.name, description: demo.description,
            steps, expectedResult: demo.result,
          }],
        }],
      };
    },
    readContext: () => permitted() && tab() ? { screenId } : {},
    getControl(id) {
      if (!permitted()) return null;
      if (id === tabStep.controlId) return tab();
      if (id === createStep.controlId) return form() || search();
      if (id === formStep.controlId) return form();
      return null;
    },
    async execute(action, signal) {
      signal.throwIfAborted();
      const step = steps.find(({ id }) => id === action.stepId);
      if (!permitted() || action.featureId !== demo.featureId ||
          action.workflowId !== workflowId || !step ||
          action.controlId !== step.controlId || action.completionSignal !== step.completionSignal)
        throw new Error('Unapproved patient registration action.');
      if (step === formStep || form()) return;
      const target = step === tabStep ? tab() : search();
      if (!target) throw new Error('The approved patient registration control is unavailable.');
      target.click();
    },
    readCompletionRevision: () => revision,
    async waitForCompletion(action, signal) {
      const step = steps.find(({ id }) => id === action.stepId);
      if (!step || action.completionSignal !== step.completionSignal) return null;
      await waitUntil(step === tabStep ? () => form() || search() : form, signal);
      return { signal: step.completionSignal, revision: ++revision };
    },
  };
}
