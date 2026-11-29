# MED-ARCH-015 — Medryon Design System

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-014

## 1. Scope and authority

Implement the medryon design system workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 015-R01 — Tokens

**Implementation:** Define semantic color, spacing, typography, elevation, motion and density tokens; clinical status colors reserved for meaning.

**Acceptance:** Theme changes preserve contrast and status semantics.

### 015-R02 — Components

**Implementation:** Build typed React components for patient banner, worklist, evidence card, order review, timeline, alert and consent.

**Acceptance:** Storybook states cover loading, error, empty, stale and permission denied.

### 015-R03 — Forms

**Implementation:** Use explicit units, validation, draft recovery, confirmation for high-risk actions and accessible errors.

**Acceptance:** Invalid dosage unit cannot submit.

### 015-R04 — Data display

**Implementation:** Use aligned numeric columns, reference intervals, missing-value labels and accessible charts.

**Acceptance:** Missing measurement never renders as zero.

### 015-R05 — Scientific viewer

**Implementation:** Provide modality-specific controls, orientation, scale, legends and provenance overlay.

**Acceptance:** View exports retain scale and simulation labels.

### 015-R06 — Interaction

**Implementation:** Define focus, keyboard shortcuts, undo for nonclinical drafts and confirmation for irreversible actions.

**Acceptance:** Keyboard-only user can complete approved workflow.

### 015-R07 — Localization

**Implementation:** Externalize strings, dates, units and locale formats; preserve canonical values.

**Acceptance:** Locale switch does not change stored dose or timestamp.

### 015-R08 — Governance

**Implementation:** Version components and tokens, visual regression and accessibility gates; document deprecations.

**Acceptance:** Breaking component change requires migration note.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `design-system`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 015-R01: Tokens acceptance evidence attached.
- [ ] 015-R02: Components acceptance evidence attached.
- [ ] 015-R03: Forms acceptance evidence attached.
- [ ] 015-R04: Data display acceptance evidence attached.
- [ ] 015-R05: Scientific viewer acceptance evidence attached.
- [ ] 015-R06: Interaction acceptance evidence attached.
- [ ] 015-R07: Localization acceptance evidence attached.
- [ ] 015-R08: Governance acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
