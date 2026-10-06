# FacilityOS staff workspace

One staff shell for the [manual outpatient core](../../backend/services/facilityos_service/README.md), with registration, nursing intake, scoped clinician documentation, exact-content signing review, follow-up work accepted handoff, and facility/workforce administration. This is an engineering increment; full FacilityOS and real facility acceptance remain pending.

## Structure

- `src/app`: Next.js entry points and narrow BFF route handlers.
- `src/server`: server-only session/context adapters, MFA attempts, origin/cookie controls and exact proxy allowlist. Reuses `packages/portal-server` CAS, owner-bound leases, rotating platform credentials and HTTP helpers.
- `src/features/patients`: registry, duplicate preview at registration, server search, patient selection and visit assignment.
- `src/features/frontdoor`: service queue and routing, manual triage, identifiers, identity reviews and the MedAPP account link.
- `src/features/scheduling`: clinic sessions and patient appointments.
- `src/features/orders`, `src/features/laboratory`: orders, specimens, results and review; the laboratory worklist workspace.
- `src/features/notifications`: the member's own notices.
- `src/features/clinical`: observations, drafts, frozen review, signing and linked amendments.
- `src/features/chart`: structured facts, correction forms/history, per-visit reconciliation and allergy summary.
- `src/features/administration`: facility/unit/service setup, staff invitations, independent credential review, local privileges/duty/status, and coverage acceptance.
- `src/features/care`: owned tasks, handoff offer/acceptance and the service inbox of overdue work.
- `src/features/workspace`: composition, scoped reads, sign-in and tab-memory command outcome tracking.
- `src/lib`: transport errors and typed application DTOs; no clinical business authority.

Tokens, MFA challenges and opaque clinical handles stay on the server. The client receives only public workspace identity and a tab scope. The browser cannot supply the upstream JWT or tenant handle. Production uses Redis and HTTPS cookies/origin; development can use in-memory sessions, while actual MFA requires Redis. The platform device ID is preserved through login, MFA, refresh and logout. A scope change rejects stale tabs. Backend authorization is rechecked for every clinical operation.

## Run

From this directory:

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open `http://127.0.0.1:3005`. Configure core API, platform identity and Redis on the server. Actual login uses the existing MedAPP platform, including authenticator/recovery verification; it is not a new identity system. An existing platform account needs a pending invitation or active membership. Sign-in discovers its permitted workspaces from tenant-owned records. An invitee explicitly accepts and waits for credential/privilege/duty approval before clinical access.

For the isolated training fixture, let the [backend seed CLI](../../backend/services/facilityos_service/README.md#isolated-synthetic-demonstration) create `.env.local` instead of copying the example. The demo never sends real patient records and is forbidden in production. Role switching closes the old synthetic session. The production Docker build excludes all private env files and keys.

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm audit --omit=dev --audit-level=high
```

Remove the private synthetic `.env.local` from the build environment before `npm run build`, then restore it for local development. Runtime configuration is validated at startup. Build-time module imports do not initialize Redis or session credentials.

The [visual reference and verification ledger](../../docs/architecture/facilityos/design/README.md) distinguish the generated concept from actual browser screenshots. Browser workflow/desktop/mobile visual verification is currently pending because a saved browser permission blocks the local origin. Component and server-session tests are separate evidence.

Unknown command outcomes retain the exact original request/key in tab memory and block another mutation until resolved. This is not the later enrolled-device/offline durable command journal; reloading/closing a tab loses the pending request. Draft editing is disabled during an unresolved operation. The UI clears old chart data when scope/eligibility refresh fails and after accepted handoff. Large chart/history pagination, canonical practitioner profile integration, advanced workspace roles, specialty flows and hosted identity acceptance remain future increments.


The administrator and credential reviewer have dedicated screens without patient chart access. Staff invitations use a platform account ID; they do not send email. Suspension/termination and duty removal preserve open work as a service coverage item. An eligible clinician accepts coverage from **My work**, sees retained unsigned documentation clearly marked, and creates their own encounter. The registrar chooses among active configured services. Staff display names are used in assignment choices; they remain locally administered names pending canonical practitioner integration.

Production credential review needs the backend's pinned eligibility issuer configuration. The synthetic seed supplies six roles but does not create a real issuer or credential approval. Staff/coverage/review lists are paginated; config lists and clinical history still need representative-volume qualification. See the [workforce contract](../../docs/architecture/facilityos/07_WORKFORCE_ADMINISTRATION.md) for state transitions, concurrency and remaining acceptance work.


The **Structured chart** patient section captures allergies, reported medication use, medical/surgical/family/social history, problems and encounter diagnoses. It separates unconfirmed reporting from clinical confirmation, keeps conflicting entries visible, and requires reasons for linked corrections. An allergy summary remains visible across patient tabs. Empty, unable-to-review and explicitly negative review states are distinct; stale review is displayed and an unfinished review resets when its fact hash changes. New diagnoses bind to the selected owned open encounter. Medication statements do not create prescriptions. The backend remains the authority for all privileges, care scope, correction and review checks.

New write controls require the corresponding approved chart privileges, which the database upgrade does not automatically add. The history viewer paginates immutable fact revisions; prior section-review events remain retained server-side pending a dedicated historical review UI. Component tests qualify these interactions separately from the still-pending browser/clinical acceptance.


The **Queue** view lists waiting visits for the member's service (all services for registration) in the server's priority and arrival order, split into awaiting triage and triaged. Nursing and clinicians with the approved privileges triage from the queue or the patient overview; an eligible clinician takes responsibility for a waiting patient; registration or nursing records that a patient left or was cancelled. Registration compares a new record with existing ones first, shows similar records with reasons, and needs a stated reason to create a separate record. It never creates a record when the comparison fails. Registration staff manage identifiers and decide possible duplicates in the patient's identity panel. A chart whose patient has a possible or confirmed duplicate shows that facts on the other record are not merged.

Directory search is sent to the server in a request body and returns only the member's existing scope. Queue, triage and claim controls require the corresponding approved privileges, which the database upgrade does not add. See the [front-door contract](../../docs/architecture/facilityos/09_FRONT_DOOR_IDENTITY_AND_TRIAGE.md) for the comparison rules, queue ordering and their limits. These screens have component tests and a development BFF run; browser and clinical acceptance remain pending.


**My work** shows a service inbox of overdue work for the member's service: patients waiting past the limit configured for the service, and required follow-ups past their due time. Its navigation entry carries the overdue count. A member records one acknowledgement with a note; this does not take the work or open the chart. An overdue follow-up names its owner but not the patient or the task. Administrators see counts per service under **Coverage** and set waiting limits per service under **Facility setup**; no limit is preset. The inbox is read when the workspace loads or reloads and does not refresh by itself.

The chart loads one visit at a time. Choosing another visit in the visit picker reloads it from the server, and earlier visits and further clinicians are loaded on request. If the chosen visit has left the member's care scope, the workspace falls back to the patient's current authorized visit. See the [escalation and paging contract](../../docs/architecture/facilityos/10_ESCALATION_AND_HISTORY_PAGING.md).


Registration has an **Appointments** view of clinic sessions with places left, and books, moves, cancels and checks in appointments from the patient's record; check-in puts the patient in the queue. The identity panel creates a MedAPP link code, shown once, and ends a link. Queue items can be sent to another service. A record confirmed as the same person shows the other record's structured facts, each marked with its record.

The **Orders and results** patient tab lets the responsible clinician order a laboratory test, lets a nurse or clinician record a specimen after typing the patient's name and MRN as confirmed, and shows verified results with the laboratory's own assessment of each value. The owner acknowledges a result and closes it with the action taken or the reason none was needed; results awaiting review also appear under **My work**. A laboratory member gets a separate workspace with only the worklist: receive by accession number, enter values, verify, or reject a specimen. Its **Reported** view lists released results and amends one with a mandatory reason.

A **Notices** control in every shell polls the member's unread notices each minute. Notices contain no patient detail, and marking one read acknowledges nothing. The service inbox shows escalations raised to a service lead and unanswered results without their values; an eligible clinician can take over an escalated result review. Administrators set service capacity, the service lead and escalation times under **Facility setup**.

New controls need the corresponding approved privileges, which no database upgrade adds. The account-holder link routes are not exposed by this workspace. See contracts 11 to 14 in the [design folder](../../docs/architecture/facilityos/README.md).


The **Prescriptions** patient tab lets the responsible clinician write a prescription, review a frozen copy beside the patient's recorded allergies and current medicines, and issue it after confirming both the prescription and that interactions and doses were not checked by the system. A medicine named like a recorded allergy needs a stated reason. An issued prescription can be printed, withdrawn with a reason or replaced. See the [prescribing contract](../../docs/architecture/facilityos/17_PRESCRIBING.md).
