import type { NavigatorKnowledge, NavigatorModuleSummary } from '../core/contracts';
import { safeText } from '../core/policy';

/** Adds explain-only entries without changing registered controls or workflows. */
export function extendNavigatorKnowledge(
  knowledge: NavigatorKnowledge,
  summaries: readonly NavigatorModuleSummary[],
): NavigatorKnowledge {
  const modules = new Map(knowledge.modules.map((module) => [module.id, module]));
  const features = [...knowledge.features];
  const usedFeatureIds = new Set(features.map(({ id }) => id));
  const counts = new Map<string, number>();
  for (const { id } of summaries) counts.set(id, (counts.get(id) ?? 0) + 1);

  for (const summary of summaries) {
    const { id, permission } = summary;
    const featureId = `module-${id}`;
    const name = safeText(summary.name, 100);
    if (
      !name ||
      !/^[a-zA-Z0-9_-]{1,73}$/.test(id) ||
      counts.get(id) !== 1 ||
      usedFeatureIds.has(featureId)
    )
      continue;
    const description = safeText(summary.description, 600);
    features.push({
      id: featureId,
      name,
      description: description || `${name} is a module available in this application.`,
      keywords: summary.keywords?.flatMap((keyword) => safeText(keyword, 120) || []),
      permission,
      location: summary.location && { ...summary.location },
      presentation: summary.presentation && {
        intro: summary.presentation.intro,
        outro: summary.presentation.outro,
      },
    });
    usedFeatureIds.add(featureId);
    const existing = modules.get(id);
    modules.set(id, {
      id,
      name: existing?.name ?? name,
      featureIds: [...new Set([...(existing?.featureIds ?? []), featureId])],
    });
  }

  return { ...knowledge, modules: [...modules.values()], features };
}
