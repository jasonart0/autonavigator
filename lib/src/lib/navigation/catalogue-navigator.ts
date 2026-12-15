import { createConfiguredNavigator, type NavigatorConfiguredOptions } from './configured';
import { safeText } from '../core/policy';

type Workflows = Pick<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'>;

/** Host-owned catalogue schema for the generic configured adapter. */
export interface NavigatorHostCatalogue {
  features?: readonly {
    id: string;
    name: string;
    description?: string | null;
    aliases?: readonly string[];
    permission?: string | null;
    path?: { steps?: readonly { action: string; label: string; recordChange?: boolean }[] } | null;
  }[];
  /** Host-authored workflows are validated by `createConfiguredNavigator` before use. */
  workflows?: { demos?: readonly unknown[]; explainers?: readonly unknown[]; combos?: readonly unknown[] };
}

/** @deprecated Use `NavigatorHostCatalogue`; retained as a source-compatible type alias. */
export type NavigatorEhrCatalogue = NavigatorHostCatalogue;

export type NavigatorCatalogueOptions = Omit<NavigatorConfiguredOptions, 'demos' | 'explainers' | 'combos'> & {
  catalogue?: NavigatorHostCatalogue;
};

/** Creates Navigator exclusively from host-supplied metadata and registered controls. */
export function createCatalogueNavigator(options: NavigatorCatalogueOptions) {
  const { catalogue, ...config } = options;
  const workflows = catalogue?.workflows as Workflows | undefined;
  const existing = new Set([
    ...(workflows?.demos ?? []), ...(workflows?.explainers ?? []), ...(workflows?.combos ?? []),
  ].map(({ id }) => id));
  const catalogueHelp = catalogue?.features?.flatMap(({ id, name, description, aliases, permission, path }) => {
    const summary = safeText(description, 500);
    if (existing.has(id) || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !safeText(name, 120) || !summary) return [];
    const labels = path?.steps?.flatMap(({ label, action, recordChange }) =>
      action === 'open' && !recordChange ? safeText(label, 100) || [] : [],
    ).slice(0, 6);
    const help = labels?.length ? safeText(`${summary} Path: ${labels.join(' → ')}.`, 500) || summary : summary;
    return [{ id, name, description: help, aliases, permission: permission ?? undefined }];
  }) ?? [];
  return createConfiguredNavigator({ ...config, ...workflows,
    explainers: [...(workflows?.explainers ?? []), ...catalogueHelp] });
}

/** @deprecated Compatibility name. All behavior is now supplied by the host catalogue. */
export const createEhrNavigator = createCatalogueNavigator;
