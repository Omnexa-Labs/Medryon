# MED-ARCH-019 — Patient Digital Twin Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-005, MED-ARCH-018, MED-ARCH-011

## 1. Scope and authority

Implement the patient digital twin architecture workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 019-R01 — Twin identity

**Implementation:** Version twin per patient, organ/system and intended use; separate twin ID from clinical patient ID.

**Acceptance:** Twin cannot resolve another patient without explicit authorization.

### 019-R02 — State assimilation

**Implementation:** Bind measurements to model parameters with timestamp, unit and uncertainty; preserve prior and posterior.

**Acceptance:** Late observation creates new revision, not historical overwrite.

### 019-R03 — Calibration

**Implementation:** Fit parameters with documented objective, bounds, identifiability and holdout validation.

**Acceptance:** Non-identifiable parameters flagged and clinical use blocked where material.

### 019-R04 — Anatomy

**Implementation:** Link segmentation, mesh and coordinate transforms to source imaging and reviewer.

**Acceptance:** Unreviewed segmentation labeled provisional.

### 019-R05 — Dynamics

**Implementation:** Support state-space and mechanistic models; record initial conditions, time step and solver version.

**Acceptance:** Replay produces comparable state trajectory within declared tolerance.

### 019-R06 — Uncertainty

**Implementation:** Propagate measurement, parameter and structural uncertainty; display intervals and out-of-domain warnings.

**Acceptance:** Missing critical parameter causes abstention or explicit research-only run.

### 019-R07 — Scenarios

**Implementation:** Fork immutable baseline into counterfactual branches; never mutate clinical state.

**Acceptance:** Scenario intervention cannot create medication order.

### 019-R08 — Lifecycle

**Implementation:** Detect stale data, drift and invalidated models; require recalibration and approval.

**Acceptance:** Expired twin cannot be used for approved clinical context.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `digital-twin`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 019-R01: Twin identity acceptance evidence attached.
- [ ] 019-R02: State assimilation acceptance evidence attached.
- [ ] 019-R03: Calibration acceptance evidence attached.
- [ ] 019-R04: Anatomy acceptance evidence attached.
- [ ] 019-R05: Dynamics acceptance evidence attached.
- [ ] 019-R06: Uncertainty acceptance evidence attached.
- [ ] 019-R07: Scenarios acceptance evidence attached.
- [ ] 019-R08: Lifecycle acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
