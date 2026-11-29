# MED-ARCH-025 — Virtual Clinical Trials and Experimentation

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-009, MED-ARCH-018, MED-ARCH-019, MED-ARCH-024

## 1. Scope and authority

Implement the virtual clinical trials and experimentation workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 025-R01 — Protocol

**Implementation:** Preregister hypothesis, endpoints, estimand, inclusion criteria and analysis plan; version amendments.

**Acceptance:** Analysis cannot silently change primary endpoint.

### 025-R02 — Virtual cohorts

**Implementation:** Generate synthetic populations with documented distributions, correlations and source evidence.

**Acceptance:** Synthetic participants never represented as real enrolled patients.

### 025-R03 — Assignment

**Implementation:** Use reproducible randomization or scenario allocation; preserve seed and allocation manifest.

**Acceptance:** Replay yields same assignment for fixed seed.

### 025-R04 — Execution

**Implementation:** Run parallel scenarios with immutable model and cohort versions; track failures and missing outputs.

**Acceptance:** Failed simulations remain in accounting denominator where appropriate.

### 025-R05 — Analysis

**Implementation:** Estimate effects, uncertainty and sensitivity; distinguish simulation assumptions from empirical evidence.

**Acceptance:** Report explicitly states model dependence and limitations.

### 025-R06 — Bias

**Implementation:** Assess representativeness, subgroup behavior and calibration; avoid unsupported extrapolation.

**Acceptance:** Unvalidated subgroup results flagged research-only.

### 025-R07 — Ethics

**Implementation:** Review data use, protocol and privacy; distinguish virtual study from regulated human trial.

**Acceptance:** No real patient enrollment without separate approved process.

### 025-R08 — Translation

**Implementation:** Use findings to inform further research, not replace clinical trials or authorize care.

**Acceptance:** Virtual result cannot directly activate clinical intervention.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `virtual-trials`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 025-R01: Protocol acceptance evidence attached.
- [ ] 025-R02: Virtual cohorts acceptance evidence attached.
- [ ] 025-R03: Assignment acceptance evidence attached.
- [ ] 025-R04: Execution acceptance evidence attached.
- [ ] 025-R05: Analysis acceptance evidence attached.
- [ ] 025-R06: Bias acceptance evidence attached.
- [ ] 025-R07: Ethics acceptance evidence attached.
- [ ] 025-R08: Translation acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
