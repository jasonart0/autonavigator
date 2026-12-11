/*
 * Public API Surface of auto-navigator
 */

export { AutoNavigatorComponent, AutoNavigatorComponent as EhrNavigatorComponent } from './lib/auto-navigator';
export { NAVIGATOR_CONFIG, NAVIGATOR_RUNTIME, provideAutoNavigator } from './lib/core/provider';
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
} from './lib/core/infrastructure';
export { createNavigatorHttpProviders } from './lib/http-providers';
export { createDiscoveredNavigator, createNavigatorProjectBridge,
  type NavigatorDiscoveredOptions, type NavigatorProjectBridgeOptions } from './lib/intelligence/project-bridge';
export {
  createConfiguredNavigator,
  type NavigatorConfiguredCombo,
  type NavigatorConfiguredDemo,
  type NavigatorConfiguredExplainer,
  type NavigatorConfiguredOptions,
  type NavigatorConfiguredStep,
  type NavigatorConfiguredTarget,
} from './lib/navigation/configured';
export { extendNavigatorKnowledge } from './lib/intelligence/module-catalogue';
export { createCatalogueNavigator, createEhrNavigator, type NavigatorCatalogueOptions,
  type NavigatorEhrCatalogue, type NavigatorHostCatalogue } from './lib/navigation/catalogue-navigator';
export { createNavigatorHostAdapter, type NavigatorHostAdapterCapabilities } from './lib/core/host-adapter';
export { NavigatorSecurityPolicy, assertNavigatorBrowserConfig, assertNavigatorBrowserHeaders,
  type NavigatorEnvironmentSnapshot } from './lib/core/security';
export { createNavigatorKnowledgeLoader, type NavigatorKnowledgeLoader, type NavigatorMetadataRoute } from './lib/intelligence/knowledge-sources';
export {
  NavigatorKnowledgeIndex,
  type NavigatorKnowledgeFragment,
  type NavigatorKnowledgeIndexOptions,
  type NavigatorKnowledgeIndexSource,
  type NavigatorKnowledgeSearchResult,
} from './lib/intelligence/knowledge-index';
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
} from './lib/navigation/navigation-engine';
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
} from './lib/testing/automated-testing';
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
} from './lib/testing/qa-reporting';
export {
  NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION,
  NavigatorQaRunnerDriver,
  type NavigatorQaRunnerActionReceipt,
  type NavigatorQaRunnerActionRequest,
  type NavigatorQaRunnerDriverOptions,
  type NavigatorQaRunnerTransport,
} from './lib/testing/qa-runner';
export { AUTO_NAVIGATOR_VERSION } from './lib/core/version';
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
} from './lib/intelligence/prompt-understanding';
export type * from './lib/core/contracts';
