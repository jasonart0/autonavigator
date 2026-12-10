# Sprint 5 — Demo and Explainer Execution Modes

Status: development implementation complete; final full-suite and deployment verification intentionally deferred.

The package version remains `0.9.0`. No distributable package was generated, no dependency was
reinstalled, and no consuming host application was modified, restarted, or tested.

## Demo mode

With `activeAs="demo"`, natural usage requests may select a verified host workflow directly from the
intelligence decision. The library then uses the Sprint 4 planner to detect the current registered state,
choose the approved path, navigate through the authorized host bridge, execute only `allowDemo` actions,
verify completion plus resulting SPA state, and recover within bounded limits.

During automatic steps the library:

- blocks trusted host interaction with the existing session shield;
- hides the real pointer over that shield;
- displays and animates the virtual cursor between actual registered controls;
- highlights the live control and synchronizes its callout with narration;
- explains every approved step; and
- includes approved benefits, options, expected outcomes, and final workflow result.

Location requests remain concise and do not start a workflow. Recommendation requests explain the
matched available feature and can offer its verified workflow without inventing or executing one.

## Explainer mode

`activeAs="explainer"` is now an interactive verified workflow strategy rather than explanation-only.
It uses the same planner and verification engine as Demo but always delegates the action to a trusted
user event on the exact registered control.

Explainer behavior includes:

- keeping the real pointer and host interaction available;
- highlighting the current registered control without showing the Demo cursor or shield;
- explaining the requested action and feature benefit;
- waiting for the actual user click/change/input/submit event;
- requiring the matching host completion revision and expected state;
- refreshing the highlight when asynchronous navigation reveals the control;
- detecting a verified jump to a later workflow state and replanning immediately; and
- cancelling the old trusted-event listener so late events cannot affect the replanned action.

Explainer never calls `hostBridge.execute`, automatic manual-navigation controls, or automatic screen
navigation, even if a custom strategy override accidentally advertises automatic actions.

## Shared sessions

Both modes retain the existing session and voice infrastructure: voice on/off, narration rate, Pause,
Resume, immediate Stop, progress and coverage outputs, contextual follow-ups, in-demo voice questions,
and interruption handling.

Stop aborts the shared session signal, completion waits, reasoning, narration and prefetched audio;
cancels microphone work and pending trusted listeners; rejects confirmations; clears cursor, shield,
highlight, callout, follow-up and pause state; restores host interaction; and ignores late provider work.

## Focused verification performed

- TypeScript library and spec type-checks: passed.
- Strategy infrastructure regressions: 4/4 passed.
- Navigation planning, Explainer user-action, recovery and loop regressions: 8/8 passed.
- Component mode, cursor, Stop, session, voice, workflow and legacy regressions: 60/60 passed.
- Working-tree whitespace validation: passed.

Sprint 9 regression cases now include Demo typed workflow planning, Demo cursor ownership, Explainer
trusted-action enforcement, absence of automatic Explainer actions/navigation, asynchronous highlight
refresh, unexpected-navigation replanning, completion/state verification, contextual follow-ups, Pause/
Resume, voice interruption, immediate Stop, overlay cleanup, and discarded late events.

The final complete suite, production and compatibility builds, tarballs, host installation, browser
regression, and authenticated host verification remain deferred under this Sprint's restrictions.
