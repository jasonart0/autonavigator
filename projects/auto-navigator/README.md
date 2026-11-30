# Auto Navigator

Choose the tarball matching your host's Angular version. Import `AutoNavigatorComponent` in the host layout, register `provideAutoNavigator(configuration)` once at application level, then mount `<auto-navigator />`. The host supplies `NavigatorHostBridge` and may supply typed brain, voice, and speech-input adapters.

Guide is the default. Verified Demo workflows must be explicitly enabled by the host. All credential handling, provider calls, usage authorization, and action permissions belong to the consuming application.
