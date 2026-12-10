# Sprint 4 — Dynamic Workflow Planning and Navigation Engine

Status: development implementation complete; final full-suite and deployment verification intentionally deferred.

The package version remains `0.9.0`. No distributable package was generated, no host dependency was
installed, and EHR-Fork-Navigator was not configured, restarted, or tested in this Sprint.

## Implemented architecture

`NavigatorNavigationEngine` is a reusable library service shared by Demo, Explainer, and Test modes.
The existing component walkthrough now executes through this engine instead of maintaining a separate
sequential action path.

The engine provides:

- registered current-state detection from screen, focus, visible-control, and optional boolean control state;
- dynamic workflow planning from the requested feature/workflow and current starting state;
- traversal of ordered workflow transitions and explicitly approved alternative workflows;
- nested screen, tab, dropdown, accordion, and modal transitions through registered controls;
- asynchronous rendering waits for declared expected state or the next registered control;
- permission, feature, workflow, control, and completion revalidation around every action;
- alternative registered-control selection for the same transition;
- bounded retries, bounded replans, state-fingerprint loop detection, and an overall action ceiling; and
- structured progress for planning, verification, execution, waiting, recovery, replanning, completion,
  and blocked states.

## Action verification cycle

For every planned action the engine:

1. reloads approved knowledge and detects the current registered state;
2. re-resolves the feature, workflow, transition, control, and permissions;
3. lets Demo reach the required screen only through the host's authorized `navigate` capability,
   while Test remains user-driven;
4. records the host completion revision;
5. executes Demo actions through `hostBridge.execute`, or waits for the exact trusted Test control;
6. waits for a strictly newer matching completion signal;
7. verifies the declared post-action state or next registered workflow control; and
8. recovers or replans within configured limits when verification fails.

A click, resolved promise, URL change, or DOM appearance by itself is never treated as successful
workflow completion.

## SPA and security behavior

Navigation does not depend on URLs or Angular route changes. Hosts publish opaque screen/control IDs
and may provide `readControlState` for visible, disabled, selected, expanded, required, role, and input
type flags. The engine never reads input values, clinical text, arbitrary markup, AI-produced selectors,
or unrestricted DOM state. `getControl` remains limited to exact registered IDs supplied by the host.

New optional host-authored contracts are backward compatible:

- `NavigatorStep.expectedState`;
- `NavigatorStep.alternatives`;
- `NavigatorWorkflow.alternativeWorkflowIds`; and
- `NavigatorHostNavigationBridge.readControlState`.

The component adds the non-breaking `navigationProgressChanged` output. Existing `coverageChanged`
behavior remains available.

## Focused verification performed

- TypeScript library type-check: passed.
- Navigation-engine state/planning/recovery regressions: 6/6 passed.
- Existing configured walkthrough and integration regressions: 20/20 passed.
- Existing component workflow, mode, coverage, and authorization regressions: 57/57 passed.

The Sprint 9 regression inventory now includes starting from a later workflow state, delayed modal/control
rendering, alternate registered controls, alternate workflows, permission denial, completion-without-state
failure, retry ceilings, replan ceilings, and loop detection.

The final complete suite, production/compatibility builds, tarballs, host installation, browser regression,
and authenticated host verification remain deferred exactly as required by this Sprint's development-only
restrictions.
