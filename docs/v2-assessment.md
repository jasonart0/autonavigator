# Auto Navigator V2 implementation and EHR assessment

## Architecture at the start of the audit

- The library was on 0.4.7 with Angular 21.2 and a separate Angular 19.2 partial-Ivy build. Its Angular entry point exposed the standalone component, provider, HTTP adapters, catalogue helper, and contracts. Its separate Node entry point provided OpenAI Responses and synthesized speech.
- The component already supported application branding, feature browsing, guide and demo, registered control highlighting, verified completion signals, cancellation, voice mute, Pause, Resume, Replay, and feedback. Its microphone icon was decorative. Its HTTP factory hardcoded `/api/navigator`. Location and recommendation decisions were treated as explanations in the standard OpenAI path.
- The EHR host at `D:\EHR-Fork-Navigator` uses Angular 21.2 and references Auto Navigator 0.4.4 in its manifest. A standalone `EhrNavigatorComponent` is imported by the header from `src/app/navigator`. The folder contains `catalogue.json`, `ehr-navigator.config.ts`, `local.mjs`, and `proxy.json`. The manifest provides `npm.cmd run start:navigator`.
- The EHR's registered catalogue contains Patient Search, an EHR header screen, and a read-only location workflow. AI Scribe code exists separately in the EHR. Its Navigator permissions, location IDs, controls, and completion signals are not registered. The host adapter uses authenticated explain and speech routes, retains Patient Search-specific sanitization, and reads a backend-local env file. The Angular route registry by itself does not describe every permission-gated feature.
- No host code was edited or removed. The active local host can use a previously started process, so its served code may differ from the host files on disk. Existing runtime, action verification, and UI were retained. The inert microphone was replaced with an opt-in input control. No dependencies were added or removed.

## Library structure after the implementation

- `provider.ts`, `contracts.ts`, `http-providers.ts`: typed configuration, a same-origin endpoint shortcut, and authenticated fetch adapters. Host-specific headers still use custom providers.
- `knowledge-sources.ts`, `module-catalogue.ts`, `feature-discovery.ts`, `policy.ts`: versioned host metadata, registered routes, visible control descriptions, permission checks, candidate ranking, options, limitations, and related-feature lookup.
- `auto-navigator.ts/html/css`, `walkthrough-plan.ts`, `walkthrough.ts`: Explain, navigation, recommendations, ordered feature exploration, intro and closing, and verified demos or guides. Location moves are opt-in. Automatic demos require explicit feature approval and read-only steps.
- `microphone.ts`, `session-narration.ts`, `audio.ts`: bounded recording, cancellation, timed narration, and synchronized text. A recorded question is transcribed for review before sending it to the reasoning model.
- `server/index.mjs`: structured OpenAI Responses, an optional strict function proposal, speech synthesis, transcription, configurable reasoning effort, quota and usage hooks, and safe error codes. The adapter uses fixed OpenAI destinations. The host owns consent, backend authentication, authoritative catalogue reconstruction, per-user rate and budget storage, and monitoring.
- New coverage in `knowledge-sources.spec.ts` and `microphone.spec.ts`; extended component, HTTP, and OpenAI adapter tests. Installation names are synchronized in the package and integration guides.

## EHR integration handoff

Keep the existing header mount and EHR Navigator folder. Upgrade its tarball. Extend the catalogue with approved module overviews, feature and workflow records, actual entitlement checks, screen and control IDs, and host-confirmed revisions. Feed additional authorized product metadata through the existing bridge or `createNavigatorKnowledgeLoader`. Share the contract between the frontend and authenticated backend. Replace the Patient Search-only question filter with a reviewed EHR product-question policy. Route URLs, screenshots, live form values, and clinical records do not belong in the provider payload.

Keep the API key in the existing backend environment. Continue using the host's authenticated fetch adapter for bearer authentication, or use the library endpoint adapter with same-origin cookie authentication. Only enable the microphone after wiring the authorized and bounded transcription route. Establish the host's actual rate and budget policy before accepting provider calls. See [host integration](host-integration.md).

## Verification boundaries

The library passed 36 Angular tests and 9 Node server tests. The packaged Angular 21.2 build passed six headless Chrome smoke scenarios using the synthetic host. The Angular 19.2 compatibility package passed its application linker check.

Library tests use synthetic fixtures and mocked providers. They exercise registered controls and confirmed state changes, not real EHR patient records. The current EHR build still needs the new package and registered AI Scribe/clinical note metadata before the EHR browser scenarios can be verified. The published Figma Site could not be opened in the available browser session, so visual parity with it is unverified. The implementation keeps the existing layout and styling.

The structured Responses contract and optional function tool propose approved IDs. Neither can execute model-supplied code. Realtime voice was not added. Route metadata is only one input to the approved catalogue. Full host coverage depends on metadata and permissions supplied by the host.
