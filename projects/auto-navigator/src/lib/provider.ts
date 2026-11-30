import { InjectionToken, Provider } from '@angular/core';
import type { NavigatorConfig } from './contracts';

export const NAVIGATOR_CONFIG = new InjectionToken<NavigatorConfig>('Auto Navigator configuration');

export function provideAutoNavigator(config: NavigatorConfig | (() => NavigatorConfig)): Provider {
  return typeof config === 'function'
    ? { provide: NAVIGATOR_CONFIG, useFactory: config }
    : { provide: NAVIGATOR_CONFIG, useValue: config };
}
