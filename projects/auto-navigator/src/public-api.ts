/*
 * Public API Surface of auto-navigator
 */

export { AutoNavigatorComponent, AutoNavigatorComponent as EhrNavigatorComponent } from './lib/auto-navigator';
export { NAVIGATOR_CONFIG, NAVIGATOR_RUNTIME, provideAutoNavigator } from './lib/provider';
export {
  DemoNavigatorStrategy,
  ExplainerNavigatorStrategy,
  NavigatorIntelligenceInfrastructure,
  NavigatorKnowledgeInfrastructure,
  NavigatorRuntimeInfrastructure,
  NavigatorSessionInfrastructure,
  NavigatorVoiceInfrastructure,
  NavigatorWorkflowInfrastructure,
  TestNavigatorStrategy,
  activeNavigatorMode,
  navigatorExecutionStrategy,
} from './lib/infrastructure';
export { createNavigatorHttpProviders } from './lib/http-providers';
export { createDiscoveredNavigator, createNavigatorProjectBridge,
  type NavigatorDiscoveredOptions, type NavigatorProjectBridgeOptions } from './lib/project-bridge';
export {
  createConfiguredNavigator,
  type NavigatorConfiguredCombo,
  type NavigatorConfiguredDemo,
  type NavigatorConfiguredExplainer,
  type NavigatorConfiguredOptions,
  type NavigatorConfiguredStep,
  type NavigatorConfiguredTarget,
} from './lib/configured';
export { extendNavigatorKnowledge } from './lib/module-catalogue';
export { createCatalogueNavigator, createEhrNavigator, type NavigatorCatalogueOptions,
  type NavigatorEhrCatalogue, type NavigatorHostCatalogue } from './lib/ehr-configured';
export { createNavigatorHostAdapter, type NavigatorHostAdapterCapabilities } from './lib/host-adapter';
export { NavigatorSecurityPolicy, assertNavigatorBrowserConfig, assertNavigatorBrowserHeaders,
  type NavigatorEnvironmentSnapshot } from './lib/security';
export { createNavigatorKnowledgeLoader, type NavigatorKnowledgeLoader, type NavigatorMetadataRoute } from './lib/knowledge-sources';
export {
  NavigatorKnowledgeIndex,
  type NavigatorKnowledgeFragment,
  type NavigatorKnowledgeIndexOptions,
  type NavigatorKnowledgeIndexSource,
  type NavigatorKnowledgeSearchResult,
} from './lib/knowledge-index';
export {
  NavigatorNavigationEngine,
  NavigatorReplanRequiredError,
  type NavigatorApplicationState,
  type NavigatorNavigationDriver,
  type NavigatorNavigationEngineOptions,
  type NavigatorNavigationPhase,
  type NavigatorNavigationPlan,
  type NavigatorNavigationProgress,
  type NavigatorNavigationRequest,
  type NavigatorNavigationResult,
  type NavigatorPlannedAction,
} from './lib/navigation-engine';
export {
  NavigatorAutomatedTestingEngine,
  inferNavigatorTestLevel,
  type NavigatorAutomatedTestCase,
  type NavigatorAutomatedTestPlan,
  type NavigatorAutomatedTestReport,
  type NavigatorAutomatedTestRequest,
  type NavigatorAutomatedTestResult,
  type NavigatorAutomatedTestingOptions,
  type NavigatorTestEvidence,
} from './lib/automated-testing';
export {
  NavigatorQaHistory,
  createNavigatorQaReport,
  formatNavigatorQaReport,
  type NavigatorQaFailure,
  type NavigatorQaHistorySnapshot,
  type NavigatorQaPersistence,
  type NavigatorQaReport,
  type NavigatorQaReportFormat,
  type NavigatorQaReportScope,
} from './lib/qa-reporting';
export { AUTO_NAVIGATOR_VERSION } from './lib/version';
export {
  classifyNavigatorPrompt,
  navigatorIntent,
  navigatorPromptTokens,
  normalizeNavigatorPrompt,
  rankNavigatorFeatures,
  understandNavigatorPrompt,
  type NavigatorPromptCandidate,
  type NavigatorPromptIntent,
  type NavigatorPromptLanguage,
  type NavigatorPromptUnderstanding,
} from './lib/prompt-understanding';
export type * from './lib/contracts';
