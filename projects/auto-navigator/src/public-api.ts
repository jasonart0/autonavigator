/*
 * Public API Surface of auto-navigator
 */

export { AutoNavigatorComponent } from './lib/auto-navigator';
export { provideAutoNavigator } from './lib/provider';
export { createNavigatorHttpProviders } from './lib/http-providers';
export { extendNavigatorKnowledge } from './lib/module-catalogue';
export { createNavigatorKnowledgeLoader, type NavigatorMetadataRoute } from './lib/knowledge-sources';
export type * from './lib/contracts';
