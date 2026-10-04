# FacilityOS clinical core — manual outpatient increment

This is the first executable increment of the [reconciled design](../../../docs/architecture/facilityos/README.md). It supports a local, unlinked walk-in patient, registration, named outpatient responsibility, repeated manual observations, encounter documentation, institutional signing, owned follow-up and accepted same-facility handoff. It does not qualify the full FacilityOS release profile. See the [implementation ledger](../../../docs/architecture/facilityos/06_IMPLEMENTATION_STATUS.md) for remaining work and evidence limits.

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
| `app/cli` | Explicit, isolated synthetic fixture | Never exposed as an HTTP identity-minting endpoint |
| `alembic` | Independent, frozen control/tenant migration branches | Never infer a tenant from caller headers |

`tests/test_boundaries.py` checks the dependency direction. Domain modules are kept separate within one coherent clinical service; a service per clinical entity would split transactions unnecessarily.

## Installation and configuration

From this directory:

```sh
uv sync --extra test --locked
cp .env.example .env
```

Use a private environment file; do not commit values. The control database stores grants and opaque context handles. Each operator-approved authority in `FACILITYOS_TENANT_DATABASES` has its own clinical database and credentials. Production rejects shared control/tenant database identities and credentials. Configure the platform JWT secret, audience and issuer; tokens must include a platform session ID; platform JWT role labels do not grant facility clinical authority.

Database creation, non-owner runtime roles, regional placement, workforce/credential approval, institution signing approval and initial context grants are operator provisioning prerequisites. This increment has no public self-service facility onboarding or verification administration UI. Provision live authority epoch, approved memberships and matching control grants together. Runtime roles must not own schemas, bypass audit triggers, truncate tables or administer other tenants. The test database role is deliberately more privileged so migration tests can create disposable databases.

## Explicit migrations

Create both databases first. With settings loaded, run:

```sh
uv run alembic -x store=control upgrade control@head
uv run alembic -x store=tenant -x authority=clinic-example upgrade tenant@head
```

The generic `upgrade head` is invalid because the stores have independent branches. The shared deployment migration script handles only the control branch. Select each clinical authority explicitly when upgrading its database. The initial schema snapshots are frozen beside the revisions, rather than importing mutable application metadata. Signed notes, observations, audit entries and receipts reject SQL update/delete/truncate; amendments append linked records. Automatic destructive downgrades are forbidden. Back up and reconcile clinical evidence for a rollback.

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

The CLI refuses production, other database names, an existing authority/key/environment file, and token output to stdout. It creates four synthetic roles and two training patients. Ama Demo has assigned care; unassigned Kojo Demo is visible to registration and excluded from the clinician panel. Tokens expire after two hours; membership eligibility expires after eight. Configure the API signing settings printed by the CLI with the generated key; the synthetic approval reference is rejected in production. Use fresh isolated databases to reseed instead of deleting clinical evidence. Run the [web workspace](../../../frontend/facilityos_web/README.md) at port 3005. Production build/deployment must exclude the demo environment and key.

## Verification

```sh
uv run pytest -q -p no:cacheprovider
MEDAPP_TEST_DATABASE_URL=postgresql+asyncpg://TEST_USER:TEST_PASSWORD@127.0.0.1:5432/facilityos_test uv run pytest -q -p no:cacheprovider
```

SQLite provides fast functional checks; PostgreSQL additionally proves row-lock races and executes both shipped migration branches on separate disposable databases. The PostgreSQL test user needs database/schema creation privileges. No production data is used. Current evidence and limitations are recorded in the implementation ledger.
