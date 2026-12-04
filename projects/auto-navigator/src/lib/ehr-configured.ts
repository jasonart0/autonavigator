import { createConfiguredNavigator, type NavigatorConfiguredOptions } from './configured';
import catalogue from './ehr-catalogue.json';

type EhrNavigatorOptions = Omit<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'>;

/** Preapproved read-only EHR walkthroughs plus optional sandbox discovery. */
export function createEhrNavigator(options: EhrNavigatorOptions) {
  const presets = catalogue as Pick<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'>;
  return createConfiguredNavigator({ ...presets, ...options, voiceInput: options.voiceInput ?? true,
    voiceCall: options.voiceCall ?? options.voiceInput ?? true,
    voiceCallGreeting: options.voiceCallGreeting ?? 'Hi! Which feature would you like me to show you?',
    recordingTarget: options.recordingTarget ?? 'app-root',
    screenGuideRoot: options.screenGuideRoot ?? (() => {
      const tab = options.document.querySelector('nav-main .main-left-nav a[role="tab"][aria-selected="true"]');
      const panelId = tab?.getAttribute('aria-controls');
      return panelId ? options.document.getElementById(panelId) : null;
    }),
    voiceCallReplies: options.voiceCallReplies ?? {
      hello: 'Hi! What would you like to look at together?',
      'thank you': 'You’re welcome! What else would you like to see?',
    },
  });
}
