# MED-ARCH-030 — Architecture Decision Register and Governance

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001, MED-ARCH-026, MED-ARCH-027, MED-ARCH-028, MED-ARCH-029

## 1. Scope and authority

Implement the architecture decision register and governance workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 030-R01 — ADR format

**Implementation:** Record context, options, decision, rationale, consequences, owner, status and review date.

**Acceptance:** Every accepted decision has owner and evidence.

### 030-R02 — Authority boundary

**Implementation:** Propose Rust clinical kernel, isolated Python science and model-agnostic gateway; verify against repository and benchmarks.

**Acceptance:** No AI worker holds authoritative write credentials.

### 030-R03 — Persistence

**Implementation:** Propose PostgreSQL, object storage and outbox; evaluate alternatives using workload and recovery requirements.

**Acceptance:** Decision includes benchmark and restore evidence.

### 030-R04 — Orchestration

**Implementation:** Compare PostgreSQL-backed workflows and Temporal against durability, complexity and operations.

**Acceptance:** Selection based on failure-mode tests.

### 030-R05 — Interoperability

**Implementation:** Propose FHIR R4 baseline with jurisdiction profiles; retain source coding and versions.

**Acceptance:** Profile compatibility verified with partner fixtures.

### 030-R06 — Deployment

**Implementation:** Compare modular monolith and service decomposition; defer distributed complexity until justified.

**Acceptance:** Service split has measured need and ownership.

### 030-R07 — Governance

**Implementation:** Review clinical, privacy, research and engineering impacts; supersede rather than erase ADRs.

**Acceptance:** Historical release resolves decisions effective at deployment.

### 030-R08 — Open questions

**Implementation:** Track legacy schema, licensing, deployment jurisdictions, budget, staffing and clinical validation owners.

**Acceptance:** Unresolved blockers prevent affected clinical activation.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `architecture-governance`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

```text
operation_id: UUID
tenant_id: UUID
capability: string
actor_id: UUID
purpose: string
input_manifest_digest: string
policy_version: string
status: pending | running | succeeded | failed | cancelled
created_at: UTC timestamp
completed_at: UTC timestamp?
output_reference: string?
error_code: string?
```

For synchronous operations use a typed response instead of a job record. For immutable artifacts record content digest, schema version, source references and retention classification. Never include raw patient data in event headers or logs. Clinical commands must go through MED-ARCH-003, and async operations must follow MED-ARCH-028.

## 4. Failure and security behavior

Deny missing or expired authorization; fail closed for cross-tenant access. Distinguish validation errors, policy denial, version conflict, transient dependency failure and permanent failure. Retry only transient failures with bounded backoff and idempotency. Preserve original inputs and audit outcomes subject to retention policy. Do not mark an operation successful until its required output is durable and verified. Maintain clinical continuity when this module is unavailable.

## 5. Implementation sequence

1. Inspect legacy code and identify existing owners, interfaces and migration constraints. Record gaps in an ADR.
2. Define typed contracts and synthetic fixtures for the requirements above; write failing acceptance tests first.
3. Implement the smallest vertical slice, including authorization, persistence and audit.
4. Add remaining capabilities in dependency order, with contract tests and fault injection.
5. Integrate UI or operational controls where applicable; verify accessibility and error states.
6. Run security, integration and applicable scientific/clinical validation gates before activation.

## 6. Release checklist

- [ ] 030-R01: ADR format acceptance evidence attached.
- [ ] 030-R02: Authority boundary acceptance evidence attached.
- [ ] 030-R03: Persistence acceptance evidence attached.
- [ ] 030-R04: Orchestration acceptance evidence attached.
- [ ] 030-R05: Interoperability acceptance evidence attached.
- [ ] 030-R06: Deployment acceptance evidence attached.
- [ ] 030-R07: Governance acceptance evidence attached.
- [ ] 030-R08: Open questions acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
