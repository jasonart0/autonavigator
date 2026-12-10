# Sprint record — Auto Navigator 0.9.0

Date: 2026-12-10

## Delivered

- Central reusable runtime registered by Angular dependency injection.
- Shared intelligence, knowledge/discovery, navigation/workflow, session, and voice infrastructure.
- Public Demo, Explainer, and Test execution strategies.
- Public `NavigatorMode` and `activeAs="demo|explainer|test"` component input.
- Deprecated `guide` compatibility alias and unchanged `guide | demo` backend transport.
- Capability-split secure host contracts with the compatible aggregate `NavigatorHostBridge`.
- Existing component selectors, inputs, outputs, configured adapters, and EHR alias preserved.
- EHR integration remains host configuration, authorization, approved APIs/catalogue, and component mounting only.
- Removed the unused host-local `navigator.component.ts` wrapper that duplicated the package selector and inputs.

## Verification

| Gate | Result |
| --- | --- |
| Server/integration tests | 33/33 passed |
| Angular library tests | 115/115 passed in 14 files |
| Browser regression | 16/16 passed |
| Angular 21.2 package build | Passed |
| Angular 19.2 build and linker check | Passed |
| Production dependency audit | 0 vulnerabilities |
| Package content inspection | Passed; no env, spec, log, profile, or node_modules files |
| EHR local-package installation | Passed; installed `0.9.0` |
| EHR production build | Passed; hash `7468853e6f7228b3` |
| EHR development build | Passed; hash `d7b41b8673d90bce` |
| EHR HTTPS smoke | HTTP 200 at `https://localhost:4200/` |
| Browser console/page errors | 0 on the pre-authentication login page |
| EHR unit baseline | 35 passed, 525 failed; unchanged legacy DI/fixture debt |
| Authenticated EHR Navigator acceptance | Blocked: EHR API/credentials unavailable |

The Sprint Completion and Host Deployment Cycle is **not fully accepted** because authenticated
host verification cannot be performed and the host's pre-existing unit baseline remains red.
The reusable library implementation and independent/host compilation gates are green. No npm
publication was performed.

## Artifacts

- Angular 21.2: `dist/auto-navigator-0.9.0.tgz`
  - SHA-256: `EEFAFC348AD9E3508112AF4E2AF349E1E4D099EEFA9EE6E4F7A1CABDD404FBFD`
- Angular 19.2: `dist/auto-navigator-0.9.0-ng19.0.tgz`
  - SHA-256: `88B1230E207550B1422E69C96B63E487998260981546D9ED2E20EEF38804E821`

## Remaining acceptance blockers

1. Start the authorized EHR API on port 8080 and supply a non-production test login.
2. Start or proxy the authenticated Navigator backend for the port 4200 host.
3. Run the four EHR Playwright scenarios and authenticated Navigator mode/voice/workflow checks.
4. Repair or formally baseline the 525 host tests that omit required providers and fixture inputs.
