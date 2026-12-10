# Sprint 3 — Automatic Host Feature Discovery and Knowledge Engine

Status: implementation complete; final full-suite and deployment verification intentionally deferred.

The package version remains `0.9.0`. No distributable package was generated, the host dependency
was not reinstalled, and EHR-Fork-Navigator was not restarted or tested in this Sprint.

## Reusable knowledge architecture

`NavigatorKnowledgeIndex` is the library-owned aggregation and search engine. It combines only
explicit, approved sources:

- host feature catalogue;
- authorized UI Control API metadata;
- Navigator manual title references;
- registered Angular route/component/template metadata;
- approved documentation sources;
- host/version and permission revision sources.

Each source has a safe ID, source kind, revision, loader, and optional change notification.
The engine produces a deterministic project-specific revision, source-revision map, feature
graph, lifecycle counts, and searchable authorized feature set.

## Indexed feature model

Features can now describe:

- identifier, name, aliases/keywords, description, benefit, and kind;
- location and related registered controls;
- parents, children, related features, and prerequisites;
- permissions and authorized action risk;
- registered workflows, completion signals, and expected outcomes;
- safe documentation title references; and
- contributing knowledge sources.

Supported kinds cover modules, submodules, nested features, side menus, buttons, links, tabs,
accordions, dropdowns, menus, inputs, forms, settings, dialogs, and workflows.

## Lifecycle states

- `discovered`: safe static Angular metadata exists, but runtime availability is not proven.
- `indexed`: approved catalogue/manual/documentation evidence exists without an executable live target.
- `verified`: every referenced location, workflow step, prerequisite, and control ID exists in the
  authorized registry.
- `restricted`: excluded from feature output; only a deduplicated aggregate count is retained.
- `unavailable`: an approved feature exists but a required registered control or prerequisite is absent.

Unavailable and restricted features cannot execute workflows. Unavailable approved features may
still be described when safe, while restricted feature names and orphan control labels are not exposed.

## Discovery behavior

Static Angular discovery remains bounded to `src/app`, rejects directory links outside that root,
excludes secret/config/test/generated directories, limits file and total byte counts, and never
executes host source.

It now classifies fixed registered metadata for modules, submodules, buttons, links, tabs,
accordions, dropdowns, inputs/forms, settings, dialogs, and nested component relationships.
Static discovery never creates executable controls. A feature becomes verified only through an
approved catalogue and opaque UI Control API identifiers.

Manual indexing exposes safe section titles and references only after they match an already
authorized feature. Manual body text remains on the authenticated backend retrieval path. Unmatched
or unauthorized section titles are not returned in browser knowledge.

## Single-page applications

The index does not depend on routes, URLs, or navigation events. Hosts may publish stable screen and
control IDs from their current SPA workspace. Existing control observation watches only registered
elements and boolean state attributes; it never reads text content, input values, raw markup, or
clinical records.

## Refresh lifecycle

Knowledge reloads when any source revision changes, including:

- host application version;
- catalogue version;
- Angular metadata revision;
- manual/documentation revision;
- Control API revision; or
- permission/access revision.

Sources may also invalidate the index through `onChanged`. The returned
`NavigatorKnowledgeLoader` exposes `invalidate`, `onKnowledgeChanged`, and `destroy` for direct host
bridge integration. Repeated loads reuse the cached snapshot while all revisions remain unchanged.

## Security boundaries

- Denied features are removed before relationships, modules, screens, controls, search, or GPT evidence.
- Restricted names are never returned merely to report lifecycle coverage.
- Controls not referenced by an authorized feature are removed.
- Screens without an authorized location or control are removed.
- Documentation cannot introduce executable locations, permissions, actions, or workflows.
- Angular metadata cannot create executable workflows or live controls.
- IDs, text lengths, source kinds, relationships, documentation references, and lifecycle summaries
  are validated at the browser bridge boundary.
- Existing authentication and permission callbacks run on every project-discovery request.

## Public API

- `NavigatorKnowledgeIndex`
- `NavigatorKnowledgeIndexSource`
- `NavigatorKnowledgeFragment`
- `NavigatorKnowledgeIndexOptions`
- `NavigatorKnowledgeSearchResult`
- enhanced `createNavigatorKnowledgeLoader`
- feature/control/module/screen, relationship, prerequisite, documentation, source, status, and
  index-summary contracts

## Focused verification performed

- Knowledge index and refresh adapter: 5/5 passed.
- Project bridge/index validation: included in 8/8 focused client tests.
- Configured catalogue/index metadata: included in 28/28 focused client tests.
- Component unavailable-workflow guard: 57/57 focused component tests.
- Static Angular discovery/security/refresh: 6/6 passed.
- Project assistant/manual enrichment regressions: 13/13 passed.

The final complete suite, browser regression, Angular compatibility builds, tarball generation,
host installation, authenticated EHR verification, and deployment cycle remain intentionally
deferred under the Sprint restrictions.
