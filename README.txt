FACILITYOS

Independent clinical staff workspace for tablet, web and desktop.

This project preserves the existing FacilityOS outpatient implementation and
path-filtered history from MedAPP. It owns its backend API/worker, staff web
workspace, migrations, runtime packages, contracts and build tooling.

Current boundary

Application dependencies now belong to this checkout. The original MedAPP-backed
login/refresh adapter, platform-token verification, holder account linking and
deletion integration are preserved. Independent workforce identity is the NEXT
phase; this extraction does not claim runtime authentication independence or a
production-ready clinical release. Medicine lookup is an optional external API
and reports unavailable when not configured. No patient database was moved.

Requirements

A stable Rust toolchain (cargo), Node.js 22 and npm. Docker is needed for container
builds and PostgreSQL checks. Python 3.12 and uv are needed only to run the preserved
Python reference service and its test suites; the demo, schema migration, synthetic
seeding and contract tooling run on the Rust core without Python (see
docs/architecture/0006_RUST_OPERATIONAL_TOOLING.txt). The repository does not use the
MedAPP virtual environment, node_modules or source checkout. Use the committed lockfiles.

Install and verify from the repository root

  make install
  make check
  make test
  make build
  make contracts-check

Python installs into .venv in this repository. Node packages install inside this
repository. Tests execute to completion in the foreground. Backend service and
runtime suites run in separate processes because their test modules overlap.

PostgreSQL verification

Set FACILITYOS_TEST_DATABASE_URL to a disposable PostgreSQL database using asyncpg
and run make test-runtime test-backend. Never point it at a clinical database.
Migration tests create and remove their own isolated control/tenant databases; their test role therefore
needs CREATEDB. Ordinary deployment runtime roles must not have that privilege.
SQLite checks are useful but do not qualify PostgreSQL locking/migrations.

Local runtime

Inspect existing services before starting another. This repository uses its own
Compose project, database/queue/session namespaces and volumes. Copy .env.example
to .env and configure private values there; do not commit it. Compose infrastructure
defaults to a separate PostgreSQL host port (5545), leaving an existing MedAPP
testing database on 5544 alone. The API/web ports remain 8021/3005 unless overridden.

  make infra-up
  make migrate-control

Tenant databases require explicit provisioning and authority mapping. Upgrade
each with the tenant selector documented below before starting clinical work:

  cd backend/services/facilityos_service
  ../../../.venv/bin/python -m alembic -x store=tenant -x authority=AUTHORITY upgrade tenant@head

Use the selected configured authority; never combine the two migration branches
with a generic upgrade head. Deploying API/worker or changing any existing tenant
is a separate operation. For an approved local configuration:

  make app-up

The web identity URL currently points to an explicitly configured external
MedAPP identity service. The core API is FacilityOS's own endpoint. Demo mode is
an operator-only synthetic fixture; see the preserved service README for its
limits. Do not use a synthetic fixture to claim real identity/eligibility approval.

Container builds (this repository is the entire build context)

  docker build -f backend/Dockerfile -t facilityos/core:local .
  docker build -f frontend/facilityos_web/Dockerfile -t facilityos/workspace:local .

The API and worker share an image; the worker command is python -m app.worker.
No image is pushed and no deployment is performed by these build commands.
Signing keys are operator-mounted secrets; the web/worker must not receive the
institutional signing private key just because they share the code repository.

The qualified local workspace image used the following Linux build workaround
after npm registry downloads reset/timed out on the default Docker network:

  docker build --network=host -f frontend/facilityos_web/Dockerfile -t facilityos/workspace:local .

The Dockerfile retains verified registry downloads in a BuildKit cache. See the
extraction status for the failed attempts and final build evidence.

Rust clinical core

The core API and worker are rewritten in Rust (Axum, sqlx/PostgreSQL) in
backend/services/facilityos_core. It uses the same databases, schema heads, environment
variables and HTTP contract; the web workspace is unchanged. See
docs/architecture/0002_RUST_CORE.txt and backend/services/facilityos_core/README.txt.
Requires a stable Rust toolchain (cargo). Integration tests need
FACILITYOS_TEST_DATABASE_URL pointing at a disposable PostgreSQL server (CREATEDB role).

  make check-core test-core build-core
  docker build -f backend/services/facilityos_core/Dockerfile -t facilityos/core-rs:local .
  make app-up-rust

The Python service stays in the repository as the frozen reference implementation and
keeps the original Alembic revision files as history. It is no longer on any operational
path: the Rust core applies and upgrades both schemas through the same revision history
(facilityos-migrate), seeds the synthetic demo (facilityos-seed-demo) and checks and
generates the contract artefacts (facilityos-contract, make contracts / contracts-check).
Never run the Python and Rust API/worker as simultaneous writers of one deployment, and
upgrade a given database with one tool at a time.

  facilityos-migrate --store control [--check]
  facilityos-migrate --store tenant --authority AUTHORITY [--check]

An empty database receives the head; a database at an older revision is upgraded in one
transaction; an unrecognised state is refused unchanged. There is no downgrade.

Synthetic stakeholder demo

The Medryon research review and ten-business-day plan are in docs/delivery/.
See docs/delivery/04_MAIN_INTEGRATION.txt for the current runbook, merge evidence,
verification limits and remaining work. After installing this checkout's locked
dependencies, make demo-up starts isolated PostgreSQL/RabbitMQ, the Rust core API
and worker, and the web workspace. It selects free loopback ports and prints the
workspace URL. make demo-status inspects it; make demo-down removes its synthetic
data, generated keys and credentials; make demo-reset starts a fresh fixture.
The launcher never edits frontend .env.local files. Synthetic sign-in works only
in development; it does not replace workforce authentication or clinical approval.

Project map

  backend/services/facilityos_core     Rust core API, worker, migrate/bootstrap CLIs, tests
  backend/services/facilityos_service  Python reference API, worker, domain, migrations/tests
  backend/shared                     FacilityOS-owned Python runtime
  frontend/facilityos_web             web workspace and server-side web adapter
  packages/portal-server             FacilityOS-owned session/HTTP runtime
  packages/clients/typescript        focused FacilityOS generated types
  packages/openapi                   FacilityOS-owned API schema
  infra/docker                      independent local stack definition
  docs/extraction                    extraction provenance, evidence and next work

Preserved internal API prefixes, UUIDs, issuer defaults and source documentation
may still use MedAPP names for compatibility. They do not resolve to the MedAPP
filesystem. The independent identity/integration phases must explicitly replace
shared-secret trust without changing the meaning of existing authorship or records.
