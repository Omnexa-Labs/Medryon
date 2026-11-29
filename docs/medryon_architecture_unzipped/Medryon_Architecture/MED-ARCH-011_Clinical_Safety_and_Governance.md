# MED-ARCH-011 — Clinical Safety and Governance

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-003, MED-ARCH-006, MED-ARCH-007, MED-ARCH-008

## 1. Scope and authority

Implement the clinical safety and governance workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 011-R01 — Hazard register

**Implementation:** Record hazard, cause, severity, likelihood, mitigation, owner, residual risk and evidence; clinical safety officer signs release scope.

**Acceptance:** Unaccepted high-risk hazard blocks release.

### 011-R02 — Clinical authority

**Implementation:** Enforce credential, privilege, patient relationship and purpose at command time; AI only submits proposals.

**Acceptance:** Model credentials cannot sign medication orders.

### 011-R03 — Evidence classes

**Implementation:** Label observed, reported, inferred, hypothetical, simulated and signed information; prevent implicit promotion.

**Acceptance:** Simulation output cannot populate verified lab result.

### 011-R04 — Urgent care

**Implementation:** Provide local emergency pathways and escalation independent of AI; never wait for simulations to treat emergencies.

**Acceptance:** AI outage does not block urgent care workflow.

### 011-R05 — Decision support

**Implementation:** Version deterministic rules, contraindication sources and applicability; expose uncertainty and missing data; abstain outside approved use.

**Acceptance:** Unknown unit or missing critical context prevents unsafe recommendation.

### 011-R06 — Human review

**Implementation:** Present evidence, alternatives, limitations and exact proposal version; capture reviewer identity and decision; invalidate stale approvals.

**Acceptance:** Changed proposal cannot reuse signature.

### 011-R07 — Incident response

**Implementation:** Capture near misses and adverse events, preserve evidence, disable affected capability and notify authorized safety owners.

**Acceptance:** Kill switch stops new model runs without stopping chart access.

### 011-R08 — Regulatory readiness

**Implementation:** Maintain jurisdiction-specific intended-use and classification assessments; assess Ghana and each deployment market separately; obtain qualified review.

**Acceptance:** No clinical activation without signed intended-use assessment.

### 011-R09 — Change control

**Implementation:** Require safety impact analysis, regression evidence and rollback plan for model, rule, workflow and solver releases.

**Acceptance:** Unapproved model version cannot serve clinical traffic.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `safety`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 011-R01: Hazard register acceptance evidence attached.
- [ ] 011-R02: Clinical authority acceptance evidence attached.
- [ ] 011-R03: Evidence classes acceptance evidence attached.
- [ ] 011-R04: Urgent care acceptance evidence attached.
- [ ] 011-R05: Decision support acceptance evidence attached.
- [ ] 011-R06: Human review acceptance evidence attached.
- [ ] 011-R07: Incident response acceptance evidence attached.
- [ ] 011-R08: Regulatory readiness acceptance evidence attached.
- [ ] 011-R09: Change control acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
