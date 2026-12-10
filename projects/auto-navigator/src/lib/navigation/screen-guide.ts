export interface ScreenGuideStep {
  element: HTMLElement;
  instruction: string;
}

const knownControls = new Map([
  ['search', 'Use this button to search for results.'],
  ['filter', 'Use this button to narrow the results.'],
  ['filters', 'Use this button to find the available filters.'],
  ['apply filters', 'Use this button to apply the filters you selected.'],
  ['clear filters', 'Use this button to reset the current filters.'],
  ['refresh', 'This button reloads the current view.'],
  ['expand', 'This button expands a section.'],
  ['collapse', 'This button collapses a section.'],
]);

export function visibleGuideElement(element: HTMLElement): boolean {
  return element.isConnected && !!element.getClientRects().length &&
    !element.closest('[hidden], [inert], [aria-hidden="true"], [data-auto-navigator]') &&
    element.ownerDocument.defaultView?.getComputedStyle(element).visibility === 'visible';
}

/** Read interface structure locally. Never return DOM labels, values, or content. */
export function screenGuideSteps(root: HTMLElement): ScreenGuideStep[] {
  const steps: ScreenGuideStep[] = [];
  const selector = '[role="tab"], input[type="search"], select, button, [role="button"]';
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    if (!visibleGuideElement(element) || element.matches(':disabled, [aria-disabled="true"]') ||
        element.closest('table, [role="grid"], [role="table"]')) continue;
    let instruction: string | undefined;
    if (element.matches('[role="tab"]')) instruction = 'This tab switches to another view in this section.';
    else if (element.matches('input[type="search"]')) instruction = 'Use this field to search within this view.';
    else if (element.matches('select')) instruction = 'This menu shows the options available for this field.';
    else {
      const label = (element.getAttribute('aria-label') || element.getAttribute('title') ||
        element.textContent || '').trim().replace(/\s+/g, ' ').toLowerCase();
      instruction = knownControls.get(label);
    }
    if (instruction) steps.push({ element, instruction });
    if (steps.length === 8) break;
  }
  return steps;
}
