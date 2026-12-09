/*
 * Public API Surface of auto-navigator
 */

export { AutoNavigatorComponent, AutoNavigatorComponent as EhrNavigatorComponent } from './lib/auto-navigator';
export { provideAutoNavigator } from './lib/provider';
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
export { createEhrNavigator, type NavigatorEhrCatalogue } from './lib/ehr-configured';
export { createNavigatorKnowledgeLoader, type NavigatorMetadataRoute } from './lib/knowledge-sources';
export type * from './lib/contracts';
