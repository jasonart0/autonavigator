import type {
  NavigatorBrainDecision,
  NavigatorFeature,
  NavigatorHostBridge,
  NavigatorKnowledge,
  NavigatorWorkflow,
} from './contracts';
import { approvedFeatures, safeText, verifiedWorkflow } from './policy';

interface WalkthroughPlan {
  feature: NavigatorFeature;
  explanation: string;
  workflow?: NavigatorWorkflow;
}

export function planWalkthrough(
  knowledge: NavigatorKnowledge,
  host: NavigatorHostBridge,
  decision: NavigatorBrainDecision,
): WalkthroughPlan {
  const feature = approvedFeatures(knowledge, host).find((item) => item.id === decision?.featureId);
  if (!feature) throw new Error('Unknown feature.');
  const suggested = safeText(decision.explanation);
  const prematureResult =
    suggested &&
    /\b(?:was|were|has been|have been|successfully)\s+(?:saved|submitted|sent|recorded|deleted|generated|completed)\b/i.test(
      suggested,
    );
  const explanation =
    (!prematureResult && suggested) ||
    [
      decision.intent === 'recommendation' ? 'I recommend ' + feature.name + '.' : '',
      safeText(feature.description),
      safeText(feature.benefit),
    ]
      .filter(Boolean)
      .join(' ');
  if (!safeText(explanation)) throw new Error('No approved explanation.');
  const noActions =
    decision.proposedStepIds === undefined ||
    (Array.isArray(decision.proposedStepIds) && decision.proposedStepIds.length === 0);
  if (decision.intent === 'explanation' && noActions) {
    const details = [explanation];
    for (const entry of feature.workflows || []) {
      if (decision.workflowId && decision.workflowId !== entry.id) continue;
      const workflow = verifiedWorkflow(knowledge, host, feature, entry.id);
      if (!workflow) continue;
      const name = safeText(workflow.name, 120);
      const description = safeText(workflow.description, 400);
      const expected = safeText(workflow.expectedResult);
      const preview = [
        name,
        description,
        ...workflow.steps.map((step, index) => `${index + 1}. ${step.instruction}`),
        expected && `Expected result: ${expected}`,
      ]
        .filter(Boolean)
        .join('\n');
      if (!safeText([...details, preview].join('\n\n'), 2400)) break;
      details.push(preview);
    }
    return { feature, explanation: details.join('\n\n') };
  }
  if (decision.intent !== 'workflow' && decision.intent !== 'recommendation')
    throw new Error('Unapproved intent.');
  const workflow = verifiedWorkflow(knowledge, host, feature, decision.workflowId || '');
  const proposals = decision.proposedStepIds;
  if (
    !workflow ||
    (proposals !== undefined &&
      (!Array.isArray(proposals) ||
        proposals.length !== workflow.steps.length ||
        !workflow.steps.every((step, i) => step.id === proposals[i])))
  ) {
    throw new Error('Unapproved steps.');
  }
  return {
    feature: { ...feature, location: feature.location && { ...feature.location } },
    explanation,
    workflow: { ...workflow, steps: workflow.steps.map((step) => ({ ...step })) },
  };
}
