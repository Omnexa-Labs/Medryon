# ADR 0028 — Reconciled FacilityOS system design and capability-gated migration

- **Date:** 2026-10-04
- **Status:** Selected for the system-design baseline requested by the owner; application implementation has not begun. Clinical/legal/provider and deployment approvals remain separate.
- **Supersedes for future FacilityOS design:** [proposed ADR 0021](0021-facility-product-line.md), including mandatory reuse of HMS as the clinical core and blanket offline deferral. Existing HMS/PMS runtime behavior is unchanged.
- **Preserves:** [ADR 0001](0001-microservices-from-day-1.md)'s service/API/event ownership; [ADR 0023](0023-agent-platform-architecture.md)'s governed runtime/MIL and source/claim validation; [ADR 0027](0027-live-family-care-authority.md)'s PatientProfile and live delegated authority.
- **Normative package:** [FacilityOS design baseline](../architecture/facilityos/README.md).

## Context

Partner Network, AI-First Clinical OS and Master Plan describe complementary functional targets but disagree on release sequence, initial scope, offline timing and implied ownership. The Master Plan adds workforce/duty/collaboration/flow/responsibility and hospital safety requirements. Current HMS uses a mutable Visit with one doctor and weak clinical associations; PMS contains substantial useful operations that need clinical qualification. The owner requested reconciliation first, justified architectural choices second, and no immediate application build.

## Decision

Commit a reconciled functional specification first, including all 372 source sections, 46 requirement families, 18 invariants and separate practitioner/clinic/pharmacy/connected/rural/hospital release profiles. It was committed as `3c8d0ad` before the architecture. The three input blueprints remain unchanged historical references.

Select a new cohesive FacilityOS clinical core and role workspace within the existing MedAPP service platform. Adopt suitable PMS/EHR/administrative behavior after qualification; replace the current HMS clinical semantics. Use explicit tenant/regional trust boundaries and a single authority per aggregate/capability. Native clinical/pharmacy invariants use local transactions. External owners use typed, authenticated, idempotent protocols with persistent uncertain-outcome reconciliation.

Choose durable PostgreSQL workflow/receipts/outbox/inbox/timers, distinct Visit/Encounter/parallel activities, scoped responsibility, immutable reviewed signing/amendments, global medication allocation authority, owned result closure and cross-origin receiving responsibility receipts. Choose one governed existing AI/MIL with draft-versus-execution boundaries. First exchange baseline is pinned FHIR R4, with other protocol/profile support driven by real capability contracts. Cloud and managed edge have explicit different authority/failure profiles and no silent multi-master promotion.

EHR/Health Memory remains the authoritative MedAPP portable record and snapshot source for its facts; FacilityOS/external HIS owns its originating local chart. Facility-origin facts enter EHR through authorized provenance/version-preserving interfaces. MIL projections are rebuildable and never become the writer of either origin. Local treatment authority does not replace platform live delegated-care authorization for remote/patient disclosure.

Full requirements, ownership and decisions D01–D30, target contracts and acceptance gates G01–G30 are documented in the normative package. Clinical safety/downtime prerequisites precede their dependent releases. Provider/payment/clinical policy choices are not invented by this ADR.

## Consequences

This is a documentation/design change. No new service, portal, migration, dependency upgrade or production operation is created. Implementation starts with executable contracts and one manual clinical journey after baseline/slice review, then progresses by profile gates rather than source phase numbers.

Retirement of our legacy standalone HMS/PMS is per facility after functional parity, source-preserving import, quantity/finance/open-work reconciliation and explicit write fencing. Mature external partner systems may remain external indefinitely. A blind rollback after new physical/clinical actions is unsafe; recovery needs forward correction or a reconciled ownership transition.

Database fleet operations, external supply availability, offline credential freshness and transfer overlap are deliberate costs, with alternatives and reopening criteria in the decision register. No benchmark, legally sufficient signature, clinical policy approval, SaMD permission, production-cluster readiness or measured clinician work saving is claimed.
