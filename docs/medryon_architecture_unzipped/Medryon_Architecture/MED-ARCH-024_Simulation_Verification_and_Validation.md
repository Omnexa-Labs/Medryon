# MED-ARCH-024 — Simulation Verification and Validation

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-016, MED-ARCH-018, MED-ARCH-019, MED-ARCH-021, MED-ARCH-022

## 1. Scope and authority

Implement the simulation verification and validation workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 024-R01 — Context of use

**Implementation:** Define question, population, decision influence and risk before selecting credibility evidence.

**Acceptance:** Unspecified context cannot receive clinical approval.

### 024-R02 — Code verification

**Implementation:** Test equations, units, conservation and analytic solutions; version benchmark fixtures.

**Acceptance:** Known solution error within declared tolerance.

### 024-R03 — Numerical verification

**Implementation:** Assess mesh/time-step convergence, solver tolerance and stability.

**Acceptance:** Nonconverged result cannot be marked successful.

### 024-R04 — Empirical validation

**Implementation:** Compare independent measured outcomes with predicted outputs; document data quality and uncertainty.

**Acceptance:** Validation set independent of calibration set.

### 024-R05 — Sensitivity

**Implementation:** Quantify parameter and structural uncertainty and rank influential assumptions.

**Acceptance:** Report includes uncertainty for decision-relevant outputs.

### 024-R06 — Applicability

**Implementation:** Assess population, anatomy, device and intervention mismatch; flag extrapolation.

**Acceptance:** Out-of-domain scenario blocked for clinical use.

### 024-R07 — Review

**Implementation:** Independent scientific and clinical reviewers approve model version and context; record residual risk.

**Acceptance:** Changed solver or parameterization triggers impact review.

### 024-R08 — Monitoring

**Implementation:** Track discrepancies and invalidate affected releases; preserve historical evidence.

**Acceptance:** Revoked model cannot start new clinical runs.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `simulation-quality`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 024-R01: Context of use acceptance evidence attached.
- [ ] 024-R02: Code verification acceptance evidence attached.
- [ ] 024-R03: Numerical verification acceptance evidence attached.
- [ ] 024-R04: Empirical validation acceptance evidence attached.
- [ ] 024-R05: Sensitivity acceptance evidence attached.
- [ ] 024-R06: Applicability acceptance evidence attached.
- [ ] 024-R07: Review acceptance evidence attached.
- [ ] 024-R08: Monitoring acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
