import { DOCUMENT } from '@angular/common';
import { inject } from '@angular/core';
import { createCatalogueNavigator, provideAutoNavigator } from 'auto-navigator';
import { AuthService } from '../authentication/auth-service';
import { LOOKUP_LIST } from '../providers/lookupList.module';
import catalogue from './catalogue.json';

export const navigatorProvider = provideAutoNavigator(() => {
  const auth = inject(AuthService);
  const state = inject(LOOKUP_LIST);
  const document = inject(DOCUMENT);
  const isAuthenticated = () => !!auth.getAccessToken() && state.isEhrDataLoad &&
    !state.isAdminPanelView && !state.isSwitchPractice && !state.appStatus.isEhrLocked &&
    !state.appStatus.isSessionExpired && !state.appStatus.isMaintenanceMode;

  const origin = 'https://localhost:4361';
  return createCatalogueNavigator({
    catalogue,
    document,
    applicationName: 'Maximus EHR',
    navigatorName: 'EHR Navigator',
    launcherLabel: 'EHR Navigator',
    apiEndpoint: '/api/navigator',
    placeholder: 'Ask for a tutorial, for example: Show me the Scheduler.',
    submitLabel: 'Show me',
    voiceInput: true,
    voiceCall: true,
    deviceSelection: true,
    recordingTarget: 'app-root',
    manualNavigationRoot: () => document.querySelector<HTMLElement>('nav-main .main-left-nav'),
    navigateNamedTabs: true,
    liveNavigationOnly: true,
    environment: {
      current: () => ({ id: 'maximus-ehr-demo', kind: 'demo', origin }),
      isAuthorized: (capability) => capability !== 'test' && isAuthenticated(),
    },
    isAuthenticated,
    hasPermission: (permission) => {
      if (permission === 'patient_edit') return state.UserRights?.patient_edit === true;
      if (permission === 'scheduler_edit') return state.UserRights?.scheduler_edit === true;
      return permission === 'ai_assistant' &&
        state.isAICopilotEnabled === true && state.UserRights?.ai_assistant === true;
    },
    automaticDemo: {
      sandboxOrigin: origin,
      isAuthorized: isAuthenticated,
      // Optional overrides by discovered name or ID. The default is 'combo'.
      modes: {},
    },
    headers: () => ({ Authorization: auth.getAuthorizationHeader(), 'X-Device-Id': auth.getDeviceId() }),
    onAccessChanged: (refresh) => {
      const subscription = auth.accessTokenChanged.subscribe(refresh);
      return () => subscription.unsubscribe();
    },
  });
});
