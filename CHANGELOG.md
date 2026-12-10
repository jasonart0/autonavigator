# Changelog

## Unreleased — Sprint 8

- Add stable host environment identities with exact-origin Demo/Test capability authorization and switch detection.
- Reject provider/database secret fields in browser configuration and API-key headers on browser requests.
- Add the reusable `createNavigatorHostAdapter` capability composer and generic `createCatalogueNavigator` integration.
- Remove implicit EHR modules, selectors, workflows, draft fields, localhost runners, and Playwright helpers from package surfaces/assets.
- Move host-specific aliases and UI metadata into host catalogues while preserving the deprecated compatibility names.
- Verify independent Warehouse and Learning hosts without shared names, routes, permissions, or data structures.

## Unreleased — Sprint 7

- Add sanitized copy-ready Markdown/plain-text QA reports, failed-case diagnostics, coverage, and detailed evidence.
- Add Test-to-Demo, Test-to-Explainer, failed-test rerun, and complete-workflow rerun continuation after host-state revalidation.
- Track every synthetic record by exact Navigator-owned ID, session, run, feature, verification, lifecycle, and cleanup status.
- Require exact record IDs for cleanup acknowledgement; never clean an unidentified record or an unauthorized environment.
- Add bounded report and ownership history through an optional host-authorized persistence bridge.

## Unreleased — Sprint 6

- Add autonomous Level 1 control, Level 2 workflow, and Level 3 end-to-end testing.
- Add public test plans, evidence, reports, statuses, synthetic fixture hooks, backend verification, and cleanup.
- Restrict automated Test execution to an exact authorized origin, synthetic account, and host knowledge flag.
- Verify registered visibility/enabled state, permissions, completion revisions, expected SPA state, and optional backend results.
- Report unregistered test coverage as `NOT VERIFIED` and never treat action execution alone as `PASS`.

## Unreleased — Sprint 5

- Complete public `activeAs="demo"` dynamic workflow execution for typed usage requests.
- Make `activeAs="explainer"` a verified, strictly user-driven workflow guide with no automatic actions.
- Add Demo cursor ownership, virtual-cursor highlighting, and immediate Stop cleanup coverage.
- Add Explainer state monitoring, live target refresh, unexpected-navigation replanning, and stale-listener cancellation.
- Enrich Demo and Explainer narration with approved benefits, options, and expected outcomes while keeping location answers concise.

## Unreleased — Sprint 4

- Integrate the reusable navigation engine with the actual Demo and Test walkthrough executor.
- Add registered state expectations, alternative controls/workflows, graph-based path selection, and current-state resume.
- Verify host completion plus the declared SPA state or next registered control after every action.
- Add asynchronous render polling, permission revalidation, bounded retries/replans, loop detection, and progress events.
- Keep navigation inside the authorized host bridge without selectors, unrestricted DOM scanning, or form-value collection.

## Unreleased — Sprint 3

- Add the reusable multi-source `NavigatorKnowledgeIndex` and searchable feature relationship graph.
- Add feature lifecycle states, kinds, prerequisites, controls, actions, outcomes, and documentation references.
- Add revision- and event-driven refresh for catalogue, host version, documentation, controls, and permissions.
- Enrich bounded Angular discovery with safe UI classifications and parent/child relationships.
- Add title-only Navigator manual references matched to authorized features.
- Drop restricted features, orphan controls, unused screens, DOM values, and other unapproved metadata.

## Unreleased — Sprint 2

- Add multilingual English, Urdu, Roman Urdu, and mixed-language prompt normalization.
- Add typo-tolerant semantic feature/workflow retrieval, aliases, confidence, and ambiguity handling.
- Add approved feature/intent context for conversational follow-ups without retaining raw prompt history.
- Add GPT guidance for problem-based recommendations, multilingual intent, and concise clarification.
- Add focused regressions for natural, misspelled, incomplete, mixed-language, and contextual requests.

## 0.9.0 - 2026-12-10

- Add the public Demo, Explainer, and Test execution strategies and the `activeAs` component input.
- Centralize Angular configuration and runtime construction through dependency injection.
- Add reusable intelligence, knowledge/discovery, workflow, session, and voice infrastructure.
- Split the secure host bridge into security, knowledge, navigation, and workflow capability contracts.
- Keep the existing selectors, inputs, outputs, `provideAutoNavigator` integration, and deprecated `guide` mode compatible.
- Keep EHR-specific authorization, APIs, catalogue, environment, and UI integration outside the reusable library runtime.

## 0.8.31 - 2026-12-10

- Preserve permanent quota exhaustion, temporary rate limits, invalid credentials, provider timeouts, and interrupted responses as distinct failures instead of reporting a successful AI result.
- Keep the reviewed-manual fallback for ordinary provider network outages while preventing it from masking permanent credit and credential failures.
- Add typo-tolerant authorized feature ranking so misspelled feature names remain available to GPT in large catalogues.
- Allow GPT-resolved, manual-grounded location requests to use verified named-tab navigation even when the typed feature name is misspelled.
- Add regression coverage for provider recovery semantics, scoped typo matching, and misspelled manual navigation.
