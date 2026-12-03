import { createConfiguredNavigator, type NavigatorConfiguredOptions } from './configured';
import catalogue from './ehr-catalogue.json';

type EhrNavigatorOptions = Omit<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'>;

/** Preapproved read-only EHR walkthroughs plus optional sandbox discovery. */
export function createEhrNavigator(options: EhrNavigatorOptions) {
  const presets = catalogue as Pick<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'>;
  return createConfiguredNavigator({ ...presets, ...options, voiceInput: options.voiceInput ?? true,
    voiceCall: options.voiceCall ?? options.voiceInput ?? true });
}
