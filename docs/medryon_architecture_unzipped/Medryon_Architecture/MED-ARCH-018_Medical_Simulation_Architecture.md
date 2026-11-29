# MED-ARCH-018 — Medical Simulation Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-005, MED-ARCH-007, MED-ARCH-009, MED-ARCH-011

## 1. Scope and authority

Implement the medical simulation architecture workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 018-R01 — Model registry

**Implementation:** Register equations, assumptions, parameters, units, solver, license and validated context of use.

**Acceptance:** Unregistered model cannot run in clinical mode.

### 018-R02 — Execution

**Implementation:** Submit immutable job manifest to isolated CPU/GPU/HPC workers; checkpoint, cancel and record exit status.

**Acceptance:** Retry produces separate attempt with same input digest.

### 018-R03 — Multiscale models

**Implementation:** Define coupling interfaces for molecular, cellular, tissue, organ and systemic models; explicit time and unit conversions.

**Acceptance:** Coupling rejects incompatible units or time domains.

### 018-R04 — Patient inputs

**Implementation:** Use authorized snapshot and parameter fitting; record missingness and population priors.

**Acceptance:** Missing patient data cannot be silently labeled measured.

### 018-R05 — Experiment design

**Implementation:** Support baseline, perturbation, sensitivity and scenario comparisons; track random seeds and ranges.

**Acceptance:** Identical deterministic manifest reproduces within tolerance.

### 018-R06 — Solvers

**Implementation:** Evaluate OpenCOR, COPASI, FEniCSx, FEBio, OpenFOAM and other tools by validated use case; sandbox adapters.

**Acceptance:** Solver failure returns failed result, not plausible fabricated curve.

### 018-R07 — Output

**Implementation:** Store numerical arrays, mesh, metrics, uncertainty and provenance; mark all outputs simulated.

**Acceptance:** Clinical chart rejects direct simulation write.

### 018-R08 — Clinical boundary

**Implementation:** Review applicability and uncertainty before any proposal; emergency care independent of compute.

**Acceptance:** Pending simulation never blocks urgent care.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `simulation`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 018-R01: Model registry acceptance evidence attached.
- [ ] 018-R02: Execution acceptance evidence attached.
- [ ] 018-R03: Multiscale models acceptance evidence attached.
- [ ] 018-R04: Patient inputs acceptance evidence attached.
- [ ] 018-R05: Experiment design acceptance evidence attached.
- [ ] 018-R06: Solvers acceptance evidence attached.
- [ ] 018-R07: Output acceptance evidence attached.
- [ ] 018-R08: Clinical boundary acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
