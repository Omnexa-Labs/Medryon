# MED-ARCH-012 — Security and Privacy Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-003, MED-ARCH-005, MED-ARCH-009, MED-ARCH-011

## 1. Scope and authority

Implement the security and privacy architecture workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 012-R01 — Identity

**Implementation:** OIDC authentication, MFA for privileged access, short-lived tokens and workload identity; separate service and human principals.

**Acceptance:** Expired or wrong-audience token rejected.

### 012-R02 — Authorization

**Implementation:** Deny by default; enforce tenant, facility, patient, purpose and relationship at service and storage boundaries.

**Acceptance:** Cross-tenant object ID yields no data or existence leak.

### 012-R03 — Consent

**Implementation:** Version consent, lawful basis and purpose grants independently; propagate revocation and record retention exceptions.

**Acceptance:** Revocation blocks future access and invalidates cached grants.

### 012-R04 — Encryption

**Implementation:** TLS in transit, envelope encryption at rest, managed key rotation and scoped object access.

**Acceptance:** Rotated keys decrypt permitted historical records; revoked credentials fail.

### 012-R05 — Audit

**Implementation:** Append-only access and mutation records with actor, purpose, target, outcome and correlation ID; restrict audit access.

**Acceptance:** Unauthorized read attempt is recorded without leaking clinical payload.

### 012-R06 — Break glass

**Implementation:** Time-bound emergency access with reason, minimum scope, alert and retrospective review.

**Acceptance:** Emergency grant expires and cannot authorize research.

### 012-R07 — Research isolation

**Implementation:** Separate accounts, networks, datasets and egress; pseudonymization keys remain in controlled service.

**Acceptance:** Notebook cannot reach production database or arbitrary internet.

### 012-R08 — Threat management

**Implementation:** Threat-model prompt injection, supply chain, SSRF, ransomware and insider misuse; sandbox tools and scan signed builds.

**Acceptance:** Injected document cannot grant tool permission.

### 012-R09 — Privacy lifecycle

**Implementation:** Data inventory, retention schedules, legal holds, deletion workflows and subject rights; assess Ghana Data Protection Act and other applicable laws.

**Acceptance:** Deletion request produces tracked disposition and lawful exceptions.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `security`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 012-R01: Identity acceptance evidence attached.
- [ ] 012-R02: Authorization acceptance evidence attached.
- [ ] 012-R03: Consent acceptance evidence attached.
- [ ] 012-R04: Encryption acceptance evidence attached.
- [ ] 012-R05: Audit acceptance evidence attached.
- [ ] 012-R06: Break glass acceptance evidence attached.
- [ ] 012-R07: Research isolation acceptance evidence attached.
- [ ] 012-R08: Threat management acceptance evidence attached.
- [ ] 012-R09: Privacy lifecycle acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
