# Sprint 2 — Intelligent Prompt Understanding Engine

Status: implementation complete; final full-suite verification intentionally deferred.

The package version remains `0.9.0`. This Sprint did not generate a tarball, reinstall the
library in EHR-Fork-Navigator, restart the host, or run the final full test suite.

## Architecture

Prompt understanding is a reusable library capability with matching browser and backend
implementations:

- `src/lib/prompt-understanding.ts` supplies the public normalization, classification,
  semantic ranking, confidence, ambiguity, and follow-up APIs.
- `server/prompt-understanding.mjs` performs the same trusted retrieval on the authenticated
  backend before GPT receives product evidence.
- `policy.ts` scopes large catalogues with semantic candidates and attaches deterministic
  understanding evidence to provider requests.
- `project-assistant.mjs` recomputes retrieval from authorized server knowledge, never from
  client claims, and sends only approved candidates and prior IDs to GPT.
- `configured.ts` uses the engine for offline/configured features, proceeds on a clear match,
  and asks a short named clarification when materially different candidates remain tied.
- `auto-navigator.ts` preserves only the last approved feature, workflow step, and intent.
  Raw previous prompts are not retained as conversation memory.

## Hybrid understanding pipeline

1. Unicode NFKC normalization and multilingual tokenization.
2. English, Urdu-script, Roman Urdu, and mixed-language concept canonicalization.
3. Typo correction using bounded edit distance and prefix similarity.
4. Alias, synonym, feature name, benefit, description, option, module, parent, and workflow
   evidence scoring.
5. Semantic candidate ranking with confidence and score margins.
6. Approved previous-feature boosting for conversational pronouns and incomplete follow-ups.
7. Deterministic feature/workflow/location/explanation/recommendation/test classification.
8. Confidence-based clarification for tied, materially different authorized candidates.
9. GPT reasoning over the reduced authorized evidence for nuanced intent, problem-based
   recommendations, and natural multilingual responses.
10. Final catalogue validation before any feature, workflow, location, or action is accepted.

## Public API

The library now exports:

- `normalizeNavigatorPrompt`
- `navigatorPromptTokens`
- `classifyNavigatorPrompt`
- `rankNavigatorFeatures`
- `understandNavigatorPrompt`
- `navigatorIntent`
- `NavigatorPromptUnderstanding`, `NavigatorPromptCandidate`, `NavigatorPromptIntent`, and
  `NavigatorPromptLanguage`

`NavigatorBrainRequest` adds optional `previousIntent` and `promptUnderstanding` fields.
These are evidence only. A backend or provider must still intersect every ID with its own
authorized catalogue.

## Supported behavior

Focused regressions cover:

| Prompt | Expected understanding |
| --- | --- |
| `ai scrib` | AI Scribe |
| `pashent forms` | Patient Forms |
| `apointment kesy banow` | Appointments + workflow intent |
| `doctor ke notes automatically kesy banay` | AI Scribe + problem recommendation |
| `show me patient engagement` | Patient Engagement |
| `test all forms in this module` | Test/workflow intent using approved module context |
| `اپائنٹمنٹ کیسے بنائیں` | Appointments from Urdu script |
| `how does it work?` | Previously approved feature, without retaining the raw prior prompt |

Unknown requests do not produce a feature ID. A query such as `patient` against both Patient
List and Patient Chart produces a clarification rather than silently choosing one.

## GPT reasoning rules

The backend prompt now explicitly requires GPT to:

- understand English, Urdu, Roman Urdu, mixed language, incomplete grammar, aliases, and
  misspellings;
- proceed without spelling correction questions when one approved candidate is clearly
  stronger;
- use only validated previous feature/intent state for conversational follow-ups;
- recommend only supplied capabilities whose evidence addresses the stated problem;
- distinguish feature, workflow, and module-wide test requests;
- ask one concise clarification when materially different approved candidates remain; and
- never invent capabilities, selectors, workflows, instructions, or results.

## Security properties

- Server retrieval is recomputed from role-filtered knowledge.
- Client-provided confidence, alternatives, feature IDs, and workflow IDs are never trusted.
- Clarification names include authorized features only.
- Previous context contains approved identifiers and intent, not raw historical prompts.
- Workflow IDs placed in provider evidence are revalidated with `verifiedWorkflow`.
- Existing authentication, permission, privacy filtering, provider-error, and manual-source
  protections remain in the request path.

## Focused verification performed

- Backend prompt engine: 8/8 passed.
- Backend project-assistant plus prompt regressions: 21/21 passed.
- Frontend prompt engine and configured adapter: 30/30 passed.
- Component conversation/context regression: 56/56 passed.

These are focused runs, not the final full suite.

## Final verification prepared for the release cycle

Before shipping a future package, run the existing complete server/Angular suite, browser
regression, Angular 21 and 19 builds, package inspection, host installation/build, authenticated
EHR tests, and live console/backend checks. The new tests are already included in the standard
test discovery and root Node test command.
