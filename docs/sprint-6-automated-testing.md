# Sprint 6 — Intelligent Automated Workflow Testing Engine

Status: development implementation complete; final full-suite and deployment verification intentionally deferred.

The package version remains `0.9.0`. No distributable package was generated, no host dependency was
installed, and EHR-Fork-Navigator was not modified, restarted, or tested.

## Test target understanding and planning

`activeAs="test"` uses the multilingual prompt understanding evidence from Sprint 2 and the approved
feature graph from Sprint 3. `NavigatorAutomatedTestingEngine` can target one workflow, every approved
workflow in a feature, related module features for broad requests, registered controls, and controls
that currently have no verifiable workflow.

Each public `NavigatorAutomatedTestPlan` records:

- objective, level, target modules/features, and starting registered state;
- ordered navigation instructions and registered controls;
- host-authored synthetic data requirements;
- expected results and completion signals;
- known and structural failure possibilities; and
- control, workflow, or end-to-end test cases.

Natural scope selects Level 1 for controls/tabs/buttons, Level 2 for complete workflows, and Level 3
for explicit end-to-end/backend requests.

## Secure autonomous execution

Autonomous execution requires every boundary below:

1. authenticated host session;
2. `automaticTest: true` from authenticated knowledge;
3. exact `automatedTesting.sandboxOrigin` match;
4. successful environment and synthetic-account authorization callbacks;
5. requested level no higher than `maxLevel`;
6. normal feature, workflow, control and permission verification; and
7. for mutations, `allowMutations: true` plus preparation and cleanup hooks.

Failure at any boundary produces `BLOCKED` and no action. Production integrations that omit either
authorization layer cannot execute Test mode autonomously.

The engine uses `NavigatorNavigationEngine` for every action. It verifies the current state, exact
registered control, visibility/enabled state, permission, newer completion revision, expected SPA state,
bounded recovery, and loop limits. `NavigatorActionContext` identifies Test and synthetic execution so
the host can recheck policy. A click or resolved execution promise is never sufficient evidence.

## Levels and evidence

- Level 1 records per-control transition evidence. Registered controls without an approved action and
  completion signal remain `NOT VERIFIED`.
- Level 2 verifies every registered step and the complete workflow result.
- Level 3 performs Level 2 verification and requires `verifySyntheticTest` to confirm the authorized
  backend expectation.

Evidence contains approved identifiers, completion revisions, expected registered state and a bounded
state fingerprint. It does not contain field values, clinical text, credentials, markup or selectors.

Reports use `PASS`, `FAIL`, `SKIPPED`, `BLOCKED`, and `NOT VERIFIED`. Failure and blocked states take
precedence over successful cases. Synthetic fixture cleanup is verified and a cleanup failure prevents
an overall passing result.

## Public API and host hooks

- `NavigatorAutomatedTestingEngine` and `inferNavigatorTestLevel`;
- plan, case, result, report and evidence interfaces;
- `NavigatorTestLevel` and `NavigatorTestStatus`;
- `NavigatorConfig.automatedTesting`;
- `NavigatorKnowledge.automaticTest`;
- `prepareSyntheticTest`, `verifySyntheticTest`, and exact-record `cleanupSyntheticTest`; and
- component `testReportChanged` output.

## Focused verification prepared/performed

- Automated testing planning, dual authorization, wrong-origin/account blocking, UI/workflow/E2E,
  evidence, disabled control, fixture, cleanup failure, backend mismatch and untested coverage regressions: 11/11 passed.
- Strategy infrastructure regressions: 4/4 passed.
- Component mode/session/workflow regressions including authorized and blocked Test integration: 62/62 passed.
- Configured workflow compatibility regressions: 20/20 passed.
- Knowledge flag propagation regressions: 5/5 passed.
- Library and spec TypeScript checks: passed.

Sprint 9 cases now include natural target/level selection, module-wide and untested inventory, missing
authorization, wrong origin, non-synthetic account, permission denial, hidden/disabled controls,
completion without state change, recovery limits, mutation authorization, preparation failure, cleanup
failure, backend mismatch, Stop cancellation, and late evidence suppression.

The final complete suite, production/compatibility builds, tarballs, host installation, browser regression,
and authenticated host verification remain deferred under this Sprint's restrictions.
