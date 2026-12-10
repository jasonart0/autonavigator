# Auto Navigator technical audit — 2026-12-10

## Executive status

The Auto Navigator library is buildable, packageable, and green at the library boundary. The working tree contains an unreleased `0.8.31` patch that improves provider-error reporting and typo-tolerant, manual-grounded navigation. Both Angular 21.2 and Angular 19.2 local tarballs were produced and inspected.

The mandatory Sprint Completion and Host Deployment Cycle is **not complete**. The package is installed in EHR-Fork-Navigator and its production build passes, but the host baseline is red: 525 of 560 Karma tests fail because legacy shallow tests omit required providers/tokens or fixture inputs. Authenticated E2E is also blocked because the EHR API on port 8080 and the Navigator backend on port 4362 are not running. No Sprint should be started or marked accepted until these blockers are resolved or formally scoped as host-owned baseline debt.

## Recovered source state

### Auto Navigator

- Repository: `D:\auto navigator`
- Branch/HEAD: `main` at `8acd7dc` (`origin/main`), followed by uncommitted work.
- Source package version: `0.8.31`; HEAD previously represented `0.8.30`.
- Modified implementation areas: HTTP provider errors, project assistant ranking/fallback, manual-grounded navigation, and their tests.
- Modified release metadata: library `package.json`, README, quickstart, host-integration guide, and changelog.
- `AGENTS.md` was adjusted during this session to allow explicitly requested host-cycle work. This is process configuration, not shipped package code.
- No commit, tag, or npm publication was created.

### EHR-Fork-Navigator

- Repository: `D:\EHR-Fork-Navigator`
- Branch/HEAD: `navigator` at `86568e9` (`origin/navigator`).
- Installed Auto Navigator package: `0.8.31`, resolved from `file:../auto navigator/dist/auto-navigator-0.8.31.tgz`.
- Pre-existing modified integration files remain in `header-main.component.ts` and `.html`; they mount the package component directly.
- `package.json` and `package-lock.json` now resolve the fresh local tarball. Existing unrelated lockfile churn was preserved.
- Test-only baseline fix: `angular.json` loads `node_modules/jquery/dist/jquery.js` for Karma so the legacy global `$` dependency no longer aborts the suite before test discovery.
- Temporary logs created by the stopped audit server were removed. The user's independently started port 4200 process was not stopped or restarted.

## Architecture assessment

Auto Navigator is an Angular standalone library centered on a Shadow DOM UI component. Its public composition layer lets a host provide authentication, permissions, current-context headers, feature catalogues, manual knowledge, project discovery, and navigation/action bridges. Provider calls use same-origin HTTP contracts; API credentials stay on the host backend rather than in the browser bundle.

The backend package supplies project discovery, manual indexing, scoped AI assistance, transcription, narration, authorization checks, request budgeting, and provider-error classification. Workflow execution is constrained to host-approved metadata and controls. Automatic demos use a configured sandbox origin; named manual navigation can act only on verified host tabs.

EHR-Fork-Navigator integrates the package in `header-main.component.ts` and configures it in `src/app/navigator/navigator.config.ts`. The source tree still contains a local `navigator.component.ts` wrapper that appears unused and should be reviewed for removal. Static project discovery currently finds 2,812 feature labels across 95 modules, but no live screens or controls; live observation requires an authenticated, running host bridge. The authored catalogue contains 117 features, 36 demos, 36 combos, and one explainer; the manual contains 226 headings.

### Architecture risks

1. The ordinary EHR host runs on `https://localhost:4200`, while the packaged local runner assumes frontend `4361` and backend `4362`. The backend is not available in the current 4200 session, so AI/transcription/narration requests cannot work end to end.
2. Static discovery is broad but cannot prove live visibility, permissions, or actionable controls. Acceptance must include authenticated runtime observation.
3. The host has duplicated integration surfaces (direct package mount plus an apparently stale local wrapper), increasing configuration drift risk.
4. The Angular 19 compatibility workspace can recursively include nested package copies during broad filesystem scans. Packaging succeeds, but cache/layout cleanup and stricter exclusions are needed.
5. EHR-Fork-Navigator's legacy test architecture relies heavily on global browser scripts and incomplete shallow TestBed setup.

## Existing feature inventory

- Floating launcher and expanded Navigator UI.
- Host authentication, permission, route/context, and request-header integration.
- Host-authored catalogues, workflows, demos, explainers, combinations, and path policies.
- Static Angular project discovery with source-boundary and authorization safeguards.
- Markdown manual indexing, scoped retrieval, refreshed knowledge, and fenced-code exclusion.
- AI-assisted explanations/recommendations using only approved evidence.
- Explicit workflows with confirmation, completion signals, callouts, click highlights, and visible user cursor.
- Manual named-tab navigation, including typo-tolerant manual-grounded resolution in `0.8.31`.
- Automatic sandbox demonstrations.
- Screen recording with local output, narration track, toolbar exclusion, pause/stop controls, and completion offer.
- Dictation, microphone level/silence handling, transcription, speech narration, and multi-turn voice call.
- Provider-independent contracts and classified missing-key, rejected-key, quota, rate-limit, timeout, network, and interruption errors.
- Host-side request budgets and per-host provider/model settings.

## Unreleased 0.8.31 implementation

- Distinguishes provider quota, rate-limit, invalid-key, timeout, network, and interrupted-response failures.
- Prevents manual fallback from masking quota, rate, invalid-key, timeout, or interrupted failures; ordinary network failures may still use reviewed manual evidence.
- Improves typo-tolerant ranking of authorized features.
- Allows GPT-resolved, manual-grounded locations to navigate only verified named tabs.
- Adds regression coverage for each behavior and synchronizes release metadata.

## Baseline verification

| Boundary | Result | Notes |
| --- | --- | --- |
| Server/integration tests | PASS — 33/33 | Node test suite. |
| Angular library tests | PASS — 110/110 in 13 files | Vitest/Angular test runner. |
| Browser smoke/regression | PASS — 16/16 | Launcher, errors, explain, workflow, cursor/callout, recording, dictation, and voice call. |
| Angular 21.2 production package build | PASS | Partial-compiled Angular package. |
| Angular 19.2 compatibility build/link | PASS | Compatibility tarball generated and linker-checked. |
| Library production dependency audit | PASS — 0 vulnerabilities | `npm audit --omit=dev`. |
| Package inspection | PASS | Version/exports/types present; no env, credentials, logs, or spec sources included. |
| EHR package installation | PASS | Installed package and lockfile both resolve `0.8.31`. |
| EHR production build | PASS | Output `dist/maximus-ehr-frontend-1.1.261120.1`; unused TS and CSS budget warnings remain. |
| EHR lint | PASS with debt | 0 errors and 7,178 warnings, predominantly explicit `any` and CommonJS imports. |
| EHR Karma baseline | FAIL — 35 passed, 525 failed, 560 total | Suite now starts; failures are primarily missing DI providers/tokens and incomplete fixture inputs. |
| EHR Playwright inventory | 4 specs | Login, nav tabs, patient search, and claim datepicker. |
| Authenticated EHR E2E | BLOCKED | API `localhost:8080` is absent; E2E auto-login expects a configured runtime. |
| Live Navigator backend verification | BLOCKED | Backend `localhost:4362` is absent from the user-started 4200 host session. |

Current visible host status: `https://localhost:4200/` returns HTTP 200 and renders the Maximus EHR login page without observed browser-console or page errors. Pre-authentication, no Navigator element is expected or visible.

## Package artifacts

- Angular 21.2: `dist/auto-navigator-0.8.31.tgz`
  - SHA-256: `2E585B2AF94E9881BDF331707484235AC4D85925B2E6EDC68AB0A6855968A173`
- Angular 19.2: `dist/auto-navigator-0.8.31-ng19.0.tgz`
  - SHA-256: `0D5F5C9AF4B2731372A4602F200ACD6713B4662CE3AE4A5CC05B01B52CD6E429`

No package was published to npm.

## Development dependencies

The library requires Node/npm, Angular 21.2 (`@angular/core`, `common`, `compiler`, `platform-browser`), RxJS 7.8, TypeScript 5.9, `ng-packagr`, Angular CLI/build tooling, Vitest 4, jsdom 28, and Prettier. The compatibility toolchain requires Angular/compiler/linker/ng-packagr 19.2, TypeScript 5.8.3, and Babel.

Host verification additionally requires the EHR's Angular 21.2 toolchain, Karma/Jasmine, Angular ESLint, Playwright or Cypress, Chrome/Chromium, the EHR API on port 8080, valid non-committed local authentication/provider configuration, and the Navigator backend. Real AI, transcription, and narration acceptance also requires valid credentials and available provider credits.

The host dependency tree reports 129 vulnerabilities (4 low, 61 moderate, 56 high, 8 critical). These were not force-fixed because bulk dependency mutation in a clinical host is high risk and outside a safe audit fix.

## Pending work and prioritized backlog

### P0 — acceptance blockers

1. Define and implement a supported backend start/proxy topology for the user's port 4200 host, or run the full configured 4361/4362 pair intentionally.
2. Restore the EHR API/test authentication environment on port 8080 and execute all four Playwright specs.
3. Establish a host unit-test policy: repair the 525 missing-provider/fixture failures, or approve a smaller owned integration suite with an explicit legacy-debt waiver. Do not label the current baseline green.
4. Perform an authenticated end-to-end Navigator acceptance pass in the actual EHR: catalogue, manual lookup, typo navigation, workflows, permissions, recording, dictation, voice call, console, backend logs, quota/error paths, and prior-feature regression.

### P1 — reliability and security

1. Triage the 8 critical and 56 high host dependency findings package by package; upgrade with build, clinical workflow, and E2E regression evidence. Avoid `npm audit fix --force`.
2. Replace global jQuery/script assumptions in host tests with explicit test setup and typed adapters.
3. Consolidate the direct package mount and stale local Navigator wrapper into one integration path.
4. Make local runner ports/origins configurable and validate CORS/proxy behavior at startup.
5. Add CI gates for both tarballs, package-content inspection, Angular 19 linking, and a disposable-host install/build smoke test.

### P2 — maintainability

1. Reduce 7,178 host lint warnings incrementally, starting with Navigator-adjacent files and unsafe `any` boundaries.
2. Resolve the host CSS budget and unused TypeScript warning.
3. Clean compatibility-workspace caches/nested package copies and exclude generated/browser-profile paths from audit scans.
4. Improve discovery-to-live-control reconciliation metrics and report why discovered features lack screens/controls.
5. Commit the `0.8.31` release changes only after P0 host acceptance is completed or explicitly waived.

## Sprint gate decision

**Blocked / not accepted.** Library quality gates and local packaging are green, and the critical jQuery test-bootstrap failure was fixed. The host's red unit baseline, missing EHR API, missing Navigator backend, and unavailable authenticated/provider-backed verification prevent completion of the mandatory host deployment cycle. No next Sprint should begin from this state.
