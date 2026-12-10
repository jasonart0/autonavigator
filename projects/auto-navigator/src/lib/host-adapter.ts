import type {
  NavigatorHostBridge,
  NavigatorHostKnowledgeBridge,
  NavigatorHostNavigationBridge,
  NavigatorHostSecurityBridge,
  NavigatorHostWorkflowBridge,
} from './contracts';

export interface NavigatorHostAdapterCapabilities {
  security: NavigatorHostSecurityBridge;
  knowledge: NavigatorHostKnowledgeBridge;
  navigation: NavigatorHostNavigationBridge;
  workflow?: NavigatorHostWorkflowBridge;
}

/** Composes application-specific capabilities without importing host concepts into the library. */
export function createNavigatorHostAdapter(capabilities: NavigatorHostAdapterCapabilities): NavigatorHostBridge {
  const { security, knowledge, navigation, workflow } = capabilities;
  for (const [name, owner] of [
    ['isAuthenticated', security], ['hasPermission', security], ['sanitizeRequest', security],
    ['loadKnowledge', knowledge], ['readContext', knowledge], ['getControl', navigation],
  ] as const) if (typeof owner?.[name as keyof typeof owner] !== 'function')
    throw new Error(`Navigator host adapter is missing ${name}.`);
  const adapter: NavigatorHostBridge = {
    isAuthenticated: () => security.isAuthenticated(),
    hasPermission: (permission) => security.hasPermission(permission),
    sanitizeRequest: (request) => security.sanitizeRequest(request),
    loadKnowledge: (signal) => knowledge.loadKnowledge(signal),
    readContext: () => knowledge.readContext(),
    getControl: (controlId) => navigation.getControl(controlId),
    onAccessChanged: knowledge.onAccessChanged?.bind(knowledge),
    onKnowledgeChanged: knowledge.onKnowledgeChanged?.bind(knowledge),
    readControlState: navigation.readControlState?.bind(navigation),
    describeManualNavigationControl: navigation.describeManualNavigationControl?.bind(navigation),
    executeManualNavigation: navigation.executeManualNavigation?.bind(navigation),
    navigate: navigation.navigate?.bind(navigation),
    execute: workflow?.execute?.bind(workflow),
    readCompletionRevision: workflow?.readCompletionRevision?.bind(workflow),
    waitForCompletion: workflow?.waitForCompletion?.bind(workflow),
    fillDemoDraft: workflow?.fillDemoDraft?.bind(workflow),
    prepareSyntheticTest: workflow?.prepareSyntheticTest?.bind(workflow),
    verifySyntheticTest: workflow?.verifySyntheticTest?.bind(workflow),
    cleanupSyntheticTest: workflow?.cleanupSyntheticTest?.bind(workflow),
    cancel: workflow?.cancel?.bind(workflow),
  };
  return Object.freeze(adapter);
}
