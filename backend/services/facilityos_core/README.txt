MEDRYON CLINICAL CORE (RUST / AXUM)

The current Medryon core API and worker, implemented in Rust/Axum. It preserves the
historical database and HTTP contract baseline and adds governed Rust-owned changes.
backend/services/facilityos_service is the frozen Python reference. Current decisions:
docs/architecture/0006_RUST_OPERATIONAL_TOOLING.txt and
docs/architecture/0007_CARE_RESPONSIBILITY_TRANSFERS.txt. Start with README.md and
docs/IMPLEMENTATION_STATUS.txt at the repository root for current product scope.
The source directory, binaries and FACILITYOS_* settings retain compatibility names.
Cargo currently uses edition 2021 and declares rust-version 1.85; no edition upgrade
is implied by the product rename. MedMD agents are deferred; new Medryon backend
work belongs here in Rust, not in the frozen Python reference.

Layout

  src/domain          records, actor/eligibility policy, identity and triage rules (no I/O)
  src/application     command boundary, audited queries and every clinical workflow
  src/infrastructure  PostgreSQL unit of work and repository, tenant pools, control store,
                      tokens/eligibility/signing, outbox, RabbitMQ, worker timers
  src/api             Axum routes (the executable route inventory), extractors, middleware
  src/bin             facilityos-api, facilityos-worker, facilityos-migrate, facilityos-bootstrap,
                      facilityos-seed-demo (synthetic fixture), facilityos-contract (contract tooling)
  schema              frozen head snapshots (fos_control_0003 / fos_tenant_0014) and, in
                      schema/chain, the frozen SQL of every revision of the preserved history
  tests               Rust integration suites, reference parity and additive Rust capabilities

Configuration

Use the retained FACILITYOS_* variables (.env.example in this directory for direct
Rust execution; root .env.example for Compose). Copy the appropriate template to
private .env, configure its empty values and keep credentials out of Git.
SQLAlchemy URLs (postgresql+asyncpg://) are accepted. Additional runtime settings:
FACILITYOS_BIND (default 0.0.0.0:8021), FACILITYOS_REQUEST_TIMEOUT_SECONDS (30),
FACILITYOS_CONTROL_POOL_SIZE (10) and FACILITYOS_TENANT_POOL_SIZE (5 per authority).

Commands (from this directory; the built binaries are in target/release)

  cargo build --release --locked --bins
  export PATH="$PWD/target/release:$PATH"
  facilityos-migrate --store control
  facilityos-migrate --store tenant --authority <operator-configured authority>
  facilityos-bootstrap --authority ... --facility <UUID> --admin-subject <UUID> \
      --admin-name ... --name ... --organization ... --country GH \
      --timezone Africa/Accra --registration-reference ... --operator ...
  facilityos-api
  facilityos-worker

facilityos-migrate applies the frozen head to an EMPTY database and stamps its revision.
A database already at the head is left alone. A database at an older revision of the same
store is upgraded through the preserved revision history (same identifiers and
alembic_version bookkeeping as the Alembic chain) in one transaction; --check reports
what is pending without changing anything. Anything else (tables without a revision, a
revision of the other store or one this release does not know, a revision that does not
match the schema) is refused and the database is left unchanged. No revision grants a
privilege or configures a clinical limit, and there is no downgrade. To add a schema
change, add the next revision to src/infrastructure/migrations.rs with a new frozen file
in schema/chain and regenerate the head snapshot; never edit an existing revision.

  facilityos-seed-demo --key-file NEW_KEY --web-env NEW_ENV_FILE
      Operator-only synthetic clinic for an isolated demo. Development/test settings and
      fos_demo_* databases only; refuses an existing authority, key or environment file;
      prints no token. Not shipped in the container image. Synthetic tokens and
      eligibility dates are fixtures, not workforce authentication or eligibility.
  facilityos-contract --root REPOSITORY_ROOT [--check]
      Verifies that the frozen OpenAPI baseline plus Rust extensions and route inventory are the same
      set of operations, keeps the document canonical and generates the TypeScript types
      (make contracts / make contracts-check). No database or network.

Verification

  FACILITYOS_TEST_DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/postgres cargo test --locked

The URL must be a disposable PostgreSQL server whose role may CREATE DATABASE. Every test
clones its own control and tenant databases from schema templates and drops them after.
Never point it at a clinical database. Lint: cargo fmt --check; cargo clippy -- -D warnings.

Container

  docker build -f backend/services/facilityos_core/Dockerfile -t medryon/core:local .

Run from the repository root. One image holds all four binaries (non-root, uid 10001).
Base Compose (infra/docker/compose.yml) uses this Rust image for API and worker
(make app-up). compose.rust.yml and make app-up-rust remain compatibility aliases. Never run the Python and Rust writers against one deployment at once.
