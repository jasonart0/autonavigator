# Host integration

## Discover nested screens

The project index links public labels and ng-bootstrap tab captions to the Angular
components they contain, including inline templates and local template URLs. Ask for
the parent area and the inner feature together, such as “Where is Vitals inside
Encounter?” or “Show all inner tabs in Encounter.” Use a reviewed manual for business
steps and for screens whose names come from runtime data. If OpenAI cannot answer a
matched question, Navigator can show the reviewed manual excerpt or the indexed labels.
Source discovery provides explanation context. Live demos still require the existing
approved workflow or navigation bridge.

## Live EHR demos and draft filling

The EHR example explicitly sets `liveNavigationOnly: true`. It opens verified live controls
and gives short progress or blocker messages. Hosts can explicitly opt into instruction-only
answers again with `liveNavigationOnly: false`.

With one authorized patient chart already selected and appointment-edit permission, ask:

> Add an Appointment from the Patient Record with date=2027-01-15, location=Test Clinic, provider=Test Provider, duration=30

Navigator opens **Appointments → Add** and fills the values you specified. Use the exact
location and provider labels offered by your EHR and an available duration. Date uses
`YYYY-MM-DD`. You can omit individual values. The form stays open for review, with no
automatic patient selection or Save/Submit. Draft values are handled in the browser
and are removed from the assistant request.

## EHR manual as the source for explanations and demos

Keep `navigator-manual.md` in the host project and set
`knowledge: { source: 'navigator-manual.md', format: 'markdown', autoRefresh: true }`
in the host-owned local runner. Remove the catalogue import and `catalogue` argument from
the host's `createCatalogueNavigator` config and disable the catalogue path in that runner for
manual-only mode. Hosts that keep registered workflows can use the manual alongside the default
`src/app/navigator/catalogue.json`, which supplies approved narration to the backend.
The authenticated backend ranks manual sections and refreshes its index after changes.

Write the complete path as `**Navigation:** Main area > Inner tab > Destination` under
each feature heading. For a group of features sharing a parent path, a numbered
`Feature label - description` entry lets Navigator find the named child view. Use the
host's visible label or accessible name. **Show me Vitals in Encounter** can then match
the documented parent path and the Vitals view.

Navigator follows unique, visible ARIA tabs and verifies the selected tab panel before
moving deeper. For custom read-only navigation such as the Encounter side rail, the host
can put `data-auto-navigator-view-scope` on the active workspace containing the control
and destination. On each approved button or link, set `data-auto-navigator-view`,
`aria-controls` to the destination element ID, and update `aria-current` to `true`
when its destination becomes active. Expose the authorized workspace through
`screenGuideRoot` and, if needed, the navigation area through `manualNavigationRoot`.
Supply `describeManualNavigationControl(element)` and
`executeManualNavigation(controlId, signal)` on the host bridge. With `createCatalogueNavigator`,
pass those callbacks in its `manualNavigation` option. Resolve a static label and an opaque ID
from the host's reviewed mapping. In the execution callback, recheck authentication, current
permissions, and that the registered control is still available, then invoke the host action.
The semantic tab and view attributes let Navigator verify the destination.

Patient selection and opening a specific encounter are manual prerequisites. After
opening the encounter, repeat the request to demo an approved inner view. Navigator
highlights and narrates verified navigation. The response also lists the manual sections used.

## Prepare workflows and observe SPA controls

Enable `preparation` and `observation` on your Navigator config. Pass a stable authorized
workspace root to `observation.root` and resolve live controls using the bridge's
`getControl`. Register static labels, field descriptions and allowed options in host
product metadata. Navigator reads structural state for registered controls, including
visibility, disabled state, required fields and active tabs. Only authorized control IDs
can be included in model context. Keep clinical data out of product metadata.

Set `preparation.revision()` to a non-secret namespace that changes with the host version,
installed Navigator version, manual digest, control/workflow registry and permission scope.
Signal access or registration changes with `onAccessChanged` and `onKnowledgeChanged`.
The optional preparation store can read and write workflow references in host-approved
storage. Scope the store to the host and current authorization. Current host registrations
and permissions govern every use of a stored reference. A matching request can start
an approved read-only demo. Richer or ambiguous requests continue through the assistant.

Hosts using `createNavigatorProjectAssistant` can call `assistant.prepare(signal)` during
authorized startup. This warms the manual search index and returns its section count and
digest. The authenticated knowledge endpoint also warms it without a provider call.
`preparation.onStatus` reports readiness, workflow counts, reference cache hits and elapsed
time. Subscribe to `coverageChanged` for bridge-verified and remaining steps. Enable
`prefetchNarration` to prepare one upcoming verified line with a non-streaming voice provider.
Streaming providers continue to stream through their host endpoint.

## Authorized synthetic Test mode

Mount the component with `activeAs="test"` only in an isolated demo/test deployment. Autonomous
execution remains blocked unless authenticated knowledge returns `automaticTest: true` and the
library config authorizes the exact current origin and a synthetic account:

```ts
provideAutoNavigator({
  applicationName: 'Synthetic Host',
  hostBridge,
  automatedTesting: {
    sandboxOrigin: 'https://synthetic.example.test',
    isAuthorized: () => environment.isIsolatedTest,
    isSyntheticAccount: () => session.accountKind === 'synthetic',
    maxLevel: 3,
    allowMutations: true,
  },
});
```

Register stable controls, workflows, completion signals, expected states, permissions, and optional
workflow `test` metadata. For record-changing workflows, implement `prepareSyntheticTest` and
`cleanupSyntheticTest`; Navigator receives an opaque fixture reference and exact created record IDs,
never raw fixture values. Level 3 also requires `verifySyntheticTest`. Recheck the environment,
account, permission, run ID, fixture reference, exact owned IDs, and allowed workflow inside every callback. Production knowledge
must omit `automaticTest` and production configuration must omit `automatedTesting`.

Subscribe to `testReportChanged` for the complete plan, per-case status and bounded evidence. A control
without an approved action and completion signal is reported as `NOT VERIFIED`; a resolved click alone
never produces `PASS`.

Subscribe to `qaReportChanged` for the sanitized copy-ready report and `qaHistoryChanged` for the
current bounded persistent snapshot.

## Single-config EHR integration

Install the package for your Angular version using the commands below. Copy or keep
`navigator.config.ts` in `src/app/navigator` from [the automatic EHR example](../examples/ehr-automatic).
In the standalone header, import `EhrNavigatorComponent` from `auto-navigator` and
`navigatorProvider` from the host's Navigator config. Add the component to `imports`
and the provider to `providers`, then mount `<ehr-navigator />` once. If the header
already imports a local `EhrNavigatorComponent` wrapper, replace that import with the
package import. Pass the host's `catalogue.json` to
`createCatalogueNavigator`. Navigator uses `features` for explanatory entries and only uses
`workflows.demos`, `workflows.explainers`, and `workflows.combos` for registered workflows and
narration. Keep reviewed selectors, destination checks, and permissions in the host catalogue.
Inventory path labels are descriptive and do not become clicks. The local server reads the same
`src/app/navigator/catalogue.json`. Without a host catalogue, the integration uses AI discovery
without authored EHR paths.
If the host has no catalogue yet, start with the example's `catalogue.json`.

Click **EHR Navigator**, expand **Browse app features**, and choose **Run tutorial demo** under a
feature such as **Scheduler**. The button is available for a verified walkthrough when the module
tab is visible and any required session permissions are present. You can also type a request such
as “Show me the full Scheduler module from start to finish.” A module tutorial opens the tab,
introduces the workspace, and walks through the approved controls before announcing completion.
Scheduler demonstrates the calendar, search field, and Patient Appointments. The separate
**New Appointment** tutorial opens a blank form for users with the required permission.
Registered walkthroughs open approved views or blank forms. A feature named in a prompt
can also open a unique, visible ARIA tab inside the active EHR workspace. Navigator verifies
the selected tab and its destination panel. Hosts can set `navigateNamedTabs: false` to turn
off this behavior. Use “explain only” to ask for a text explanation.

For **AI Scribe**, select an authorized patient chart first. Navigator opens the real
AI Clinical Assistant and Generate Clinical Notes chooser. It stops at **Open AI Scribe**
because that control can launch the recording and consent flow. If needed, a host can
still provide its own explicitly configured preview. Other discoverable features can use
the sandbox demo below if Navigator can verify a matching action.

For a read-only Playwright check, pass an already signed-in `Page` on
`https://localhost:4361` with one authorized test chart open:

```ts
import { navigateEhrScribeWithPlaywright } from './host-owned/ehr-scribe-playwright.mjs';

await navigateEhrScribeWithPlaywright(page);
```

The helper verifies the same chooser path with Playwright locators. It never selects a
chart or starts recording. Playwright is a separate browser test tool, while the embedded
Navigator uses the host's current browser session.

When a typed feature request has no match, Navigator can ask the user to open the intended
screen. Select **Continue** to scan the currently visible EHR tab and use **Next** to move
through the supported controls. **Guide me on this screen** also opens this mode directly.
Local guidance shows fixed captions and highlights, with no automatic clicks or AI requests.
Other hosts can opt in with `screenGuideRoot`, a callback that returns the current authorized
screen element. The guide skips controls inside tables or grids and does not read form values.

When upgrading from a version with bundled workflows, review
[`catalogue.workflows.json`](../examples/ehr-automatic/catalogue.workflows.json) and put the
approved `demos`, `explainers`, and `combos` into the `workflows` property of your existing
catalogue. Preserve existing inventory entries. Do not put provider credentials in that file.

Set `AUTO_NAVIGATOR_OPENAI_API_KEY` in this host's backend environment or private
`.local/navigator.env`. To use a different private file, set `AUTO_NAVIGATOR_ENV_FILE`.
The existing host `src/app/navigator/.env` location is also supported for older integrations.
Keep secrets out of source control and browser assets. Each adapter deployment can supply a key
from its own OpenAI project so its provider usage is billed to that project. To allow
discovered sandbox navigation and sample field entry, set
`AUTO_NAVIGATOR_SANDBOX_API_BASE` to the exact HTTPS `APIEndpoint` of the isolated EHR demo environment,
including the trailing slash. The sandbox must isolate its data and outbound services from live EHR.
The runner checks that its configured API base matches before authorizing demo actions.
Navigator asks for confirmation before executing each discovered action because a matching label
does not classify the action's risk. EHR live demos stop before Save/Submit. Authored workflows
use their registered risk and confirmation.

From the EHR project root, start the packaged local runner with the following command.

```powershell
node.exe examples/ehr-configured/local.mjs
```

To ground AI explanations in your reviewed Markdown manual, set
`AUTO_NAVIGATOR_MANUAL_FILE=navigator-manual.md` in the private runner configuration, or
pass `knowledge: { source: 'navigator-manual.md', format: 'markdown', autoRefresh: true }`
to the runner. The path is relative to the host root. The backend caches the parsed sections
and sends only the most relevant excerpts. Use synthetic documentation and keep sensitive
records and credentials out of that source. Manual excerpts are primary explanatory context.
A demo request can select an approved workflow when the manual topic and navigation labels
match its registered entry point. For catalogue-free demos, use the
[manual-only integration](#ehr-manual-as-the-source-for-explanations-and-demos).

Open `https://localhost:4361/` and sign in with a sandbox user who can access the module. Ask for a
task, such as “Show me how to book a Scheduler appointment.” The assistant matches the task to an
authorized feature, chooses one visible control at a time, narrates, and waits for a UI change.
It uses existing labels and native form controls when it can match them to static source metadata.
It skips ambiguous controls and stops when an action cannot be verified. Read-only explanations
remain available when automatic sandbox actions are disabled. For flows that depend on custom
widgets or specific synthetic fixtures, use an authored workflow as a fallback.

`automaticDemo.modes` lets you set `demo`, `explain`, or `combo` by discovered feature name or ID.
The default `combo` introduces the feature before running it. In the Navigator dialog, select the
**Microphone** to dictate a prompt. Select **Finish dictation** to put the transcript in the text
field for review, then submit it. Use **Microphone input** to select a device for dictation and calls.
While recording, the input meter shows whether sound is reaching Navigator. Select **Start voice call** (the waveform button) for spoken
requests and replies. EHR Navigator plays a short greeting before it opens the microphone.
It detects when you finish speaking, shows **Thinking** while preparing a request, then speaks
the reply and listens again. Short greetings and thanks also get a spoken reply. In a voice call, speak during the
demo to pause it. Navigator transcribes the question after the turn, answers, and resumes the
same walkthrough. The runner uses the existing transcription, reasoning, and narration endpoints.

## Three config integration

Use the configured adapter when the host can identify demo controls with stable selectors.
It generates the feature catalogue, read-only workflows, and action verification from three
lists. An explainer contains approved product copy. A demo contains approved controls and
ordered steps. A combo references a demo and, optionally, an explainer, with its own intro
and outro. Definitions referenced by a combo are reusable without appearing twice in the
launcher.

For an app with the authenticated Navigator routes already mounted, use one wrapper and
pass the three lists to `createConfiguredNavigator`.

```ts
const navigatorProvider = provideAutoNavigator(() => createConfiguredNavigator({
  document: inject(DOCUMENT),
  applicationName: 'Your App',
  demos,
  explainers,
  combos,
  isAuthenticated: () => session.isSignedIn(),
  hasPermission: (permission) => session.hasPermission(permission),
}));
```

Resolve the host session inside the provider factory. For bearer-token apps, pass a
`headers()` callback that supplies the current credentials only to the same-origin
Navigator routes. Use your server permissions and `createConfiguredNarration(catalogue,
applicationName)` to check authored speech against the same three lists. The backend
still owns authentication and its private `AUTO_NAVIGATOR_OPENAI_API_KEY`. Leave source
discovery enabled for general product help or pass `discover: false` for a config-only
catalogue.

A demo step with `target` highlights and explains a control. Adding `opens` lets Navigator
activate an approved read-only control and wait for its destination. Supply exact selectors
that uniquely identify the control, and reuse a stable ID or label already present in the
app. If the UI does not have one, add a stable marker to that control. Use the custom
authorized bridge below for workflows involving saves, submissions, recording, or other
write actions.

The [configured EHR example](../examples/ehr-configured) shows all three lists and the
wrapper. Its `local.mjs` starts the packaged EHR runner. Keep the key in a private
`.local/navigator.env` file or point `AUTO_NAVIGATOR_ENV_FILE` at an existing private file.

The launcher and its controls default to enabled. Write `"true"` or `"false"` directly
on the library component. Use an Angular property binding such as `[speed]="showSpeed()"`
when the value changes at runtime. The same inputs are available on `<auto-navigator />`.

```html
<ehr-navigator
  recording="true" dialog="true" voice="true"
  microphone="true" voiceCall="true" transcript="true" speed="true"
  pause="true" stop="true" screenGuide="true" deviceSelection="false"
/>
```

`recording` controls screen capture and the video download UI. Turning it off ends and
discards any unsaved capture. `dialog` controls the launcher, question dialog, and
follow-up UI. `voice` controls narration, voice input, and voice calls. Text narration
and configured workflows remain available when voice is off. With voice on, `microphone`
controls the dictation button and `voiceCall` controls the waveform button independently.
Dictation puts the transcript in the question box for review. The waveform starts a
hands-free conversation. Both inputs default to true and require authorized host
transcription. The voice call also needs the host voice provider.
`transcript` is an additional switch for prompt dictation. Setting it to false hides
dictation and leaves voice calls available if enabled. `speed` controls whether the
narration speed selector appears.
The EHR adapter enables the microphone picker and starts on **System default**. Set
`deviceSelection` to false to hide it and use the browser's default input for the next
recording. You can change the input while Navigator is open. Speaker output follows the
browser's default device.

`pause` and `stop` control the Pause and Stop buttons for a walkthrough. A paused
walkthrough can still be resumed, and any active screen recording or voice call retains its
own end control. `screenGuide` toggles the local guide on the current screen when the host
supplies `screenGuideRoot`.

## Install and mount

Run the command for your Angular version in the consuming project folder.

```powershell
# Angular 21.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.9.0.tgz"

# Angular 19.2
npm.cmd install "D:\auto navigator\dist\auto-navigator-0.9.0-ng19.0.tgz"
```

Create a separate `src/app/navigator/` folder alongside your app and layout components. Keep
the bridge and catalogue in this folder. In this example, `AppNavigatorBridge` implements
`NavigatorHostBridge` using the host's session, permissions, and app services.

In `src/app/navigator/navigator.config.ts`, define the frontend provider:

```ts
import { inject } from '@angular/core';
import { provideAutoNavigator } from 'auto-navigator';
import { AppNavigatorBridge } from './app-navigator-bridge';

export const navigatorProvider = provideAutoNavigator(() => ({
  applicationName: 'Maximus',
  applicationDescription: 'Practice management and documentation.',
  apiEndpoint: '/api/auto-navigator',
  hostBridge: inject(AppNavigatorBridge),
}));
```

In `src/app/navigator/app-navigator.component.ts`, mount the library with that provider:

```ts
import { Component } from '@angular/core';
import { AutoNavigatorComponent } from 'auto-navigator';
import { AppNavigatorBridge } from './app-navigator-bridge';
import { navigatorProvider } from './navigator.config';

@Component({
  selector: 'app-navigator',
  standalone: true,
  imports: [AutoNavigatorComponent],
  providers: [AppNavigatorBridge, navigatorProvider],
  template: '<auto-navigator />',
})
export class AppNavigatorComponent {}
```

Add `AppNavigatorComponent` to the standalone host layout's `imports`, then mount it once in
the layout template:

```html
<app-navigator />
```

For explanation without a maintained catalogue, use [automatic project discovery](#automatic-project-discovery)
in place of the custom bridge above. For live in-app actions, use the authorized host bridge and register
[approved workflows](#register-approved-workflows). If you already mounted `<auto-navigator />` directly,
replace it with the wrapper, swap the layout import, and remove the old Navigator-specific
provider entry and import from `app.config.ts`.

Use `branding` to customize the colors and logo. Navigator renders its UI in a shadow root
with private `anv-` classes. If a UI test locates internal Navigator elements, query inside
`auto-navigator.shadowRoot`. Host controls registered in `NavigatorHostBridge` stay in the host DOM.

Use `navigatorName` for the dialog title, `launcherLabel` for the icon button's accessible name, `submitLabel` for the
main submit button, and `textareaLabel` to show a label above the textarea. Omit `textareaLabel`
to use the default accessible label with the compact layout.

In `features`, use the feature IDs returned by the host bridge. When the map is supplied, only
features explicitly set to `true` can be browsed, matched, or run. Omit the map to use all features
the current user is allowed to access. Host permissions still apply to every enabled feature.

## Record a walkthrough

In a desktop Chrome or Edge browser that supports Capture Handle, select **Record screen**
beside Pause and Stop and confirm the current app tab in the browser permission prompt.
Navigator rejects other tabs, windows, and screens before recording. The browser controls
the prompt and may still display other sources. The recording stops at the end of the
explanation or walkthrough, or earlier if the user stops sharing. Select **Save video**
to download the video locally. Audible Navigator narration is included automatically.
Keep the Navigator speaker unmuted to include voice. The microphone, other tab sounds,
and system audio are excluded. Recording is capped at ten minutes.
Use synthetic data for EHR demo recordings.

To keep the Stop button visible without recording it, set `recordingTarget` to a stable
selector for the host's app wrapper. Include any dialogs or overlays you want recorded
inside that wrapper. Configure `recordingTarget: 'app-root'` explicitly in the host. On browsers with Element
Capture, the Navigator toolbar is excluded and a floating **Stop recording** button sits
outside the captured area. If the browser cannot restrict capture, Navigator stops
before saving a full-tab recording. This uses local browser encoding.

## Disable or remove Navigator

To disable it temporarily, wrap `<app-navigator />` in an Angular `@if` using your host's
existing feature flag. When the flag is off, Angular does not mount the wrapper or its
component-scoped providers. Keep any backend rollout restrictions in the backend's authorization
rules.

To remove Navigator completely:

1. Remove `<app-navigator />` and remove the wrapper from the layout's TypeScript imports
   and Angular `imports`. Remove the Navigator folder and any Navigator-only control markers
   you added to host templates. Keep the underlying controls and their handlers.
2. Remove Navigator-only backend routes, adapter imports, and proxy rules. Remove the
   `AUTO_NAVIGATOR_OPENAI_*` entries from the existing backend environment and deployment
   secrets. Keep the shared environment file.
3. Run `npm.cmd uninstall auto-navigator` in the frontend and in a separate backend project if
   you installed it there. Build the host and check that its normal controls still work.

## Automatic project discovery

The backend can discover features without a host-maintained Navigator catalogue. It reads
the Angular workspace's `src/app` and builds a bounded in-memory index from routes,
Angular component and module declarations, and supported static UI labels. Each authenticated
caller receives only the entries approved by the host's authorization policy. GPT answers from
those descriptors. It does not receive source files, environment files, patient data, or live form
values. Give the Node backend read access to the Angular source shipped for the running app.

Mount the library handler under an existing same-origin API prefix using the framework's Fetch
`Request` and `Response` adapter:

```ts
import { createNavigatorProjectAssistant } from 'auto-navigator/server';

const navigator = createNavigatorProjectAssistant({
  projectRoot: process.cwd(), // For a separate backend, pass the absolute Angular workspace path.
  applicationName: 'Your application',
  apiEndpoint: '/api/navigator',
  authenticate: (request, signal) => verifyHostSession(request, signal),
  allowFeature: (feature, user, signal) => userCanViewProductHelp(user, feature, signal),
  sanitizeQuestion: (question, user, signal) => sanitizeProductQuestion(question, user, signal),
  // Optional. Use the host's policy for approved speech and product-question recording.
  approveNarration: (text, user, signal) => canNarrateProductHelp(text, user, signal),
  allowTranscription: (user, signal) => mayRecordProductQuestions(user, signal),
});

// Mount navigator.handle(request) for GET /api/navigator/knowledge and POST
// /api/navigator/explain, /api/navigator/speech and /api/navigator/transcribe.
```

`allowFeature` receives an ID, name, short description, and discovery source. Only an explicit
`true` publishes an entry. Use the host's existing feature rights. Withhold EHR features whose
access cannot be verified. The explain handler rebuilds its context from the caller's authorized
index and rejects workflow execution. It limits explanations to what the source metadata supports.

Use the discovery bridge in the existing Angular wrapper:

```ts
import { createNavigatorProjectBridge, provideAutoNavigator } from 'auto-navigator';

export const navigatorProvider = provideAutoNavigator(() => ({
  applicationName: 'Your application',
  apiEndpoint: '/api/navigator',
  hostBridge: createNavigatorProjectBridge({
    isAuthenticated: () => hostSession.isSignedIn(),
  }),
}));
```

The default transport uses same-origin cookies. In a bearer-token host, pass
`loadKnowledge(signal)` to the bridge and keep the host's authenticated brain/voice adapters.
Remove the catalogue import and verify that the proxy forwards the new
`GET /api/navigator/knowledge` route before removing the old handler.

Use one `AUTO_NAVIGATOR_OPENAI_API_KEY` in the backend's existing environment for GPT explanations,
OpenAI narration, and optional OpenAI transcription. In a text-only deployment, omit
`approveNarration` and set frontend `providers: { voice: undefined }`. Set `voiceInput: true` only
after wiring authorized transcription. This integration requires no Deepgram credentials.

### Maximus EHR localhost example

The [configured EHR example](../examples/ehr-configured) combines the three editable lists
with automatic source discovery. It keeps the EHR bearer/device headers and
uses the EHR's own rights endpoint. Signed-in users can ask about every entry in the static
discovery index. The example forwards matched feature labels and the question's intent.
The Add Patient demo requires the EHR's patient-edit right to open the blank New Patient form.
It narrates the Patient tab, Create Patient button, and form, with the current narration in a
tooltip beside the demo cursor and in captions at the bottom center. The demo leaves form values blank.

Each available main module has an overview tour and a registered task walkthrough. Try
`How do I book an appointment?` (requires Scheduler edit access and an available slot),
`Find Lab Order`, or `Find a Support Request`. The configured example explicitly supplies
a fictional AI Scribe preview. The current EHR adapter opens the live chooser by default
when an authorized chart is already open. The walkthroughs open registered screens or
blank forms and highlight task controls in order. They leave entry and submission to the user.
Maintain the bindings in `demos.config.json`, educational text in `explainers.config.json`,
and intro/outro combinations in `combos.config.json`. The backend reads the same files for
approved narration.

1. Install the Angular 21.2 tarball from the commands above. Copy the three config files and
   `ehr-navigator.component.ts` from the configured example to the EHR app's `src/app/navigator/`.
2. Copy its `local.mjs` to `tools/navigator/local.mjs`. The package supplies the authenticated
   handler and proxy. Keep the key in your existing private env file.
3. In the header's Angular `imports`, include `EhrNavigatorComponent` from
   `../navigator/ehr-navigator.component`. Add `<ehr-navigator />` to the header template.
   Use `[recording]`, `[dialog]`, `[voice]`, `[microphone]`, `[voiceCall]`, `[pause]`, `[stop]`,
   and `[screenGuide]` there to control the features.

When upgrading an EHR host that already uses the legacy example, back up the old Navigator
files first. Replace the wrapper and runner, then move the old `patient-demo.*`,
`module-demo-bridge.ts`, and `module-demos.*` files out of `src/app/navigator/`. Move the
old `handler.mjs`, `module-demos.mjs`, and `proxy.json` out of `tools/navigator/`.
The [upgrade patch](../examples/ehr-configured/migrate-0.6.12.patch) sets the header
switches explicitly and removes the three old Patient demo markers.

The EHR runner uses the host backend's key. It looks in the process environment or the host's
private env file. To use Marin, set these values in the same PowerShell session before starting
the runner. Omit them to use the adapter's default voice and delivery.

```powershell
$env:AUTO_NAVIGATOR_OPENAI_VOICE = 'marin'
$env:AUTO_NAVIGATOR_OPENAI_SPEECH_INSTRUCTIONS = 'Speak in warm, friendly, clear English at a natural conversational pace. Use brief pauses between ideas. Keep the delivery steady and avoid rushing or drawing out words.'
node.exe .\tools\navigator\local.mjs
```

Open `https://localhost:4361/` and use an authorized test account and synthetic questions.
Select **Start voice call** and grant microphone permission to ask questions hands-free.
The call records one turn at a time, detects when you finish speaking, plays the reply, and
listens again. It keeps listening through quiet turns until you end the call. Select **Speak**
during a reply to interrupt it and cancel any remaining steps
in that reply's walkthrough. **End call** stops the mic and ends the current walkthrough.
The speaker defaults to on, with a mute button. The example uses the same OpenAI
key for explanation, speech and transcription. Keep this microphone wiring local to approved
test contexts. Validate the example against your live EHR auth contract before enabling it elsewhere.

Drag the **Move controls** icon on the side of the blue toolbar to reposition it. With the icon
focused, the arrow keys move the toolbar in small steps.

## Explain and narrate a demo

Keep the feature and settings files in a folder owned by your integration, for example
`src/app/AI/navigator/`. Copy [`navigator.settings.ts`](../examples/narrated-demo/navigator.settings.ts)
for the application name and presentation defaults. Copy
[`navigator.modules.ts`](../examples/narrated-demo/navigator.modules.ts) for the AI Scribe example.
In your frontend provider, spread `navigatorSettings` alongside `hostBridge` and
`apiEndpoint: '/api/auto-navigator'`. Mount the same standalone wrapper in a header,
sidebar, or layout of your choice.

Register `aiScribeFeature` in the catalogue returned by your authorized host bridge. Map the
sample's screen, control, permission, and completion IDs to a preview that uses synthetic data.
Set `presentation.intro` and `presentation.outro` per feature. Module summaries also accept
those lines. The variables `{applicationName}` and `{featureName}` resolve to the host and feature
names. Keep the application name in the intro or outro if you want it spoken.

With `presentation.demoOnExplain: true`, use **Explain & demo** and ask “How does AI Scribe
work?” Navigator narrates the intro and short answer, runs the feature's designated demo, and
reads the closing line after the host confirms the preview. Automatic demos require a
`demoWorkflowId` and every step must have `risk: 'read'` and `allowDemo: true`. Use a preview
that only opens or highlights sample content. Saving, recording, or submitting still requires
an explicitly selected workflow and host confirmation.

The library supplies the UI, playback, and server adapter. Connect the authenticated
`explain` and `speech` routes under the configured API base path to that adapter. When authorizing
speech, allow the verified intro and answer spoken together, verified demo instructions and
result, and the resolved closing line. Keep the existing host speech policy and leave the
OpenAI key in the backend's existing environment. The default mini models are
`gpt-5.4-mini` for the short answer and `gpt-4o-mini-tts` for voice.

## Run a local smoke test

Copy the three fixture files into the same folder in your host:
[`navigator-smoke.component.ts`](../examples/host-smoke-test/navigator-smoke.component.ts),
[`navigator.config.ts`](../examples/host-smoke-test/navigator.config.ts), and
[`navigator-header.fragment.html`](../examples/host-smoke-test/navigator-header.fragment.html).
Import `NavigatorSmokeComponent` into the standalone layout and mount `<app-navigator-smoke />`
in place of any existing Navigator mount while testing. To remove the fixture, delete its layout
tag and import, then delete the three fixture files.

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

## Discover modules from the host

Use the same module registry or menu service that the host already uses to decide which
modules the signed-in user can see. Have the bridge read that source whenever Navigator
loads knowledge. If the host menu is nested, flatten its authorized module entries before
mapping them. Give each entry a stable ID and a product label, and include approved
descriptions and search terms where available.

```ts
import { extendNavigatorKnowledge } from 'auto-navigator';

// NavigatorHostBridge.loadKnowledge. Use the host's existing registry and access checks.
async function loadKnowledge(signal: AbortSignal) {
  const modules = await readModulesAllowedForCurrentUser(signal);
  return extendNavigatorKnowledge(existingCatalogue, modules.map((module) => ({
    id: module.id,
    name: module.label,
    description: module.helpDescription,
    keywords: module.searchTerms,
    permission: module.permission,
  })));
}
```

Use an empty catalogue with a version and empty arrays if the host has no registered
controls or workflows yet. To discover every authorized module, omit the optional
`features` allowlist or include the generated IDs (`module-<id>`). Navigator searches
across the current catalogue when the user types a question. For large catalogues, the
browser prioritizes matches by name, module, keywords, and description before taking the
60 candidates sent to the browser provider. A registry entry without a description provides
its label and availability. Supply help descriptions and approved feature or workflow
instructions for questions about how to use the module.

`createNavigatorKnowledgeLoader({ catalogue, routes })` optionally combines your live
catalogue with registered Angular route metadata under `data.autoNavigator`. Each participating
route can provide a static `{ id, name, description, permission }` overview. Pass already
registered child routes from the host when a lazy feature becomes available. The loader never
activates routes to discover them. Expose a host `onKnowledgeChanged` subscription for
catalogue, permissions, and version updates. Use the same authorized catalogue on the backend.
Set `navigateOnLocation: true` to allow read-only location questions to navigate and highlight
a registered, authorized control.

On the backend, authenticate each request, sanitize question text, and rebuild the candidate
features from the same authoritative, permission-filtered product metadata before calling
OpenAI. Use `module-<id>` for module summaries to match the browser catalogue. If you use
browser candidate IDs for a focused question or selected topic, intersect them with the
server's authorized catalogue and use the resulting scope.
Forward approved descriptions, search terms, and any verified workflow instruction text.
Keep patient records, identifiers, form
values, screenshots, and raw page content out of the provider request. The key authorizes
the API call. The model uses the supplied metadata as context for that request. Registry
updates are picked up the next time knowledge loads.

### Migrating the EHR Patient Search integration

In the host's `ehr-navigator.config.ts`, replace the single-feature catalogue loader with
the registry-backed loader above. Replace the Patient Search-only request rewrite with
the EHR's reviewed question sanitizer, so safe questions retain the module and task the
user asked about. In the host's `tools/navigator/local.mjs` test adapter, replace the single
allowed question and fixed feature array with the authenticated catalogue flow above.
Use `createNavigatorOpenAI()` after loading the existing backend environment. Keep the
registered Patient Search workflow if you still want its guided walkthrough.

Test questions about at least two accessible modules from a different screen, then test a
module the signed-in role cannot access. An explanation should leave the current screen
unchanged. Test the explicit workflow button separately.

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
name `Add a lead`. Typed prompts explain this workflow. **Start guide**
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

`apiEndpoint: '/api/auto-navigator'` connects to the host's authenticated, same-origin
`POST /api/auto-navigator/explain` and `POST /api/auto-navigator/speech` routes. Use your existing
endpoint base path or supply custom providers if the host must attach a bearer token. The
default fetch adapter sends same-origin cookies. `createNavigatorHttpProviders()` retains the
original `/api/navigator` default.

Enable `voiceInput: true` only after adding an authenticated `POST <apiEndpoint>/transcribe`
route. It accepts multipart field `audio` and returns `{ text }`. Enforce consent and role
authorization, cap the body before parsing, and pass the approved recording to
`getNavigatorAI().transcribe(audio, signal)`. Audio is limited to 20 seconds in the browser and
4 MiB before forwarding to OpenAI. The transcript fills the prompt for review before Explain.
For EHR deployments, enable capture only where users can ask product questions without
recording patient or clinical content. This route is optional.

## Configure a dedicated OpenAI key on the host backend

Create a separate OpenAI project for Navigator and issue a dedicated restricted project key.
Grant the API permissions required for Responses and Audio Speech. Inject the key only into
the backend service handling Navigator routes when you need isolation from other application
code. Code sharing the same backend process can read its environment variables.
[OpenAI project and key permissions](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)

Add `AUTO_NAVIGATOR_OPENAI_API_KEY` to the host backend's existing `.env` or secret store.
Use the host's existing environment loader and initialize the adapter after the variables are
loaded. Keep the key out of Angular's `environment.ts`, `navigator.config.ts`, and browser bundles.
The [example variable list](../examples/host-smoke-test/.env.example) shows which entries to add.
If migrating from `createNavigatorOpenAI({ envFile: ... })`, move the Navigator variables
into the existing environment, remove the `envFile` option from the host call, and remove
the old Navigator-only file once the adapter is reading the shared backend environment.

To set the key directly in the backend PowerShell session:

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
`{ apiKey, brainModel, speechModel, voice, speechInstructions }` to `createNavigatorOpenAI`.
The adapter also reads `AUTO_NAVIGATOR_OPENAI_VOICE` and
`AUTO_NAVIGATOR_OPENAI_SPEECH_INSTRUCTIONS` from the backend environment or its configured
dotenv file. Set delivery instructions only with a speech model that supports them. Keep those settings on
the backend. The Angular component also accepts other host-provided brain and voice adapters.
By default, it uses `gpt-5.4-mini` with low reasoning effort for decisions and `gpt-4o-mini-tts`
for narration. Requests without reasoning use a 400-token cap. Apply any per-user quotas or
spending limits through the host's existing API controls.

Use the host's private `navigator.env` with the
[placeholder example](../examples/ehr-automatic/navigator.env.example). The packaged backend
uses OpenAI for decisions, narration, and transcription. Remove the old provider selectors,
non-OpenAI Navigator credentials, and any `providerFactory` option from your Navigator integration.
Configure models, reasoning, delivery, and upstream timeouts through the private backend file
or process environment. Never import credentials into Angular or serve them as assets.

`AUTO_NAVIGATOR_API_REQUESTS_PER_MINUTE` limits upstream attempts per process. The optional
`AUTO_NAVIGATOR_SPEND_LIMIT_USD_PER_HOUR` uses the three `AUTO_NAVIGATOR_RESERVE_*_USD` values to
reserve an allowance before each request. These are operator-chosen conservative allowances,
not measured charges. The counters reset on restart and are independent across processes.
Use project billing controls or a shared host quota for an organization-wide enforcement point.

`transcriptionModel` defaults to `gpt-transcribe`. Use `reasoningEffort` and
`workflowReasoningEffort` only with an OpenAI model that supports the chosen values.
For example, a compatible reasoning model may use `low` for explanations and `medium`
for explicitly selected workflows. Reasoning requests allow up to 1,600 output tokens
including reasoning. Set `reasoningEffort: 'none'` on GPT-5.4 mini for the lower-latency setting.

Use `beforeRequest(operation, signal)` to reserve limits in the host's atomic rate or
budget store before any upstream request. Throw `NavigatorOpenAIError` with
`NAVIGATOR_BUDGET_EXCEEDED` or `NAVIGATOR_RATE_LIMIT` and return its safe code to the client.
Use `onUsage(event)` to report available token counts or audio and character counts to the host
gateway without logging prompts, recordings, or secrets. The host's own policy owns monetary
limits and billing reconciliation.

Set `useFunctionTool: true` to receive the same decision as a strict OpenAI function proposal.
The one permitted function only proposes a decision. The server validates the IDs and the
Angular host bridge independently verifies authorization before any host action.

## Persist QA history and manage synthetic ownership

Persistence is optional and host-owned. Configure `automatedTesting.history` with authenticated,
authorized storage. The library writes sanitized report metadata and identifier-only ownership data;
the host must not add patient identities, clinical notes, credentials, or form values.

```ts
provideAutoNavigator({
  // existing configuration
  automatedTesting: {
    sandboxOrigin: 'https://synthetic.example.test',
    isAuthorized: () => qaSession.authorized,
    isSyntheticAccount: () => qaSession.synthetic,
    maxLevel: 3,
    allowMutations: true,
    history: {
      read: (signal) => qaHistoryApi.read(signal),
      write: (snapshot, signal) => qaHistoryApi.write(snapshot, signal),
    },
  },
});
```

For a mutating workflow, `prepareSyntheticTest` must return an opaque fixture reference plus the exact
record IDs created for that run. `cleanupSyntheticTest` must delete only `ownedRecordIds` and return
the exact IDs actually cleaned. A fixture reference alone never authorizes deletion.

```ts
prepareSyntheticTest: async (request, signal) => {
  const created = await syntheticFixtureApi.create(request, signal);
  return {
    reference: created.reference,
    records: created.records.map(({ id, createdAt }) => ({ recordId: id, createdAt })),
  };
},
cleanupSyntheticTest: async ({ runId, fixtureReference, ownedRecordIds }, signal) => {
  const cleanedRecordIds = await syntheticFixtureApi.cleanupExact(
    { runId, fixtureReference, ownedRecordIds }, signal,
  );
  return { verified: cleanedRecordIds.length === ownedRecordIds.length, cleanedRecordIds };
},
```

Set `workflow.test.retainSyntheticRecords: true` only for an approved synthetic lifecycle. The library
records those IDs as retained and does not invoke cleanup. Never implement either hook against
production records or infer ownership from searches, timestamps, names, or fixture values.

## Sprint 8 secure multi-host contract

Use `createNavigatorHostAdapter` to compose the host-owned security, knowledge, navigation, and
workflow capabilities. The host must revalidate its session, feature/step IDs, permissions, current
environment, confirmation, and completion correlation inside every action callback.

```ts
const hostBridge = createNavigatorHostAdapter({
  security: hostSecurity,
  knowledge: hostKnowledge,
  navigation: hostControls,
  workflow: hostWorkflows,
});

provideAutoNavigator({
  applicationName: hostProductName,
  apiEndpoint: '/api/navigator',
  hostBridge,
  environment: {
    current: () => ({
      id: deployment.stableId,       // non-secret; changes if deployment identity changes
      kind: deployment.kind,         // 'production' | 'demo' | 'test'
      origin: location.origin,
    }),
    isAuthorized: (capability, identity) =>
      deployment.authorizeNavigator(capability, identity.id),
  },
});
```

Automatic Demo and autonomous Test require an isolated `demo` or `test` identity; Test additionally
requires the synthetic-account and Test-specific authorization gates. Production
hosts may still use Explainer and host-registered consequential workflows with explicit confirmation,
but cannot silently escalate to automatic Demo/Test. Do not mutate the authority to switch deployments;
reload the application under the other deployment and a new stable identity.

The browser config must never contain provider/database API keys, passwords, private keys, client
secrets, or access-token fields. Browser transports reject API-key headers. Normal same-origin cookies
or a host session `Authorization` header may authenticate the host backend; that backend owns provider
credentials and applies server-side authorization.

`createCatalogueNavigator` has no built-in features, selectors, routes, permissions, or workflows.
Register spelling/language aliases in each host catalogue. `createEhrNavigator` is retained only as a
deprecated compatibility alias and behaves identically. Host-specific local runners and Playwright
helpers belong in the host repository or integration test project and are not package exports.

See [Sprint 8](sprint-8-security-multi-host.md) for the final Sprint 9 checklist.
