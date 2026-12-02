# Auto Navigator

Choose the tarball matching your host's Angular version. Keep the bridge and `provideAutoNavigator(configuration)` in a separate host-owned Navigator folder. Import that provider and `AutoNavigatorComponent` into a standalone wrapper that renders `<auto-navigator />`. Mount the wrapper once in the host layout. To remove it, delete the wrapper tag and import from the layout, remove the Navigator-only files and backend wiring, then run `npm uninstall auto-navigator` where it was installed.

The host supplies `NavigatorHostBridge` and may supply typed brain and text-to-speech adapters. On a Node backend, import `createNavigatorOpenAI` from `auto-navigator/server` and add `AUTO_NAVIGATOR_OPENAI_API_KEY` to the backend's existing environment configuration.

Guide is the default. Verified Demo workflows must be explicitly enabled by the host. All credential handling, provider calls, usage authorization, and action permissions belong to the consuming application.

Typed prompts explain approved features by default. Hosts can opt in to a narrated introduction and closing, and let the Explain & demo button run a feature's designated read-only demo. The library supplies the UI, narration playback, and OpenAI adapter. The host supplies approved module descriptions, controls, and demo steps.

For explanations without a maintained host catalogue, use `createNavigatorProjectAssistant` on the Node backend and `createNavigatorProjectBridge` in Angular. The backend discovers static product metadata from the Angular source, filters it through the host's access policy, and uses the same OpenAI key for explanations, optional speech, and optional transcription. This discovery bridge supports explanations only.
