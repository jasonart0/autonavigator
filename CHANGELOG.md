# Changelog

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
