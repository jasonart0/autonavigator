import { createConfiguredNavigator, type NavigatorConfiguredOptions } from './configured';
import { safeText } from './policy';
import { createEhrScribePreview } from './ehr-scribe-preview';

type Workflows = Pick<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'>;

export interface NavigatorEhrCatalogue {
  features?: readonly {
    id: string;
    name: string;
    description?: string | null;
    aliases?: readonly string[];
    permission?: string | null;
    path?: { steps?: readonly { action: string; label: string; recordChange?: boolean }[] } | null;
  }[];
  /** Host-authored executable workflows in the configured adapter schema. */
  workflows?: {
    demos?: readonly unknown[];
    explainers?: readonly unknown[];
    combos?: readonly unknown[];
  };
}

type EhrNavigatorOptions = Omit<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'> & {
  catalogue?: NavigatorEhrCatalogue;
};

/** EHR UI defaults with host-owned workflows and optional project discovery. */
export function createEhrNavigator(options: EhrNavigatorOptions) {
  const { catalogue, showPreview, canShowPreview, ...config } = options;
  // The configured adapter validates registered IDs, selectors and transitions before exposing them.
  const workflows = catalogue?.workflows as Workflows | undefined;
  const scribe = workflows?.demos?.find(({ preview, permission }) =>
    preview?.id === 'ai-scribe-demo' && preview.panel === '[data-ehr-scribe-preview]' && permission === 'ai_assistant');
  const scribePreview = !showPreview && scribe ? createEhrScribePreview(options.document) : undefined;
  const existing = new Set([
    ...(workflows?.demos ?? []), ...(workflows?.explainers ?? []), ...(workflows?.combos ?? []),
  ].map(({ id }) => id));
  const catalogueHelp = catalogue?.features?.flatMap(({ id, name, description, aliases, permission, path }) => {
    const summary = safeText(description, 500);
    if (existing.has(id) || !/^[a-zA-Z0-9_-]{1,48}$/.test(id) || !safeText(name, 120) || !summary) return [];
    const labels = path?.steps?.flatMap(({ label, action, recordChange }) =>
      action === 'open' && !recordChange ? safeText(label, 100) || [] : [],
    ).slice(0, 6);
    const help = labels?.length ? safeText(`${summary} Path: ${labels.join(' → ')}.`, 500) || summary : summary;
    return [{ id, name, description: help, aliases, permission: permission ?? undefined }];
  }) ?? [];
  const activeTab = () => options.document.querySelector('nav-main .main-left-nav a[role="tab"][aria-selected="true"]');
  return createConfiguredNavigator({ ...config, ...workflows,
    showPreview: showPreview ?? scribePreview,
    canShowPreview: showPreview ? canShowPreview : (id) => id === 'ai-scribe-demo',
    explainers: [...(workflows?.explainers ?? []), ...catalogueHelp], voiceInput: options.voiceInput ?? true,
    deviceSelection: options.deviceSelection ?? true,
    voiceCall: options.voiceCall ?? options.voiceInput ?? true,
    voiceCallGreeting: options.voiceCallGreeting ?? 'Hi! Which feature would you like me to show you?',
    recordingTarget: options.recordingTarget ?? 'app-root',
    manualNavigationRoot: options.manualNavigationRoot ?? (() =>
      options.document.querySelector<HTMLElement>('nav-main .main-left-nav')),
    readHelpModule: options.readHelpModule ?? (() => {
      const tab = activeTab();
      return tab?.getAttribute('aria-label') || tab?.textContent || undefined;
    }),
    screenGuideRoot: options.screenGuideRoot ?? (() => {
      const panelId = activeTab()?.getAttribute('aria-controls');
      return panelId ? options.document.getElementById(panelId) : null;
    }),
    voiceCallReplies: options.voiceCallReplies ?? {
      hello: 'Hi! What would you like to look at together?',
      'thank you': 'You’re welcome! What else would you like to see?',
    },
  });
}
