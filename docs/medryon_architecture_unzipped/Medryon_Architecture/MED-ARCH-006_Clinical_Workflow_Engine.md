# MED-ARCH-006 — Clinical Workflow Engine

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001 through MED-ARCH-005  
**Audience:** Platform engineers, clinical informaticians, clinical safety officers, UX designers and coding agents

## 1. Purpose and scope

Define a durable orchestration layer for clinical and operational processes, preserving FacilityOS workflows while extending them to advanced healthcare, MedMD, simulation, digital twins and research. This is a target architecture, not a verified description of the legacy implementation. Clinical pathway examples are engineering examples, not treatment protocols.

## 2. Architectural invariants

- Clinical domains own authoritative records and enforce their own invariants. Workflow state is not clinical truth.
- No workflow, AI model or solver can bypass professional privileges, consent, policy or clinical command validation.
- Urgent care must not wait for optional AI, simulation, billing or administrative activities.
- Every instance is pinned to an approved immutable definition version and institutional policy context; current access and safety policy is checked at execution time.
- External effects are at-least-once unless the destination provides stronger guarantees. Never assume exactly-once clinical execution.
- Physical interventions cannot be rolled back by software. Corrections, cancellation and reconciliation are explicit clinical actions.
- Research experiments cannot execute production clinical orders.
- A completed task is not proof of a completed clinical intervention; require authoritative domain evidence.

## 3. Logical architecture

```mermaid
flowchart TD
 UI[Professional workspace] --> API[Workflow API and policy enforcement]
 PKG[Approved department packages] --> REG[Definition registry]
 REG --> ENG[Durable orchestration runtime]
 API --> ENG
 ENG --> TASK[Human task service]
 ENG --> TIMER[Durable timers and escalation]
 ENG --> AD[Typed activity adapters]
 AD --> K[Clinical kernel command gateway]
 K --> DB[(Authoritative clinical records)]
 DB --> OUT[Transactional outbox]
 OUT --> IN[Event inbox and correlation]
 IN --> ENG
 AD --> AI[MedMD proposal gateway]
 AD --> SIM[Scientific job gateway]
 AI --> IN
 SIM --> IN
 ENG --> STORE[(Workflow history and state)]
 STORE --> VIEW[Worklists and timeline projections]
 TASK --> UI
 VIEW --> UI
```

Policy enforcement applies across every interface. Clinical and scientific worker credentials are separate. Initially deploy logical modules within the Rust platform where practical; the durable runtime may be independently deployed.

## 4. Ownership and boundaries

| Component | Owns | Does not own |
|---|---|---|
| Definition registry | Versions, approval, dependency manifests | Patient records |
| Runtime | Execution history, tokens, timers, retries | Clinical diagnosis or order status |
| Human task service | Assignment, claim, delegation, completion evidence | Professional credential issuance |
| Clinical kernel | Encounters, orders, results, prescriptions, transfers | Workflow execution internals |
| Policy service | Authorization decisions and policy versions | Clinical judgment |
| MedMD | Hypotheses and evidence-linked proposals | Signed treatment decisions |
| Simulation gateway | Job lifecycle and scientific artifacts | Clinical authorization |
| Research environment | Approved study workflows | Production care execution |
| Notification service | Delivery attempts and acknowledgement transport | Clinical responsibility |

## 5. Workflow definition model

Use a constrained, declarative, typed graph with explicit transitions. Support sequence, conditional branches, parallel split/join, bounded loops, subprocesses, human tasks, event waits, timers, escalation, and terminal states. Do not permit arbitrary executable scripts inside department configuration. Expressions use an allowlisted, deterministic language with resource limits and explicit missing-data behavior.

Each definition declares purpose, applicable institutions and encounter types, required capabilities, actors, input/output schemas, permitted commands, failure behavior, urgency, timers, completion evidence, and approval history. Version references to templates, rules and terminology are explicit. Clinical rules require accountable clinical ownership. Reject unreachable nodes, unbounded loops, ambiguous joins, missing failure routes and unauthorized command bindings.

Example definition (illustrative, not a finalized DSL):

```yaml
id: cardiac-diagnostic-review
version: 1.0.0
mode: clinical
inputs:
  encounter_id: uuid
  patient_snapshot_id: uuid
nodes:
  - id: assess
    type: human_task
    privilege: encounter.assess
    next: evidence
  - id: evidence
    type: event_wait
    event: result.verified.v1
    correlation: encounter_id
    timeout_policy: local-diagnostic-escalation
    next: review
  - id: review
    type: human_task
    privilege: result.review
    completion_evidence: signed_review_ref
    next: complete
  - id: complete
    type: terminal
interrupts:
  - event: clinical.urgent_escalation.v1
    action: escalate_to_responsible_team
```

The event wait must reconcile already committed results, verify the expected order identifiers and not accept an unrelated result merely because it shares an encounter. Actual event names must match the kernel registry.

## 6. Definition lifecycle and governance

Draft → validated → clinical review → approved → published → locally activated → deprecated → retired. Publication does not imply activation at every facility. Activation checks staffing, privileges, resources, local protocols and required integrations. Retiring blocks new instances; existing instances continue on their pinned version unless a reviewed migration or safety suspension applies. Emergency safety revocation blocks affected actions immediately, with a manual fallback and responsible-team notification.

## 7. Runtime state machines

```mermaid
stateDiagram-v2
 [*] --> Created
 Created --> Running
 Running --> Waiting
 Waiting --> Running
 Running --> Suspended
 Waiting --> Suspended
 Suspended --> Running
 Running --> Completed
 Running --> NeedsReconciliation
 Waiting --> NeedsReconciliation
 NeedsReconciliation --> Running
 NeedsReconciliation --> Terminated
 Running --> Cancelling
 Waiting --> Cancelling
 Cancelling --> Terminated
 Completed --> [*]
 Terminated --> [*]
```

Suspension does not suspend patient care. Cancellation stops future eligible activities, requests cancellation of outstanding work and reconciles irreversible effects. Termination requires explicit disposition of outstanding clinical responsibilities. Completion requires all mandatory nodes and domain evidence; optional activities may be abandoned with recorded reasons. Technical failure is not a patient outcome.

Task states: offered, claimed, in_progress, submitted, verified, completed, declined, expired, cancelled, needs_reconciliation. Claim uses optimistic concurrency; reassignment records previous owner and reason. A submitted clinical task may require a separate verifier. Timer expiry escalates; it does not automatically complete clinical work.

## 8. Execution semantics

Persist transitions, activity intent, stable activity IDs and timer deadlines before dispatch. Use deterministic replay or an equivalent durable state machine. A worker receives an idempotency key derived from instance, node execution and logical operation, not retry count. Retries reuse the key and request hash. A new clinical intent requires a new key and authorization. On timeout after dispatch, query the destination for committed outcome before retrying. If the destination cannot deduplicate or reconcile, route to manual review rather than repeat a potentially irreversible action.

Use transactional outbox/inbox, unique event IDs, aggregate version checks and bounded retries with jitter. Event delivery can be duplicated, delayed or reordered; buffer or reconcile gaps against authoritative state. Register waits before dispatch where possible and reconcile historical events to avoid lost wakeups. Store minimal event metadata, not full clinical payloads. Dead-letter queues require operational ownership and controlled replay.

Parallel branches have independent execution tokens. Joins specify all, any, or explicit quorum semantics and cancellation behavior. Never cancel mandatory clinical safety checks through an optional branch join. Persist loop counters and deadlines. Use fencing tokens for worker leases; reject stale worker completions.

## 9. Clinical pathway catalogue

| Pathway | Orchestration responsibilities | Authoritative evidence |
|---|---|---|
| Outpatient | Registration, triage, consultation, orders, review, follow-up | Encounter and signed records |
| Rural clinic | Multi-role worklists, external diagnostics, referral, downtime | Local encounter and referral records |
| Emergency | Acuity routing, urgent team activation, parallel work, handover | Clinical assessment and care responsibility |
| Inpatient | Admission, bed allocation, rounds, care plans, discharge | Admission and discharge records |
| Critical care | Monitoring review, escalation, multidisciplinary tasks | Verified observations and interventions |
| Diagnostics | Order, specimen, processing, verification, acknowledgement | Order and result versions |
| Pharmacy | Prescription, verification, dispensing, reconciliation | Signed prescription and dispense records |
| Surgery | Planning, consent, readiness checks, procedure, recovery | Procedure and perioperative records |
| Chronic care | Recurring monitoring, review, care plan revision | Longitudinal observations and plans |
| Virtual care | Scheduling, connection, consultation, follow-up | Encounter and communication metadata |
| Research | Study eligibility, approved consent, data capture, review | Study records in research boundary |

Pathways are configurable, locally reviewed and not universal medical protocols. A single practitioner can hold multiple approved roles; separation-of-duty exceptions require explicit local policy, not automatic privilege escalation.

## 10. Emergency and critical-result workflows

Urgent signals create a prioritized work item for the accountable care team with acknowledgement deadline and escalation route. A notification delivery receipt is not clinical acknowledgement. Escalate according to approved local rules; preserve unresolved items across shifts. If messaging fails, use configured alternate channels and downtime procedures. Do not rely on an LLM to classify or suppress mandatory alerts. Emergency interrupts may bypass optional administrative stages but never silently bypass required clinical authorization. Break-glass access is time-limited and audited. Exact clinical thresholds and response deadlines must be approved by the institution.

## 11. Diagnostic and medication coordination

Orders are issued only through the kernel. The workflow tracks expected specimens, results, amendments and clinician acknowledgement. Corrected results invalidate dependent derived artifacts and trigger review of affected decisions, without deleting history. Partial results and cancelled orders are distinct. Medication workflows distinguish prescribing, pharmacist review, dispensing and administration; each has separate actors and evidence. Simulation output cannot create a prescription. Recheck current allergies, relevant observations and policy at authorization and execution as appropriate. Never retry a medication administration based solely on a missing acknowledgement.

## 12. Referrals, transfers and multidisciplinary care

Use separate referral, consultation and transfer lifecycles as defined in MED-ARCH-004. Sending responsibility persists until explicit handover acknowledgement under local policy. Track receiving acceptance, transport, pending results, minimum necessary summary and accountable teams. Cross-institution events are authenticated and mapped through interoperability adapters; do not assume a remote acknowledgement means physical arrival. Support declined referrals, alternate destinations, emergency escalation and lost connectivity. Multidisciplinary conferences capture participants, recommendations, dissent, assigned actions and signed decisions. A team discussion does not itself authorize treatment.

## 13. MedMD integration

MedMD receives a purpose-scoped immutable patient snapshot (MED-ARCH-005), task objective, permitted tools and deadline. It returns typed proposals with evidence references, input versions, model version, uncertainty and limitations. The runtime may request additional evidence or a simulation but cannot grant itself new tools. Proposals enter a clinician review task; accept, revise, reject and defer are explicit outcomes. Acceptance creates a new authorized clinical command, not direct mutation by the model. Revalidate snapshot dependencies and current policy before action; stale or contradictory inputs trigger review. AI outage, abstention or timeout returns to a manual pathway. No AI dependency may block emergency care.

## 14. Simulation, digital twins and visualization

```mermaid
flowchart LR
 A[Clinical investigation] --> B[Authorized patient snapshot]
 B --> C[Model eligibility and purpose check]
 C --> D[Scientific job submission]
 D --> E[Solver execution]
 E --> F[Validation and artifact registration]
 F --> G[Visualization and clinician review]
 G --> H[Authorized clinical command if appropriate]
 D --> I[Timeout or failure]
 I --> J[Manual clinical pathway]
```

A simulation request records model and solver versions, calibration, input snapshot, parameters, units, boundary conditions, purpose, resource budget and intended use. Results include convergence, uncertainty, validation status and provenance. Clinical use requires an approved context of use; research-only models remain sandboxed. Digital twins are versioned derived artifacts, never authoritative patient state. New clinical evidence may invalidate a simulation's applicability; show stale status and require reassessment. Visualizations label observed, reconstructed, reference, simulated or hypothetical origin. A suspected pericardial effusion workflow may display reference anatomy or verified patient imaging and optional validated modelling, but urgent assessment must proceed without waiting for compute.

## 15. Research workflow isolation

Research definitions run in a separate execution namespace, identity scope and data boundary. Require approved protocol, ethics/consent checks where applicable, dataset manifest and purpose-limited access. Support virtual cohorts, parameter sweeps, reproducible experiment DAGs and scientific review. Research workers cannot invoke clinical command adapters. Any proposed clinical translation requires a separate validation and governance process; publication or experiment completion does not approve clinical use.

## 16. Persistence model (proposed PostgreSQL logical schema)

All tenant-owned rows carry tenant_id; composite foreign keys enforce tenant consistency. Use opaque UUIDs, UTC timestamps, explicit version counters and controlled retention. Clinical references point to domain-owned records, not duplicated payloads.

| Table | Key fields and constraints |
|---|---|
| workflow_definitions | definition_id, version, manifest_hash, schema_ref, approval_ref; unique definition/version |
| workflow_activations | tenant_id, facility_id, definition_id, version, status, policy_ref |
| workflow_instances | instance_id, tenant_id, definition/version, patient_ref, encounter_ref, status, revision, correlation_id |
| workflow_tokens | instance_id, token_id, node_id, iteration, status, revision |
| workflow_activities | activity_id, token_id, operation, idempotency_key, request_hash, outcome_ref, lease_epoch |
| workflow_tasks | task_id, instance_id, privilege, assignee_ref, status, due_at, revision, evidence_ref |
| workflow_timers | timer_id, instance_id, deadline_at, purpose, status, generation |
| workflow_history | instance_id, sequence, transition_type, actor_ref, reason, artifact_ref, recorded_at; unique instance/sequence |
| workflow_inbox | consumer_scope, event_id, received_at, processing_status; unique consumer_scope/event_id |
| workflow_outbox | event_id, aggregate_ref, aggregate_version, payload_ref, published_at |
| workflow_reconciliation | case_id, activity_id, reason, owner_ref, status, resolution_ref |

If a durable runtime owns execution history, do not implement a second competing execution store. The application tables then hold business metadata, projections and reconciliation records; document ownership explicitly in an ADR.

## 17. API contracts (proposed)

| Method and route | Purpose |
|---|---|
| POST /v1/workflow-definitions | Create draft definition |
| POST /v1/workflow-definitions/{id}/versions/{version}/publish | Publish approved version |
| POST /v1/workflow-activations | Activate locally |
| POST /v1/workflow-instances | Start authorized instance |
| GET /v1/workflow-instances/{id} | Read state and outstanding work |
| GET /v1/workflow-tasks | Scoped worklist with pagination |
| POST /v1/workflow-tasks/{id}/claim | Claim with expected revision |
| POST /v1/workflow-tasks/{id}/complete | Submit evidence and expected revision |
| POST /v1/workflow-instances/{id}/cancel | Request controlled cancellation |
| POST /v1/workflow-reconciliation/{id}/resolve | Record authorized resolution |

Mutating requests require idempotency keys and applicable expected revisions. Derive tenant and actor from verified identity, never trust client-supplied roles. Return 409 for revision conflict, 422 for invalid transition, 403 or privacy-preserving 404 for denied access, 503 for unavailable mandatory dependencies. Asynchronous operations return 202 with status reference; never report a clinical action as successful before authoritative confirmation.

```json
{
  "expected_revision": 4,
  "completion_evidence_ref": "signed-review-demo-01",
  "outcome": "submitted_for_verification",
  "reason": "review completed"
}
```

## 18. Event contracts

Reuse MED-ARCH-003 envelope and registry conventions; names below are proposed additions. Include event_id, tenant scope, aggregate identity/version, occurred_at, correlation_id, causation_id and schema version. Consumers authorize access independently.

| Event | Meaning |
|---|---|
| workflow.instance_started.v1 | Instance durably created |
| workflow.task_assigned.v1 | Task responsibility assigned |
| workflow.task_completed.v1 | Required task evidence accepted |
| workflow.timer_expired.v1 | Deadline reached, escalation evaluated |
| workflow.reconciliation_required.v1 | Uncertain or conflicting external effect |
| workflow.instance_completed.v1 | Mandatory orchestration conditions met |
| workflow.instance_terminated.v1 | Controlled termination recorded |

Clinical events remain owned by clinical domains. Do not emit a duplicate clinical event from the workflow service. Version schemas compatibly; incompatible changes require a new major version and migration plan.

## 19. Professional UI/UX

Provide role-aware worklists, patient-context task panels, multidisciplinary boards and a longitudinal care timeline. Show urgency with text and icons, responsible team, deadline, dependencies, last update and explicit pending/confirmed state. Distinguish clinical tasks from administrative and AI-generated suggestions. Use progressive disclosure; avoid exposing raw orchestration graphs to clinicians by default. Provide a separate administrator workflow builder with typed node palette, validation, version diff, synthetic dry run and approval history. No direct production publishing from a draft editor.

For a patient encounter, keep current context, allergies and critical alerts visible; show parallel investigations and pending results without forcing a linear wizard. Support keyboard navigation, accessible focus, draft preservation, tablet bedside use and low-bandwidth views. Confirm irreversible actions with patient identity and intent; avoid repetitive confirmation fatigue. Simulation panels show model provenance and limitations. Emergency escalation remains accessible regardless of optional workspace state.

## 20. Resilience, offline and recovery

Use durable timers, bounded queues, circuit breakers, worker isolation and admission control. Separate clinical and scientific resource pools; prioritize essential clinical work. On restart reconcile outstanding activities and overdue timers without duplicating clinical effects. If the workflow runtime is down, approved direct kernel workflows and institutional downtime procedures remain available; reconcile subsequently. Offline clients may capture only approved local drafts or explicitly authorized actions with stable IDs and pending sync indicators. Do not claim remote assignment, order execution or transfer acceptance offline. Conflicting clinical changes require human reconciliation. Define RPO/RTO, escalation latency and availability objectives with clinical stakeholders; test backup restoration and failover before production.

## 21. Security and audit

Enforce RBAC plus contextual policy (tenant, facility, department, patient relationship, purpose, consent and current privileges). Reauthorize at task claim, execution, completion and artifact access. Revocation invalidates outstanding authorization; reassign tasks safely. Use short-lived workload identities and narrowly scoped service credentials. Encrypt data in transit and at rest. Audit definition changes, activation, task transitions, overrides, access, retries and reconciliation with actor and reason. Keep sensitive payloads out of logs, traces, workflow search attributes and notification previews. Retention and deletion must follow applicable clinical, legal and research policies.

## 22. Runtime and implementation choices

Proposed Rust modules: workflow-contracts, workflow-registry, workflow-policy, workflow-task-service, workflow-adapters, workflow-projections and workflow-reconciliation. Evaluate Temporal or an equivalent durable runtime against a PostgreSQL-backed state machine for initial deployment. Verify Rust SDK maturity, supportability, replay/versioning, operational cost, data residency and security before selecting. A supported separate worker runtime may be appropriate; clinical command ownership remains Rust. Kafka is optional transport, not the workflow source of truth. Start with transactional outbox and durable execution; add streaming infrastructure only when justified.

## 23. FacilityOS migration

Inventory actual triage, consultation, prescription, referral, transfer and department workflows, including hidden scheduled jobs and manual procedures. Map each legacy state and identifier to target domain records and workflow metadata. Preserve existing API consumers via adapters. Use one authoritative writer per clinical aggregate. Shadow orchestration may observe events but must not execute effects. Reconcile active encounters, pending orders, timers and responsibility before cutover. Migrate by facility or pathway cohort; pin in-flight versions or explicitly map them. Rollback routes future work to the approved legacy path only after reconciling effects and fencing the new writer. Never replay a completed physical action.

## 24. Testing and acceptance criteria

| Scenario | Required result |
|---|---|
| Duplicate event or command | One logical effect; stable outcome reference |
| Crash after external commit | Reconcile committed result without repeating action |
| Event before wait registration | Existing result found and correctly correlated |
| Parallel task claim | One valid owner; conflict visible |
| Privilege revoked mid-workflow | Subsequent action denied and responsibility reassigned |
| Critical result unacknowledged | Approved escalation fires; delivery is not acknowledgement |
| AI or solver unavailable | Essential care continues manually |
| Research worker invokes clinical adapter | Denied and audited |
| Stale patient snapshot | Proposal flagged and reviewed before execution |
| Cross-tenant task or event | No disclosure or mutation |
| Definition upgrade during encounter | Existing version pinned or explicitly migrated |
| Offline conflict | No silent overwrite; reconciliation required |
| Cancel after performed procedure | Preserve clinical record and reconcile remaining work |
| Restore after outage | Timers and activities recovered without duplicate effects |

Add property-based state transition tests, deterministic replay tests, fault injection, contract tests, accessibility tests, load tests and clinician-led synthetic scenario walkthroughs. Clinical acceptance requires qualified review and approved local protocols; engineering tests alone do not establish clinical safety.

## 25. Implementation sequence for coding agents

1. Read MED-ARCH-001 through 005 and inspect actual repository, schemas, APIs, jobs and tests. Produce a legacy capability map and gap register before editing.
2. Record ADRs for runtime, DSL, ownership, event transport and offline authority. Do not invent legacy contracts.
3. Implement typed definitions, validation, version registry and local activation policy.
4. Implement durable instance lifecycle, task assignment, timers, inbox/outbox and idempotent activity adapters.
5. Integrate one existing FacilityOS outpatient pathway behind a feature flag; prove regression parity and manual fallback.
6. Add diagnostic acknowledgement, referral/transfer and emergency escalation using approved synthetic cases.
7. Build role-aware worklists and administrator definition editor with approval gates.
8. Add MedMD and scientific job adapters with strict proposal-only boundaries and resource isolation.
9. Implement research namespace, reconciliation tooling, observability and downtime drills.
10. Pilot with clinical stakeholders, document residual risks and obtain explicit production approval. No real patient deployment based on this draft alone.

## 26. Open decisions and downstream dependencies

Proposed decisions: declarative versioned workflows, independent clinical aggregate ownership, durable at-least-once orchestration, human task service, governed AI/scientific adapters and research isolation. Unresolved: actual FacilityOS contracts, runtime selection, local clinical protocols, escalation thresholds, staffing and separation-of-duty policies, interoperability acknowledgement semantics, deployment topology and clinical validation partners. MED-ARCH-007 will specify MedMD integration; MED-ARCH-008 model infrastructure; MED-ARCH-011/012 safety and security; MED-ARCH-014/015 experience and design system; MED-ARCH-018–025 simulation and scientific architecture. Update the master decision register when these decisions are approved.
