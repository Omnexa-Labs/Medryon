# MED-ARCH-027 — Repository and Developer Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-017, MED-ARCH-026

## 1. Scope and authority

Implement the repository and developer architecture workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 027-R01 — Workspace

**Implementation:** Propose crates/domain, application, adapters, gateway, workers and contracts; preserve existing layout until inventory.

**Acceptance:** Dependency graph enforces inward domain dependencies.

### 027-R02 — Python

**Implementation:** Separate medmd, science adapters and research packages with pinned environments.

**Acceptance:** Python worker cannot import clinical persistence credentials.

### 027-R03 — Frontend

**Implementation:** Organize React TypeScript by feature and shared design system; generated API clients.

**Acceptance:** Frontend build rejects incompatible contract changes.

### 027-R04 — Local development

**Implementation:** Compose synthetic PostgreSQL, broker and object storage; seed deterministic fixtures.

**Acceptance:** Fresh developer setup runs core tests without production secrets.

### 027-R05 — Configuration

**Implementation:** Typed config, secret injection and environment validation; no secrets committed.

**Acceptance:** Missing required config fails startup safely.

### 027-R06 — Migrations

**Implementation:** Version SQL migrations with forward compatibility and rollback strategy.

**Acceptance:** Migration test runs against representative legacy snapshot.

### 027-R07 — CI ownership

**Implementation:** Path-based tests plus full integration gates; CODEOWNERS for clinical/security boundaries.

**Acceptance:** Protected branch requires relevant review.

### 027-R08 — Agent instructions

**Implementation:** Read ADRs and contracts first, make small diffs, run tests, report assumptions; never invent legacy interfaces.

**Acceptance:** Agent change includes test evidence and unresolved blockers.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `developer-platform`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 027-R01: Workspace acceptance evidence attached.
- [ ] 027-R02: Python acceptance evidence attached.
- [ ] 027-R03: Frontend acceptance evidence attached.
- [ ] 027-R04: Local development acceptance evidence attached.
- [ ] 027-R05: Configuration acceptance evidence attached.
- [ ] 027-R06: Migrations acceptance evidence attached.
- [ ] 027-R07: CI ownership acceptance evidence attached.
- [ ] 027-R08: Agent instructions acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
