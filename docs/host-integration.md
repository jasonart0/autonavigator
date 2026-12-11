# Host integration

The central [README](../README.md) is the authoritative integration, security, configuration, and API guide.

Install the tarball matching the consuming host:

```powershell
# Angular 21.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.5.tgz"

# Angular 19.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-1.0.5-ng19.0.tgz"
```

The host owns authentication, permissions, environment identity, feature/control registration, authorized actions, completion signals, persistence, synthetic-data APIs, and backend credentials. Keep those implementations in one host-owned Navigator integration folder. Import `AutoNavigatorComponent` and `provideAutoNavigator` from the package; do not copy library engines into the host.

Automatic Demo and autonomous Test require an explicitly authorized isolated `demo` or `test` environment. Production may use Explainer and explicitly confirmed host workflows, but cannot authorize automatic Demo/Test.

Deepgram narration stays server-side: configure `deepgram: { envFile }` on `createNavigatorProjectAssistant()` and keep `AN_DEEPGRAM_API_KEY` in the protected backend environment file. The optional `AN_DEEPGRAM_TTS_MODEL` selects an Aura voice; the default is `aura-2-thalia-en`. `AN_DEEPGRAM_MODEL` can remain dedicated to speech-to-text.
