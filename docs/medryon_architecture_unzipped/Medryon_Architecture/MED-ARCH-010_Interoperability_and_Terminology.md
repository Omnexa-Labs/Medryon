# MED-ARCH-010 — Interoperability and Terminology

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-003, MED-ARCH-005, MED-ARCH-009

## 1. Scope and authority

Implement the interoperability and terminology workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 010-R01 — FHIR gateway

**Implementation:** Expose versioned R4 profiles for Patient, Encounter, Observation, Condition, ServiceRequest, DiagnosticReport, MedicationRequest and DocumentReference; validate references, cardinality and extensions; publish CapabilityStatement.

**Acceptance:** Reject invalid profile without partial clinical writes.

### 010-R02 — HL7 v2

**Implementation:** Persist raw messages with sender, facility, control ID and digest; map ADT, ORM and ORU through staging; distinguish transport ACK from clinical acceptance.

**Acceptance:** Replay duplicate ORU without duplicate observations; quarantine conflicting control IDs.

### 010-R03 — DICOM

**Implementation:** Use DICOMweb QIDO/WADO/STOW adapters; retain study/series/instance UIDs, transfer syntax and pixel provenance; isolate image access by patient scope.

**Acceptance:** Reject mismatched patient association and preserve original image bytes.

### 010-R04 — Terminology

**Implementation:** Version CodeSystem, ValueSet and ConceptMap; support SNOMED CT, ICD-10/11, LOINC, RxNorm, UCUM and UMLS subject to licensing; retain original coding and mapping equivalence.

**Acceptance:** Ambiguous mappings require review; historical records resolve against original release.

### 010-R05 — Identity

**Implementation:** Issuer-qualified identifiers, candidate matching and human reconciliation; never auto-merge on name alone.

**Acceptance:** Conflicting demographic records remain separate until approved.

### 010-R06 — Devices

**Implementation:** Normalize units, device identifiers, calibration, timestamps and quality flags; distinguish wearable readings from verified clinical observations.

**Acceptance:** Out-of-order readings preserve acquisition time and cannot overwrite verified data.

### 010-R07 — MedAPP

**Implementation:** Use scoped patient consent and authenticated patient/practitioner links; route patient-reported data to review and booking requests to workflow.

**Acceptance:** Revoked link blocks new reads; patient report cannot become signed diagnosis.

### 010-R08 — Research exchange

**Implementation:** Export approved snapshots to OMOP mappings and research manifests; support VCF, FASTQ and controlled genomic references; register CellML/SBML and imaging artifacts.

**Acceptance:** Export retains source versions and excludes unauthorized identifiers.

### 010-R09 — Connector operations

**Implementation:** Per-connector credentials, rate limits, checkpoint, retry and dead-letter queue; record mapping version and reconciliation status.

**Acceptance:** Crash after receipt resumes without duplicate clinical effect.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `integration`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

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

- [ ] 010-R01: FHIR gateway acceptance evidence attached.
- [ ] 010-R02: HL7 v2 acceptance evidence attached.
- [ ] 010-R03: DICOM acceptance evidence attached.
- [ ] 010-R04: Terminology acceptance evidence attached.
- [ ] 010-R05: Identity acceptance evidence attached.
- [ ] 010-R06: Devices acceptance evidence attached.
- [ ] 010-R07: MedAPP acceptance evidence attached.
- [ ] 010-R08: Research exchange acceptance evidence attached.
- [ ] 010-R09: Connector operations acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
