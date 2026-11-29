# MED-ARCH-022 — Surgical and Procedural Simulation

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-018, MED-ARCH-019, MED-ARCH-020, MED-ARCH-011

## 1. Scope and authority

Implement the surgical and procedural simulation workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 022-R01 — Planning context

**Implementation:** Bind procedure scenario to approved imaging and patient snapshot; capture intended use and clinician owner.

**Acceptance:** Wrong-patient image cannot attach.

### 022-R02 — Segmentation

**Implementation:** Record manual or model segmentation, uncertainty and review; preserve source series.

**Acceptance:** Unreviewed segmentation cannot be clinical planning baseline.

### 022-R03 — Biomechanics

**Implementation:** Evaluate FEBio, OpenSim and appropriate finite element tools; record material assumptions and boundary conditions.

**Acceptance:** Mesh convergence benchmark meets tolerance.

### 022-R04 — Fluid dynamics

**Implementation:** Evaluate CFD for bounded questions; record flow assumptions, geometry and solver settings.

**Acceptance:** Conservation and convergence checks required.

### 022-R05 — Scenario comparison

**Implementation:** Compare hypothetical approaches and predicted outcomes without claiming clinical efficacy.

**Acceptance:** Every scenario labeled hypothetical and uncertainty visible.

### 022-R06 — Human review

**Implementation:** Specialist reviews limitations, contraindications and source evidence; procedural authorization remains separate.

**Acceptance:** Simulation approval cannot authorize actual procedure.

### 022-R07 — Training

**Implementation:** Use synthetic or authorized deidentified cases; separate trainee feedback from patient chart.

**Acceptance:** Training account cannot access live clinical data.

### 022-R08 — Emergency boundary

**Implementation:** Do not require simulation before urgent intervention; provide fallback planning tools.

**Acceptance:** Compute outage does not block procedural workflow.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `procedural`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 022-R01: Planning context acceptance evidence attached.
- [ ] 022-R02: Segmentation acceptance evidence attached.
- [ ] 022-R03: Biomechanics acceptance evidence attached.
- [ ] 022-R04: Fluid dynamics acceptance evidence attached.
- [ ] 022-R05: Scenario comparison acceptance evidence attached.
- [ ] 022-R06: Human review acceptance evidence attached.
- [ ] 022-R07: Training acceptance evidence attached.
- [ ] 022-R08: Emergency boundary acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
