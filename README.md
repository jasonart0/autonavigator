# Auto Navigator

An Angular 21 library for host-approved product walkthroughs. Use the workspace to build and test the library.

For a new Angular host, follow the [integration quickstart](docs/quickstart.md).

```powershell
npm.cmd install
npm.cmd test -- --watch=false
npm.cmd run pack:local
```

Run `npm.cmd run test:browser` to check the smoke fixture in local Chrome. It mocks OpenAI,
so it needs no API key or host app. If Chrome is installed in a custom location, set
`NAVIGATOR_CHROME_PATH` to the executable path before running the command.

Run `npm.cmd run preview` and open `http://127.0.0.1:4310` to use the interactive smoke fixture.
Choose a simulated backend response, open Auto Navigator, and try `add lead`. The preview is
local, uses mock responses, and stops with Ctrl+C. Set `NAVIGATOR_PREVIEW_PORT` for a different port.

The Angular 21 package is written to `dist/auto-navigator-0.8.26.tgz`. For Angular 19.2, use the separate compatibility build from the same source:

```powershell
npm.cmd --prefix tools/angular19 ci
npm.cmd run pack:angular19
```

This produces `dist/auto-navigator-0.8.26-ng19.0.tgz` after validating it with the Angular 19 linker. See the [EHR manual integration](docs/host-integration.md#ehr-manual-as-the-source-for-explanations-and-demos) for manual-driven demos, or use the [three-list setup](docs/host-integration.md#three-config-integration) for authored workflows.
