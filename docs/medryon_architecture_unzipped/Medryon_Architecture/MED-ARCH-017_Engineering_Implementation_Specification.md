# MED-ARCH-017 — Engineering Implementation Specification

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001, MED-ARCH-002, MED-ARCH-003, MED-ARCH-016

## 1. Scope and authority

Implement the engineering implementation specification workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 017-R01 — Discovery

**Implementation:** Inventory FacilityOS routes, schemas, dependencies, workflows and deployment; map each to target owner before edits.

**Acceptance:** Migration map covers every discovered clinical writer.

### 017-R02 — Repository

**Implementation:** Create Rust workspace with domain crates, application services, adapters and contract tests; isolate Python science packages.

**Acceptance:** Domain crates cannot import HTTP or database adapters.

### 017-R03 — Vertical slice

**Implementation:** Implement identity, patient, encounter, observation, signed amendment and audit before AI features.

**Acceptance:** End-to-end synthetic encounter passes authorization and provenance tests.

### 017-R04 — Migration

**Implementation:** Use expand-contract schema changes, shadow reads, reconciliation and fenced cutover; avoid dual authoritative writers.

**Acceptance:** Rollback rehearsal preserves committed records.

### 017-R05 — CI

**Implementation:** Format, lint, unit, integration, migration, security and artifact signing gates.

**Acceptance:** Failed migration test blocks promotion.

### 017-R06 — Delivery

**Implementation:** Use feature flags and institution-specific activation; default experimental capabilities off.

**Acceptance:** New research module is inaccessible until approved.

### 017-R07 — Documentation

**Implementation:** Maintain ADRs, API schemas, runbooks and traceability matrix alongside code.

**Acceptance:** Contract change without version update fails CI.

### 017-R08 — Definition of done

**Implementation:** Require tests, observability, rollback, security and clinical review for applicable work.

**Acceptance:** No ticket marked clinically ready solely on unit tests.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `engineering`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 017-R01: Discovery acceptance evidence attached.
- [ ] 017-R02: Repository acceptance evidence attached.
- [ ] 017-R03: Vertical slice acceptance evidence attached.
- [ ] 017-R04: Migration acceptance evidence attached.
- [ ] 017-R05: CI acceptance evidence attached.
- [ ] 017-R06: Delivery acceptance evidence attached.
- [ ] 017-R07: Documentation acceptance evidence attached.
- [ ] 017-R08: Definition of done acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
