# Integrate Auto Navigator into an Angular project

Start with an authenticated help launcher in your app layout. Once a signed-in user can ask a
question about your app, register a read-only workflow to add an **Explain & Demo** experience.

## Install the matching package

Run one of these commands from your Angular project folder. If the tarball is on another
machine, copy it to that machine and use its local path.

```powershell
# Angular 21.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.9.0.tgz"

# Angular 19.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.9.0-ng19.0.tgz"
```

If your Node backend has a separate package manifest, install the same tarball there too.

## Mount the launcher

Create `src/app/navigator/app-navigator.component.ts`. This example assumes your app uses
same-origin session cookies. Replace the `AuthService` import and `isSignedIn()` call with
your app's existing session check.

```ts
import { Component, inject } from '@angular/core';
import {
  AutoNavigatorComponent,
  createNavigatorProjectBridge,
  provideAutoNavigator,
} from 'auto-navigator';
import { AuthService } from '../auth/auth.service';

const navigatorProvider = provideAutoNavigator(() => {
  const auth = inject(AuthService);
  return {
    applicationName: 'Your App',
    apiEndpoint: '/api/navigator',
    hostBridge: createNavigatorProjectBridge({
      isAuthenticated: () => auth.isSignedIn(),
    }),
    providers: { voice: undefined },
  };
});

@Component({
  selector: 'app-navigator',
  standalone: true,
  imports: [AutoNavigatorComponent],
  providers: [navigatorProvider],
  template: '<auto-navigator activeAs="explainer" />',
})
export class AppNavigatorComponent {}
```

`activeAs` accepts `demo`, `explainer`, or `test`. Omit it to keep the existing
`defaultMode` behavior. The deprecated `guide` configuration value remains an alias for
`test`, so existing integrations continue to compile.

Import `AppNavigatorComponent` into your signed-in layout and place `<app-navigator />` once
in its header or sidebar. For a bearer-token app, use the authenticated adapters described in
the integration guide. [Automatic project discovery](host-integration.md#automatic-project-discovery)

## Connect the backend

Use Node 22 or later. Set `AUTO_NAVIGATOR_OPENAI_API_KEY` in the backend environment or
secret store. The Angular app only needs the same-origin API path.

```ts
import { createNavigatorProjectAssistant } from 'auto-navigator/server';

const navigator = createNavigatorProjectAssistant({
  projectRoot: angularWorkspacePath,
  applicationName: 'Your App',
  apiEndpoint: '/api/navigator',
  authenticate: verifyHostSession,
  allowFeature: userCanViewProductHelp,
  sanitizeQuestion: sanitizeProductQuestion,
});
```

Implement the three callbacks using your existing session verifier, feature permissions, and
product-question sanitizer. Pass the Angular workspace folder that contains `src/app` as
`angularWorkspacePath`. Use your server framework's adapter to pass Fetch `Request` objects to
`navigator.handle(request)` and forward the returned `Response`. Mount it on
`GET /api/navigator/knowledge` and `POST /api/navigator/explain`. Point your local Angular
proxy at the backend for `/api/navigator` if they run on different ports.

## Test the first question

1. Start your frontend and backend with your project's normal development commands.
2. Sign in with a test account and open the Navigator launcher.
3. Ask about a feature your account can access, such as `How does Reports work?` if your
   app has a Reports screen. Verify the answer and check that a restricted feature stays
   unavailable to that role.

## Add voice and walkthroughs

For narration, add the backend `approveNarration` callback, mount
`POST /api/navigator/speech`, and remove the frontend `providers: { voice: undefined }`
override. For example, the backend can set `AUTO_NAVIGATOR_OPENAI_VOICE=marin` and give
natural delivery instructions through `AUTO_NAVIGATOR_OPENAI_SPEECH_INSTRUCTIONS`.

For live demos, wire an authorized `NavigatorHostBridge` and register the feature, screen,
control IDs, ordered steps, and completion signals. Set the feature's
`presentation.demoWorkflowId` and enable `presentation.demoOnExplain` on the frontend.
Use a read-only preview with synthetic data for the first demo. The discovery backend can
pick up supported Angular metadata after a release when it can read the updated sources.
Register walkthrough changes alongside the feature release. [Approved workflows](host-integration.md#register-approved-workflows)

For automatic Demo or autonomous Test, also configure a stable `environment` authority with a
non-secret deployment ID, exact browser origin, and `production | demo | test` kind. Automatic
Demo/Test are blocked in production; Test retains its synthetic-account gate. Keep provider credentials only on the backend.
Use `createNavigatorHostAdapter` to compose host security, knowledge, control, and workflow services.

For microphone input, screen recording, and removal instructions, use the
[Host integration guide](host-integration.md).
