import { DOCUMENT } from '@angular/common';
import { Component, inject } from '@angular/core';
import { AutoNavigatorComponent, createNavigatorProjectBridge, provideAutoNavigator } from 'auto-navigator';
import { AuthService } from '../authentication/auth-service';
import { LOOKUP_LIST } from '../providers/lookupList.module';
import { isPatientDemoRequest, patientDemo, patientWorkflowId, withPatientDemo } from './patient-demo';
import moduleDemos from './module-demos.json';
import { findModuleDemo, moduleDemoLines } from './module-demos.mjs';
import { moduleFeatureId, moduleWorkflowId, withModuleDemos } from './module-demo-bridge';

const localOrigin = 'https://localhost:4361';

const navigatorProvider = provideAutoNavigator(() => {
  const auth = inject(AuthService);
  const state = inject(LOOKUP_LIST);
  const document = inject(DOCUMENT);
  const isAuthenticated = () =>
    !!auth.getAccessToken() && state.isEhrDataLoad && !state.isAdminPanelView &&
    !state.isSwitchPractice && !state.appStatus.isEhrLocked &&
    !state.appStatus.isSessionExpired && !state.appStatus.isMaintenanceMode;

  async function api(route: string, signal: AbortSignal, body?: unknown) {
    const headers = new Headers({
      Authorization: auth.getAuthorizationHeader(),
      'X-Device-Id': auth.getDeviceId(),
    });
    const multipart = body instanceof FormData;
    if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json');
    const payload = body instanceof FormData ? body : JSON.stringify(body);
    const response = await fetch('/api/navigator/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      body: payload,
      headers, signal, cache: 'no-store', redirect: 'error',
    });
    if (response.ok) return response;
    const failure = await response.json().catch(() => null);
    throw Object.assign(new Error('EHR Navigator request failed.'), { code: failure?.code });
  }

  const canCreatePatient = () => state.UserRights?.patient_edit === true;
  const patientBridge = withPatientDemo(createNavigatorProjectBridge({
    isAuthenticated,
    loadKnowledge: async (signal) => (await api('knowledge', signal)).json(),
    onAccessChanged: (refresh) => {
      const subscription = auth.accessTokenChanged.subscribe(refresh);
      return () => subscription.unsubscribe();
    },
  }), document, canCreatePatient);
  const hostBridge = withModuleDemos(patientBridge, document, moduleDemos);

  return {
    applicationName: 'Maximus EHR',
    navigatorName: 'EHR Navigator',
    launcherLabel: 'EHR Navigator',
    placeholder: 'Ask about an EHR feature. Use synthetic questions only.',
    voiceInput: true,
    voiceCall: true,
    presentation: { demoOnExplain: true },
    hostBridge,
    providers: {
      brain: {
        async explain({ request, selectedWorkflow }, signal) {
          if (isPatientDemoRequest(request) || selectedWorkflow?.featureId === patientDemo.featureId) {
            if (!hostBridge.hasPermission(patientDemo.permission)) {
              return {
                intent: 'unsupported',
                explanation: 'Create Patient is in Find/Open Patient. The New Patient form collects name, date of birth, and gender. Your EHR role needs patient-edit permission to open the form.',
              };
            }
            return {
              intent: selectedWorkflow ? 'workflow' : 'explanation',
              featureId: patientDemo.featureId,
              workflowId: selectedWorkflow ? patientWorkflowId : undefined,
              explanation: patientDemo.description,
            };
          }
          const module = selectedWorkflow
            ? moduleDemos.find((demo) => moduleFeatureId(demo) === selectedWorkflow.featureId)
            : findModuleDemo(moduleDemos, request);
          if (module && (await hostBridge.loadKnowledge(signal)).features
            .some(({ id }) => id === moduleFeatureId(module))) {
            return {
              intent: selectedWorkflow ? 'workflow' : 'explanation',
              featureId: moduleFeatureId(module),
              workflowId: selectedWorkflow ? moduleWorkflowId(module) : undefined,
              explanation: moduleDemoLines(module).description,
            };
          }
          return (await api('explain', signal, { request })).json();
        },
      },
      voice: {
        synthesize: async ({ text }, signal) => (await api('speech', signal, { text })).blob(),
      },
      transcription: {
        async transcribe(audio, signal) {
          const form = new FormData();
          form.set('audio', audio, 'question');
          const result = await (await api('transcribe', signal, form)).json();
          if (typeof result?.text !== 'string') throw new Error('Invalid transcript.');
          return result.text;
        },
      },
    },
  };
});

@Component({
  selector: 'ehr-navigator',
  imports: [AutoNavigatorComponent],
  providers: [navigatorProvider],
  template: '@if (local) { <auto-navigator /> }',
})
export class EhrNavigatorComponent {
  protected readonly local = inject(DOCUMENT).location?.origin === localOrigin;
}
