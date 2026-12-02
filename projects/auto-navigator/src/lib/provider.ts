import { InjectionToken, Provider } from '@angular/core';
import type { NavigatorConfig } from './contracts';
import { createNavigatorHttpProviders } from './http-providers';

export const NAVIGATOR_CONFIG = new InjectionToken<NavigatorConfig>('Auto Navigator configuration');

export function provideAutoNavigator(config: NavigatorConfig | (() => NavigatorConfig)): Provider {
  const configure = (value: NavigatorConfig): NavigatorConfig => {
    if (!value.apiEndpoint) return value;
    return {
      ...value,
      providers: {
        ...createNavigatorHttpProviders({ endpoint: value.apiEndpoint, voiceInput: value.voiceInput }),
        ...value.providers,
      },
    };
  };
  return typeof config === 'function'
    ? { provide: NAVIGATOR_CONFIG, useFactory: () => configure(config()) }
    : { provide: NAVIGATOR_CONFIG, useValue: configure(config) };
}
