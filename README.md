# Auto Navigator

Auto Navigator is a reusable Angular library for host-approved product guidance, narrated demonstrations, interactive explanations, and synthetic workflow testing. The library owns reusable intelligence, discovery, planning, execution, session, voice, and QA infrastructure. The consuming application remains authoritative for authentication, permissions, controls, actions, environment identity, persistence, and backend credentials.

Version `1.0.12` supports Angular 21.2 directly and provides a separately built Angular 19.2 compatibility package.

## Capabilities

- English, Urdu, Roman Urdu, mixed-language, typo-tolerant, and conversational prompt understanding.
- Host-authorized feature discovery, indexed knowledge, relationships, prerequisites, permissions, and refresh events.
- Dynamic workflow planning with SPA state verification, bounded retries, alternative paths, and loop detection.
- Demo mode with an animated virtual cursor, highlights, narration, transition verification, and concise location answers.
- Explainer mode with a visible real cursor, user-controlled actions, verified progress, recovery, and follow-up questions.
- Test mode with UI, workflow, and authorized end-to-end levels; synthetic data ownership; cleanup; and evidence-based statuses.
- Markdown/plain-text QA reports, persistent sanitized history, failed-test reruns, and cross-mode continuation.
- Immediate stop, pause/resume, voice controls, interruption handling, and cancellation of late async work.
- Generic adapters for multiple unrelated hosts without application-specific selectors, URLs, schemas, or module names.

Auto Navigator never treats a click as proof of success. Registered completion signals and actual host state determine the result.

## Architecture

```text
Host application
  authentication + permissions + environment identity
  feature catalogue + registered controls + authorized actions
  completion signals + synthetic-data APIs + persistence
                         |
                         v
NavigatorHostBridge / NavigatorEnvironmentAuthority
                         |
  intelligence -> knowledge index -> workflow planner
                         |
       Demo | Explainer | Test execution strategies
                         |
       session + voice + reporting + recovery
```

Production source is organized by responsibility:

```text
projects/auto-navigator/src/lib/
  core/          contracts, DI, runtime, policy, security, host adapter
  intelligence/  prompts, discovery, knowledge index and sources
  navigation/    planning, controls, workflows, Demo and Explainer execution
  session/       audio, microphone, narration, recording and toolbar lifecycle
  testing/       automated Test execution, reports, history and ownership
  auto-navigator.*  standalone Shadow DOM component
  http-providers.ts authenticated same-origin transport adapters
```

The optional Node export, `auto-navigator/server`, keeps provider credentials and project-assistant operations outside browser bundles.

## Installation

Angular 21.2:

```powershell
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.12.tgz"
```

Angular 19.2:

```powershell
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.12-ng19.0.tgz"
```

After explicit registry publication, install with `npm.cmd install auto-navigator`.

## Angular integration

Provide one host configuration and import the standalone component where it is mounted:

```ts
import { ApplicationConfig } from '@angular/core';
import {
  AutoNavigatorComponent,
  createNavigatorHostAdapter,
  provideAutoNavigator,
  type NavigatorConfig,
  type NavigatorEnvironmentAuthority,
} from 'auto-navigator';

const environment: NavigatorEnvironmentAuthority = {
  current: () => ({ id: 'portal-production', kind: 'production', origin: location.origin }),
  isAuthorized: (capability, identity) =>
    identity.id === 'portal-production' && capability === 'read',
};

const hostBridge = createNavigatorHostAdapter({
  security: {
    isAuthenticated: () => true,
    hasPermission: (permission) => hostPermissions.has(permission),
    sanitizeRequest: (request) => redactHostSensitiveData(request),
  },
  knowledge: {
    loadKnowledge: (signal) => catalogueService.loadAuthorized(signal),
    readContext: () => catalogueService.currentContext(),
    onAccessChanged: (refresh) => sessionService.onAccessChanged(refresh),
    onKnowledgeChanged: (refresh) => catalogueService.onChanged(refresh),
  },
  navigation: {
    getControl: (id) => controlRegistry.get(id),
    readControlState: (id) => controlRegistry.readState(id),
    navigate: (screenId, signal) => navigationService.open(screenId, signal),
  },
  workflow: {
    execute: (action, signal) => actionService.executeAuthorized(action, signal),
    waitForCompletion: (action, signal) => actionService.verify(action, signal),
    cancel: (sessionId) => actionService.cancel(sessionId),
  },
});

const navigatorConfig: NavigatorConfig = {
  applicationName: 'Example Portal',
  environment,
  hostBridge,
  apiEndpoint: '/api/navigator',
};

export const appConfig: ApplicationConfig = {
  providers: [provideAutoNavigator(navigatorConfig)],
};

// Add AutoNavigatorComponent to a standalone component's imports.
```

```html
<auto-navigator
  activeAs="explainer"
  [voice]="true"
  [microphone]="true"
  (navigationProgressChanged)="onProgress($event)"
  (qaReportChanged)="onReport($event)"
/>
```

Mount the component once in the host layout. Do not copy library engines into the host.

## Component API and execution modes

`activeAs` accepts:

- `demo`: performs only registered, authorized demonstration actions and verifies every transition.
- `explainer`: highlights and explains the next registered control, waits for the user, and never clicks for them.
- `test`: executes an authorized synthetic QA plan and records `PASS`, `FAIL`, `SKIPPED`, `BLOCKED`, or `NOT VERIFIED` evidence.

Omitting `activeAs` preserves existing configuration-driven behavior. The deprecated `guide` configuration alias remains compatible.

Boolean inputs include `recording`, `dialog`, `voice`, `microphone`, `transcript`, `speed`, `deviceSelection`, `voiceCall`, `pause`, `stop`, and `screenGuide`. Outputs include `coverageChanged`, `navigationProgressChanged`, `testReportChanged`, `qaReportChanged`, and `qaHistoryChanged`.

## Configuration and dependency injection

Call `provideAutoNavigator(config)` once. Configuration centralizes branding, locale, enabled features, session timeout, voice providers, observation, preparation, strategies, automatic Demo authorization, and automated Test authorization. Upcoming narration is prefetched by default for non-streaming voice providers; set `prefetchNarration: false` to disable it. Configured hosts can use `providerFirst: true` so authenticated backend AI decides every new request while the local catalogue remains only a verified control allowlist. Use `walkthroughStepPauseMs` for a short post-click pacing interval.

Use `createNavigatorHttpProviders()` for authenticated same-origin routes. The backend `createNavigatorProjectAssistant()` owns a shared authorized `discovery` instance used by its GPT reasoning and available to host policy callbacks. Use the standalone `createNavigatorProjectDiscovery()` only when no project assistant is present. Use `createNavigatorProjectBridge()`, `createNavigatorKnowledgeLoader()`, `NavigatorKnowledgeIndex`, or `createCatalogueNavigator()` for their corresponding discovery models. `createEhrNavigator`, `EhrNavigatorComponent`, and `NavigatorEhrCatalogue` remain deprecated compatibility aliases and add no EHR-specific behavior.

For backend GPT reasoning, set `AN_GPT_API_KEY` only in the protected backend environment file. `AUTO_NAVIGATOR_OPENAI_API_KEY` remains a compatibility fallback. For backend Deepgram speech-to-text and narration, pass `deepgram: { envFile }` to `createNavigatorProjectAssistant()` and set `AN_DEEPGRAM_API_KEY` in that same protected file. `AN_DEEPGRAM_MODEL` selects speech-to-text and defaults to `nova-3`; `AN_DEEPGRAM_TTS_MODEL` selects an Aura voice and defaults to `aura-2-thalia-en`. Set `speech: false` or `transcription: false` in the Deepgram options only when that operation should explicitly fall back to OpenAI. Never expose these values in Angular configuration or browser bundles.

## Host responsibilities

The host must provide:

- Authentication, session continuity, permission checks, and tenant/user isolation.
- A permission-filtered feature catalogue and registered control IDs.
- Authorized navigation/action implementations and exact completion signals.
- Stable production/demo/test environment identity.
- Synthetic fixture creation, backend verification, exact owned record IDs, and safe cleanup when Test mode is enabled.
- Sanitized report/history persistence and retention limits when persistence is enabled.
- A secure backend for AI, speech, or transcription credentials.

The library does not perform unrestricted DOM scanning. It consumes registered roots, metadata, and controls supplied through host contracts.

## Discovery, intelligence, and navigation

Prompt understanding combines normalization, multilingual aliases, fuzzy ranking, contextual intent, and optional backend GPT reasoning. It only selects features present in authorized knowledge and asks for clarification when materially different matches remain.

The knowledge index accepts host catalogue entries, registered Angular metadata, approved documentation references, permissions, prerequisites, relationships, workflows, controls, and expected outcomes. Revision and access events trigger bounded refreshes without collecting form values or clinical records.

The navigation engine reads current SPA state, plans over registered relationships, validates permissions, executes through the host bridge, waits for expected transitions, verifies actual state, and replans within bounded retry and loop limits.

## Automated QA and synthetic data

Test plans record objectives, starting state, navigation, controls, required synthetic fixtures, expected results, completion signals, and potential failures. Level 3 verification is performed only through an authorized host backend.

Every Navigator-owned record is tracked by record, session, run, feature, timestamp, verification, lifecycle, and cleanup status. Cleanup receives only positively identified owned record IDs. Production records are never automatically deleted.

Reports exclude patient identities, clinical notes, credentials, and sensitive form values. `createNavigatorQaReport`, `formatNavigatorQaReport`, and `NavigatorQaHistory` are public for host-owned presentation and persistence.

## Security and privacy

- API keys and provider credentials belong on an authenticated backend and are rejected from browser configuration and secret headers.
- Demo/Test authorization is bound to an exact stable origin and environment identity.
- Production cannot authorize automatic Demo or autonomous Test capability.
- Environment switching and permission escalation are blocked and rechecked during execution and cleanup.
- Consequential production actions retain explicit confirmation and host authorization.
- Stop aborts pending actions, narration, microphone capture, responses, listeners, overlays, and late events.
- Sensitive request/report patterns are rejected or redacted; hosts must add domain-specific sanitization.

## Supported integrations

- Angular 21.2 primary partial-compiled package.
- Angular 19.2 compatibility package built and linked with the Angular 19 toolchain.
- Standalone Angular components and dependency injection.
- Same-origin authenticated HTTP adapters.
- Optional Node backend adapter for OpenAI-compatible brain, speech, and transcription operations.
- Custom catalogues, UI-control registries, documentation loaders, persistence, and host adapters.

## Development and verification

```powershell
npm.cmd install
npm.cmd test -- --watch=false
npm.cmd run build
npm.cmd run test:browser
npm.cmd run pack:local
npm.cmd run pack:angular19
```

The browser test requires installed Chrome/Chromium; set `NAVIGATOR_CHROME_PATH` when it is not auto-detected. Real provider and authenticated host acceptance require host-owned credentials, services, permissions, and synthetic accounts.

## NPM publication preparation

Build and inspect without publishing:

```powershell
npm.cmd run pack:local
npm.cmd run pack:angular19
npm.cmd pack .\dist\auto-navigator --dry-run
```

Before registry publication, verify package ownership/name availability, repository metadata, provenance/signing policy, organization access, and authenticated host acceptance. Publication is intentionally not performed by this workflow.

## Release limitations

Library unit/integration tests, strict TypeScript compilation, Angular production build, package-content inspection, and compatibility build are release gates. Browser and real-host E2E results must be reported separately and never inferred from unit tests. The consuming host is responsible for installing the appropriate tarball and validating Demo, Explainer, and Test against its permissions and services.

See [CHANGELOG.md](CHANGELOG.md) for release history and [LICENSE](LICENSE) for licensing.
