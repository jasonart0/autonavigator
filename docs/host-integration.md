# Host integration

## Install and mount

Run the command for your Angular version in the consuming project folder.

```powershell
# Angular 21.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.1.0.tgz"

# Angular 19.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.1.0-ng19.0.tgz"
```

Add `AutoNavigatorComponent` to the standalone host layout's `imports` and mount one instance:

```html
<auto-navigator />
```

Add one provider to your existing application configuration. This example uses the host application's own services:

```ts
import { inject } from '@angular/core';
import { provideAutoNavigator } from 'auto-navigator';
import { AppNavigatorBridge } from './app-navigator-bridge';
import { hostBrain, hostVoice } from './navigator-adapters';

export const navigatorProvider = provideAutoNavigator(() => ({
  applicationName: 'Maximus',
  navigatorName: 'Maximus Navigator',
  placeholder: 'What would you like to do in Maximus?',
  branding: { primaryColor: '#1C75BC', darkColor: '#1B4060' },
  locale: 'en-US',
  preferredLanguage: 'en',
  defaultMode: 'guide',
  hostBridge: inject(AppNavigatorBridge),
  providers: { brain: hostBrain, voice: hostVoice },
}));
```

Include `navigatorProvider` in your existing Angular `ApplicationConfig.providers` array.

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

Run the host in development mode and open Navigator:

1. Confirm that **Home**, **Settings**, and **Leads** appear. Ask `Where is Settings?` to verify the
   Settings highlight.
2. Expand **Leads** and **Add a lead** to review the steps and expected result. Ask
   `How do I add a lead?` to get an explanation, or type `add lead` and press **Explain** to run
   the workflow. You can also select **Run workflow** from the expanded details.
3. Wait for the sample form to open and select **Continue** in the save confirmation. The fragment
   displays **Sample lead saved.** and Navigator shows feedback after confirming the sample save.

The fixture uses a prefilled sample, page-local state, and text explanations. It runs without API
keys or a backend. For actual leads, use the host's authorized bridge and save service.

## Register approved workflows

The request panel uses the catalogue to show the current screen title, available features and
their descriptions, and registered controls on that screen. Expand a feature to read its workflows,
ordered instructions, and expected results. Return the current `screenId` from `readContext`, and
include `visibleControlIds` when the host tracks which controls are visible. Selecting a control
linked to a feature location fills in a question for the user to review and submit.

Implement `NavigatorHostBridge` using your existing session and permissions. `loadKnowledge` returns your versioned catalogue of modules, screens, controls, features, and workflows. Map each control ID to one registered element owned by the current document. A feature's optional location names an approved screen and control. For multi-screen workflows, the host must confirm that each step opens the screen required by the next one.

Each executable step declares a completion signal and a risk. `readCompletionRevision` captures the host's current revision before the action. `waitForCompletion` must return that signal with a strictly newer revision, based on an observed host result. Use the actual API result or UI state, with cancellation. Demo calls `execute` only for steps marked `allowDemo: true`. Guide observes the user's trusted event and never calls `execute`. For recording, saving, submitting, sending, and record changes, provide an explicit confirmation and enforce the same authorization in the host's action handler.

### Example: Add Lead

Register a `Leads` feature with permission `leads:create`, then register its workflow with the
name `Add a lead`. The local matcher recognizes `Add Lead` from that name. A configured brain
provider should return `intent: 'workflow'` with the same approved feature and workflow IDs for
an action request, and `intent: 'explanation'` for a request to explain the flow.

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
4. Keep `defaultMode: 'guide'` to offer **Start guide**. Set `defaultMode: 'demo'` when the host wants
   registered commands to use automated steps by default. **Run workflow** is shown for a verified
   workflow when every step has `allowDemo: true` and the host enables Demo as its default. If users
   still need to fill the form interactively, omit `allowDemo` on the save step.

Call the registered `onAccessChanged` listener when the user's session or authorization changes. Publish only approved educational descriptions. Implement `sanitizeRequest` with rules appropriate to the host's data. The Angular package does not capture screenshots or traverse iframes. If an embedded application is involved, use an explicit bridge with origin and message validation and its own authorization. Expose approved IDs and confirmed outcomes, and render a registered highlight target in the same document.

## Browser adapters

Use same-origin routes implemented by the host backend. These adapters attach to the existing authenticated session. They only send sanitized text and approved metadata.

```ts
import type {
  NavigatorBrainDecision,
  NavigatorBrainProvider,
  NavigatorVoiceProvider,
} from 'auto-navigator';

async function post(path: string, data: unknown, signal: AbortSignal): Promise<Response> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal,
  });
  if (!response.ok) throw new Error('The host Navigator service is unavailable.');
  return response;
}

export const hostBrain: NavigatorBrainProvider = {
  async explain(request, signal) {
    return (
      await post('/api/navigator/explain', request, signal)
    ).json() as Promise<NavigatorBrainDecision>;
  },
  async observe(progress, signal) {
    return (await post('/api/navigator/progress', progress, signal)).json();
  },
};

export const hostVoice: NavigatorVoiceProvider = {
  async synthesize(request, signal) {
    const response = await post('/api/navigator/speech', request, signal);
    return response.blob();
  },
};
```

The progress route is optional. Omit the `observe` method if the server does not need a new model request after every verified step. Also omit `speechInput` by default. If your host permits voice capture, implement `NavigatorSpeechInputProvider` using your approved transport and authorization. The user must opt in before the library opens a microphone. Stop terminates the capture and aborts its transport. Keep microphone capture disabled on screens where you cannot approve what may be recorded.

## Configure providers on the host backend

Set the provider credentials in the host **backend process environment** or deployment secret store.
For a local PowerShell session, set the variables before starting the backend in that session:

```powershell
$env:OPENAI_API_KEY = '<your OpenAI key>'
$env:DEEPGRAM_API_KEY = '<your Deepgram key>'
```

Read the variables in the backend only, for example `process.env.OPENAI_API_KEY` and
`process.env.DEEPGRAM_API_KEY` on Node. The Angular `navigator.config.ts` registers browser
adapters for the same-origin routes. Keep keys out of Angular environment files and the browser bundle.
Named workflows and on-screen instructions work from the registered catalogue without provider keys.

1. **OpenAI GPT for reasoning.** Implement `/api/navigator/explain` behind the application's existing authentication. Reload the approved catalogue for the current user. Re-sanitize the request and intersect supplied context IDs with that catalogue. If visual context is necessary, obtain a host-approved redacted view on the server. Send approved educational context and the question to the OpenAI Responses API. Keep the model and key in server configuration. Use a compatible structured-output model with a strict schema containing `intent`, `explanation`, `featureId`, `workflowId`, and `proposedStepIds`. Use `store: false` when appropriate to your data policy. Handle refusals and incomplete results, strip nullable optional fields, and validate identifiers against the server catalogue before returning. Keep generated prose separate from action IDs. The model must describe intended actions before execution and discuss outcomes only after seeing a verified result. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)
2. **Deepgram Aura-2 for voice.** Implement `/api/navigator/speech` behind the same authentication. After validating the authorized text and the permitted length, send `{ "text": approvedNarration }` to Deepgram's Speak v1 endpoint with a server-selected Aura-2 model and MP3 encoding. Authenticate from the server using `Authorization: Token <server-held key>`. One supported voice example is `aura-2-thalia-en`. Return only the audio bytes with `Content-Type: audio/mpeg` and `Cache-Control: no-store`. The browser sees the host route and audio only. [Deepgram Aura-2 REST request](https://developers.deepgram.com/reference/text-to-speech/speak-request)
3. **Authorize spend before each call.** Enforce a user or tenant entitlement, a spending ceiling, request limits, and bounded input/output sizes. Record usage totals without logging sensitive payloads. On quota exhaustion, return a normal application error such as HTTP 429. Keep configuration and provider secrets server-side. The Navigator uses on-screen text on voice failure and does not select another provider.

Angular validation protects the walkthrough interface. Your host backend still owns final authorization, request and audio privacy, spending, and write enforcement.
