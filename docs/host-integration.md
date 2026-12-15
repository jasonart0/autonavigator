# Host integration

The central [README](../README.md) is the authoritative integration, security, configuration, and API guide.

Install the tarball matching the consuming host:

```powershell
# Angular 21.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.22.tgz"

# Angular 19.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.22-ng19.0.tgz"
```

The host owns authentication, permissions, environment identity, feature/control registration, authorized actions, completion signals, persistence, synthetic-data APIs, and backend credentials. Keep those implementations in one host-owned Navigator integration folder. Set `AN_GPT_API_KEY` only in the protected backend environment file; `AUTO_NAVIGATOR_OPENAI_API_KEY` remains a compatibility fallback. Import `AutoNavigatorComponent` and `provideAutoNavigator` from the package; do not copy library engines into the host.

`createNavigatorProjectAssistant()` includes a shared authorized `discovery` API. Reuse `assistant.discovery.loadKnowledge(caller, signal)` in backend policy callbacks instead of creating a second project-discovery index.

Navigator warms authorized knowledge as soon as the authenticated component mounts and reuses it until the host reports an access or knowledge change. Walkthrough narration prefetches the next read-only demo line, including the final result, by default, while compatible browsers can start progressive MP3 playback. Set `prefetchNarration: false` only when the extra concurrent speech request is undesirable.

Form entry has no built-in sample identities or clinical values. Provide host-authorized synthetic or user-entered values through `providers.demoData.resolveValue`; values are applied locally and are not sent to GPT. For Node-side Playwright, `discoverForm()` returns labeled field metadata without reading current values. Mutations require the synthetic-account check, `allowMutations`, and an explicit host `confirmAction`.

Use `providerFirst: true` when backend GPT must decide every new request. Source discovery and the host catalogue then supply sanitized evidence and verified action IDs; they do not choose the response locally. `walkthroughStepPauseMs: 350` provides natural spacing after verified clicks without restoring provider latency.

Automatic Demo requires an explicitly authorized isolated `demo` environment.

Deepgram audio stays server-side: configure `deepgram: { envFile }` on `createNavigatorProjectAssistant()` and keep `AN_DEEPGRAM_API_KEY` in the protected backend environment file. Deepgram then owns transcription and narration while OpenAI owns GPT reasoning. `AN_DEEPGRAM_MODEL` selects speech-to-text and defaults to `nova-3`; `AN_DEEPGRAM_TTS_MODEL` selects an Aura voice and defaults to `aura-2-thalia-en`. Either audio operation can explicitly retain OpenAI with `transcription: false` or `speech: false`.
