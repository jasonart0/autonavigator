import type {
  NavigatorBrainDecision,
  NavigatorBrainRequest,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorLocation,
  NavigatorMode,
  NavigatorScreenContext,
  NavigatorWorkflow,
} from './contracts';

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

const identifier = /^[a-zA-Z0-9_-]{1,80}$/;
const risks = new Set(['read', 'record', 'save', 'submit', 'send', 'modify']);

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
  return knowledge.features.filter(
    (feature) =>
      identifier.test(feature.id) &&
      permitted(bridge, feature.permission) &&
      knowledge.features.filter((item) => item.id === feature.id).length === 1,
  );
}

export function verifiedWorkflow(
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
  feature: NavigatorFeature,
  id: string,
): NavigatorWorkflow | undefined {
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
        (!step.allowDemo || bridge.execute),
    )
  ) {
    return workflow;
  }
  return undefined;
}

export function brainRequest(
  request: string,
  mode: NavigatorMode,
  applicationName: string,
  knowledge: NavigatorKnowledge,
  bridge: NavigatorHostBridge,
  previousFeatureId?: string,
  previousStepId?: string,
): NavigatorBrainRequest {
  const features = approvedFeatures(knowledge, bridge);
  const previous = features.find((feature) => feature.id === previousFeatureId);
  const previousStepIsApproved = previous?.workflows?.some((workflow) =>
    verifiedWorkflow(knowledge, bridge, previous, workflow.id)?.steps.some(
      (step) => step.id === previousStepId,
    ),
  );
  return {
    request,
    mode,
    applicationName: safeText(applicationName, 120) || 'Application',
    context: approvedContext(knowledge, bridge),
    previousFeatureId: previous?.id,
    previousStepId: previousStepIsApproved ? previousStepId : undefined,
    features: features.slice(0, 60).map((feature) => ({
      id: feature.id,
      name: safeText(feature.name, 120) || feature.id,
      description: safeText(feature.description, 600) || '',
      benefit: safeText(feature.benefit, 400),
      moduleNames: knowledge.modules
        .filter((module) => module.featureIds.includes(feature.id))
        .flatMap((module) => safeText(module.name, 100) || []),
      workflows: (feature.workflows || []).flatMap((item) => {
        const workflow = verifiedWorkflow(knowledge, bridge, feature, item.id);
        return workflow
          ? [
              {
                id: workflow.id,
                name: safeText(workflow.name, 120),
                description: safeText(workflow.description, 400) || '',
                stepIds: workflow.steps.map((step) => step.id),
              },
            ]
          : [];
      }),
      hasLocation: !!feature.location && registered(knowledge, bridge, feature.location),
    })),
  };
}

export function isExplanationRequest(request: string): boolean {
  return /\b(what is|what does|explain|describe)\b/i.test(request);
}

export function localDecision(
  request: string,
  features: NavigatorFeature[],
  previous?: string,
): NavigatorBrainDecision {
  const text = request.toLowerCase();
  const phrase = (value: string) =>
    ' ' +
    (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
      .filter((word) => !['a', 'an', 'the'].includes(word))
      .join(' ') +
    ' ';
  const requestPhrase = phrase(request);
  const namedWorkflows = (feature: NavigatorFeature) =>
    (feature.workflows || []).filter((workflow) => {
      const name = safeText(workflow.name, 120);
      return name && phrase(name).trim() && requestPhrase.includes(phrase(name));
    });
  const words = new Set(text.match(/[a-z0-9]{3,}/g) || []);
  const ranked = features
    .map((feature) => {
      const workflows = namedWorkflows(feature);
      return {
        feature,
        workflows,
        score:
          (workflows.length ? 30 : 0) +
          (text.includes(feature.name.toLowerCase()) ? 20 : 0) +
          (feature.keywords || []).reduce(
            (score, key) =>
              score + (words.has(key.toLowerCase()) || text.includes(key.toLowerCase()) ? 3 : 0),
            0,
          ),
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  if (ranked.length > 1 && ranked[0].score === ranked[1].score) {
    return {
      intent: 'clarification',
      explanation:
        'Did you mean ' +
        ranked
          .slice(0, 2)
          .map((item) => item.feature.name)
          .join(' or ') +
        '?',
    };
  }
  const feature =
    ranked[0]?.feature ||
    (/\b(it|that|again|previous|this feature)\b/.test(text)
      ? features.find((item) => item.id === previous)
      : undefined);
  if (!feature)
    return {
      intent: 'unsupported',
      explanation: 'I could not match that request to an available feature.',
    };
  if (feature.location && /\b(where|find|locate)\b/.test(text))
    return { intent: 'location', featureId: feature.id };
  const workflows = feature.workflows || [];
  const matches = ranked[0]?.workflows || [];
  if (!workflows.length || isExplanationRequest(request))
    return {
      intent: 'explanation',
      featureId: feature.id,
      workflowId: matches.length === 1 ? matches[0].id : undefined,
    };
  const choices = matches.length ? matches : workflows;
  if (choices.length > 1)
    return { intent: 'clarification', explanation: 'Choose a workflow under Available features.' };
  return {
    intent: /\b(too much time|struggl\w*|save time)\b/.test(text) ? 'recommendation' : 'workflow',
    featureId: feature.id,
    workflowId: choices[0].id,
  };
}
