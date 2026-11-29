# MED-ARCH-014 — UI UX Information Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-004, MED-ARCH-005, MED-ARCH-006, MED-ARCH-007

## 1. Scope and authority

Implement the ui ux information architecture workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 014-R01 — Navigation

**Implementation:** Role and facility scoped workspaces for clinical, nursing, diagnostics, pharmacy, research and administration; capability-driven navigation.

**Acceptance:** User without privileges cannot access hidden route directly.

### 014-R02 — Patient context

**Implementation:** Persistent patient banner with identifiers, encounter, allergies, acuity and context switch confirmation; avoid stale patient selection.

**Acceptance:** Switching patient cancels pending draft context or requires explicit reassignment.

### 014-R03 — Clinical workspace

**Implementation:** Three regions: navigation/worklist, primary task canvas, contextual evidence/MedMD panel; responsive layouts collapse safely.

**Acceptance:** Critical actions remain visible at supported viewport sizes.

### 014-R04 — Workflow UX

**Implementation:** Task inbox, ownership, dependencies, deadlines, escalation and handoff; no silent task completion.

**Acceptance:** Concurrent completion produces conflict and refresh.

### 014-R05 — Evidence UX

**Implementation:** Show source, date, status, uncertainty and evidence class; distinguish simulated anatomy from acquired images.

**Acceptance:** Users can identify simulated output in usability testing.

### 014-R06 — Scientific canvas

**Implementation:** Linked 2D/3D views, timeline, parameters, comparison and provenance; separate research mode from care.

**Acceptance:** Research artifact cannot be mistaken for signed clinical finding.

### 014-R07 — Accessibility

**Implementation:** Keyboard navigation, screen-reader semantics, focus management, contrast and non-color status indicators; target WCAG 2.2 AA.

**Acceptance:** Automated and manual accessibility checks pass agreed scope.

### 014-R08 — Low bandwidth

**Implementation:** Progressive loading, compressed previews, explicit offline and stale indicators; no hidden write retries.

**Acceptance:** Disconnected user sees unsynced status and cannot falsely assume order delivered.

### 014-R09 — Usability

**Implementation:** Test representative roles and emergency scenarios with clinicians; track task success and critical errors.

**Acceptance:** Critical use errors block release until mitigated.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `frontend`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 014-R01: Navigation acceptance evidence attached.
- [ ] 014-R02: Patient context acceptance evidence attached.
- [ ] 014-R03: Clinical workspace acceptance evidence attached.
- [ ] 014-R04: Workflow UX acceptance evidence attached.
- [ ] 014-R05: Evidence UX acceptance evidence attached.
- [ ] 014-R06: Scientific canvas acceptance evidence attached.
- [ ] 014-R07: Accessibility acceptance evidence attached.
- [ ] 014-R08: Low bandwidth acceptance evidence attached.
- [ ] 014-R09: Usability acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
