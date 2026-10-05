# FacilityOS clinical core — outpatient care and workforce administration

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

The generic `upgrade head` is invalid because the stores have independent branches. The shared deployment migration script handles only the control branch. Select each clinical authority explicitly when upgrading its database. The initial schema snapshots are frozen beside the revisions, rather than importing mutable application metadata. Signed notes, observations, structured facts and section reviews, credential review evidence, audit entries and receipts reject SQL update/delete/truncate; amendments append linked records. Automatic destructive downgrades are forbidden. Back up and reconcile clinical evidence for a rollback.

Run locally:

```sh
uv run uvicorn app.main:app --host 127.0.0.1 --port 8021
uv run python -m app.worker
```

`/healthz` checks process health. `/readyz` verifies the selected migration heads on control and configured tenants. RabbitMQ publication is asynchronous; at-least-once delivery retains the original persisted CloudEvent ID and body. Consumers still need durable inbox deduplication. Clinical outbox envelopes carry minimal resource provenance, not the full chart.

Same-facility handoff requires current encounter documentation to be signed first; this increment does not implement a retained-author completion scope after transfer. Completed tasks do not extend current chart access. A committed signing receipt can be recovered without contacting an unavailable key service, after the same live authorization checks.

Signing fails closed without a configured institution key, key ID and approval reference. The scheme is **institutional attestation**, not a claim that a clinician has supplied a legally qualified personal signature. Frozen review binds content, challenge, author, authority epoch, patient/chart revision, scope, membership revision, key, scheme and approval reference. External key I/O occurs outside database transactions; finalization checks the live context again. A changed approval/key requires a fresh review. Clinical/legal acceptance of this scheme is external and remains pending. In Helm, an approved `services.facilityos_service.signingKeySecret` (`name`, optional `key`) mounts the institution key read-only at `/run/facilityos-signing/attestation.pem` in the API only. Configure the key ID and approval reference in the service Secret; the publisher worker and web workspace do not receive the private-key volume.

## API contract

The manual routes are under `/v1/facilityos`; `app/api/routes.py` is the executable route inventory. Select a permitted grant through `/contexts` to obtain a short-lived opaque handle. Every clinical request uses a verified access JWT and `X-Facility-Context`; the handle is bound to subject, JWT session and expiry. Database routing comes from the operator map.

Every mutation requires `Idempotency-Key`; existing targets additionally require `If-Match` with the reviewed revision. Commands return a committed operation receipt with resource revision, authority and pending delivery state. The same key/body returns the original receipt only after current membership and the original resource scope are reauthorized. Changed payloads return 409; stale target revisions return 412; missing revision headers return 428. Operation lookup does not turn a receipt into an access grant. Professional eligibility and responsibility remain live database checks.

Patients, visits and work use bounded cursor pages. The initial chart projection and roster are not yet history/large-facility pagination APIs; qualify and extend them before representative-volume deployment. Nursing intake excludes clinical notes/drafts. Administrators do not receive clinical chart access. No MedAPP patient record link or disclosure is inferred from a walk-in record.

## Isolated synthetic demonstration

Use two fresh databases whose names contain `fos_demo_`, a development-only JWT secret and a single route named `synthetic-demo-clinic`. Migrate both stores as above, with that authority. From this directory:

```sh
uv run python -m app.cli.seed_demo \
  --key-file /tmp/facilityos-demo-attestation.pem \
  --web-env ../../../frontend/facilityos_web/.env.local
```

The CLI refuses production, other database names, an existing authority/key/environment file, and token output to stdout. It creates six synthetic roles (including administrator and credential reviewer) and two training patients. Ama Demo has assigned care and four clearly synthetic structured chart reports; unassigned Kojo Demo is visible to registration and excluded from the clinician panel. Tokens expire after two hours; membership eligibility expires after eight. Configure the API signing settings printed by the CLI with the generated key; the synthetic approval reference is rejected in production. Use fresh isolated databases to reseed instead of deleting clinical evidence. Run the [web workspace](../../../frontend/facilityos_web/README.md) at port 3005. Production build/deployment must exclude the demo environment and key.

## Verification

```sh
uv run pytest -q -p no:cacheprovider
MEDAPP_TEST_DATABASE_URL=postgresql+asyncpg://TEST_USER:TEST_PASSWORD@127.0.0.1:5432/facilityos_test uv run pytest -q -p no:cacheprovider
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
