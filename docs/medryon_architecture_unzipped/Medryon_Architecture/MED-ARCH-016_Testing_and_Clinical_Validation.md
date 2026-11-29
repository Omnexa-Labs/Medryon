# MED-ARCH-016 — Testing and Clinical Validation

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-011, MED-ARCH-012, MED-ARCH-014

## 1. Scope and authority

Implement the testing and clinical validation workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 016-R01 — Test layers

**Implementation:** Unit, property, integration, contract, end-to-end and fault injection; use synthetic fixtures.

**Acceptance:** CI exercises duplicate events, stale versions and unauthorized commands.

### 016-R02 — Clinical validation

**Implementation:** Define intended use, reference standard, representative population, endpoints and acceptance thresholds before testing.

**Acceptance:** No post hoc threshold changes without documented new evaluation.

### 016-R03 — Model evaluation

**Implementation:** Measure sensitivity, specificity, calibration, subgroup performance and abstention as applicable; separate train and test by patient/site/time.

**Acceptance:** Leakage check detects shared patient IDs.

### 016-R04 — Workflow safety

**Implementation:** Simulate handoff, emergency, medication review and delayed results with clinical experts.

**Acceptance:** Critical use error prevents clinical release.

### 016-R05 — Scientific validation

**Implementation:** Separate code verification, numerical convergence, empirical validation and uncertainty quantification.

**Acceptance:** Solver benchmark fails when tolerance exceeded.

### 016-R06 — Security tests

**Implementation:** Tenant isolation, access revocation, injection, egress and dependency checks.

**Acceptance:** Unauthorized tool call denied even if model requests it.

### 016-R07 — Resilience

**Implementation:** Exercise broker failure, database restore, GPU outage and network partition.

**Acceptance:** Core care continues within agreed continuity objectives.

### 016-R08 — Evidence dossier

**Implementation:** Trace requirement to test, result, version, reviewer and residual risk.

**Acceptance:** Release gate rejects missing mandatory evidence.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `quality`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 016-R01: Test layers acceptance evidence attached.
- [ ] 016-R02: Clinical validation acceptance evidence attached.
- [ ] 016-R03: Model evaluation acceptance evidence attached.
- [ ] 016-R04: Workflow safety acceptance evidence attached.
- [ ] 016-R05: Scientific validation acceptance evidence attached.
- [ ] 016-R06: Security tests acceptance evidence attached.
- [ ] 016-R07: Resilience acceptance evidence attached.
- [ ] 016-R08: Evidence dossier acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
