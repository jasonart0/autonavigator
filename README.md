# Auto Navigator

Auto Navigator is a reusable Angular library for host-approved product guidance, narrated demonstrations, interactive explanations, and synthetic workflow testing. The library owns reusable intelligence, discovery, planning, execution, session, voice, and QA infrastructure. The consuming application remains authoritative for authentication, permissions, controls, actions, environment identity, persistence, and backend credentials.

Version `1.0.23` supports Angular 21.2 directly and provides a separately built Angular 19.2 compatibility package.

## Capabilities

- English, Urdu, Roman Urdu, mixed-language, typo-tolerant, and conversational prompt understanding.
- Host-authorized feature discovery, indexed knowledge, relationships, prerequisites, permissions, and refresh events.
- Dynamic workflow planning with SPA state verification, bounded retries, alternative paths, and loop detection.
- Demo mode with an animated virtual cursor, highlights, narration, transition verification, and concise location answers.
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
       Demo | Demo execution modes
                         |
       session + voice + reporting + recovery
```

Production source is organized by responsibility:

```text
lib/src/lib/
  core/          contracts, DI, runtime, policy, security, host adapter
  intelligence/  prompts, discovery, knowledge index and sources
  navigation/    planning, controls, workflows, Demo and Demo execution
  session/       audio, microphone, narration, recording and toolbar lifecycle
  testing/       automated Test execution, reports, history and ownership
  auto-navigator.*  standalone Shadow DOM component
  http-providers.ts authenticated same-origin transport adapters
```

The optional Node export, `auto-navigator/server`, keeps provider credentials and project-assistant operations outside browser bundles. Authorized host integrations can use its Playwright adapter to discover labeled synthetic form fields and verify entries without forwarding values to GPT.

## Installation

Angular 21.2:

```powershell
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.23.tgz"
```

Angular 19.2:

```powershell
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.23-ng19.0.tgz"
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
  [voice]="true"
  [microphone]="true"
  (navigationProgressChanged)="onProgress($event)"
/>
```

Mount the component once in the host layout. Do not copy library engines into the host.

## Component API

Demo is the default experience. Demo preserves user-controlled actions.


## Configuration and dependency injection

Call `provideAutoNavigator(config)` once. Configuration centralizes branding, locale, enabled features, session timeout, voice providers, observation, preparation, strategies, and automatic Demo authorization. After authentication, Navigator starts knowledge preparation in the background without blocking host initialization; a prompt arriving during discovery joins that same request. The `knowledgePreparationStatus` signal and `knowledgePreparationChanged` output report initialization, discovery/indexing duration, readiness, cache state, prompt-to-Demo time, GPT latency, and discovery requests. Hosts may provide a revisioned `preparation.store` for sanitized technical knowledge and workflow references; access or knowledge-change callbacks invalidate the in-memory result. Warm index loads reuse unchanged sources and reload only sources whose revisions changed. `createNavigatorKnowledgeLoader` accepts a cheap `catalogueRevision` callback to validate freshness without reloading the full catalogue. Upcoming narration is prefetched by default, including when progressive voice playback is available; set `prefetchNarration: false` to disable it. Configured hosts can use `providerFirst: true` so authenticated backend AI decides every new request while the local catalogue remains only a verified control allowlist. Use `walkthroughStepPauseMs` for a short post-click pacing interval.

Automatic form entry requires a host-provided `providers.demoData.resolveValue(field, signal)` callback. It receives only the discovered feature ID, field label, input type, and required status; its returned user-provided or authorized synthetic value stays in the host/browser and is never included in the GPT control-selection request. Without a resolver, Demo does not invent or enter form data. The Node Playwright runner's `discoverForm()` similarly returns field metadata, not current field values; mutating actions require an authorized synthetic account, `allowMutations`, and explicit `confirmAction`.


For backend GPT reasoning, set `AN_GPT_API_KEY` only in the protected backend environment file. `AUTO_NAVIGATOR_OPENAI_API_KEY` remains a compatibility fallback. For backend Deepgram speech-to-text and narration, pass `deepgram: { envFile }` to `createNavigatorProjectAssistant()` and set `AN_DEEPGRAM_API_KEY` in that same protected file. Audio responses stream progressively to compatible browsers while the next narration line can be prefetched during the current step. `AN_DEEPGRAM_MODEL` selects speech-to-text and defaults to `nova-3`; `AN_DEEPGRAM_TTS_MODEL` selects an Aura voice and defaults to `aura-2-thalia-en`. Set `speech: false` or `transcription: false` in the Deepgram options only when that operation should explicitly fall back to OpenAI. Never expose these values in Angular configuration or browser bundles.

## Host responsibilities

The host must provide:

- Authentication, session continuity, permission checks, and tenant/user isolation.
- A permission-filtered feature catalogue and registered control IDs.
- Authorized navigation/action implementations and exact completion signals.
- Stable production/demo environment identity.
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

Library unit/integration tests, strict TypeScript compilation, Angular production build, package-content inspection, and compatibility build are release gates. Browser and real-host E2E results must be reported separately and never inferred from unit tests. The consuming host is responsible for installing the appropriate tarball and validating Demo against its permissions and services.

See [CHANGELOG.md](CHANGELOG.md) for release history and [LICENSE](LICENSE) for licensing.
