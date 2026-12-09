# Medryon

Medryon is a configurable hospital operating system, designed from a comprehensive
hospital down to smaller institutions. Departments and services are configured by
the institution. Staff enter their approved, assigned workspaces; an account role
alone does not grant clinical authority or access to another department.

**Backend: Rust/Axum. Web and tablet: React with Next.js and TypeScript. Python is
reserved for MedMD agent development; MedMD architecture and implementation are
deferred.** Medryon's APIs, workers, migrations, synthetic seeding and contract
tooling belong to the Rust core. The retained Python service is historical
compatibility reference material, not the current runtime.

Repository: [Omnexa-Labs/Medryon](https://github.com/Omnexa-Labs/Medryon).
FacilityOS is the former product name.

## Start with the prototype

![Medryon institution overview — synthetic design prototype](docs/design/prototype/2026-12-06/previews/institution-overview.jpg)

The [connected hospital prototype](docs/design/prototype/2026-12-06/README.txt)
contains 47 views, 18 workflow families and five institution configurations.
After cloning this repository, open
`docs/design/prototype/2026-12-06/index.html` in a browser. Select **Journey guide →
Prepare whole-hospital walkthrough** to begin with labelled synthetic data.
GitHub displays the HTML source; download/clone it to run the prototype.

The committed HTML is self-contained and works offline without installing a
backend. Its React source, fonts/licence, concepts and connected wireframes are
included. It uses local browser storage and simulated permissions. It is a design
review prototype, not a production clinical system or a validated offline care
application. MedMD is excluded.

For an optional loopback preview, rebuilding or model checks:

```sh
make prototype-serve   # http://127.0.0.1:4176; Ctrl-C to stop
make prototype-build  # requires make install-frontend
make test-prototype
```

## Current implementation

The production code includes outpatient registration, triage, charting,
documentation/signing, laboratory results, prescribing and bounded same-facility
care transfers. The whole-hospital prototype covers a broader intended system.
Institution/workforce restructuring, specialist workflows, finance, scientific
capabilities and other prototype areas are not all connected to production APIs.

Read the [current implementation status](docs/IMPLEMENTATION_STATUS.txt),
[documentation index](docs/README.txt) and
[latest workflow delivery evidence](docs/delivery/07_CONNECTED_HOSPITAL_PROTOTYPE_2026-12-09.txt).
Independent workforce identity, clinical acceptance, physical-tablet acceptance,
validated clinical offline operation and a full production release remain open.
The existing MedAPP identity adapter is an explicitly configured external
integration. A synthetic sign-in is not independent authentication or professional
eligibility approval.

## Development setup

Use Node.js 22, npm and a stable Rust toolchain with Cargo, rustfmt and Clippy.
PostgreSQL 16 and Docker Compose are used for integration tests and the isolated
demo. Install dependencies inside this checkout using its committed lockfiles.
Do not use a sibling MedAPP checkout or its environment.

The current Cargo manifest uses **edition 2021**, with a declared minimum Rust
version of 1.85. The current local verification toolchain is recorded in delivery
evidence. There is no Rust 2025 edition: [Rust 2024 was released with Rust
1.85.0](https://doc.rust-lang.org/edition-guide/rust-2024/index.html). An edition
migration requires its own code checks; this documentation update does not claim
one or change dependency versions.

```sh
git clone https://github.com/Omnexa-Labs/Medryon.git
cd Medryon
make install          # locked Rust + Node dependencies; no Python install
make check            # Rust, web/portal/types and contract checks
make test             # Rust + web/portal + prototype; see database requirement below
make build            # Rust binaries + portal + production web bundle
```

Run heavy checks serially on memory-constrained machines. For Rust builds, use
`CARGO_BUILD_JOBS=1`; do not overlap full Rust and web builds. All test commands
run in the foreground. Passing selected tests does not establish clinical release
acceptance.

Rust integration tests require `FACILITYOS_TEST_DATABASE_URL` pointing to a
**disposable** PostgreSQL server with a role allowed to create databases. Tests
create/drop isolated control and tenant databases. Never use a clinical database;
ordinary runtime roles must not have CREATEDB. Integration tests fail if this
variable is absent; running only database-free tests is not full verification.

## Synthetic demo and configured runtime

Inspect existing services before starting another.

```sh
make demo-up      # isolated PostgreSQL/RabbitMQ, Rust API/worker and React workspace
make demo-status # prints the actual loopback URL and owned resources
make demo-down   # removes only this demo's data, generated keys and credentials
```

The demo selects free loopback ports and stores private state in ignored `.demo/`.
It never edits the web application's `.env.local`. Use only synthetic data.

For an operator-configured local stack, copy `.env.example` to private `.env` and
configure the authority, tenant databases and external identity adapter. The
default Compose API/worker now use Rust:

```sh
make infra-up
make migrate-control
make migrate-tenant AUTHORITY=operator-configured-authority
make app-up
```

Tenant provisioning and authority mapping must exist before a tenant upgrade.
The Rust migrator preserves historical revision IDs and refuses unknown states;
no migration grants clinical privileges. Default host ports are 5545 for
PostgreSQL, 8021 for the API and 3005 for the web workspace. Signing keys are
operator-mounted API secrets; never copy them into Git or mount them in the worker
or web service. Never run two implementations as writers of one deployment.

```sh
docker build -f backend/services/facilityos_core/Dockerfile -t medryon/core:local .
docker build -f frontend/facilityos_web/Dockerfile -t medryon/workspace:local .
```

These commands build local images; they do not publish or deploy them.

## Repository map

| Location | Current purpose |
| --- | --- |
| `backend/services/facilityos_core/` | Medryon Rust/Axum API, worker, migration/bootstrap/seed/contract CLIs |
| `frontend/facilityos_web/` | Medryon React/Next.js web and tablet workspace and server-side session adapter |
| `packages/portal-server/` | Repository-owned TypeScript session and HTTP helpers |
| `packages/clients/typescript/` | Generated API types from the baseline plus Rust extensions |
| `packages/openapi/` | Frozen API baseline and additive Rust-owned operations |
| `docs/design/` | Current hospital blueprint, workflows, wireframes and connected prototype |
| `docs/delivery/` | Dated delivery plans, actual evidence and limitations |
| `docs/architecture/` | Architecture decisions, including superseding Rust decisions |
| `backend/services/facilityos_service/`, `backend/shared/` | Frozen Python reference, original Alembic history and reference tests |
| `docs/extraction/`, `docs/advance_docs/`, `docs/architecture/facilityos/` | Historical source and provenance; not current setup instructions |

Internal `facilityos_*` paths, executable/package names, `FACILITYOS_*`
configuration, API paths and database/revision identifiers are retained for
compatibility. They do not make FacilityOS the product name. Renaming these
identifiers requires a coordinated compatibility migration; blindly replacing
them would break existing installations and evidence.

Historical Python checks are explicitly separate: `make install-reference`,
`make check-reference`, `make test-reference` (Python 3.12 and uv required).
They support the frozen reference only and are not a second Medryon backend.
The reference CI job is labelled accordingly. New Medryon application features
must be implemented in Rust and React; Python agent work belongs to the separately
planned MedMD architecture.
