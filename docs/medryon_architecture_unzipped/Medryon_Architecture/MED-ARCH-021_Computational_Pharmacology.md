# MED-ARCH-021 — Computational Pharmacology

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-009, MED-ARCH-018, MED-ARCH-019

## 1. Scope and authority

Implement the computational pharmacology workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 021-R01 — Drug knowledge

**Implementation:** Version ingredient, formulation, route, interactions and evidence; use licensed terminology and approved references.

**Acceptance:** Unknown formulation cannot be silently substituted.

### 021-R02 — PK PD

**Implementation:** Support compartmental and exposure-response models with explicit units and parameter sources.

**Acceptance:** Analytic benchmark agrees within predefined tolerance.

### 021-R03 — PBPK

**Implementation:** Represent organ compartments, physiology and population variability; evaluate Open Systems Pharmacology adapters.

**Acceptance:** Mass balance and parameter bounds verified.

### 021-R04 — Patient calibration

**Implementation:** Use authorized demographics, organ function and measurements; distinguish estimated from observed parameters.

**Acceptance:** Missing renal data triggers applicability warning or abstention.

### 021-R05 — Scenarios

**Implementation:** Compare research exposure curves and sensitivity; record assumptions and uncertainty.

**Acceptance:** Scenario output cannot become prescription.

### 021-R06 — Molecular research

**Implementation:** Isolate docking and molecular dynamics workloads; evaluate OpenMM/GROMACS for reproducible research.

**Acceptance:** Artifact includes force field, seed and input structure digest.

### 021-R07 — Validation

**Implementation:** Compare with independent empirical data for intended population and endpoint; assess extrapolation.

**Acceptance:** Out-of-domain use blocked in clinical mode.

### 021-R08 — Review

**Implementation:** Pharmacist/clinician reviews any clinical proposal through kernel; no autonomous dosing.

**Acceptance:** AI principal denied medication signature.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `pharmacology`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 021-R01: Drug knowledge acceptance evidence attached.
- [ ] 021-R02: PK PD acceptance evidence attached.
- [ ] 021-R03: PBPK acceptance evidence attached.
- [ ] 021-R04: Patient calibration acceptance evidence attached.
- [ ] 021-R05: Scenarios acceptance evidence attached.
- [ ] 021-R06: Molecular research acceptance evidence attached.
- [ ] 021-R07: Validation acceptance evidence attached.
- [ ] 021-R08: Review acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
