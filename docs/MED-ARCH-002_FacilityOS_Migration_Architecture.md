# MED-ARCH-002 — FacilityOS Migration Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1  
**Status:** Proposed — repository verification required  
**Parent:** MED-ARCH-001, Medryon Master Architecture

## 1. Purpose and scope

Evolve FacilityOS into Medryon incrementally, preserving clinical and operational behavior while introducing a Rust clinical kernel, governed intelligence, research, simulation, digital twins and scientific visualization. MedAPP remains a separate patient-facing application. MedMD is an experimental clinical intelligence harness, not an authoritative clinical record system.

This specification is an implementation planning baseline, not a verified inventory of FacilityOS. No repository, production database, deployment configuration or API implementation has been inspected. All target names, schemas and interfaces below are proposals. Do not infer that any legacy feature is implemented merely because it appears in this document.

## 2. Architectural invariants

- Preserve patient identity, clinical history, signed orders, provenance and audit records.
- Maintain essential care independently of AI, research and simulation availability.
- Maintain exactly one authoritative writer per clinical aggregate at any time.
- Never promote AI hypotheses or simulation outputs into observed clinical facts.
- Preserve institutional isolation and purpose-based access across migration boundaries.
- Do not perform destructive migration or production cutover without explicit approval, tested recovery and clinical acceptance.
- Preserve existing MedAPP contracts until consumers explicitly migrate.
- Prefer incremental extraction and modular deployment over premature microservices.

## 3. Discovery gate (mandatory before implementation)

Create `docs/migration/inventory.md` and record repository URL, branch, commit SHA, runtime versions, deployment topology, routes, schemas, migrations, jobs, external integrations, authentication, roles, tests, UI routes and operational dependencies. For each capability record implementation status (verified, partial, absent, unknown), source paths, owning domain, data dependencies, current behavior, target behavior, compatibility obligations and test evidence.

Inspect the actual database catalog using read-only credentials in an authorized environment. Record primary and foreign keys, constraints, indexes, triggers, sequences, volumes, nullability, encoding, timezone assumptions, soft deletes and orphan records. Never export identifiable patient data to developer environments or coding agents. Use synthetic or approved de-identified fixtures.

Capture baseline API contracts, error codes, pagination, authentication and workflow state transitions. Record known defects separately from intended behavior; do not silently preserve unsafe behavior or silently change it. Obtain clinical review for changes affecting care.

**Exit gate:** signed inventory, dependency graph, baseline tests, migration risk assessment, ownership matrix and approved first migration slice. Until then, coding agents may scaffold tests and discovery tools only.

## 4. Target architecture

```mermaid
flowchart TD
    U[Existing clients and Medryon UI] --> G[Compatibility gateway]
    A[MedAPP] --> G
    G --> L[Legacy FacilityOS modules]
    G --> R[Rust clinical kernel]
    L --> LD[(Legacy authoritative data)]
    R --> RD[(Migrated authoritative data)]
    LD --> C[Approved backfill and CDC]
    C --> RD
    R --> O[Transactional outbox]
    O --> E[Event transport]
    E --> P[Read projections]
    M[MedMD and intelligence] --> Q[Governed proposal interface]
    S[Simulation and digital twins] --> Q
    Q --> R
    R --> X[Authorized clinical context export]
    X --> H[Research and scientific compute]
    V[Scientific visualization] --> X
```

The gateway routes each aggregate to its current owner. CDC is a replication mechanism, not permission for two services to write the same aggregate. Research and simulation consume authorized snapshots and maintain separate state. The diagram is logical, not a mandatory deployment topology.

## 5. Capability preservation matrix

| Legacy scope to verify | Target domain | Preservation requirement |
|---|---|---|
| Facility onboarding and departments | Organization | Hierarchy, staff membership and privileges |
| Patient registration | Patient identity | Stable IDs and duplicate resolution history |
| Triage and observations | Nursing | Acuity, timestamps, authorship and queue state |
| Doctor consultation | Encounters | Notes, diagnoses, signatures and status |
| Digital prescription | Pharmacy | Medication, units, dose, signer and dispensing history |
| Internal transfers | Care coordination | Sending and receiving responsibility |
| Interfacility referrals | Care coordination | Consent, handover and acknowledgement |
| Emergency workflows | Emergency | Escalation, acuity and continuity of care |
| Department collaboration | Care teams | Membership, messages and access boundaries |
| Rural single-doctor workflows | Clinical workflow | Configurable role combinations without bypassing controls |
| MedAPP integration | Interoperability | Existing verified contracts and identity mapping |

All rows are expected scope from prior design discussions, not verified implementation status. Add discovered billing, diagnostics, scheduling, inpatient and other capabilities to this matrix before migration. New Medryon capabilities are additive and must not block legacy parity.

## 6. Domain and deployment strategy

Start with a Rust modular monolith using Axum, Tokio, SQLx and PostgreSQL as candidate technologies. Separate crates for organization, identity-policy, patient-state, encounters, nursing, pharmacy, care-coordination, audit, interoperability and clinical-workflow. Enforce domain interfaces rather than cross-module table mutation. Extract independently deployed services only when scaling, isolation, regulatory or operational requirements justify it.

Use Python and specialized scientific runtimes for intelligence and numerical computing. A transactional outbox is sufficient initially; Kafka and durable workflow infrastructure are optional later decisions. Existing legacy technology must be discovered, not assumed.

## 7. Ownership and migration state machine

```mermaid
stateDiagram-v2
    [*] --> Inventoried
    Inventoried --> Backfilled
    Backfilled --> ShadowValidated
    ShadowValidated --> CutoverReady
    CutoverReady --> TargetOwned
    TargetOwned --> Stabilized
    Stabilized --> LegacyRetired
    ShadowValidated --> Backfilled: reconciliation failure
    CutoverReady --> ShadowValidated: gate failure
    TargetOwned --> Recovery: incident
    Recovery --> TargetOwned: forward repair
    Recovery --> LegacyOwned: verified reverse migration
```

Maintain an ownership registry keyed by tenant, facility where appropriate, domain and migration cohort. Include owner, epoch, migration status, checkpoint, approval reference and update time. Fence stale writers using ownership epochs enforced at the write boundary. During cutover drain in-flight writes, stop legacy writes for the cohort, catch up replication, reconcile, switch ownership and routing, then resume writes. Fail closed on ambiguous ownership; invoke approved clinical downtime procedures when needed.

## 8. Data migration contracts

Illustrative PostgreSQL schema; adapt after discovery. These tables hold migration metadata, not clinical content.

```sql
CREATE TABLE migration_identity_map (
  tenant_id uuid NOT NULL,
  source_system text NOT NULL,
  entity_type text NOT NULL,
  legacy_id text NOT NULL,
  target_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, source_system, entity_type, legacy_id)
);
CREATE TABLE migration_checkpoint (
  migration_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  domain text NOT NULL,
  source_position text NOT NULL,
  mapping_version text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

Preserve source identifiers and maintain explicit mappings. Never merge patients automatically based on names alone. Preserve original timestamps, timezone context, clinical codes, units, author, signature references and correction history. Store original signed artifacts where required; do not claim transformed documents retain their original cryptographic signatures. Preserve unknown values rather than inventing defaults. Quarantine ambiguous records with restricted access and accountable resolution.

### Backfill and replication

1. Take a consistent source snapshot and record the matching change-log position.
2. Transform using versioned, deterministic mappings; load in dependency order.
3. Replay changes from the checkpoint, including deletes and corrections according to retention policy.
4. Deduplicate by source event identity; enforce ordering per aggregate and detect gaps.
5. Reconcile counts, canonical field hashes, relationships and clinically meaningful values.
6. Repeat safely after interruption; advance checkpoints only after durable application.

If CDC is unavailable, use an approved bounded downtime export/import strategy. Never assume timestamps alone provide a reliable change log.

## 9. API compatibility and events

Capture actual legacy routes before designing adapters. Preserve response semantics, authentication, pagination and idempotency. Introduce versioned target APIs behind the gateway. Example internal command (not a verified legacy endpoint):

```json
{
  "command_id": "uuid",
  "tenant_id": "uuid",
  "aggregate_id": "uuid",
  "expected_version": 12,
  "ownership_epoch": 3,
  "action": "encounter.complete"
}
```

Actor identity and authorization must be derived from verified credentials, not trusted request fields. Reject stale versions, invalid transitions and unauthorized actions. Bind idempotency keys to actor, tenant, operation and payload; replay the original result for matching requests.

Example event envelope:

```json
{
  "event_id": "uuid",
  "event_type": "clinical.encounter.completed.v1",
  "tenant_id": "uuid",
  "aggregate_id": "uuid",
  "aggregate_version": 13,
  "occurred_at": "RFC3339 timestamp",
  "correlation_id": "uuid",
  "payload": {"encounter_id": "uuid"}
}
```

Publish through the transactional outbox after clinical commit. Consumers must tolerate duplicate delivery and detect version gaps. Avoid sensitive clinical content in general event streams. Version schemas and test compatibility. Use FHIR mappings at interoperability boundaries where appropriate; do not assume legacy data already conforms.

## 10. Clinical workflow migration

Migrate state machines, not just rows. Verify active encounters, triage queues, unsigned notes, medication orders, pending results, transfers and escalations. Preserve task ownership and deadlines. Example encounter lifecycle: registered → triaged (when required) → in progress → completed → amended through a new version. Actual transitions must be verified; emergencies and direct consultations may bypass triage. Transfers require receiving-team acknowledgement and explicit responsibility handover. Do not automatically repeat orders, dispense medications or resend external notifications during replay.

## 11. Advanced Medryon integration boundaries

| Capability | Migration-era contract |
|---|---|
| MedMD | Authorized versioned patient snapshots; typed proposals; clinician review |
| Simulation | Immutable experiment inputs, model/solver version, uncertainty, intended-use classification |
| Digital twins | Derived patient models with source lineage and calibration status |
| Visualization | Observed, reconstructed, reference, simulated or hypothetical labels |
| Research | Approved datasets, separate identity/access scope and reproducible experiments |

No scientific workload may write directly to clinical tables. Clinical adoption of a result requires an approved intended use, validation and an authorized clinical action. Experimental models remain isolated from treatment execution. Essential care must not wait for scientific compute.

## 12. UI/UX transition

Preserve familiar clinical tasks while introducing the Medryon shell progressively. Use role-aware navigation, patient context headers, persistent safety alerts, work queues, draft recovery and clear ownership of tasks. Maintain deep links or explicit redirects for existing routes. Show data freshness and unavailable capabilities without implying a patient has no records. Use accessible labels alongside status colors. Support low-bandwidth operation and approved downtime workflows; do not permit uncontrolled offline prescribing or conflicting clinical writes.

Validate with rural single-practitioner, nursing, specialist, pharmacy and facility administrator scenarios. Test keyboard navigation, screen readers, wrong-patient prevention, interruptions, session expiry and concurrent editing. Simulation Studio and research workspaces are introduced separately from essential care workflows.

## 13. Security and clinical safety

Enforce tenant scope in application and data access layers; test cross-tenant denial. Revalidate authorization on every clinical command. Preserve consent, emergency break-glass records, signatures and audit history. Encrypt transport, storage and backups; restrict migration credentials and rotate them after use. Keep PHI out of logs, traces, test fixtures and unapproved model providers. Use approved retention and deletion policies for temporary copies. Review Ghana data protection obligations and other applicable jurisdictional requirements with qualified advisors. Architecture alone does not establish compliance.

Maintain a hazard register covering wrong-patient mapping, missing allergies, duplicated medication orders, stale results, lost transfers, unauthorized disclosure and unavailable emergency workflows. Each hazard requires mitigation, verification evidence, accountable owner and residual-risk approval.

## 14. Verification and acceptance

| Gate | Required evidence |
|---|---|
| Contract parity | Verified legacy consumer tests pass or approved documented changes |
| Data integrity | Zero unexplained discrepancies in migrated clinical records; no orphan references |
| Medication safety | Exact preservation of clinically significant medication fields; no duplicate execution |
| Authorization | Cross-tenant and unauthorized access tests deny correctly |
| Workflow continuity | Active tasks and responsibility handovers preserved |
| Resilience | Tested restart, replay, failover and downtime procedures |
| Performance | Agreed latency and throughput budgets met under representative load |
| Recovery | Tested restore and recovery within institution-approved RPO/RTO |
| Clinical acceptance | Authorized clinical reviewers approve representative scenarios |

Run unit, integration, contract, migration, property-based, concurrency, security and end-to-end tests. Shadow reads compare normalized outputs without causing external side effects. Use synthetic clinical cases and approved representative datasets. Record every exception and obtain explicit approval; do not treat aggregate counts as proof of clinical equivalence.

## 15. Cutover and rollback runbook

**Before:** approve cohort and maintenance window; notify staff; confirm downtime procedures, backup restore test, monitoring, source checkpoint, reconciliation and named incident commander. Define measurable abort criteria and escalation contacts.

**During:** fence legacy writes; drain transactions; replay final changes; reconcile critical records; atomically update ownership; route traffic; run smoke tests; monitor clinical queues and errors. If gates fail before new writes, restore legacy routing and ownership after verification.

**After target writes:** routing back alone is unsafe. Prefer forward repair; reverse migration requires a tested mapping of all new writes, reconciliation, fencing and clinical approval. Preserve every post-cutover clinical action. If safe recovery cannot be established, invoke downtime procedures and incident response. Do not restore an old snapshot over new clinical records.

Retire legacy modules only after the approved stabilization period, audit retention verification, consumer migration and recovery sign-off.

## 16. Observability and operational readiness

Monitor replication lag, reconciliation mismatches, rejected ownership epochs, outbox backlog, duplicate commands, failed transitions, queue age, authorization denials and clinical availability. Use correlation IDs without exposing patient details. Define alert thresholds from measured baseline and clinical impact; do not invent production SLOs. Assign operational and clinical escalation owners before pilot deployment.

## 17. Engineering work packages

| ID | Work package | Dependency | Deliverable |
|---|---|---|---|
| MIG-001 | Repository and database discovery | Access | Verified inventory and baseline |
| MIG-002 | Contract and workflow regression suite | 001 | Golden behavior tests |
| MIG-003 | Identity and ownership foundations | 001 | Tenant-scoped mappings and fencing |
| MIG-004 | Rust kernel and compatibility gateway | 002–003 | Tested target interfaces |
| MIG-005 | Backfill and replication tooling | 003–004 | Restartable migration pipeline |
| MIG-006 | First low-risk migration slice | 005 | Shadow parity report |
| MIG-007 | Clinical workflow migration | 006 | Verified clinical domain parity |
| MIG-008 | Medryon experience integration | 004, 007 | Role-based workflows |
| MIG-009 | Advanced capability contracts | 004 | Governed scientific interfaces |
| MIG-010 | Pilot cutover and stabilization | 007–009 | Clinical and operational acceptance |
| MIG-011 | Legacy retirement | 010 | Approved archival and retirement |

Select the first slice after dependency analysis; a read-only organizational directory is a candidate, not a final decision. Do not start with high-risk prescribing or emergency workflows.

## 18. Coding-agent execution rules

Read MED-ARCH-001 and this specification. Inspect the actual repository and record the commit before changes. Produce the discovery inventory, tests and proposed ADRs first. Use existing project conventions unless a change is approved. Implement one bounded work package per reviewable change. Do not create speculative services, rename existing APIs, access production PHI, run destructive migrations or deploy to production without explicit authorization. Report changed files, test commands and results, unresolved risks, deviations and rollback implications. Mark unimplemented capabilities accurately.

## 19. Architecture decision register

| Decision | Status |
|---|---|
| Incremental migration with single authoritative writer | Proposed baseline |
| Rust modular clinical kernel | Proposed, aligned with existing direction |
| PostgreSQL/Axum/SQLx | Candidate pending repository review |
| Compatibility gateway and transactional outbox | Proposed |
| CDC implementation and event transport | Open |
| Deployment topology, tenant partitioning and RPO/RTO | Open |
| First migration cohort and clinical reviewers | Open |
| UI framework and exact legacy route mappings | Open |

## 20. Definition of done and next specification

Migration is complete only when verified legacy capabilities are preserved or explicitly retired, clinical data and audit lineage are reconciled, consumers are migrated, recovery is tested, clinical safety gates are approved and legacy ownership is retired without losing required records. New Medryon scientific capabilities have independent validation and release gates.

Next: **MED-ARCH-003 — Clinical Operating Kernel**, defining aggregate ownership, patient identity, clinical state, transactions, authorization, event contracts and clinical safety invariants. Repository-specific implementation remains blocked until MIG-001 is completed.
