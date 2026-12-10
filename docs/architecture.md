# Reusable Auto Navigator architecture

Auto Navigator is an independent Angular library. A consuming application supplies only
host identity, authorization, approved knowledge, live controls, verified workflows, and
authenticated provider routes. Product logic, execution strategies, session lifecycle,
voice behavior, discovery orchestration, and UI remain inside the package.

## Execution strategies

The public `NavigatorMode` supports three reusable strategies:

- `demo` runs only host-approved demo workflows and automatic actions. Existing permission,
  risk, confirmation, origin, and completion checks still apply.
- `explainer` uses approved knowledge but does not navigate or execute workflows.
- `test` walks through and verifies an approved workflow while leaving host actions with the
  user.

The component accepts the strategy directly:

```html
<auto-navigator activeAs="explainer" />
<ehr-navigator activeAs="demo" />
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

An EHR host should contain only:

1. `provideAutoNavigator` configuration and branding.
2. Authentication and role/permission adapters.
3. Approved catalogue/manual/API routes and current-context headers.
4. Verified control and workflow integrations that recheck access.
5. A single component mount in the authenticated shell.

Credentials, provider secrets, reusable session logic, voice orchestration, discovery
algorithms, and execution policy must not be copied into the host application.

## Automatic discovery and knowledge index

`NavigatorKnowledgeIndex` merges versioned host catalogue, UI Control API, manual/documentation,
registered Angular metadata, and permission sources into a searchable feature graph. Only catalogue,
host, and control-API sources may contribute executable metadata. Static source and documentation
sources remain explanation-only. See [Sprint 3](sprint-3-automatic-discovery.md) for lifecycle states,
refresh rules, SPA support, and security boundaries.
