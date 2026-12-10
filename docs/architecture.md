# Reusable Auto Navigator architecture

Auto Navigator is an independent Angular library. A consuming application supplies only
host identity, authorization, approved knowledge, live controls, verified workflows, and
authenticated provider routes. Product logic, execution strategies, session lifecycle,
voice behavior, discovery orchestration, and UI remain inside the package.

## Execution strategies

The public `NavigatorMode` supports three reusable strategies:

- `demo` runs only host-approved demo workflows and automatic actions. Existing permission,
  risk, confirmation, origin, and completion checks still apply.
- `explainer` guides verified workflows, highlights registered controls, waits for trusted user
  actions, and verifies each resulting state. It never executes or automatically navigates controls.
- `test` acts as autonomous QA only when the exact origin, synthetic account, host knowledge,
  level, permissions, mutation policy, and fixture lifecycle are explicitly authorized. Otherwise
  it reports `BLOCKED` without executing an action.

The component accepts the strategy directly:

```html
<auto-navigator activeAs="explainer" />
<auto-navigator activeAs="demo" />
```

Omitting `activeAs` preserves configuration-driven behavior. The old `guide` value remains
a deprecated alias for `test` to keep existing component and provider integrations source
compatible. Provider requests continue to use the stable `guide | demo` transport protocol.

## Shared infrastructure

`provideAutoNavigator` registers `NAVIGATOR_CONFIG` and one centralized
`NAVIGATOR_RUNTIME`. The runtime owns these reusable boundaries:

- `NavigatorIntelligenceInfrastructure` for abortable reasoning requests.
- `NavigatorKnowledgeInfrastructure` for authenticated knowledge and live context.
- `NavigatorWorkflowInfrastructure` for approved controls and host workflow capabilities.
- `NavigatorSessionInfrastructure` for one abortable execution session.
- `NavigatorVoiceInfrastructure` for host-backed speech without exposing credentials.
- `NavigatorSecurityPolicy` for stable environment identity, exact-origin capability authorization,
  and environment-switch detection.
- `DemoNavigatorStrategy`, `ExplainerNavigatorStrategy`, and `TestNavigatorStrategy` for
  execution policy.

Applications can replace a strategy through `NavigatorConfig.strategies`, but the override
must identify the same mode. This prevents a host from accidentally registering Demo policy
under Explainer or Test.

## Secure host boundary

`NavigatorHostBridge` remains the compatible aggregate contract. It is now composed from
smaller public capabilities:

- `NavigatorHostSecurityBridge` owns authentication, permission checks, and request
  sanitization.
- `NavigatorHostKnowledgeBridge` owns approved knowledge, context, and refresh events.
- `NavigatorHostNavigationBridge` resolves opaque approved IDs to live elements and
  read-only navigation.
- `NavigatorHostWorkflowBridge` owns verified execution, completion revisions, draft-only
  filling, and cancellation.

AI output never supplies selectors, permissions, or executable callbacks. The library
intersects every decision with host-approved knowledge and rechecks authentication and
authorization around asynchronous work.

## Host responsibilities

A consuming host should contain only:

1. `provideAutoNavigator` configuration and branding.
2. Authentication and role/permission adapters.
3. Approved catalogue/manual/API routes and current-context headers.
4. Verified control and workflow integrations that recheck access.
5. A single component mount in the authenticated shell.

Credentials, provider secrets, reusable session logic, voice orchestration, discovery
algorithms, and execution policy must not be copied into the host application.

## Security and multi-host isolation

The browser package accepts no provider or database credentials. `provideAutoNavigator` rejects
secret-like configuration fields, and same-origin browser transports reject API-key/secret headers.
Provider credentials belong exclusively to authenticated backend routes.

`NavigatorEnvironmentAuthority` supplies a stable, non-secret deployment ID, kind
(`production | demo | test`), exact browser origin, and capability decision. `NavigatorSecurityPolicy`
captures that identity for an automatic run and revalidates it before later actions. Production cannot
authorize automatic Demo, only `test` environments can authorize autonomous Test, and a changed ID,
kind, origin, or decision stops the run. Autonomous Test can run only in a host-authorized isolated
demo/test identity and still requires the synthetic-account gate. The library never changes environments or permissions.

`createNavigatorHostAdapter` composes security, knowledge, navigation, and optional workflow
capabilities. `createCatalogueNavigator` consumes only host-supplied metadata. Its deprecated
`createEhrNavigator` alias remains source-compatible but has no EHR defaults. The reusable package
contains no application module names, selectors, URLs, form fields, database structures, or implicit
workflows. Domain aliases belong in each host feature catalogue.

## Automatic discovery and knowledge index

`NavigatorKnowledgeIndex` merges versioned host catalogue, UI Control API, manual/documentation,
registered Angular metadata, and permission sources into a searchable feature graph. Only catalogue,
host, and control-API sources may contribute executable metadata. Static source and documentation
sources remain explanation-only. See [Sprint 3](sprint-3-automatic-discovery.md) for lifecycle states,
refresh rules, SPA support, and security boundaries.

## Dynamic workflow planning and navigation

`NavigatorNavigationEngine` converts verified workflows into registered state transitions. It
detects the current SPA state through `readContext` and optional boolean-only `readControlState`,
selects a permitted path, resumes from an already observed workflow state, and can use only
host-authored alternative controls or workflows.

Demo and authorized synthetic Test actions execute through `NavigatorHostWorkflowBridge.execute`.
Explainer actions remain user-driven and are accepted only from the exact registered control.
A completion revision alone is insufficient:
the engine waits for the declared `expectedState`, or for the next registered workflow control, before
advancing. Failed transitions use bounded retry/replan limits and state fingerprints to prevent loops.
`navigationProgressChanged` exposes planning, verification, execution, waiting, recovery, replanning,
completion, and blocked progress without exposing application values. See
[Sprint 4](sprint-4-dynamic-navigation.md).

## Automated testing

`NavigatorAutomatedTestingEngine` creates Level 1 control, Level 2 workflow, and Level 3 end-to-end
plans from approved features, modules, controls, workflows, test metadata, and current registered
state. It records state/completion evidence and reports `PASS`, `FAIL`, `SKIPPED`, `BLOCKED`, or
`NOT VERIFIED`. Level 3 additionally requires an authorized backend verification result.

Autonomous execution requires `automaticTest: true` in authenticated knowledge and a matching
`automatedTesting` config for the exact origin and synthetic account. Mutating workflows additionally
require explicit mutation authorization plus synthetic preparation and cleanup hooks. See
[Sprint 6](sprint-6-automated-testing.md).

## QA reporting, continuation, and synthetic ownership

`createNavigatorQaReport` converts an automated result into a bounded, sanitized report with run,
host, module, status, coverage, expected-versus-actual, failed-control, diagnostic, cleanup, and
identifier-only ownership evidence. `formatNavigatorQaReport` produces Markdown or plain text for
the full report, failed cases, or summary.

`NavigatorQaHistory` is memory-first and persists only through the host-authorized
`automatedTesting.history` bridge. It caps history at 100 reports and 1,000 ownership records,
validates restored data, and never uses browser storage directly.

Synthetic preparation must return exact record IDs. Cleanup receives only those IDs and passes only
when the host acknowledges the same set. Missing, reused, extra, or unverified IDs cannot authorize
deletion. Registered retention skips cleanup. Test continuations reload knowledge, permissions, each
workflow, and the current registered SPA state before starting. See [Sprint 7](sprint-7-qa-reporting.md).
