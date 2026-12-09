import { createConfiguredNavigator, type NavigatorConfiguredDemo, type NavigatorConfiguredOptions } from './configured';
import { safeText } from './policy';
import liveScribe from './ehr-scribe-live.json';
import patientAppointment from './ehr-patient-appointment.json';
import { appointmentDraftTopic, fillEhrAppointmentDraft } from './ehr-appointment-draft';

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
  const configured = catalogue?.workflows as Workflows | undefined;
  const scribe = !showPreview && configured?.demos?.find(({ preview, permission }) =>
    preview?.id === 'ai-scribe-demo' && preview.panel === '[data-ehr-scribe-preview]' && permission === 'ai_assistant');
  const scribeExplainers = scribe ? new Set(configured?.combos?.filter(({ demoId }) => demoId === scribe.id)
    .map(({ explainerId }) => explainerId)) : undefined;
  const workflows = scribe ? {
    demos: configured?.demos?.map((demo) => demo === scribe ? { ...demo, ...liveScribe, preview: undefined } : demo),
    explainers: configured?.explainers?.map((entry) => scribeExplainers?.has(entry.id)
      ? { ...entry, description: liveScribe.description } : entry),
    combos: configured?.combos?.map((combo) => combo.demoId === scribe.id
      ? { ...combo, intro: liveScribe.intro, outro: liveScribe.outro } : combo),
  } : configured;
  const existing = new Set([
    ...(workflows?.demos ?? []), ...(workflows?.explainers ?? []), ...(workflows?.combos ?? []),
  ].map(({ id }) => id));
  const live = options.liveNavigationOnly ?? true;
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
  const navigator = createConfiguredNavigator({ ...config, ...workflows,
    ...(live ? { demos: [...(workflows?.demos ?? []).filter(({ id }) => id !== patientAppointment.id),
      patientAppointment as NavigatorConfiguredDemo] } : {}),
    showPreview, canShowPreview,
    explainers: [...(workflows?.explainers ?? []), ...catalogueHelp], voiceInput: options.voiceInput ?? true,
    deviceSelection: options.deviceSelection ?? true,
    voiceCall: options.voiceCall ?? options.voiceInput ?? true,
    voiceCallGreeting: options.voiceCallGreeting ?? 'Hi! Which feature would you like me to show you?',
    recordingTarget: options.recordingTarget ?? 'app-root',
    manualNavigationRoot: options.manualNavigationRoot ?? (() =>
      options.document.querySelector<HTMLElement>('nav-main .main-left-nav')),
    navigateNamedTabs: options.navigateNamedTabs ?? true,
    liveNavigationOnly: live,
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
  if (!live) return navigator;
  const { hostBridge, providers } = navigator;
  const brain = providers?.brain;
  if (!brain) return navigator;
  return {
    ...navigator,
    hostBridge: {
      ...hostBridge,
      async fillDemoDraft(workflowId: string, request: string, signal: AbortSignal) {
        if (workflowId !== patientAppointment.workflowId) return;
        return fillEhrAppointmentDraft(options.document, request, signal, () =>
          hostBridge.isAuthenticated() && hostBridge.hasPermission(patientAppointment.permission));
      },
    },
    providers: { ...providers, brain: { ...brain,
      explain: (input: Parameters<typeof brain.explain>[0], signal: AbortSignal) =>
        brain.explain({ ...input, request: appointmentDraftTopic(input.request) ?? input.request }, signal),
    } },
  };
}
