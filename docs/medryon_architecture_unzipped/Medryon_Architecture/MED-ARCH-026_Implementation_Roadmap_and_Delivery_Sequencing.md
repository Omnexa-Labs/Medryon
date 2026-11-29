# MED-ARCH-026 — Implementation Roadmap and Delivery Sequencing

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-017, MED-ARCH-016

## 1. Scope and authority

Implement the implementation roadmap and delivery sequencing workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 026-R01 — Phase zero

**Implementation:** Inventory legacy repository and establish baseline tests, threat model and clinical owners.

**Acceptance:** Signed migration inventory and risk register available.

### 026-R02 — Phase one

**Implementation:** Deliver identity, authorization, patient, encounter, observation and audit vertical slice.

**Acceptance:** Synthetic care flow passes core safety tests.

### 026-R03 — Phase two

**Implementation:** Migrate department workflows, orders, results and transfers with reconciliation.

**Acceptance:** Pilot cutover and rollback rehearsed.

### 026-R04 — Phase three

**Implementation:** Integrate terminology, external connectors and read-only MedMD evidence retrieval.

**Acceptance:** Connector replay and model access controls verified.

### 026-R05 — Phase four

**Implementation:** Introduce research isolation and simulation sandbox using synthetic data.

**Acceptance:** Research cannot mutate clinical records.

### 026-R06 — Phase five

**Implementation:** Validate specific digital twin and decision support use cases before controlled activation.

**Acceptance:** Independent context-of-use approval recorded.

### 026-R07 — Prioritization

**Implementation:** Rank work by dependency, clinical risk and operational value; avoid building all domains simultaneously.

**Acceptance:** Each sprint item traces to acceptance criteria.

### 026-R08 — Release gates

**Implementation:** Use evidence-based milestones rather than fixed dates; maintain rollback and ownership.

**Acceptance:** No phase advances with unresolved blocking safety issue.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `delivery`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 026-R01: Phase zero acceptance evidence attached.
- [ ] 026-R02: Phase one acceptance evidence attached.
- [ ] 026-R03: Phase two acceptance evidence attached.
- [ ] 026-R04: Phase three acceptance evidence attached.
- [ ] 026-R05: Phase four acceptance evidence attached.
- [ ] 026-R06: Phase five acceptance evidence attached.
- [ ] 026-R07: Prioritization acceptance evidence attached.
- [ ] 026-R08: Release gates acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
