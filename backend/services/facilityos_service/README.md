# Historical Python reference — former FacilityOS clinical core

This directory is frozen reference material. Current Medryon APIs, workers, migrations,
seeding and contract tooling run in [Rust/Axum](../facilityos_core/README.txt). Use the
[current README](../../../README.md) and [implementation status](../../../docs/IMPLEMENTATION_STATUS.txt).
The original description below is retained as historical context, not the current
setup or deployment guide. Python is reserved for future MedMD agent development;
MedMD is excluded from the current implementation.

Standalone install/build commands and the extraction boundary are in [README.txt](../../../README.txt). The existing identity adapter remains MedAPP-backed; references below to the former deployment tooling describe the preserved implementation baseline.

This implements the outpatient care and workforce administration increments of the [reconciled design](../../../docs/architecture/facilityos/README.md). It supports a local, unlinked walk-in patient, registration, named outpatient responsibility, repeated manual observations, encounter documentation, institutional signing, owned follow-up and accepted same-facility handoff. It does not qualify the full FacilityOS release profile. See the [implementation ledger](../../../docs/architecture/facilityos/06_IMPLEMENTATION_STATUS.md) for remaining work and evidence limits.

## Separation of concerns

| Directory | Responsibility | Dependency rule |
| --- | --- | --- |
| `app/domain` | Clinical records, actor and eligibility policies, business errors | Standard library only; no HTTP, ORM or vendor libraries |
| `app/application` | Registry, care flow, documentation, signing, tasks and handoff workflows; shared command/read boundaries; ports | Depends on domain and ports; no ORM, FastAPI or infrastructure imports |
| `app/api` | Typed transport DTOs, authentication/context dependencies, request headers and routes | Calls application workflows through the composition root; no SQL models |
| `app/infrastructure/persistence` | Separate control/clinical stores, explicit SQL columns, composite references, CAS, unit of work and tenant pool leases | Implements application ports |
| `app/infrastructure/security` | Subject/session-bound opaque context and institutional Ed25519 attestation adapter | Provider details stay outside domain/application |
| `app/infrastructure/outbox.py`, `app/worker.py` | Stable event envelopes, persisted publication leases, retries and broker adapter | Clinical effects commit before delivery |
| `app/composition.py` | Wiring the above layers | Only the composition root chooses implementations |
| `app/cli` | Operator bootstrap and explicit, isolated synthetic fixture | Never exposed as an HTTP identity-minting endpoint |
| `alembic` | Independent, frozen control/tenant migration branches | Never infer a tenant from caller headers |

`tests/test_boundaries.py` checks the dependency direction. Domain modules are kept separate within one coherent clinical service; a service per clinical entity would split transactions unnecessarily.

## Installation and configuration

From this directory:

```sh
uv sync --extra test --locked
cp .env.example .env
```

Use a private environment file; do not commit values. The control database stores grants and opaque context handles. Each operator-approved authority in `FACILITYOS_TENANT_DATABASES` has its own clinical database and credentials. Production rejects shared control/tenant database identities and credentials. Configure the platform JWT secret, audience and issuer; tokens must include a platform session ID; platform JWT role labels do not grant facility clinical authority.

Database creation, non-owner runtime roles, regional placement and institution signing approval remain operator prerequisites. The bootstrap CLI creates the first facility and administrator; the web workspace then configures units/services and manages invitations, independent credential review, local privileges and duty. Context grants are rebuilt from tenant-owned memberships on sign-in; callers cannot select a database. See the [workforce contract](../../../docs/architecture/facilityos/07_WORKFORCE_ADMINISTRATION.md). Runtime roles must not own schemas, bypass audit triggers, truncate tables or administer other tenants. The test database role is deliberately more privileged so migration tests can create disposable databases.

## Explicit migrations

Create both databases first. With settings loaded, run:

```sh
uv run alembic -x store=control upgrade control@head
uv run alembic -x store=tenant -x authority=clinic-example upgrade tenant@head
```

The generic `upgrade head` is invalid because the stores have independent branches. The shared deployment migration script handles only the control branch. Select each clinical authority explicitly when upgrading its database. The initial schema snapshots are frozen beside the revisions, rather than importing mutable application metadata. Signed notes, observations, triage, structured facts and section reviews, credential review evidence, audit entries and receipts reject SQL update/delete/truncate; amendments append linked records. Automatic destructive downgrades are forbidden. Back up and reconcile clinical evidence for a rollback.

Run locally:

```sh
uv run uvicorn app.main:app --host 127.0.0.1 --port 8021
uv run python -m app.worker
```

`/healthz` checks process health. `/readyz` verifies the selected migration heads on control and configured tenants. RabbitMQ publication is asynchronous; at-least-once delivery retains the original persisted CloudEvent ID and body. Consumers still need durable inbox deduplication. Clinical outbox envelopes carry minimal resource provenance, not the full chart.

Same-facility handoff requires current encounter documentation to be signed first; this increment does not implement a retained-author completion scope after transfer. Completed tasks do not extend current chart access. A committed signing receipt can be recovered without contacting an unavailable key service, after the same live authorization checks.

Signing fails closed without a configured institution key, key ID and approval reference. The scheme is **institutional attestation**, not a claim that a clinician has supplied a legally qualified personal signature. Frozen review binds content, challenge, author, authority epoch, patient/chart revision, scope, membership revision, key, scheme and approval reference. External key I/O occurs outside database transactions; finalization checks the live context again. A changed approval/key requires a fresh review. Clinical/legal acceptance of this scheme is external and remains pending. In Helm, an approved `services.facilityos_service.signingKeySecret` (`name`, optional `key`) mounts the institution key read-only at `/run/facilityos-signing/attestation.pem` in the API only. Configure the key ID and approval reference in the service Secret; the publisher worker and web workspace do not receive the private-key volume.

## Account deletion

`POST /internal/accounts/{user_id}/purge` is user_service's deletion fan-out target (platform
service token with `svc=user_service` only; deletion request id in `X-MedApp-Deletion-Request`).
It fences the account in the control store and in every configured clinical store
(`erasure_fences`, migrations `fos_control_0003` / `fos_tenant_0013`), deletes its context
grants, facility contexts, link attempts and inbox, de-identifies its memberships (neutral
`erased:<membership id>` subject, "Deleted user"; open work gets a coverage case) and ends its
patient links, then answers the signed `shared.erasure` receipt (participant
`facilityos_service`). Immutable clinical evidence (audit entries, operation receipts, credential
reviews) keeps the acting account id as recorded; the receipt lists it under `retained`. A
clinical store that cannot be reached is 503 `PURGE_INCOMPLETE` without a receipt. Decision
table: `app/application/erasure.py`.

## API contract

The manual routes are under `/v1/facilityos`; `app/api/routes.py` is the executable route inventory. Select a permitted grant through `/contexts` to obtain a short-lived opaque handle. Every clinical request uses a verified access JWT and `X-Facility-Context`; the handle is bound to subject, JWT session and expiry. Database routing comes from the operator map.

Every mutation requires `Idempotency-Key`; existing targets additionally require `If-Match` with the reviewed revision. Commands return a committed operation receipt with resource revision, authority and pending delivery state. The same key/body returns the original receipt only after current membership and the original resource scope are reauthorized. Changed payloads return 409; stale target revisions return 412; missing revision headers return 428. Operation lookup does not turn a receipt into an access grant. Professional eligibility and responsibility remain live database checks.

Patients, visits and work use bounded cursor pages. The initial chart projection and roster are not yet history/large-facility pagination APIs; qualify and extend them before representative-volume deployment. Nursing intake excludes clinical notes/drafts. Administrators do not receive clinical chart access. No MedAPP patient record link or disclosure is inferred from a walk-in record.

## Isolated synthetic demonstration

Use two fresh databases whose names contain `fos_demo_`, a development-only JWT secret and a single route named `synthetic-demo-clinic`. Migrate both stores as above, with that authority. From this directory:

```sh
../facilityos_core/target/debug/facilityos-seed-demo \
  --key-file /tmp/facilityos-demo-attestation.pem \
  --web-env /tmp/facilityos-demo-web.env
```

The fixture is now the Rust core's `facilityos-seed-demo` (the Python `app.cli.seed_demo` it was ported from was removed on 29 November 2026; `make demo-up` runs it for you). The CLI refuses production, other database names, an existing authority/key/environment file, and token output to stdout. It creates seven synthetic roles (including administrator, credential reviewer and laboratory) and four training patients. Ama Demo has assigned care, triage and four clearly synthetic structured chart reports. Ama Demo also has one overdue synthetic follow-up in the service inbox. Kojo Demo waits untriaged and Esi Demo waits triaged in the outpatient queue; both stay outside the clinician panel until assigned or claimed. Demo Ama is a similar registration with an open identity review against Ama Demo. Tokens expire after two hours; membership eligibility expires after eight. Configure the API signing settings printed by the CLI with the generated key; the synthetic approval reference is rejected in production. Use fresh isolated databases to reseed instead of deleting clinical evidence. Run the [web workspace](../../../frontend/facilityos_web/README.md) at port 3005. Production build/deployment must exclude the demo environment and key.

## Verification

```sh
uv run pytest -q -p no:cacheprovider
FACILITYOS_TEST_DATABASE_URL=postgresql+asyncpg://TEST_USER:TEST_PASSWORD@127.0.0.1:5432/facilityos_test uv run pytest -q -p no:cacheprovider
```

SQLite provides fast functional checks; PostgreSQL additionally proves row-lock races and executes both shipped migration branches on separate disposable databases. The PostgreSQL test user needs database/schema creation privileges. No production data is used. Current evidence and limitations are recorded in the implementation ledger.

## Facility and workforce setup

After explicit migrations, nominate an existing platform account as the initial administrator:

```sh
uv run python -m app.cli.bootstrap \
  --authority clinic-example --facility <FACILITY_UUID> \
  --admin-subject <EXISTING_ACCOUNT_UUID> --admin-name 'Facility administrator' \
  --name 'Example clinic' --organization 'Example organization' \
  --country GH --timezone Africa/Accra --registration-reference '<VERIFIED_REFERENCE>' \
  --operator '<ACCOUNTABLE_OPERATOR_REFERENCE>'
```

The CLI is idempotent for the same existing active administrator and cannot reset a facility's access. It never creates login tokens or clinical credentials. Schema/authority provisioning is still an operator action. Existing v1 memberships and services migrate to imported configuration requiring operator review; inactive memberships become suspended. Existing clinical eligibility retains its original expiry, is labelled `legacy`, and cannot be extended through administrative privilege/duty updates without new approved evidence.

The administrator invites an **existing account subject** to a fixed role/service. The person signs in and explicitly accepts; expired/revoked invitations cannot activate. There is no outbound invitation email in this increment. A clinical invitee starts off duty with no privileges. A separate `credential_reviewer` records a signed eligibility assertion and private evidence reference; another administrator grants a subset of the issuer's allowed actions and sets a duty end within the evidence expiry. Self-administration is denied by subject across memberships. Review evidence is append-only; the signed assertion itself is not copied into receipts or events.

`FACILITYOS_ELIGIBILITY_PUBLIC_KEYS` pins public Ed25519 keys by `kid`; no HTTP key discovery is accepted. Assertions require `iss`, audience `medapp.facilityos.eligibility`, `sub`, `iat`, `nbf`, `exp`, `facility_id`, `role`, `service`, `practitioner_id`, `reference`, positive monotonic `sequence`, status `active|suspended|revoked`, and an `actions` list. Bindings must match the target membership; the lease must fit `FACILITYOS_ELIGIBILITY_MAX_AGE_SECONDS` (maximum 24 hours). The institution must approve its freshness policy and issuer. The Provider Network issuer and online/global revocation delivery remain integration work; the local review screen does not manufacture canonical credentials or claim instantaneous upstream revocation. Empty keys return 503 for approval.

All configuration/lifecycle operations take an exclusive facility lock; clinical reads/commands take its shared lock before membership/patient locks. Suspension, termination, leave, duty removal and privilege reduction retain outstanding accountability in a service coverage case. A same-service eligible clinician accepts that case, moving scope/open tasks atomically. Unfinished documentation stays as explicitly unsigned interrupted evidence; the successor must create and sign their own documentation before disposition. Administrators see counts, not chart contents. Administrative reasons are minimized for clinical coverage viewers.

The worker independently sweeps expired duty/eligibility into coverage cases, even while broker delivery waits. Runtime eligibility checks deny expired access before the sweep. Coverage/staff/review lists have cursor pagination; physical unit/service lists and context discovery across the operator's tenant map still require representative-volume qualification. Workforce timers need the worker running; arbitrary clinical escalation/on-call scheduling is a later increment.

New route groups: `/administration/configuration`, `/administration/facilities/{id}`, `/administration/units`, `/administration/services`, `/administration/members`, `/administration/members/{id}/{status|privileges|duty|reviews}`, own `/members/{id}/respond`, and `/coverage[/{id}/accept]`. The same idempotency and `If-Match` contract applies. Configuration has no chart access and the BFF allowlist does not expose a generic administrative proxy.

## Structured outpatient chart

Tenant head `fos_tenant_0003` adds separate typed allergy, medication statement, history, condition and section-review tables. Follow the [chart contract](../../../docs/architecture/facilityos/08_STRUCTURED_OUTPATIENT_CHART.md) before enabling real clinical use. The migration preserves existing evidence and grants **no new privileges**. Approve the relevant `allergy.record`, `medication.record`, `history.record`, `condition.record` and `chart.review` actions through the workforce workflow and issuer ceilings; nurses cannot receive condition authority.

`app/api/chart_routes.py` exposes `POST /visits/{id}/{allergies|medications|history|conditions|chart-reviews}` with the existing visit `If-Match` and idempotency contract. `GET /patients/{id}/chart` now includes `structured`: current heads, exact section hashes and latest review per accessible visit. `GET /chart-facts/{allergy|medication|history|condition}/{id}/history?after=<revision>&limit=<1..100>` returns immutable correction history. `after` is a numeric revision here, not the directory UUID cursor.

Facts preserve manual source, certainty, status, author, times, and optional unvalidated code/system/version. Corrections identify the current `amends_id` plus a reason; competing successors fail. Diagnoses need an owned open encounter on first creation; later linked corrections keep the original encounter association and require a current writable visit. Negative section review is rejected while an applicable current fact remains. Review hashes bind immutable head IDs; later changes make review stale. Every fact/review increments the chart revision, invalidating frozen note signing contexts.

A current local care relationship permits the same-facility structured summary, including earlier visits' facts, without disclosing their narrative notes. Nursing captures unconfirmed reports and cannot supersede clinical confirmation. Facts never constitute a prescription/order, clinical recommendation, verified terminology mapping or implicit MedAPP disclosure. Summary heads are bounded at 500 per section with explicit failure on overflow; fact correction history is paginated. Historical section-review UI and larger chart/history qualification remain pending.

## Front door, patient identity and triage

Tenant head `fos_tenant_0004` adds patient sex/record status and comparison key, visit arrival mode and queue priority, and the identifier, identity-review and triage tables. Follow the [front-door contract](../../../docs/architecture/facilityos/09_FRONT_DOOR_IDENTITY_AND_TRIAGE.md) before real use: its matching rules, triage categories and queue ordering are engineering defaults that need institutional approval. Existing patients are backfilled so they appear in search and as match candidates. The migration grants **no new privileges**; approve `triage.record`, `queue.read`, `visit.claim` and `visit.close` for clinical staff through the workforce workflow and issuer ceilings.

`app/api/frontdoor_routes.py` is the route inventory:

- `POST /patients/matches` previews similar records with reasons. `POST /patients` then requires every candidate in `acknowledged_candidates` plus `duplicate_review_reason`, otherwise it returns 409 `possible_duplicate_review_required`. Each acknowledged pair stays open as an identity review.
- `GET /patients/{id}/identity`, `POST /patients/{id}/identifiers`, `POST /patient-identifiers/{id}/retire` and `POST /identity-reviews/{id}/resolve` are for registration staff. A `duplicate` decision names the continuing record and stops new visits on the other. Charts are not merged. `open` reopens a decided pair.
- `POST /patients/search` takes `{query, after, limit}` in the body and uses the caller's directory visibility.
- `GET /queue?service=&after=&limit=` returns waiting visits by priority, then arrival. `after` is the opaque `next_cursor`, not a UUID. Clinical members always get their own service; registration does not receive the triage assessment.
- `POST /visits/{id}/triage` appends a manual assessment; reassessment needs `acuity_reason`. `POST /visits/{id}/claim` gives an eligible clinician of the service responsibility. `POST /visits/{id}/close` records `left_unseen` or `cancelled` for a waiting visit.

`POST /visits` accepts `arrival_mode` and returns 409 `waiting_visit_exists` for a second waiting visit in the same service. No score, routing suggestion, appointment, merge or MedAPP link is implemented. Two registrations of one person committed at the same instant can both pass the comparison.

## Escalation, service inbox and history paging

Tenant head `fos_tenant_0005` adds the escalation table, per-service `waiting_limits` and two indexes. Follow the [escalation and paging contract](../../../docs/architecture/facilityos/10_ESCALATION_AND_HISTORY_PAGING.md). The migration configures **no waiting limit and grants no privilege**: an administrator enters the institution-approved minutes per waiting class on each service, and clinical staff need `inbox.read` and `escalation.acknowledge` approved through the workforce workflow.

The worker (`python -m app.worker`) raises escalations for waiting visits past their configured limit and for required tasks past their due time. It does so independently of RabbitMQ delivery. **Nothing escalates while the worker is stopped**, and a stopped worker is not detected. Each subject escalates once; assigning, claiming or closing the visit, or completing the task, resolves it in the same transaction.

`app/api/escalation_routes.py` adds `GET /service-inbox?after=&limit=`, `POST /escalations/{id}/acknowledge` with `{note}`, and `GET /administration/escalations` (counts only). `PATCH /administration/services/{id}` now requires `waiting_limits`, for example `{"untriaged": 30, "urgent": 60}`; send `{}` for none. Acknowledgement records who has seen an item. It does not transfer the work or grant chart access.

Three existing reads changed shape:

- `GET /patients/{id}/chart?visit=<id>` returns one visit's records, `visit_id`, the 20 most recent authorized visits and `visits_next_cursor`. Without `visit` it selects the most recent authorized visit.
- `GET /patients/{id}/visits` is newest first; `after` is the opaque `next_cursor`.
- `GET /workforce?service=&after=&limit=` pages on-duty eligible clinicians (limit 1–100) and returns `next_cursor`.

Escalation has a single level and sends no notification. Records inside one visit are not paged.

## Identity merge, appointments, notifications and laboratory

Tenant head is `fos_tenant_0009`. Migrations `0006` to `0009` add account links, clinic sessions and appointments, notifications and second-level escalation, and orders with laboratory results. They set no capacity, lead or time limit and grant **no privilege**. Read the four contracts before use: [identity merge and account link](../../../docs/architecture/facilityos/11_IDENTITY_MERGE_AND_ACCOUNT_LINK.md), [appointments, capacity and routing](../../../docs/architecture/facilityos/12_APPOINTMENTS_CAPACITY_AND_ROUTING.md), [escalation levels and notifications](../../../docs/architecture/facilityos/13_ESCALATION_LEVELS_AND_NOTIFICATIONS.md) and [orders and laboratory results](../../../docs/architecture/facilityos/14_ORDERS_AND_LABORATORY_RESULTS.md).

- **Merge:** a `duplicate` identity decision now merges the structured chart view of both records without moving evidence; `open` splits it. Existing duplicate decisions become merged views on deployment. Chart items carry `origin_mrn` when they come from the other record.
- **Account link:** `POST /patients/{id}/medapp-link` returns `link_code` once, outside the stored receipt. The account holder calls `POST /me/links/confirm`, `GET /me/links` and `POST /me/links/{id}/revoke` with their platform token and no facility context. These three routes are patient-facing; no client for them exists yet.
- **Scheduling:** `app/api/scheduling_routes.py` is the route inventory for sessions, appointments, check-in and `POST /visits/{id}/route`. Capacity is a ledger on the session row.
- **Notifications:** `GET /notifications` and `POST /notifications/{id}/read` need only an active membership. Notices are in-app only; no push, SMS or email is sent.
- **Orders and laboratory:** `app/api/order_routes.py` is the route inventory. The new role `lab_technician` is a clinical role and needs reviewed credentials, privileges and duty. Verification creates the result, its owned review and any critical escalation in one transaction. No reference range or critical threshold is computed; the laboratory professional marks each value.
- **Service update** (`PATCH /administration/services/{id}`) now requires `waiting_limits`, `queue_capacity`, `clinician_capacity`, `escalation_lead_id`, `escalation_after_minutes` and `result_limit_minutes`, each as a value or null, so no setting is cleared by omission.

The worker also raises unacknowledged escalations and unanswered non-critical results, and records a heartbeat; point monitoring at `GET /workerz`, which returns 503 when any authority's timers have stopped. Heads are now `fos_tenant_0011` and `fos_control_0002` (see the [hardening contract](../../../docs/architecture/facilityos/16_TEST_ENVIRONMENT_HARDENING.md)). The synthetic seed now creates seven roles including the laboratory, a laboratory service, one clinic session with an appointment and one order awaiting its specimen.

## Prescribing

Tenant head `fos_tenant_0012` adds prescriptions; see the [prescribing contract](../../../docs/architecture/facilityos/17_PRESCRIBING.md). `app/api/prescribing_routes.py` is the route inventory: draft, edit, freeze (`issue-intents`), issue and cancel. Issuing uses the same institutional signer as notes and fails closed without one. The frozen review carries the recorded allergies and current medicines and reports interaction, duplicate-therapy and dose checks as `unavailable`; the only automated check is a literal name comparison with recorded allergies. Medicines are free text. Five new clinician privileges (`prescription.*`) are granted by no migration.
