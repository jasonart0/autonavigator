import type {
  NavigatorBrainRequest,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorMode,
  NavigatorScreenContext,
  NavigatorStateExpectation,
  NavigatorWorkflow,
} from './contracts';
import { rankNavigatorFeatures, understandNavigatorPrompt } from '../intelligence/prompt-understanding';

export function containsSensitiveText(value: string): boolean {
  return /\bsk-(?:proj-|svcacct-|admin-)?[\w-]{16,}|\bBearer\s+\S+|\b(?:password|secret|api[-_ ]key|token|mrn|patient name|date of birth)\s*[:=]|\b\d{3}-\d{2}-\d{4}\b|[\w.+-]+@[\w.-]+\.\w+/i.test(
    value,
  );
}

export function safeText(value: unknown, limit = 2500): string | undefined {
  return typeof value === 'string' &&
    value.trim() &&
    value.length <= limit &&
    !containsSensitiveText(value)
    ? value.trim()
    : undefined;
}

/** A draft demo cannot commit a form, even when a save is implemented as a plain button. */
export function finalizesDemo(element: HTMLElement): boolean {
  if (element.matches('button[type="submit"], input[type="submit"], button[type="reset"], input[type="image"]') ||
      (element instanceof HTMLButtonElement && !!element.form && element.type !== 'button')) return true;
  const label = [element.getAttribute('aria-label'), element.textContent, element.getAttribute('title')].join(' ');
  return /\b(?:save|submit|book|confirm|finish|send|delete|sign|publish|check\s*in|check\s*out)\b/i.test(label);
}

const identifier = /^[a-zA-Z0-9_-]{1,80}$/;
const risks = new Set(['read', 'record', 'save', 'submit', 'send', 'modify']);

function approvedStateExpectation(
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
  expected?: NavigatorStateExpectation,
): boolean {
  if (!expected) return true;
  if (expected.screenId &&
      (!identifier.test(expected.screenId) || !knowledge.screens.some(({ id }) => id === expected.screenId)))
    return false;
  const ids = [
    ...(expected.visibleControlIds || []),
    ...(expected.hiddenControlIds || []),
    ...(expected.selectedControlId ? [expected.selectedControlId] : []),
    ...(expected.expandedControlId ? [expected.expandedControlId] : []),
  ];
  return ids.length <= 30 && new Set(ids).size === ids.length && ids.every((id) =>
    identifier.test(id) && knowledge.controls.some((control) =>
      control.id === id && permitted(bridge, control.permission)));
}

export function permitted(bridge: NavigatorHostBridge, permission?: string): boolean {
  return bridge.isAuthenticated() && (!permission || bridge.hasPermission(permission));
}

export function registered(
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
  location: NavigatorLocation,
): boolean {
  return (
    identifier.test(location.screenId) &&
    identifier.test(location.controlId) &&
    knowledge.screens.filter((screen) => screen.id === location.screenId).length === 1 &&
    knowledge.controls.filter((control) => control.id === location.controlId).length === 1 &&
    knowledge.controls.some(
      (control) =>
        control.id === location.controlId &&
        control.screenId === location.screenId &&
        permitted(bridge, control.permission),
    )
  );
}

export function approvedContext(
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
): NavigatorScreenContext {
  const current = bridge.readContext();
  const screen = current.screenId;
  if (!screen || !identifier.test(screen) || !knowledge.screens.some((item) => item.id === screen))
    return {};
  const approved = new Set(
    approvedFeatures(knowledge, bridge).flatMap((feature) => [
      ...(feature.location?.screenId === screen ? [feature.location.controlId] : []),
      ...(feature.workflows || []).flatMap((workflow) =>
        workflow.steps
          .filter((step) => step.screenId === screen && permitted(bridge, step.permission))
          .map((step) => step.controlId),
      ),
    ]),
  );
  if (!approved.size) return {};
  const allowed = (controlId: string) =>
    approved.has(controlId) && registered(knowledge, bridge, { screenId: screen, controlId });
  return {
    screenId: screen,
    focusedControlId:
      current.focusedControlId && allowed(current.focusedControlId)
        ? current.focusedControlId
        : undefined,
    visibleControlIds: [...new Set(current.visibleControlIds || [])].filter(allowed).slice(0, 30),
  };
}

export function approvedFeatures(
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
): NavigatorFeature[] {
  const counts = new Map<string, number>();
  for (const { id } of knowledge.features) counts.set(id, (counts.get(id) ?? 0) + 1);
  return knowledge.features.filter(
    (feature) =>
      identifier.test(feature.id) &&
      feature.status !== 'restricted' &&
      permitted(bridge, feature.permission) &&
      counts.get(feature.id) === 1,
  );
}

export function verifiedWorkflow(
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
  feature: NavigatorFeature,
  id: string,
): NavigatorWorkflow | undefined {
  if (feature.status === 'restricted' || feature.status === 'unavailable') return;
  const candidates = feature.workflows?.filter((workflow) => workflow.id === id);
  if (!identifier.test(id) || candidates?.length !== 1) return;
  const workflow = candidates[0];
  if (
    !workflow.steps.length ||
    !bridge.readCompletionRevision ||
    !bridge.waitForCompletion ||
    new Set(workflow.steps.map((step) => step.id)).size !== workflow.steps.length
  )
    return;
  if (
    workflow.steps.every(
      (step) =>
        registered(knowledge, bridge, step) &&
        permitted(bridge, step.permission) &&
        identifier.test(step.id) &&
        identifier.test(step.completionSignal) &&
        safeText(step.instruction) &&
        risks.has(step.risk) &&
        (step.risk === 'read' || safeText(step.confirmation)) &&
        (!step.guideEvent || ['click', 'input', 'change', 'submit'].includes(step.guideEvent)) &&
        approvedStateExpectation(knowledge, bridge, step.expectedState) &&
        (!step.alternatives || (
          step.alternatives.length <= 8 &&
          new Set(step.alternatives.map(({ id }) => id)).size === step.alternatives.length &&
          step.alternatives.every((alternative) =>
            identifier.test(alternative.id) &&
            registered(knowledge, bridge, alternative) &&
            permitted(bridge, alternative.permission) &&
            (!alternative.completionSignal || identifier.test(alternative.completionSignal)) &&
            approvedStateExpectation(knowledge, bridge, alternative.expectedState))
        )) &&
        (!step.allowDemo || bridge.execute),
    )
  ) {
    const test = workflow.test;
    if (test && (
      (test.level !== undefined && ![1, 2, 3].includes(test.level)) ||
      (test.syntheticData?.length ?? 0) > 20 ||
      test.syntheticData?.some((item) => !safeText(item, 180)) ||
      (test.potentialFailures?.length ?? 0) > 20 ||
      test.potentialFailures?.some((item) => !safeText(item, 240)) ||
      (test.backendExpectation !== undefined && !safeText(test.backendExpectation, 500))
    )) return;
    if (workflow.alternativeWorkflowIds && (
      workflow.alternativeWorkflowIds.length > 8 ||
      new Set(workflow.alternativeWorkflowIds).size !== workflow.alternativeWorkflowIds.length ||
      workflow.alternativeWorkflowIds.some((alternativeId) => !identifier.test(alternativeId))
    )) return;
    return workflow;
  }
  return undefined;
}

export function verifiedPresentationDemo(
  knowledge: NavigatorKnowledge,
  host: NavigatorHostBridge,
  feature: NavigatorFeature,
): NavigatorWorkflow | undefined {
  const id = feature.presentation?.demoWorkflowId;
  if (!id) return;
  const workflow = verifiedWorkflow(knowledge, host, feature, id);
  if (workflow?.steps.every((step) => step.risk === 'read' && step.allowDemo === true))
    return workflow;
  return undefined;
}

function relevantFeatures(
  features: NavigatorFeature[],
  request: string,
  moduleNames: ReadonlyMap<string, readonly string[]>,
  previousFeatureId?: string,
): NavigatorFeature[] {
  if (features.length <= 60) return features;
  const enriched = features.map((feature) => ({ ...feature,
    keywords: [...(feature.keywords ?? []), ...(moduleNames.get(feature.id) ?? [])],
  }));
  const byId = new Map(features.map((feature) => [feature.id, feature]));
  const ranked = rankNavigatorFeatures(request, enriched, previousFeatureId)
    .flatMap(({ featureId }) => byId.get(featureId) ?? []);
  const included = new Set(ranked.map(({ id }) => id));
  return [...ranked, ...features.filter(({ id }) => !included.has(id))].slice(0, 60);
}

export function brainRequest(
  request: string,
  mode: NavigatorMode,
  applicationName: string,
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
  previousFeatureId?: string,
  previousStepId?: string,
  previousIntent?: NavigatorBrainRequest['previousIntent'],
  selectedWorkflow?: NavigatorBrainRequest['selectedWorkflow'],
): NavigatorBrainRequest {
  const features = approvedFeatures(knowledge, bridge);
  const selected =
    selectedWorkflow && features.find((feature) => feature.id === selectedWorkflow.featureId);
  if (
    selectedWorkflow &&
    (!selected || !verifiedWorkflow(knowledge, bridge, selected, selectedWorkflow.workflowId))
  )
    throw new Error('The selected workflow is not available.');
  const previous = features.find((feature) => feature.id === previousFeatureId);
  const previousStepIsApproved = previous?.workflows?.some((workflow) =>
    verifiedWorkflow(knowledge, bridge, previous, workflow.id)?.steps.some(
      (step) => step.id === previousStepId,
    ),
  );
  const moduleNames = new Map<string, string[]>();
  for (const module of knowledge.modules) {
    const name = safeText(module.name, 100);
    if (!name) continue;
    for (const id of module.featureIds) {
      const names = moduleNames.get(id);
      if (names) names.push(name);
      else moduleNames.set(id, [name]);
    }
  }
  const candidates = selected
    ? [selected]
    : relevantFeatures(features, request, moduleNames, previous?.id);
  const understanding = understandNavigatorPrompt(request, features.map((feature) => ({ ...feature,
    keywords: [...(feature.keywords ?? []), ...(moduleNames.get(feature.id) ?? [])],
  })), previous?.id);
  const understoodFeature = features.find(({ id }) => id === understanding.featureId);
  const understoodWorkflow = understoodFeature && understanding.workflowId
    ? verifiedWorkflow(knowledge, bridge, understoodFeature, understanding.workflowId)
    : undefined;
  let instructionBudget = 8_000;
  const allowedIds = new Set(features.map(({ id }) => id));
  const cleanList = (items?: readonly string[]) =>
    items?.flatMap((item) => safeText(item, 180) || []).slice(0, 8);
  return {
    request,
    mode,
    applicationName: safeText(applicationName, 120) || 'Application',
    catalogueVersion: safeText(knowledge.version, 100),
    ...(knowledge.manualKnowledge ? { manualKnowledge: true } : {}),
    context: approvedContext(knowledge, bridge),
    previousFeatureId: previous?.id,
    previousStepId: previousStepIsApproved ? previousStepId : undefined,
    previousIntent: previous && previousIntent,
    promptUnderstanding: {
      language: understanding.language,
      intent: understanding.intent,
      confidence: understanding.confidence,
      featureId: understoodFeature?.id,
      workflowId: understoodWorkflow?.id,
      alternatives: understanding.alternatives,
      clarificationRequired: understanding.clarificationRequired,
    },
    selectedWorkflow,
    features: candidates.map((feature) => ({
      id: feature.id,
      name: safeText(feature.name, 120) || feature.id,
      description: safeText(feature.description, 600) || '',
      keywords: feature.keywords?.flatMap((keyword) => safeText(keyword, 120) || []).slice(0, 12),
      benefit: safeText(feature.benefit, 400),
      options: cleanList(feature.options),
      limitations: cleanList(feature.limitations),
      relatedFeatureIds: feature.relatedFeatureIds?.filter((id) => allowedIds.has(id)).slice(0, 12),
      moduleNames: moduleNames.get(feature.id) || [],
      workflows: (feature.workflows || []).flatMap((item) => {
        const workflow = verifiedWorkflow(knowledge, bridge, feature, item.id);
        if (!workflow) return [];
        const instructions: string[] = [];
        for (const step of workflow.steps.slice(0, 10)) {
          const text = safeText(step.instruction, 400);
          if (!text || text.length > instructionBudget) break;
          instructions.push(text);
          instructionBudget -= text.length;
        }
        return [
          {
            id: workflow.id,
            name: safeText(workflow.name, 120),
            description: safeText(workflow.description, 400) || '',
            stepIds: workflow.steps.map((step) => step.id),
            instructions: instructions.length ? instructions : undefined,
          },
        ];
      }),
      hasLocation: feature.status !== 'unavailable' && !!feature.location && registered(knowledge, bridge, feature.location),
    })),
  };
}
