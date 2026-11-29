# MED-ARCH-003 — Clinical Operating Kernel

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001, MED-ARCH-002  
**Audience:** Platform engineers, clinical informaticians, security engineers and coding agents

## 1. Purpose and scope

The clinical operating kernel is the authoritative transactional foundation of Medryon. It preserves FacilityOS clinical capabilities while exposing governed contracts to departments, MedMD, simulation, digital twins, visualization, research and MedAPP. It is not an AI reasoning engine or scientific solver. This specification follows the master and migration documents; the actual FacilityOS repository has not been inspected. All schemas, routes and technology choices are target proposals, not verified legacy contracts.

## 2. Architectural invariants

- Essential clinical care remains operational independently of AI and scientific compute.
- Every clinical aggregate has one authoritative writer, including during migration.
- Observations, reported information, hypotheses, signed assessments and simulated outcomes have distinct semantics and provenance.
- No model, researcher or simulation worker can directly mutate authoritative clinical records.
- All access is scoped by institution, patient relationship, purpose, role and applicable consent or other lawful authority.
- Signed records are corrected through traceable amendments, not silent replacement.
- Clinical state changes and their durable event records commit atomically.
- Clinical safety rules are versioned, reviewed and enforceable outside foundation models.

## 3. Logical architecture

```mermaid
flowchart TD
 UI[Clinical workspaces] --> G[API and identity gateway]
 APP[MedAPP] --> G
 G --> P[Policy enforcement]
 P --> K[Clinical command and query interfaces]
 K --> D[Domain modules]
 D --> S[Safety and invariant checks]
 S --> DB[(Authoritative PostgreSQL)]
 DB --> O[Transactional outbox]
 O --> E[Event transport and projections]
 M[MedMD] --> Q[Proposal gateway]
 T[Digital twins and simulation] --> Q
 Q --> R[Clinician review]
 R --> K
 K --> X[Authorized snapshot service]
 X --> M
 X --> T
 X --> V[Visualization]
 X --> H[Research export boundary]
```

Policy checks apply to all paths, including snapshots and event consumption. The diagram is logical; initial deployment may be a modular Rust application with a separate intelligence runtime.

## 4. Domain ownership

| Module | Owns | Does not own |
|---|---|---|
| Patient identity | Local identifiers, identity links, merge history | Clinical diagnosis |
| Encounter | Encounter lifecycle, participants, location | Orders and results |
| Clinical record | Observations, assessments, allergies, conditions, amendments | Raw imaging pixels |
| Orders | Order intent, authorization, cancellation | Laboratory execution |
| Results | Result versions, verification, acknowledgement | Diagnostic hypotheses |
| Medication | Prescriptions, reconciliation, administration records | Drug simulation |
| Care coordination | Care plans, tasks, referrals, transfers | External facility records |
| Workflow | Durable process state, deadlines, escalation | Clinical facts |
| Policy and consent | Authorization decisions and policy versions | Clinical content |
| Provenance and audit | Access and mutation evidence | Business workflow state |
| Proposal gateway | AI and simulation proposals, review state | Autonomous clinical execution |
| Snapshot service | Immutable context manifests | Scientific model state |

Department modules extend the kernel through typed contracts and approved templates, not direct cross-module table writes. Detailed specialty workflows belong to later specifications.

## 5. Identity and institutional context

Use opaque internal identifiers; never use national IDs, names or telephone numbers as primary keys. Maintain identifier issuer, type, value, validity and verification status. Cross-institution identity matching requires authorized linkage, not global unrestricted search. Ambiguous matches enter a manual reconciliation queue. Merges preserve source identifiers, references and an auditable reversible linkage where feasible; never silently combine incompatible records.

Each command carries authenticated actor, organization, facility, purpose, request ID and patient context. Server derives privileges from trusted identity and policy data, not client claims. A practitioner may hold multiple scoped appointments. A single rural clinician can perform multiple permitted roles without bypassing required review policies.

## 6. Clinical state and provenance

Maintain a longitudinal patient view assembled from authoritative domain records. Do not make the entire patient chart a single mutable aggregate. Encounter, order, result and medication records have independent versions to reduce contention. A snapshot manifest records exact source versions, observation times, generation time, completeness and authorization scope. Late-arriving results update subsequent snapshots without rewriting earlier ones.

| Information class | Example | Authority |
|---|---|---|
| Reported | Patient describes symptoms | Reporter attribution |
| Observed | Measured blood pressure | Device or clinician provenance |
| Assessed | Clinician documents differential | Signed clinician assessment |
| Confirmed | Clinician records established diagnosis | Authorized clinical record |
| Proposed | MedMD suggests hypothesis | Non-authoritative proposal |
| Simulated | Predicted physiological response | Scientific artifact only |
| Reconstructed | Segmented anatomy from imaging | Derived artifact with source links |

Every clinical datum carries subject, author/source, effective time, recorded time, status, units where relevant, terminology version, provenance and correction linkage. Missing, unknown, not measured and negative findings are distinct. Store original values alongside normalized values; never silently convert ambiguous units.

## 7. Proposed persistence model

PostgreSQL is the proposed transactional store. The following is a logical schema, not an executable migration. Use composite tenant-scoped foreign keys, unique constraints, explicit status checks and version columns. Tenant isolation must also be enforced in application authorization; database row-level security is defense in depth. Avoid privileged runtime roles that bypass isolation.

| Relation | Essential fields beyond tenant_id and id |
|---|---|
| patients | status, version, created_at |
| patient_identifiers | patient_id, issuer, type, value, verification_status, valid_period |
| patient_identity_links | source_patient_id, target_patient_id, decision_id, status |
| encounters | patient_id, facility_id, type, status, start_at, end_at, version |
| encounter_participants | encounter_id, practitioner_id, role, period |
| observations | patient_id, encounter_id, code_system, code, value_type, value, unit, effective_at, status, provenance_id |
| assessments | patient_id, encounter_id, author_id, clinical_status, verification_status, content, version |
| allergies | patient_id, substance_code, reaction, verification_status, version |
| clinical_orders | patient_id, encounter_id, order_type, intent, status, requester_id, authorization_id, version |
| result_versions | order_id, patient_id, result_code, value, unit, status, predecessor_id, verifier_id |
| medication_requests | order_id, medication_code, dosage_structure, route, timing, version |
| medication_administrations | request_id, performer_id, actual_time, actual_dose, status |
| care_tasks | patient_id, encounter_id, assignee_id, due_at, status, version |
| referrals | patient_id, source_facility_id, destination_reference, status, version |
| transfers | patient_id, sending_context, receiving_context, handoff_status, version |
| clinical_proposals | patient_id, snapshot_id, producer_id, model_version, proposal_type, payload_ref, status, expires_at |
| proposal_reviews | proposal_id, reviewer_id, decision, rationale, reviewed_at |
| snapshot_manifests | patient_id, purpose, source_versions, generated_at, expiry_at, policy_version |
| provenance_records | actor_id, source_ref, transformation, recorded_at |
| authorization_records | actor_id, action, policy_version, decision, context_hash |
| outbox_events | aggregate_type, aggregate_id, aggregate_version, event_type, payload, published_at |
| idempotency_records | actor_scope, operation, key, request_hash, response_ref, expiry_at |
| audit_events | actor_id, action, resource_ref, purpose, outcome, correlation_id, occurred_at |

Use encrypted object storage for large artifacts and immutable version references for signed documentation. Index patient timelines by tenant, patient and effective time; index work queues by facility, status and due time. Validate indexes with realistic workload tests. Define retention per jurisdiction and record class; never apply generic automatic deletion to signed clinical records.

## 8. Clinical command processing

1. Authenticate actor and establish tenant and patient scope.
2. Validate typed input, units, terminology and required clinical context.
3. Evaluate authorization and consent or lawful authority.
4. Load current aggregate version and relevant safety context.
5. Enforce domain transition rules and reviewed clinical safety policies.
6. Commit state, provenance, authorization evidence and outbox event in one transaction.
7. Return committed version and correlation ID; asynchronously update projections.

Use optimistic concurrency for ordinary updates and explicit locking or serializable transactions for cross-record invariants where necessary. Re-evaluate safety-sensitive dependencies at commit. Retry transient conflicts only when safe; never blindly retry external side effects. Idempotency keys are scoped to actor/tenant/operation; same key with different payload returns conflict. Signed actions require identity-bound attestation and an immutable payload hash.

## 9. State machines

```mermaid
stateDiagram-v2
 [*] --> Planned
 Planned --> Arrived
 Planned --> Cancelled
 Arrived --> InProgress
 InProgress --> OnHold
 OnHold --> InProgress
 InProgress --> Completed
 InProgress --> Discontinued
 Completed --> [*]
 Cancelled --> [*]
 Discontinued --> [*]
```

Emergency encounters may begin directly in progress under approved policy. Triage is an independent task, not a universal prerequisite. Encounter completion does not imply all results have arrived; pending results retain explicit ownership and follow-up tasks.

| Aggregate | Allowed lifecycle (simplified) |
|---|---|
| Order | draft → authorized → accepted → in progress → completed; cancellation or failure with explicit reason |
| Result | preliminary → verified → amended/corrected; acknowledgement tracked separately |
| Prescription | draft → signed → active → completed/discontinued; dispensing and administration tracked separately |
| Referral | requested → accepted/declined → scheduled → completed; cancellation supported |
| Transfer | requested → accepted → handoff initiated → received → reconciled; exceptions explicitly recorded |
| Proposal | submitted → validated → review pending → accepted/rejected/expired; acceptance is not execution |

Each transition requires a defined actor, preconditions, side effects, audit event and failure behavior. Invalid transitions return conflict. Corrections and exceptional transitions require reason and appropriate authority. Detailed workflow tables require clinician approval.

## 10. API contracts

Target internal Rust interfaces and external REST contracts; FHIR mappings are handled by interoperability adapters. Preserve verified FacilityOS routes through compatibility adapters. Illustrative endpoints:

| Method and path | Purpose |
|---|---|
| POST /v1/patients | Register patient |
| GET /v1/patients/{id}/timeline | Authorized paginated longitudinal view |
| POST /v1/encounters | Create encounter |
| POST /v1/encounters/{id}/transitions | Explicit lifecycle command |
| POST /v1/encounters/{id}/observations | Record clinical observation |
| POST /v1/orders | Create order intent |
| POST /v1/orders/{id}/authorize | Sign and authorize order |
| POST /v1/orders/{id}/results | Submit result version |
| POST /v1/results/{id}/acknowledge | Record review acknowledgement |
| POST /v1/patients/{id}/snapshots | Create purpose-scoped snapshot |
| POST /v1/proposals | Submit governed intelligence proposal |
| POST /v1/proposals/{id}/reviews | Record clinician decision |
| POST /v1/transfers | Initiate transfer workflow |

Example command (synthetic identifiers):

```json
{
  "expected_version": 3,
  "transition": "completed",
  "reason": "consultation concluded",
  "pending_followup_task_ids": ["task-demo-01"]
}
```

Use `Idempotency-Key` for mutation retries and expected version or `If-Match` for concurrency. Return 401 for unauthenticated, 403 or privacy-preserving 404 for unauthorized, 409 for conflict, 422 for invalid clinical input and 503 for unavailable mandatory dependencies. Never expose PHI in error logs. Publish OpenAPI and contract tests before integration.

## 11. Event architecture

Use a transactional outbox with at-least-once delivery. Consumers deduplicate by event ID and track aggregate versions; gaps trigger reconciliation. Ordering is per aggregate, not globally guaranteed. Keep event payloads minimal and purpose-scoped; use authorized references instead of broadcasting full charts.

```json
{
  "event_id": "evt-demo-01",
  "event_type": "clinical.result.verified.v1",
  "tenant_id": "tenant-demo",
  "aggregate_type": "result",
  "aggregate_id": "result-demo",
  "aggregate_version": 2,
  "occurred_at": "2026-11-28T12:00:00Z",
  "correlation_id": "request-demo",
  "schema_version": 1,
  "payload": {"result_ref": "result-demo"}
}
```

Initial event catalogue: patient.registered, patient.identity_linked, encounter.started, encounter.completed, observation.recorded, order.authorized, order.cancelled, result.verified, result.corrected, result.acknowledged, medication.prescribed, medication.administered, referral.accepted, transfer.received, proposal.reviewed, consent.changed. Each event requires schema ownership, compatibility tests and retention policy. Kafka is optional initially; a durable outbox worker suffices until scale warrants it.

## 12. Workflow and clinical safety

Separate workflow orchestration from clinical aggregate state. Workflows issue idempotent commands and react to committed events. Support durable timers, parallel tasks, escalation, delegation, reassignment and human review. Persist process version and correlation IDs. A failed orchestration step cannot undo a performed clinical procedure; use explicit reconciliation or clinically appropriate compensating actions.

Safety rules include patient identity verification, allergy and medication checks, required order fields, authorization, result acknowledgement and stale-context detection. Rule content and severity require clinical governance; not all warnings are hard stops. Overrides require permitted actor, rationale and audit. Critical result notifications require acknowledgement, escalation and alternate delivery when unavailable. Emergency care must not wait for AI, simulation or research jobs.

## 13. MedMD and simulation integration

```mermaid
sequenceDiagram
 participant C as Clinician
 participant K as Kernel
 participant M as MedMD
 participant S as Simulation
 C->>K: Request authorized investigation snapshot
 K-->>M: Scoped versioned snapshot
 M->>S: Request permitted scientific experiment
 S-->>M: Artifact, model version, uncertainty
 M->>K: Submit non-authoritative proposal
 K-->>C: Review proposal and evidence
 C->>K: Record review decision
 C->>K: Separate authorized clinical command
 K->>K: Revalidate current state and commit
```

Proposal schema includes snapshot ID, producer and model versions, intended use, evidence references, assumptions, uncertainty, limitations, requested action, expiry and artifact references. Reject missing provenance, prohibited intended use, unauthorized patient scope or malformed output. Mark proposals stale when material source versions change; require re-evaluation before clinical action. Acceptance never directly creates a prescription or procedure order.

Digital twins maintain their own computational state and calibration history. They consume authorized snapshots and may return derived artifacts. Simulation runs record solver version, model, parameters, boundary conditions, input hashes, numerical convergence and validation status. Research-only models are excluded from clinical decision workflows unless separately approved for that intended use.

Visualization artifacts carry observed/reconstructed/reference/simulated/hypothetical classification, source references, segmentation provenance and verification status. A pericardial effusion illustration based on symptoms alone is hypothetical, not patient anatomy. Patient-specific reconstruction requires suitable imaging and review. Simulation cannot establish medication safety or replace urgent clinical assessment.

## 14. Research and MedAPP boundaries

Research receives approved, minimized datasets through a governed export service with study purpose, ethics approval where required, consent or lawful authority, dataset version and access expiry. Research results remain separate until an authorized clinician explicitly records a clinically justified assessment. No direct research database access to production charts.

MedAPP communicates through versioned APIs and interoperability adapters. Patient-reported symptoms, uploaded documents and wearable observations enter as attributed external data with verification status. Do not silently overwrite clinician-authored records. Preserve existing FacilityOS integration contracts until migration acceptance.

## 15. Security and privacy

Use OIDC/OAuth identity, short-lived scoped credentials, service authentication, encryption in transit and at rest, key rotation and least privilege. Authorization combines role, facility, department, patient relationship, purpose, record sensitivity and consent or lawful authority. Deny by default. Break-glass access is narrowly scoped, time-limited, reasoned, monitored and reviewed; it is not a blanket bypass. Audit reads, exports, denials, mutations and emergency access with tamper-evident storage and restricted audit access. Prevent PHI in telemetry, traces and AI prompts beyond approved scope. Threat-model cross-tenant access, confused deputy, replay, compromised devices, prompt injection and malicious documents.

## 16. Reliability and downtime

Clinical commands must fail safely when mandatory identity, policy or database dependencies are unavailable. AI, research and simulation failures degrade only their own features. Use bounded retries, circuit breakers and backpressure. Show stale projections and last synchronization time. Maintain encrypted backups, point-in-time recovery, restore drills and downtime procedures. Offline capture is restricted to approved workflows with local encryption, explicit pending status, stable IDs and reconciliation; never use last-write-wins for signed orders or conflicting clinical facts. Define RPO/RTO and latency SLOs with clinical stakeholders before production; no performance guarantees are asserted here.

## 17. Professional UI/UX contracts

Persistent patient identity and encounter context must remain visible when switching modules. The clinical workspace presents allergies, active problems, pending critical results, care tasks and a chronological timeline with source and freshness. Use progressive disclosure and role-specific navigation. Clearly distinguish drafts, signed records, amendments, pending synchronization and AI proposals. Never rely on color alone. Provide keyboard navigation, accessible labels, interruption recovery and explicit confirmation for high-risk actions. Avoid alert fatigue through reviewed severity and deduplication policies.

MedMD opens in a contextual panel or dedicated investigation workspace. Simulation and visualization open with patient context, provenance and model limitations visible. Research mode is visually and operationally distinct from clinical mode. Support small clinics with simplified navigation and hospitals with specialty workspaces without changing core contracts.

## 18. Rust implementation structure

```text
crates/
  clinical-kernel/       # shared domain primitives and ports
  patient-identity/      # identity and reconciliation
  encounters/            # encounter aggregate
  clinical-record/       # observations and assessments
  clinical-orders/       # orders and authorization
  clinical-results/      # versioned results and review
  medication/            # prescription and administration
  care-coordination/     # tasks, referrals, transfers
  clinical-workflow/     # orchestration interfaces
  clinical-safety/       # reviewed deterministic policies
  identity-policy/       # access enforcement
  consent/               # consent and authority
  clinical-proposals/    # governed proposal lifecycle
  patient-snapshot/      # versioned context export
  provenance/            # clinical lineage
  audit/                 # security and access audit
  persistence/           # SQLx adapters and outbox
  clinical-api/          # Axum handlers and DTOs
```

Prefer domain types and explicit commands over generic CRUD. Domain logic should not depend on HTTP or SQLx. Application services coordinate transactions through ports; adapters implement persistence and transport. Avoid cyclic crate dependencies; shared primitives remain small. Python intelligence uses typed service contracts, not database credentials. Exact crate layout must follow repository discovery and existing conventions.

## 19. Verification and acceptance criteria

| Test | Required outcome |
|---|---|
| Cross-tenant patient access | Denied without information leakage |
| Concurrent conflicting updates | One valid commit; conflict surfaced |
| Duplicate command | No duplicate order or administration |
| Outbox failure after commit | Event recoverable without losing clinical state |
| Duplicate/out-of-order event | Projection reconciles without duplicate effects |
| AI service outage | Essential care remains available |
| Stale AI proposal | Cannot execute without current-state review |
| Research-only simulation | Cannot enter clinical execution path |
| Signed record amendment | Original retained with correction provenance |
| Critical result after discharge | Assigned follow-up and escalation preserved |
| Transfer interruption | Explicit pending state; no silent loss of ownership |
| Consent change | Subsequent access re-evaluated; downstream restrictions propagated |
| Offline conflict | Human reconciliation for safety-sensitive records |
| FacilityOS compatibility | Verified legacy contract tests pass |
| Backup restoration | Reconciled clinical records and audit evidence |

Use synthetic patient fixtures, property-based state-machine tests, database integration tests, API contract tests, failure injection, security tests and clinician-led scenario validation. No real patient data in coding-agent fixtures. Production release requires clinical safety review, security review, migration acceptance and operational readiness.

## 20. Implementation sequence for coding agents

1. Inspect FacilityOS repository and produce the MED-ARCH-002 inventory; do not invent existing endpoints.
2. Record architecture decisions and domain ownership map; establish synthetic fixtures and baseline regression tests.
3. Implement identity, tenant policy, provenance, audit and transaction/outbox primitives.
4. Implement one verified vertical slice: patient registration, encounter, observation and timeline with compatibility adapters.
5. Add order/result lifecycle, medication and care coordination using reviewed state machines.
6. Add workflow timers, critical-result escalation and downtime reconciliation.
7. Implement snapshot and proposal gateways using synthetic MedMD and simulation adapters.
8. Add professional UI contracts, interoperability adapters and research export boundaries.
9. Execute migration reconciliation, security tests and clinical acceptance before cutover.

Each slice must include migrations, tests, API contracts, observability, rollback or forward-recovery plan and documentation. Do not implement unvalidated clinical rules as if medically approved. Do not deploy to production without explicit authorization.

## 21. Architectural decisions and unresolved questions

| Decision | Status |
|---|---|
| Rust transactional kernel, Python scientific runtime | Proposed; aligned with migration direction |
| Modular deployment before service extraction | Proposed |
| PostgreSQL and transactional outbox | Proposed |
| Single writer per aggregate | Required invariant |
| Separate clinical and scientific state | Required invariant |
| Human-authorized clinical execution | Required invariant |
| Existing schema and API compatibility | Unknown until repository inspection |
| FHIR version and jurisdiction-specific profiles | To be selected in interoperability specification |
| Workflow engine and event broker | Evaluate against existing stack and workload |
| Clinical safety rule catalogue | Requires clinician-led design and validation |
| Deployment SLOs and offline scope | Requires institutional risk assessment |

## 22. Follow-on specifications

MED-ARCH-004 defines institutional and department architecture; MED-ARCH-005 expands patient state and clinical data models; MED-ARCH-006 defines the workflow engine; MED-ARCH-007/008 define MedMD and model infrastructure; MED-ARCH-010 defines interoperability; MED-ARCH-011/012 define clinical safety and security; MED-ARCH-018 through 025 define simulation, digital twins, visualization and scientific validation. This kernel establishes their shared contracts without prematurely finalizing their internal designs.
