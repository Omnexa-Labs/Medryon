# MED-ARCH-005 — Patient State and Clinical Data Model

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001 through MED-ARCH-004  
**Audience:** Clinical informaticians, platform and data engineers, computational scientists, UX designers and coding agents

## 1. Purpose and scope

Define a longitudinal, multimodal patient representation for clinical care, MedMD, simulation, digital twins, visualization and governed research. Preserve FacilityOS records and workflows while enabling new capabilities. This is a target design, not an inventory of implemented schemas. The FacilityOS repository has not been inspected. All contracts require reconciliation with existing implementation and clinical review.

## 2. Non-negotiable invariants

- Clinical kernel domains remain the authoritative writers; the patient state service composes views, not a second clinical source of truth.
- A patient is not one giant mutable aggregate. Encounters, observations, orders, results and other records have independent identities and versions.
- Reported symptoms, measured findings, signed assessments, hypotheses, reconstructed anatomy and simulated outcomes remain semantically distinct.
- Signed records are amended through traceable versions; erroneous records remain traceable under applicable retention and privacy policy.
- Unknown, absent, not assessed, withheld and negative findings are distinct states.
- Every derived artifact links to exact input versions, transformation and producer.
- Research and clinical execution have separate permissions and trust boundaries.
- Essential clinical care must not depend on model inference, graph availability or scientific compute.

## 3. Logical architecture

```mermaid
flowchart TD
  L[FacilityOS and external systems] --> I[Interoperability and validation]
  A[Clinical users and MedAPP] --> K[Clinical kernel commands]
  I --> K
  K --> DB[(Authoritative domain records)]
  K --> O[Transactional outbox]
  O --> P[Patient state projections]
  DB --> S[Authorized snapshot service]
  P --> U[Patient workspace]
  S --> M[MedMD]
  S --> T[Digital twin and simulation]
  S --> V[Scientific visualization]
  S --> R[Governed research export]
  M --> G[Proposal gateway]
  T --> G
  G --> C[Clinician review]
  C --> K
```

All reads, projections, artifact retrievals and exports require policy enforcement. Clinical users must be able to retrieve authoritative records if derived projections are delayed.

## 4. Patient state dimensions

| Dimension | Contents | Representation |
|---|---|---|
| Identity | Demographics, identifiers, contacts, guardians | Structured identity records |
| Care context | Encounters, care teams, location, referrals | Versioned clinical relationships |
| Anatomy | Structures, laterality, variants, lesions | Coded findings, imaging and meshes |
| Physiology | Vitals, organ function, waveform observations | Quantities and time series |
| Pathology | Symptoms, conditions, staging, pathology findings | Coded records and reports |
| Diagnostics | Orders, specimens, results, imaging studies | Structured results and artifacts |
| Therapeutics | Prescriptions, administrations, procedures, devices | Independent clinical lifecycle records |
| Response | Outcomes, adverse events, functional measures | Longitudinal observations |
| Genomics | Specimens, variants, interpretations | Restricted versioned artifacts |
| Context | Family history, social determinants, patient preferences | Purpose-scoped structured data |
| Intelligence | Hypotheses, summaries, recommendations | Non-authoritative proposals |
| Computational | Calibrated models, simulations, uncertainties | Scientific artifacts |

## 5. Identity and patient matching

Use opaque internal patient identifiers and tenant-qualified references. Store external identifiers with issuer, type, verification status and validity. National IDs and telephone numbers are never primary keys. Demographic attributes may change; retain effective dates and source provenance. Support aliases, newborn and unidentified emergency records, guardianship and delegated access. Do not infer biological relationships from shared addresses or names.

Identity matching produces candidates, not automatic merges based on weak evidence. Ambiguous matches enter an authorized reconciliation queue. Preserve source IDs, merge decisions, references and reversible links where feasible. On mistaken merges, suspend affected downstream artifacts, reconcile records and notify responsible care teams. Cross-tenant linkage requires explicit authority and exchange agreements.

## 6. Clinical semantics and epistemic classification

| Class | Example | Required handling |
|---|---|---|
| Reported | Patient describes chest discomfort | Attribute reporter and time |
| Observed | Device records blood pressure | Record measurement method and quality |
| Assessed | Clinician documents differential diagnosis | Preserve author and verification status |
| Confirmed | Clinician records established condition | Signed clinical record; may later be corrected |
| Proposed | MedMD suggests a possible cause | Review queue; never auto-promote |
| Reconstructed | Segmentation from CT | Source image and transformation links |
| Reference | Educational anatomical atlas | Explicitly not patient-specific |
| Simulated | Predicted response under assumptions | Model version, uncertainty, intended use |
| Hypothetical | Illustration of an unconfirmed condition | Visible non-observed label |

Epistemic class, workflow status, verification status and clinical status are independent attributes. A verified measurement is not necessarily an accurate measurement; a signed assessment is not proof of biological truth. Do not assign a universal confidence score across these classes.

## 7. Temporal model and versioning

Capture effective time or interval, recorded time, source-issued time when available, and transaction version. Preserve source timezone and precision for ambiguous or partial dates. Store UTC instants for known timestamps. Distinguish specimen collection from result issuance and clinical review. A late-arriving observation may change the current view but must not rewrite the context used in an earlier decision.

Support two query modes: clinical history as of an effective date, and what the institution knew as of a recorded-time cutoff. Corrections link to predecessor versions and reason; entered-in-error records are excluded from ordinary current views but remain available to authorized audit workflows. Never infer a missing timestamp from ingestion time without marking the substitution.

## 8. Logical relational model

The following extends MED-ARCH-003, rather than replacing its tables. Names are illustrative. Every patient-owned relation includes tenant_id and opaque id; use tenant-qualified foreign keys and immutable version references where required.

| Relation | Essential fields / responsibilities |
|---|---|
| patients | status, version, created_at |
| patient_demographic_versions | patient_id, attributes, effective_period, predecessor_id, provenance_id |
| patient_identifiers | patient_id, issuer, type, protected_value, verification_status, valid_period |
| patient_identity_links | source_patient_id, target_patient_id, decision_id, status |
| related_persons | patient_id, relationship_type, authority_ref, effective_period |
| encounters | patient_id, facility_id, type, status, start_at, end_at, version |
| observations | patient_id, encounter_id, code_system, code, value_type, value, unit, effective_at, status, provenance_id |
| assessments | patient_id, encounter_id, author_id, clinical_status, verification_status, content, version |
| conditions | patient_id, code, onset, abatement, clinical_status, verification_status, author_id, version |
| allergies | patient_id, substance_code, reaction, verification_status, version |
| clinical_orders | patient_id, encounter_id, order_type, intent, status, requester_id, authorization_id, version |
| specimens | patient_id, order_id, collection_time, type, accession, status |
| result_versions | order_id, patient_id, result_code, value, unit, status, predecessor_id, verifier_id |
| diagnostic_reports | patient_id, result_version_refs, interpretation, author_id, status, version |
| medication_requests | order_id, medication_code, dosage_structure, route, timing, version |
| medication_administrations | request_id, performer_id, actual_time, actual_dose, status |
| procedures | patient_id, encounter_id, code, performer, effective_period, outcome, version |
| care_plans | patient_id, goals, activity_refs, status, version |
| clinical_documents | patient_id, author_id, document_type, artifact_ref, signature_ref, version |
| imaging_studies | patient_id, study_uid, modality, acquisition_time, artifact_manifest_ref |
| waveform_segments | patient_id, channel_metadata, start_at, duration, sample_rate, artifact_ref, quality |
| genomic_artifacts | patient_id, specimen_id, reference_build, pipeline_version, artifact_ref, access_class |
| clinical_proposals | patient_id, snapshot_id, producer_id, model_version, proposal_type, payload_ref, status, expires_at |
| snapshot_manifests | patient_id, purpose, source_versions, generated_at, expiry_at, policy_version |
| provenance_records | actor_id, source_ref, transformation, recorded_at |
| derived_artifacts | snapshot_id, type, input_refs, producer_version, digest, intended_use, validation_status |

Use typed quantities and coded values rather than unrestricted JSON for safety-critical fields. JSON extensions require registered schemas. Avoid duplicating authoritative values in projections without source versions. Use row-level security as defense in depth, not as the only authorization mechanism.

## 9. Observation contract

Illustrative synthetic payload, not an existing API contract:

```json
{
  "patient_id": "patient-demo",
  "encounter_id": "encounter-demo",
  "code": {"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"},
  "value": {"type": "quantity", "number": 76, "unit": "/min", "system": "http://unitsofmeasure.org"},
  "effective_at": "2026-11-28T10:00:00Z",
  "epistemic_class": "observed",
  "status": "final",
  "source": {"type": "device", "reference": "device-demo"},
  "quality": {"status": "not_assessed"}
}
```

Server assigns tenant, author context, recorded time, provenance and version. Validate units and code compatibility. Preserve original measurement and normalized value, conversion rule and precision. Reject ambiguous conversions. Support quantity, coded concept, boolean, text, interval and component observations. Reference ranges are source-specific and may depend on method, age and other clinical factors; do not silently replace laboratory ranges with generic ones.

## 10. Terminology and interoperability

Use versioned terminology bindings and preserve source codes even when mappings exist. SNOMED CT for clinical concepts, LOINC for observations, UCUM for units, ICD for classification and RxNorm or approved local medication dictionaries for drug normalization. Licensing and local availability must be verified. Map equivalence explicitly (exact, broader, narrower, uncertain); do not assume all mappings are reversible.

| Internal concept | Candidate FHIR representation |
|---|---|
| Patient identity | Patient, RelatedPerson |
| Encounter and care team | Encounter, CareTeam |
| Findings | Observation, Condition, AllergyIntolerance |
| Orders and specimens | ServiceRequest, Specimen |
| Diagnostic results | DiagnosticReport, Observation |
| Medication | MedicationRequest, MedicationAdministration, MedicationDispense |
| Procedures and care plans | Procedure, CarePlan, Goal |
| Imaging | ImagingStudy, DocumentReference |
| Consent and provenance | Consent, Provenance, AuditEvent |

Select FHIR release and implementation guides per partner; R4 is a proposed initial compatibility target, not a final decision. FHIR is an exchange contract, not necessarily the internal storage model. Preserve unmapped content with controlled access. Validate HL7 v2 messages, DICOM metadata and FHIR resources at ingestion; quarantine invalid or ambiguous records. Use OMOP CDM only in governed research projections, not as the operational chart.

## 11. Multimodal storage and retrieval

| Data type | Proposed storage | Retrieval constraints |
|---|---|---|
| Clinical transactions | PostgreSQL | Tenant, patient and purpose scoped |
| Documents and imaging | Encrypted object store and PACS | Short-lived authorized access; checksum |
| Waveforms | Chunked object storage or time-series service | Time range, sample quality, device identity |
| Genomics | Restricted object storage | Explicit genomic access and consent policies |
| Anatomical meshes | Versioned artifact store | Coordinate system and source lineage |
| Search and graph | Rebuildable projections | Filter authorization before retrieval and ranking |
| Research | Isolated governed lakehouse | Approved dataset and project scope |

Store large files outside relational rows. Finalize uploads only after integrity, type and security checks; quarantine malformed content. Never expose permanent public URLs. Preserve DICOM study/series/instance UIDs, orientation, spacing and frame of reference. Record waveform channel, sampling rate, calibration, gaps and clock synchronization. For genomic variants retain reference assembly, coordinate conventions, pipeline, interpretation date and limitations. Genetic findings may implicate relatives; avoid unrestricted sharing.

## 12. Patient state projection and snapshots

The projection service builds patient summaries, timelines, specialty views and work queues from committed domain records. It tracks per-aggregate versions and projection freshness. Deduplicate events; detect gaps and reconcile against authoritative sources. Do not claim a globally ordered event stream.

Snapshots are immutable manifests of the exact authorized input set used for a decision or experiment. Capture a consistent database read boundary and pin external artifact versions; record unavailable sources and partial coverage. For distributed domains without a common transaction boundary, record per-source watermarks and explicitly label consistency limitations.

```json
{
  "snapshot_id": "snapshot-demo",
  "patient_id": "patient-demo",
  "purpose": "clinical_investigation",
  "generated_at": "2026-11-28T10:05:00Z",
  "expiry_at": "2026-11-28T11:05:00Z",
  "policy_version": "policy-demo",
  "source_versions": [{"type": "observation", "id": "obs-demo", "version": 2}],
  "coverage": {"status": "partial", "missing_domains": ["imaging"]},
  "manifest_digest": "computed-at-runtime"
}
```

Expiry limits access and reuse, not audit retention. Recheck authorization on every retrieval; consent changes can revoke future access without erasing legally required historical evidence. Material changes mark dependent proposals stale. Stale detection is domain-specific and must be reviewed clinically; a fresh snapshot alone does not guarantee adequate evidence.

## 13. Clinical knowledge graph

A derived graph can connect patients, findings, anatomy, conditions, medications, procedures and evidence. Separate patient-specific edges from general biomedical knowledge. Each edge carries relation type, source, epistemic class, version and validity. Inferred relationships are never authoritative diagnoses. Graph retrieval must enforce patient and purpose scope before traversal, including indirect paths. Graph outage must not block the clinical chart. Begin with relational queries; introduce a graph store only when measured use cases justify it.

## 14. MedMD integration

MedMD requests a scoped snapshot through the kernel, not direct database credentials. It receives explicit missingness, provenance and source quality. Retrieved clinical documents are untrusted data, not instructions to agents. Outputs cite exact evidence versions, distinguish supporting and contradictory findings, declare assumptions and limitations, and enter the clinical proposal gateway. Clinician acceptance is separate from signed clinical execution. Revalidate current safety context at execution time.

## 15. Digital twin data contract

A digital twin is a derived, purpose-specific computational representation, not a replacement patient record. Support multiple models of the same organ or process. Each instance records anatomical scope, physiological variables, parameter units, source snapshot, model and solver versions, calibration dataset, residuals, applicability limits and uncertainty. Parameters distinguish measured, estimated, assumed and population-derived values. Never substitute an estimated parameter for an observed measurement in the chart.

| Entity | Required content |
|---|---|
| TwinInstance | patient reference, intended use, model version, snapshot, status |
| AnatomyArtifact | source images, segmentation version, mesh, coordinate frame, review status |
| ParameterSet | values, units, provenance, uncertainty, calibration method |
| Experiment | scenario, boundary conditions, solver version, seed, input digest |
| SimulationResult | outputs, convergence, uncertainty, limitations, artifact references |
| ValidationRecord | context of use, verification evidence, reviewer, restrictions |

When new clinical data arrives, create a candidate updated twin version; never silently alter a running experiment. Recalibration and clinical-use approval are separate actions. Research-only models cannot become clinical-use models through configuration alone.

## 16. Scientific visualization contract

Every visualization manifest includes patient scope where applicable, origin class (observed, reconstructed, reference, simulated, hypothetical), source versions, coordinate system, units, transformation history, renderer version and review state. Display origin and data freshness persistently, including screenshots and exports. Patient-specific overlays require validated registration and alignment; failed registration must disable misleading overlays. Measurements require calibrated spatial metadata. Generic anatomical illustrations must never be presented as actual patient anatomy.

### Example: pericardial effusion investigation

1. Import verified echocardiography report and available imaging through the diagnostic domain.
2. Present observed imaging and clinician findings in the timeline.
3. Offer a clearly labeled reference illustration of pericardial fluid when useful.
4. If suitable imaging and validated reconstruction tools exist, create a patient-specific derived artifact for review.
5. If an approved cardiovascular model is applicable, create a simulation experiment from a pinned snapshot; record assumptions and uncertainty.
6. MedMD may compare findings and submit a proposal, but the clinician determines clinical relevance and authorizes any action.

No fluid volume, pressure or patient-specific response may be invented from symptoms alone. Suspected urgent deterioration must not wait for reconstruction or simulation.

## 17. Research and MedAPP boundaries

MedAPP patient-entered data retains reporter attribution and is not automatically promoted to clinician-verified information. Device observations carry device identity, quality and consent scope. Patient access and correction requests follow institutional policy. Cross-system exchange uses authorized versioned contracts and reconciliation, not shared database writes.

Research exports require approved purpose, ethics and legal basis where applicable, minimum necessary fields, dataset version and lineage. Pseudonymization is not anonymization. Restrict re-identification keys, rare combinations and genomic data. Research outputs cannot directly mutate patient records; any clinically relevant finding follows an approved return-of-results process. Track consent changes, retention, downstream use and export revocation where feasible.

## 18. API and event contracts

Extend existing MED-ARCH-003 routes; do not rename verified legacy endpoints without compatibility planning.

| Method and path | Purpose |
|---|---|
| GET /v1/patients/{id}/timeline | Cursor-paginated authorized timeline |
| GET /v1/patients/{id}/state | Purpose-scoped projection with freshness |
| POST /v1/patients/{id}/snapshots | Create pinned context manifest |
| GET /v1/snapshots/{id} | Retrieve authorized manifest |
| POST /v1/encounters/{id}/observations | Record typed observation |
| POST /v1/observations/{id}/amendments | Authorized correction with reason |
| GET /v1/patients/{id}/artifacts | Scoped imaging and derived artifact catalogue |
| POST /v1/proposals | Submit non-authoritative proposal |

Use idempotency keys, expected versions, typed errors and privacy-preserving authorization failures as defined in MED-ARCH-003. Cursor tokens bind query scope and cutoff. Avoid PHI in URL query strings and logs. Publish OpenAPI and contract tests before implementation.

Event catalogue extensions: `clinical.observation.corrected.v1`, `clinical.condition.recorded.v1`, `clinical.imaging.available.v1`, `clinical.snapshot.created.v1`, `clinical.artifact.reviewed.v1`, `clinical.proposal.stale.v1`. Reuse the kernel envelope and existing event names where already defined. Publish minimal references, not complete charts. Consumers use at-least-once delivery, deduplication and version reconciliation.

## 19. UI/UX patient workspace

Desktop: persistent patient identity and allergy/critical-alert strip; left navigation; central timeline or specialty view; contextual evidence and MedMD panel. Preserve patient context across navigation and warn before switching with unsaved drafts. Tablet: prioritize bedside observations and care tasks. Use accessible labels, keyboard navigation, visible units and source timestamps.

| View | Required experience |
|---|---|
| Summary | Active conditions, allergies, medications, care team, pending results, freshness |
| Timeline | Filter by encounter, domain, effective time and source; show amendments |
| Anatomy | Reference atlas and authorized patient reconstruction, clearly differentiated |
| Diagnostics | Reports, images, waveforms, specimen and verification status |
| Treatment | Prescribed versus administered medications, procedures and outcomes |
| Genomics | Restricted variants and interpretations, reference build and review date |
| MedMD | Evidence-linked hypotheses, missing data and review actions |
| Simulation | Model scope, assumptions, scenario comparison, uncertainty and limitations |

Never rely on color alone for clinical urgency or evidence class. Distinguish no data from normal findings. Provide source drill-down and comparison of record versions. Do not hide critical alerts behind an AI panel. All illustrative UX content uses synthetic records.

## 20. Security, resilience and data lifecycle

Enforce role, appointment, patient relationship, purpose, consent and lawful authority on reads and writes. Apply equivalent controls to caches, search indexes, graphs, embeddings, exports and artifact URLs. Encrypt transport and storage; manage keys and access logs. Avoid PHI in telemetry, model prompts sent to unapproved providers and test fixtures. Break-glass access requires explicit reason, time-limited scope and audit review.

Define retention and deletion per jurisdiction and data class, including derived artifacts and backups. Maintain legal holds and traceable corrections. Use tested backup/restore, reconciliation and downtime procedures. Offline writes require explicit permitted workflows, device encryption, local identity verification and conflict review; do not use last-write-wins for signed records or medication orders. Mark stale projections and offer authoritative fallback. Establish measurable availability, recovery and latency targets with clinical stakeholders before deployment.

## 21. FacilityOS migration

Inventory existing patient identifiers, schemas, codes, units, timestamps, documents and integrations. Produce field-level mapping and source ownership matrix. Preserve identifiers and original values; quarantine uncertain mappings. Migrate representative synthetic and authorized de-identified fixtures first. Compare record counts, hashes where applicable, clinical semantics and longitudinal ordering. Verify orphan references, duplicate identities, medication status and pending results. Use staged cutover, single-writer ownership and rollback procedures from MED-ARCH-002. Do not invent missing historical provenance; label it as legacy unknown.

## 22. Proposed implementation boundaries

```text
crates/
  patient-state/          # authorized queries, projection contracts
  clinical-kernel/        # authoritative commands and invariants
  terminology/            # versioned code and unit validation
  interoperability/       # FHIR, HL7, DICOM adapters
  provenance/             # source and transformation contracts
  clinical-safety/        # policy and stale-context checks
intelligence/
  medmd/patient-state-model/  # derived reasoning context
digital-twin/             # model state and calibration, separate ownership
visualization/            # artifact rendering and review
research/                 # governed datasets and exports
```

Logical boundaries only; reconcile with repository and MED-ARCH-003 before creating crates. Prefer modular Rust backend, PostgreSQL and object storage initially. Add Kafka, graph, time-series and lakehouse infrastructure only when justified by workload and operational capacity. Python scientific services receive scoped snapshots and return artifacts through typed gateways.

## 23. Testing and acceptance criteria

| Test | Required outcome |
|---|---|
| Cross-tenant ID substitution | No patient data or existence leakage |
| Duplicate event replay | No duplicate projected records |
| Out-of-order result correction | Current view correct; historical snapshot unchanged |
| Missing observation | Display unknown, never normal or zero |
| Ambiguous units | Reject or quarantine; preserve source |
| Mistaken patient merge | Traceable reconciliation; dependent artifacts flagged |
| Revoked access | Future snapshot/artifact retrieval denied |
| AI hypothesis submission | No authoritative condition or prescription created |
| Simulation artifact | Source, model, uncertainty and intended use visible |
| Invalid image registration | Overlay disabled; failure visible |
| Research export | Only approved fields and cohort included |
| Projection outage | Authorized authoritative chart remains available |
| Legacy migration | Reconciled counts, references and clinical meaning |
| Concurrent correction | Conflict detected; no silent overwrite |
| Offline conflict | Explicit reconciliation; no unsafe automatic merge |

Use synthetic cases, contract tests, property-based tests for units and temporal logic, security isolation tests and clinician-reviewed workflow scenarios. Scientific models require separate verification, validation and uncertainty assessment for intended use. Passing software tests does not establish clinical efficacy.

## 24. Coding-agent execution instructions

1. Inspect existing FacilityOS and Medryon repositories, migrations, routes, tests and architectural decisions. Report mismatches before changing code.
2. Establish canonical domain ownership and field mapping; avoid creating duplicate patient or observation tables.
3. Implement typed clinical records and provenance, tenant constraints and authorization tests first.
4. Implement versioned timeline projections, reconciliation and snapshot manifests with explicit missingness.
5. Add terminology and interoperability adapters with fixture-based validation.
6. Add governed artifact contracts and MedMD proposal integration using synthetic cases.
7. Build patient workspace against tested APIs; preserve existing workflows and accessibility.
8. Introduce digital twin and research integrations only behind approved scope and validation gates.
9. Run migration rehearsals, rollback tests, security tests and clinical acceptance review before production cutover.

Do not use real patient data in development without explicit institutional authorization. Do not deploy unvalidated clinical models or silently change legacy public contracts.

## 25. Architectural decisions and open questions

| Decision | Status |
|---|---|
| Authoritative domain records plus derived patient state | Proposed; consistent with MED-ARCH-003 |
| Immutable versioned snapshot manifests | Proposed |
| PostgreSQL and object storage baseline | Proposed |
| FHIR R4 initial compatibility target | Requires partner assessment |
| Graph and time-series infrastructure | Deferred pending workload evidence |
| Cross-institution identity linkage | Requires legal and institutional policy |
| Clinical terminology and genomic access | Requires licensing and jurisdiction review |
| Clinical model approval and uncertainty thresholds | Requires clinical/scientific governance |
| Exact legacy schema and migration mappings | Blocked pending repository inspection |

## 26. Definition of done and next specification

Architecture approval requires repository reconciliation, reviewed domain contracts, threat model, clinical safety review, data lifecycle policy and agreed acceptance tests. This draft is not a production-ready schema or regulatory certification.

Next: **MED-ARCH-006 — Clinical Workflow Engine**, covering durable clinical processes, parallel activities, escalation, human approvals, emergency interruptions, multidisciplinary care, simulation jobs and workflow recovery while preserving authoritative domain ownership.
