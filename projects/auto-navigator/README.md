# Auto Navigator

Choose the tarball matching your host's Angular version. Import `AutoNavigatorComponent` in the host layout, register `provideAutoNavigator(configuration)` once at application level, then mount `<auto-navigator />`. The host supplies `NavigatorHostBridge` and may supply typed brain and text-to-speech adapters. On a Node backend, import `createNavigatorOpenAI` from `auto-navigator/server` and set `AUTO_NAVIGATOR_OPENAI_API_KEY` in that backend environment for both calls.

Guide is the default. Verified Demo workflows must be explicitly enabled by the host. All credential handling, provider calls, usage authorization, and action permissions belong to the consuming application.

Typed prompts explain approved features. An explicit workflow selection must receive a successful brain response before the library navigates or executes an approved step.
