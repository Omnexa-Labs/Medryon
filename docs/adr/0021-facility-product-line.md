# ADR 0021 — One facility product line: HMS/PMS evolve into FacilityOS packs

- **Status**: Historical proposal; superseded for future FacilityOS design by [ADR 0028](0028-facilityos-reconciled-system-design.md), 2026-10-04. Existing HMS/PMS implementation remains unchanged.
- **Date**: 2026-09-26

## Context

Two facility products exist: `hms_service` + `hms_web` (DB-per-tenant hospital system, 78
endpoints, a flat `Visit` row) and `pms_service` + `pms_web` (standalone on-prem pharmacy system
federated to MedApp over a signed sync contract). Two blueprints describe a third shape:
[FacilityOS](../advance_docs/MedAPP_FacilityOS_AI_First_Clinical_Operating_System_Blueprint.md)
(35 domains, AI Doctor runtime, offline edge, FHIR/HL7/DICOM) and the narrower
[Partner Network](../advance_docs/MedAPP_Partner_Network_FacilityOS_Implementation_Blueprint.md)
§78 (Core + Clinic/Outpatient + Pharmacy packs first, inpatient later). FacilityOS §5 forbids a
third, fragmented product. The two blueprints also disagree on tenancy (shared schema with
`facility_tenants` rows) versus HMS's DB-per-tenant.

## Decision (proposed)

- There is **one** facility product line. `hms_service` is FacilityOS **Core + Outpatient
  pack**; `pms_service` is the **Pharmacy pack** (already ~1:1 with Partner Network §68–77).
  New facility capability lands in these services, never in a parallel codebase.
- Scope follows the Partner Network document, not the 35-domain one: outpatient MVP first
  (Partner Network §88 definition of done), inpatient/ADT/imaging/theatre only after outpatient
  proves demand. The 35-domain document is the long-horizon target.
- **Tenancy stays DB-per-tenant** for hospitals (isolation is the strongest security property
  the audit found in the repo) and per-deployment for pharmacies. Shared-schema tenancy is
  rejected for clinical data.
- A clinician-facing AI persona is added to the Core pack only after (a) a live LLM provider is
  configured for staging and (b) the grounding layer of ADR 0022 exists; drafts are never
  auto-executed (draft-vs-execute API split).
- Offline-first edge clients are out of scope for the current server-only portal architecture;
  revisit when a Level-0/1 facility (Partner Network §40) is actually onboarded.
- FHIR/HL7 adapters are built only when a connected partner HIS requires them (Partner Network
  §33), starting from the resources current models already map to (`MedicationRequest`,
  `Appointment`, `Observation`).

## Consequences

- PROJECT.md §3.6 must be amended: clinical decision support and NHIA claims adapters are in
  scope for the facility line; "insurance claims processing" as a MedApp-run business remains out.
- `hms_service` needs Encounter/Observation/Condition as first-class rows (replacing the flat
  `Visit`) before any CDS work; that is the first Core-pack slice.
- `docs/PMS_HANDOVER.md`'s standalone framing stays true; PMS becomes a pack by contract, not
  by relocation.
