# Auto Navigator

An Angular 21 library for host-approved product walkthroughs. Use the workspace to build and test the library.

```powershell
npm.cmd install
npm.cmd test -- --watch=false
npm.cmd run pack:local
```

The Angular 21 package is written to `dist/auto-navigator-0.4.0.tgz`. For Angular 19.2, use the separate compatibility build from the same source:

```powershell
npm.cmd --prefix tools/angular19 ci
npm.cmd run pack:angular19
```

This produces `dist/auto-navigator-0.4.0-ng19.0.tgz` after validating it with the Angular 19 linker. Run the host app separately. The [host integration guide](docs/host-integration.md) covers registration and the server-only OpenAI adapter.
