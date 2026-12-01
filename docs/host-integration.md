# Host integration

## Install and mount

Run the command for your Angular version in the consuming project folder.

```powershell
# Angular 21.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.4.3.tgz"

# Angular 19.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.4.3-ng19.0.tgz"
```

Add `AutoNavigatorComponent` to the standalone host layout's `imports` and mount one instance:

```html
<auto-navigator />
```

Add one provider to your existing application configuration. This example uses the host application's own services:

```ts
import { inject } from '@angular/core';
import { createNavigatorHttpProviders, provideAutoNavigator } from 'auto-navigator';
import { AppNavigatorBridge } from './app-navigator-bridge';

export const navigatorProvider = provideAutoNavigator(() => ({
  applicationName: 'Maximus',
  navigatorName: 'Maximus Navigator',
  launcherLabel: 'Auto Navigator',
  submitLabel: 'Explain',
  textareaLabel: 'What can I help you with?',
  placeholder: 'What would you like to do in Maximus?',
  features: { leads: true, settings: true, reports: false },
  branding: { primaryColor: '#1C75BC', darkColor: '#1B4060' },
  locale: 'en-US',
  preferredLanguage: 'en',
  defaultMode: 'guide',
  hostBridge: inject(AppNavigatorBridge),
  providers: createNavigatorHttpProviders(),
}));
```

Include `navigatorProvider` in your existing Angular `ApplicationConfig.providers` array.
Use `branding` to customize the colors and logo. Navigator renders its UI in a shadow root
with private `anv-` classes. If a UI test locates internal Navigator elements, query inside
`auto-navigator.shadowRoot`. Host controls registered in `NavigatorHostBridge` stay in the host DOM.

Use `navigatorName` for the dialog title, `launcherLabel` for the icon button's accessible name, `submitLabel` for the
main submit button, and `textareaLabel` to show a label above the textarea. Omit `textareaLabel`
to use the default accessible label with the compact layout.

In `features`, use the feature IDs returned by the host bridge. When the map is supplied, only
features explicitly set to `true` can be browsed, matched, or run. Omit the map to use all features
the current user is allowed to access. Host permissions still apply to every enabled feature.

### Run a local smoke test

Copy [`navigator.config.ts`](../examples/host-smoke-test/navigator.config.ts) into the host's
`src/app`. This file contains both the provider and the development-only smoke-test bridge.
Add `import { navigatorProvider } from './navigator.config';` to `app.config.ts` and append
`navigatorProvider` to its provider list. If you already have a Navigator provider, use the
fixture in its place for the test.

Add `import { AutoNavigatorComponent } from 'auto-navigator';` to your standalone header
component and append `AutoNavigatorComponent` to its `imports`. Copy the full
[`navigator-header.fragment.html`](../examples/host-smoke-test/navigator-header.fragment.html)
into the header template. If you installed the earlier fixture, replace its Settings button and
Navigator markup with this fragment so the IDs and Navigator instance occur once.

Wire the two backend routes below, then run the host in development mode and open Navigator:

1. With the backend key unset, submit `add lead`. The modal should show an OpenAI key error
   and the sample form should stay closed. Set the key and restart the backend for the next step.
2. Ask `How do I add a lead?` or type `add lead`. Navigator should explain the approved workflow
   without opening the form. To test the action separately, expand **Browse app features**,
   **Leads**, then **Add a lead**, and select **Run workflow**.
3. Wait for the sample form to open and select **Continue** in the save confirmation. The fragment
   displays **Sample lead saved.** and Navigator shows feedback after confirming the sample save.

The fixture uses a prefilled sample and page-local state. Its browser adapters use the host
backend for explanations and explicit workflow requests. For actual leads, use the host's
authorized bridge and save service.

## Register approved workflows

The request panel's **Browse app features** section uses the catalogue to show the current screen title, available features and
their descriptions, and registered controls on that screen. Expand a feature to read its workflows,
ordered instructions, and expected results. Return the current `screenId` from `readContext`, and
include `visibleControlIds` when the host tracks which controls are visible. Selecting a control
linked to a feature location fills in a question for the user to review and submit.

Implement `NavigatorHostBridge` using your existing session and permissions. `loadKnowledge` returns your versioned catalogue of modules, screens, controls, features, and workflows. Map each control ID to one registered element owned by the current document. A feature's optional location names an approved screen and control. For multi-screen workflows, the host must confirm that each step opens the screen required by the next one.

Each executable step declares a completion signal and a risk. `readCompletionRevision` captures the host's current revision before the action. `waitForCompletion` must return that signal with a strictly newer revision, based on an observed host result. Use the actual API result or UI state, with cancellation. Demo calls `execute` only for steps marked `allowDemo: true`. Guide observes the user's trusted event and never calls `execute`. For recording, saving, submitting, sending, and record changes, provide an explicit confirmation and enforce the same authorization in the host's action handler.

### Example: Add Lead

Register a `Leads` feature with permission `leads:create`, then register its workflow with the
name `Add a lead`. Typed prompts only explain approved features and workflows. **Start guide**
and **Run workflow** are explicit selections. Both require a successful backend reply with
`intent: 'workflow'` and the same approved feature and workflow IDs.

```ts
import type { NavigatorWorkflow } from 'auto-navigator';

export const addLeadWorkflow: NavigatorWorkflow = {
  id: 'add-lead',
  name: 'Add a lead',
  description: 'Open the form, enter required details, and save the lead.',
  expectedResult: 'The host has saved the lead.',
  steps: [
    {
      id: 'open-form', screenId: 'leads', controlId: 'add-lead-button',
      instruction: 'Open the Add Lead form.', completionSignal: 'lead-form-open',
      risk: 'read', allowDemo: true,
    },
    {
      id: 'save-lead', screenId: 'lead-form', controlId: 'save-lead-button',
      instruction: 'Enter and review the required lead details in the form, then save.',
      completionSignal: 'lead-created', risk: 'save', permission: 'leads:create',
      confirmation: 'Save the lead currently entered in the form?',
      allowDemo: true,
    },
  ],
};
```

1. Register both screens and controls in the host catalogue. Map navigation and the open-form
   handler to the host's existing Leads page and form. Report `lead-form-open` once the form is ready.
2. In Guide mode, the user fills and submits the host form. To support automatic saving, the host
   must provide a validated draft before enabling that action. Use the host form or an existing draft
   selection for lead data. In `execute`, check the step ID, authorization, confirmation, and draft
   validity, then call the same create-lead service used by the host. Reject an incomplete draft.
   Use a host-side idempotency key for the submission so retries cannot create duplicates.
3. Publish `lead-created` only after the database or API confirms that this specific submission
   succeeded. Correlate the completion with the supplied action context. A click, an unrelated
   submission, or validation failure must not advance this workflow.
4. Keep `defaultMode: 'guide'` to offer **Start guide**. **Run workflow** is shown for a verified
   workflow when every step has `allowDemo: true` and the host enables Demo as its default. If users
   still need to fill the form interactively, omit `allowDemo` on the save step.

Call the registered `onAccessChanged` listener when the user's session or authorization changes. Publish only approved educational descriptions. Implement `sanitizeRequest` with rules appropriate to the host's data. The Angular package does not capture screenshots or traverse iframes. If an embedded application is involved, use an explicit bridge with origin and message validation and its own authorization. Expose approved IDs and confirmed outcomes, and render a registered highlight target in the same document.

## Browser adapters

`providers: createNavigatorHttpProviders()` connects to the host's authenticated, same-origin
`POST /api/navigator/explain` and `POST /api/navigator/speech` routes. Replace the old manual
adapters with this factory so key errors from the backend appear in the request dialog.

## Configure a dedicated OpenAI key on the host backend

Create a separate OpenAI project for Navigator and issue a dedicated restricted project key.
Grant the API permissions required for Responses and Audio Speech. Inject the key only into
the backend service handling Navigator routes when you need isolation from other application
code. Code sharing the same backend process can read its environment variables.
[OpenAI project and key permissions](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)

Copy [`.env.example`](../examples/host-smoke-test/.env.example) to `.env` in the host backend
project and set `AUTO_NAVIGATOR_OPENAI_API_KEY`. Keep `.env` gitignored and load it with the
backend's existing environment loader. Alternatively, set it in the backend PowerShell session:

```powershell
$env:AUTO_NAVIGATOR_OPENAI_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Auto Navigator OpenAI API key' -AsSecureString)).Password
```

The optional server adapter defaults to `AUTO_NAVIGATOR_OPENAI_API_KEY`. The browser adapters call the host's
same-origin routes and receive the decision JSON, MP3 audio, or a safe error code.

On a Node 22+ backend, install the same Navigator package in the backend project, then import the
backend entry point once after loading the environment. The helper uses the Responses API and
Audio Speech API directly, and checks returned feature, workflow, and step IDs against the supplied
catalogue.

```ts
import { createNavigatorOpenAI, NavigatorOpenAIError } from 'auto-navigator/server';

let navigatorAI: ReturnType<typeof createNavigatorOpenAI> | undefined;
const getNavigatorAI = () => (navigatorAI ??= createNavigatorOpenAI());

// POST /api/navigator/explain, after authenticating and rebuilding approvedInput.
async function explainRoute(approvedInput, signal) {
  try {
    return Response.json(await getNavigatorAI().explain(approvedInput, signal));
  } catch (error) {
    const code = error instanceof NavigatorOpenAIError ? error.code : 'NAVIGATOR_UNAVAILABLE';
    return Response.json({ code }, { status: 503 });
  }
}

// POST /api/navigator/speech, after validating approvedNarration.
const audio = await getNavigatorAI().speech(approvedNarration, signal);
```

Keep the backend import out of Angular files. Wire both routes into the host framework's existing
authentication, authorization, request limits, and error handling. Re-sanitize the request and
rebuild approved context from the server catalogue before calling `explain`. Only forward
`selectedWorkflow` for an explicit selection whose IDs and permissions the server has checked.
Leave it unset for typed prompts. Validate narration
against the host's data policy before calling `speech`. Apply feature flags and user permissions
on the backend as well. The host bridge still owns navigation, confirmation, and writes.

`AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL` optionally selects a structured-output model for this adapter.
Hosts that manage provider settings in backend configuration can pass
`{ apiKey, brainModel, speechModel, voice }` to `createNavigatorOpenAI`. Keep those settings on
the backend. The Angular component also accepts other host-provided brain and voice adapters.
By default, it uses `gpt-4.1-mini` for decisions and `gpt-4o-mini-tts` for narration.
