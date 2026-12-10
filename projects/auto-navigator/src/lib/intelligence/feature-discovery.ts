import type {
  NavigatorConfig,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorStep,
} from '../core/contracts';
import { approvedFeatures, registered, safeText, verifiedPresentationDemo, verifiedWorkflow } from '../core/policy';

export interface RequestOption {
  id: string;
  label: string;
}

export function relatedTopics(
  knowledge: NavigatorKnowledge,
  host: NavigatorHostBridge,
  feature: NavigatorFeature,
): { module: boolean; topics: RequestOption[] } {
  const module = knowledge.modules.find(({ id }) => feature.id === `module-${id}`);
  const ids = new Set([...(module?.featureIds ?? []), ...(feature.relatedFeatureIds ?? [])]);
  ids.delete(feature.id);
  const topics = approvedFeatures(knowledge, host).flatMap(({ id, name }) => {
    const label = ids.has(id) && safeText(name, 120);
    return label ? [{ id, label }] : [];
  });
  return { module: !!module, topics };
}

interface WorkflowPreview extends RequestOption {
  description?: string;
  steps: readonly NavigatorStep[];
  expectedResult?: string;
  canRun: boolean;
}

interface FeaturePreview extends RequestOption {
  description?: string;
  benefit?: string;
  tutorialId?: string;
  workflows: WorkflowPreview[];
}

export interface RequestContext {
  screen?: string;
  features: FeaturePreview[];
  controls: (RequestOption & { question?: string })[];
}

export function buildRequestContext(
  knowledge: NavigatorKnowledge,
  config: NavigatorConfig,
  control: (location: NavigatorLocation) => HTMLElement | null,
): RequestContext {
  const host = config.hostBridge;
  const { screenId, visibleControlIds } = host.readContext();
  const screens = knowledge.screens.filter((screen) => screen.id === screenId);
  const screen = screens.length === 1 ? safeText(screens[0].name, 120) : undefined;
  const features: FeaturePreview[] = [];
  const locationQuestions = new Map<string, string>();
  const featureControls = new Set<string>();
  for (const feature of approvedFeatures(knowledge, host)) {
    const label = safeText(feature.name, 120);
    if (!label) continue;
    const workflows: WorkflowPreview[] = [];
    for (const entry of feature.workflows || []) {
      const workflow = verifiedWorkflow(knowledge, host, feature, entry.id);
      if (!workflow) continue;
      for (const step of workflow.steps) featureControls.add(step.controlId);
      const name = safeText(workflow.name, 120);
      const description = safeText(workflow.description);
      workflows.push({
        id: workflow.id,
        label: name || description || workflow.id,
        description: name ? description : undefined,
        steps: workflow.steps.map((step) => ({ ...step })),
        expectedResult: safeText(workflow.expectedResult),
        canRun: config.defaultMode === 'demo' && workflow.steps.every((step) => step.allowDemo),
      });
    }
    features.push({
      id: feature.id,
      label,
      description: safeText(feature.description),
      benefit: safeText(feature.benefit),
      tutorialId: config.presentation?.demoOnExplain
        ? verifiedPresentationDemo(knowledge, host, feature)?.id : undefined,
      workflows,
    });
    const location = feature.location;
    if (location && location.screenId === screenId) {
      featureControls.add(location.controlId);
      locationQuestions.set(location.controlId, `Where is ${label}?`);
    }
  }

  const controls: (RequestOption & { question?: string })[] = [];
  const visible = visibleControlIds && new Set(visibleControlIds);
  for (const { id, screenId: controlScreen, label } of knowledge.controls) {
    if (controlScreen !== screenId || (visible && !visible.has(id))) continue;
    if (config.features && !featureControls.has(id)) continue;
    const name = safeText(label, 120);
    const location = { screenId: controlScreen, controlId: id };
    if (!name || !registered(knowledge, host, location)) continue;
    const element = control(location);
    if (
      !element ||
      element.closest('[hidden], [aria-hidden="true"]') ||
      element.checkVisibility?.({ visibilityProperty: true }) === false
    )
      continue;
    controls.push({ id, label: name, question: locationQuestions.get(id) });
  }

  return { screen, features, controls };
}
