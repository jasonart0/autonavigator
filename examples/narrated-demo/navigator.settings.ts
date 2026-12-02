import type { NavigatorConfig } from 'auto-navigator';

export const navigatorSettings = {
  applicationName: 'Maximus EHR',
  navigatorName: 'EHR Navigator',
  presentation: {
    demoOnExplain: true,
    intro: 'Here is how {featureName} works in {applicationName}.',
    outro: 'That is how {featureName} fits into your work in {applicationName}.',
  },
} satisfies Pick<NavigatorConfig, 'applicationName' | 'navigatorName' | 'presentation'>;
