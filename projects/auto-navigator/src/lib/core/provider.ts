import { InjectionToken, Provider } from '@angular/core';
import type { NavigatorConfig } from './contracts';
import { createNavigatorHttpProviders } from '../http-providers';
import { NavigatorRuntimeInfrastructure } from './infrastructure';
import { assertNavigatorBrowserConfig } from './security';

export const NAVIGATOR_CONFIG = new InjectionToken<NavigatorConfig>('Auto Navigator configuration');
export const NAVIGATOR_RUNTIME = new InjectionToken<NavigatorRuntimeInfrastructure>('Auto Navigator runtime');

export function provideAutoNavigator(config: NavigatorConfig | (() => NavigatorConfig)): Provider[] {
  const configure = (value: NavigatorConfig): NavigatorConfig => {
    assertNavigatorBrowserConfig(value);
    if (!value.apiEndpoint) return value;
    return {
      ...value,
      providers: {
        ...createNavigatorHttpProviders({ endpoint: value.apiEndpoint, voiceInput: value.voiceInput }),
        ...value.providers,
      },
    };
  };
  const configured: Provider = typeof config === 'function'
    ? { provide: NAVIGATOR_CONFIG, useFactory: () => configure(config()) }
    : { provide: NAVIGATOR_CONFIG, useValue: configure(config) };
  return [
    configured,
    {
      provide: NAVIGATOR_RUNTIME,
      useFactory: (value: NavigatorConfig) => new NavigatorRuntimeInfrastructure(value),
      deps: [NAVIGATOR_CONFIG],
    },
  ];
}
