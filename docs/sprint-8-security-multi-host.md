# Sprint 8 — Security Architecture and Multi-Host Compatibility

Sprint 8 completes the reusable browser security boundary and removes implicit host behavior from the
package surface. The package remains at `0.9.0`; no tarball or host deployment was produced.

## Library boundary

The Angular library owns intelligence orchestration, discovery/indexing, planning/navigation,
Demo/Explainer/Test strategies, QA reporting, synthetic ownership, sessions, voice, and recovery.
Hosts own authentication, backend credentials, catalogue/control mappings, permissions, authorized
actions, environment identity, test-data hooks, completion signals, and persistence.

`createNavigatorHostAdapter` composes those host capabilities. `createCatalogueNavigator` supports the
Install → Import → Use model using only supplied metadata. `createEhrNavigator` remains a deprecated
alias without domain defaults.

## Security controls

- Browser configuration rejects API-key, secret, private-key, password, access-token, and credential fields.
- Browser transports allow same-origin host-session headers but reject API-key/secret headers and OpenAI-style keys.
- Backend/provider credentials remain behind the host API and the Node-only `./server` export.
- Stable `NavigatorEnvironmentAuthority` identity binds Demo/Test authorization to one exact origin.
- Production cannot authorize automatic Demo/Test; autonomous Test requires an isolated `demo` or `test` identity plus existing
  origin, synthetic-account, knowledge, level, permission, mutation, and ownership gates.
- Environment identity and authorization are rechecked during Test preparation, every action, backend
  verification, and cleanup. Switching the ID/origin/kind blocks continuation and cleanup.
- Consequential non-Test workflows retain explicit confirmation; the host validates every action and result.
- Prompts, knowledge, evidence, and reports retain the existing sensitive-data rejection/redaction boundaries.

## Removed package assumptions

EHR Scribe and Appointment selectors, fields, permissions, localhost orchestration, and Playwright
helpers are no longer exported or packaged as reusable behavior. Their reference metadata now lives
under `examples/ehr-configured`. Host-specific aliases—including multilingual spelling aliases—must be
registered in that host's catalogue.

## Focused verification

- Security, trusted environment, secret rejection, host adapter, and two unrelated host catalogues: 5 passed.
- Prompt, automated Test, and shared infrastructure regressions in the same selection: 28 passed.
- Generic configured-adapter compatibility and no-implicit-host-path coverage: 20 passed.
- Library and spec TypeScript checks passed.

The final full suite/build, version update, distributable generation, host installation, and host run were
not executed, as required for this development Sprint.

## Sprint 9 integration requirements

1. Implement a stable environment authority in every Demo/Test host and bind it to deployment config.
2. Move any remaining host selectors, aliases, permissions, draft handlers, and local runners into the host.
3. Serve AI credentials only from authenticated backend secret storage; audit the browser bundle for secrets.
4. Rebuild the permission-filtered catalogue per session and revalidate every action in the host bridge.
5. Supply exact completion revisions/states and exact Navigator-owned synthetic record IDs.
6. Implement authorized report/ownership persistence with tenant/user isolation and retention limits.
7. Verify production blocks automatic Demo/Test while Explainer and explicitly confirmed production actions work.
8. Run the final Angular 21.2 and 19.2 suites/builds, package inspection, semantic-version decision, tarballs,
   and user-managed host installation/verification cycle.
