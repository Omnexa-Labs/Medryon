# MED-ARCH-028 — API Event and Contract Standards

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-003, MED-ARCH-005, MED-ARCH-006, MED-ARCH-010

## 1. Scope and authority

Implement the api event and contract standards workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 028-R01 — API envelope

**Implementation:** Version routes and schemas; use typed identifiers, UTC timestamps and explicit units; structured problem responses.

**Acceptance:** Invalid input returns stable error code without PHI leakage.

### 028-R02 — Commands

**Implementation:** Require idempotency key and expected aggregate version for clinical mutations; authenticate actor from token.

**Acceptance:** Same key and payload returns prior result; changed payload conflicts.

### 028-R03 — Queries

**Implementation:** Use cursor pagination, scoped filters and explicit snapshot consistency.

**Acceptance:** Cursor cannot cross tenant or query scope.

### 028-R04 — Events

**Implementation:** Include event ID, type, schema version, aggregate ID/version, tenant, occurred/recorded times and correlation.

**Acceptance:** Consumer deduplicates and handles out-of-order events safely.

### 028-R05 — Outbox

**Implementation:** Commit domain mutation and event atomically; relay at least once; consumer inbox deduplication.

**Acceptance:** Crash between publish and acknowledgment has no duplicate effect.

### 028-R06 — Async jobs

**Implementation:** Return job ID, status, cancellation and artifact references; never imply success before completion.

**Acceptance:** Failed job exposes reason and no successful result.

### 028-R07 — Compatibility

**Implementation:** Add optional fields compatibly; version breaking changes and maintain contract fixtures.

**Acceptance:** Old supported consumer reads new compatible event.

### 028-R08 — Documentation

**Implementation:** Generate OpenAPI/JSON Schema and protobuf where justified; maintain examples with synthetic data.

**Acceptance:** CI validates examples against schemas.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `contracts`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 028-R01: API envelope acceptance evidence attached.
- [ ] 028-R02: Commands acceptance evidence attached.
- [ ] 028-R03: Queries acceptance evidence attached.
- [ ] 028-R04: Events acceptance evidence attached.
- [ ] 028-R05: Outbox acceptance evidence attached.
- [ ] 028-R06: Async jobs acceptance evidence attached.
- [ ] 028-R07: Compatibility acceptance evidence attached.
- [ ] 028-R08: Documentation acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
