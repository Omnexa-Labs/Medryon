FACILITYOS CLINICAL CORE (RUST)

The Rust/Axum implementation of the FacilityOS core API and worker. It replaces the
Python service in backend/services/facilityos_service without changing the databases,
the HTTP contract or the clinical rules. Architecture and decisions:
docs/architecture/0002_RUST_CORE.txt.

Layout

  src/domain          records, actor/eligibility policy, identity and triage rules (no I/O)
  src/application     command boundary, audited queries and every clinical workflow
  src/infrastructure  PostgreSQL unit of work and repository, tenant pools, control store,
                      tokens/eligibility/signing, outbox, RabbitMQ, worker timers
  src/api             Axum routes (the executable route inventory), extractors, middleware
  src/bin             facilityos-api, facilityos-worker, facilityos-migrate, facilityos-bootstrap
  schema              frozen schema snapshots of Alembic heads fos_control_0003 / fos_tenant_0013
  tests               integration suites ported from the Python tests, plus Python parity checks

Configuration

The same FACILITYOS_* variables as the Python service (see ../facilityos_service/.env.example).
SQLAlchemy URLs (postgresql+asyncpg://) are accepted. Additional runtime settings:
FACILITYOS_BIND (default 0.0.0.0:8021), FACILITYOS_REQUEST_TIMEOUT_SECONDS (30),
FACILITYOS_CONTROL_POOL_SIZE (10) and FACILITYOS_TENANT_POOL_SIZE (5 per authority).

Commands (from this directory)

  cargo build --release --locked --bins
  facilityos-migrate --store control
  facilityos-migrate --store tenant --authority <operator-configured authority>
  facilityos-bootstrap --authority ... --facility <UUID> --admin-subject <UUID> \
      --admin-name ... --name ... --organization ... --country GH \
      --timezone Africa/Accra --registration-reference ... --operator ...
  facilityos-api
  facilityos-worker

facilityos-migrate applies the frozen head only to an EMPTY database and stamps the
Alembic revision. A database already at the head is verified and left alone. Anything
else (an older revision, tables without a revision) is refused: existing deployments
keep using the frozen Alembic chain for upgrades.

Verification

  FACILITYOS_TEST_DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/postgres cargo test --locked

The URL must be a disposable PostgreSQL server whose role may CREATE DATABASE. Every test
clones its own control and tenant databases from schema templates and drops them after.
Never point it at a clinical database. Lint: cargo fmt --check; cargo clippy -- -D warnings.

Container

  docker build -f backend/services/facilityos_core/Dockerfile -t facilityos/core-rs:local .

Run from the repository root. One image holds all four binaries (non-root, uid 10001).
The Compose override infra/docker/compose.rust.yml swaps the API and worker to this image
(make app-up-rust). Never run the Python and Rust writers against one deployment at once.
