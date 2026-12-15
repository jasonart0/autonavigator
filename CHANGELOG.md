# Changelog

## 1.0.17 - 2026-12-15

- Remove Guide mode and the screen-guide UI/runtime.
- Remove host examples and keep Demo as the only public experience.

## 1.0.16 - 2026-12-15

- Warm and share authorized project knowledge on authenticated host refresh, with explicit invalidation on access or catalogue changes.
- Start verified walkthrough visuals and step narration without waiting for a separate opening narration to finish.
- Detect the canonical `AN_DEEPGRAM_API_KEY` in the EHR example host and expose actionable voice-provider errors instead of a generic text fallback.
- Keep GPT reasoning on `AN_GPT_API_KEY` and Deepgram speech/transcription on `AN_DEEPGRAM_API_KEY`; neither credential enters the browser bundle.

## 1.0.12 - 2026-12-14

- Add provider-first configured navigation so backend GPT decides every new host request while the local catalogue only authorizes known controls and workflows.
- Add bounded post-click walkthrough pacing for natural transitions while retaining prefetched narration.
- Treat ambiguous or misspelled requests as an in-composer Navigator conversation instead of an error state.
- Replace the collapsed feature browser with a visible, light-themed list of the five newest features whose add buttons compose a request.

## 1.0.11 - 2026-12-14

- Verify and retain next/final narration prefetching, including direct cache-consumption coverage.
- Require an authorized open patient chart before exposing the EHR live AI Scribe walkthrough, and verify that it stops on the Transcribe control without starting microphone capture.

## 1.0.10 - 2026-12-14

- Prefetch the next spoken demo instruction and final result to reduce pauses after verified actions.

## 1.0.9 - 2026-12-14

- Repackage the consolidated GPT, Deepgram audio and Playwright integrations for the EHR host after completing its AI Scribe preview registration.

## 1.0.8 - 2026-12-14

- Added Deepgram speech-to-text using the configured `AN_DEEPGRAM_MODEL`, while retaining explicit OpenAI transcription and speech fallbacks.
- Lazily initialize AI providers so Deepgram audio does not require an OpenAI credential; OpenAI remains responsible for GPT reasoning.
- Added request, response, routing, and invalid-audio regression coverage for the consolidated audio providers.

## 1.0.7 - 2026-12-14

- Added `AN_GPT_API_KEY` as the canonical protected backend key for Navigator GPT reasoning, while retaining `AUTO_NAVIGATOR_OPENAI_API_KEY` as a compatibility fallback.
- Consolidated authorized project discovery into `createNavigatorProjectAssistant()` so host policy and GPT reasoning share one cached source index.

## 1.0.6 - 2026-12-11

- Buffer authenticated Deepgram MP3 responses before browser playback, avoiding progressive `MediaSource` decode failures while preserving Deepgram as the voice provider.

## 1.0.5 - 2026-12-11

- Separate the `AN_DEEPGRAM_TTS_MODEL` Aura voice setting from the host's `AN_DEEPGRAM_MODEL` speech-to-text model.

## 1.0.4 - 2026-12-11

- Accept the host-standard `AN_DEEPGRAM_API_KEY` and `AN_DEEPGRAM_MODEL` backend variables for Deepgram voice while preserving compatibility with the earlier names.

## 1.0.3 - 2026-12-11

- Add a Node-only Playwright adapter with registered-control mappings, synthetic-account authorization, evidence capture, verification, and isolated cleanup.
- Keep Playwright out of the Angular browser bundle and reusable library production dependencies.

## 1.0.2 - 2026-12-10

- Add a backend-only Deepgram Aura text-to-speech adapter with dedicated credentials, model selection, timeouts, response validation, and provider error handling.
- Allow project assistants to use Deepgram narration while retaining OpenAI reasoning and transcription.
- Include the prompt-understanding server dependency in both compatibility packages.

## 1.0.0 - 2026-12-10

- Add multilingual, typo-tolerant, contextual prompt understanding and authorized semantic feature matching.
- Add automatic multi-source discovery, searchable knowledge relationships, revision refresh, and safe metadata filtering.
- Add verified dynamic navigation with SPA state detection, alternative paths, bounded retries, recovery, and loop detection.
- Keep Demo as the public execution mode.
- Keep QA and synthetic testing as development/server capabilities only.
- Add stable environment identities, exact-origin Demo/Test authorization, permission revalidation, and browser-secret rejection.
- Add generic multi-host adapters and remove reusable package dependencies on host-specific selectors, URLs, schemas, and runners.
- Reorganize production code by responsibility, remove unreachable legacy test code and the obsolete internal preview application.
- Consolidate product, integration, security, development, and publication documentation into the central README.
- Prepare Angular 21.2 and Angular 19.2 packages for local validation without publishing to NPM.
- Remove the deprecated host-specific local-runner server export; consuming hosts must own their runner and adapters.

## 0.9.0 - 2026-12-10

- Centralize Angular configuration and runtime construction through dependency injection.
- Add reusable intelligence, knowledge/discovery, workflow, session, and voice infrastructure.
- Split the secure host bridge into security, knowledge, navigation, and workflow capability contracts.
- Keep existing selectors, inputs, outputs and `provideAutoNavigator` integration.
- Keep host-specific authorization, APIs, catalogue, environment, and UI integration outside the reusable runtime.

## 0.8.31 - 2026-12-10

- Preserve quota, rate-limit, invalid-credential, timeout, network, and interrupted-response failures as distinct results.
- Keep reviewed-manual fallback for ordinary provider network outages without masking permanent provider failures.
- Improve typo-tolerant ranking of authorized features and manual-grounded location navigation.
- Add regression coverage for provider recovery, scoped typo matching, and verified named-tab navigation.
