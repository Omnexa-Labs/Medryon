# Manual workspace visual reference

[workspace-concept.png](workspace-concept.png) is an AI-generated **design concept**, produced before frontend implementation. It is not a screenshot of a running application.

## Design contract

A sober clinical workspace: white detail pane, pale blue-gray directory/navigation, navy text, teal action/accent, visible facility and active role, compact assigned-patient list, MRN/identity certainty next to patient name, visit summary, repeated observation table, documentation and continuing work. System sans-serif typography, strong hierarchy, generous readable spacing and clear borders. No decorative hero, card-heavy dashboard or fabricated real patient records.

| Region | Reference intent | Implementation |
| --- | --- | --- |
| Header | FacilityOS, facility, role and sign-out | `workspace.tsx`, `.topbar`, `.session-controls` |
| Navigation | Patients and owned work | `workspace.tsx`, `.sidebar` |
| Directory | Assigned patients, name/MRN filter and selected teal edge | `patient-list.tsx`, `.patient-list`, `.patient-row` |
| Chart | Patient/MRN/identity, visit overview, tabs | `patient-detail.tsx`, `.detail`, `.patient-heading`, `.tabs` |
| Observations | Readable fact/value/time rows | `observations.tsx`, table rules |
| Documentation | Manual editor and review/sign actions | `documentation.tsx`, `.documentation-grid` |
| Continuing work | Explicit owned follow-up action | `follow-up.tsx`, `.continuing-work` |
| Mobile | Stacked navigation, bounded queue and wrapping controls | 1200px/780px media rules; browser verification pending |

Current CSS tokens are defined in `src/app/globals.css`; desktop uses a 228px navigation and 300px directory, scaling at 1200px and stacking at 780px. Interactive controls have labels, focus treatment, disabled/pending states, error regions and keyboard-native form elements. Sign review requires an explicit professional checkbox and becomes invalid after editing.

## Intentional changes

- Kojo Demo appears in the concept's clinician queue but is actually unassigned. The implementation excludes this patient from the clinician panel and exposes it to registration. Live scope takes precedence over illustrative mock content.
- Queue rows show name/MRN rather than an invented clinical status badge. Patient/visit context uses server records.
- Forms for registration, intake, visit assignment, frozen review, amendment, handoff, task completion and MFA are additional functional states needed for the executable workflow.
- Date/time and canonical units are displayed from records instead of the concept's illustrative “Today” formatting.

## Fidelity and interaction verification ledger

| Check | Evidence | Status |
| --- | --- | --- |
| Generated concept inspected | Local reference opened visually | Complete |
| Layout/color/type implemented | Source comparison with reference | Implemented; rendered comparison pending |
| Frozen review/edit behavior | Component tests | Verified within JSDOM |
| Lost response/key reuse and reload failure | Operation-hook tests | Verified within JSDOM |
| Scope revocation clears selected chart | Workspace data tests | Verified at data/component boundary |
| Server credential privacy, MFA and tab isolation | Server-session/route tests | Verified with mocked upstream contracts |
| Desktop rendered journey | Browser tool denied local origin twice, including after chat approval | Pending saved permission change |
| Responsive layouts/console/screenshot comparison | Requires the same blocked browser origin | Pending |

No visual fidelity score or browser success is fabricated. On access restoration, inspect desktop and narrow layouts, walk registration → intake → clinician review/sign → follow-up → receiving-clinician handoff, capture actual screenshots, and update this ledger with observed differences and fixes.


## Workforce increment — 2026-10-05

Facility setup, staff/reviewer administration, invitation acceptance and service coverage extend the existing shell, native forms and responsive grid. Staff roles and clinical charts use separate feature components; local staff names and active configured services replace clinical-reference-only choices. No new image concept was used for these functional additions.

Frontend verification: 27 component/session/BFF tests, TypeScript, ESLint and production build passed. A fresh six-role synthetic demo starts at the existing local origin. Rendered layout, browser interaction, screenshots and physical-device acceptance remain pending the saved permission change. The new tests are not a claim of browser verification.

## Structured chart increment (2026-10-05)

An allergy summary, structured chart tab, attributed fact entries, explicit review forms, linked corrections and paginated history were added using the existing clinical workspace styles. Ten new JSDOM interaction tests passed. Browser rendering, keyboard walkthrough and responsive visual acceptance remain pending the saved local-origin permission change; no new application screenshots are claimed.

## Front door increment (2026-10-05)

A Queue view, duplicate preview during registration, an identity panel for registration staff, triage entry in the queue and patient overview, and server-side directory search were added with the existing workspace styles. Triage categories use a labelled chip with a coloured edge and always show their text, so colour is never the only signal. Twelve new JSDOM tests passed, and the routes were exercised through the development BFF. No browser was used: rendered layout, keyboard walkthrough and responsive acceptance of these screens remain pending, and no application screenshots are claimed.

## Escalation increment (2026-10-05)

A service inbox in **My work** with an overdue count on its navigation entry, an escalation count table in administration, waiting-limit fields on each service, a visit picker that reloads the chart, and "load earlier visits" and "load more clinicians" controls were added with the existing styles. Seven new JSDOM tests passed and the routes were exercised through the development BFF. No browser was used; rendered and responsive acceptance of these screens remain pending.

## Identity, scheduling, notification and laboratory increments (2026-10-06)

Added with the existing styles: an Appointments view and patient appointment panel for registration, an account-link section in the identity panel, a "send to another service" form in the queue, capacity and escalation settings per service, a Notices control in every shell, an "Orders and results" patient tab with specimen identity confirmation and result review, results awaiting review under **My work**, and a separate laboratory workspace showing only its worklist. A critical value is marked in text as well as by emphasis. Eleven new JSDOM tests passed and the routes were exercised through the development BFF for three roles. No browser was used; rendered, keyboard and responsive acceptance of all these screens remain pending.
