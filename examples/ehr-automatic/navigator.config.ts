import { inject } from '@angular/core';
import { createDiscoveredNavigator, provideAutoNavigator } from 'auto-navigator';
import { AuthService } from '../authentication/auth-service';
import { LOOKUP_LIST } from '../providers/lookupList.module';

export const navigatorProvider = provideAutoNavigator(() => {
  const auth = inject(AuthService);
  const state = inject(LOOKUP_LIST);
  const isAuthenticated = () => !!auth.getAccessToken() && state.isEhrDataLoad &&
    !state.isAdminPanelView && !state.isSwitchPractice && !state.appStatus.isEhrLocked &&
    !state.appStatus.isSessionExpired && !state.appStatus.isMaintenanceMode;

  return createDiscoveredNavigator({
    applicationName: 'Maximus EHR',
    navigatorName: 'EHR Navigator',
    launcherLabel: 'EHR Navigator',
    endpoint: '/api/navigator',
    isAuthenticated,
    automaticDemo: {
      sandboxOrigin: 'https://localhost:4361',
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
