# MED-ARCH-004 — Institutional and Department Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001, MED-ARCH-002, MED-ARCH-003  
**Audience:** Engineers, clinical informaticians, institutional administrators, UX designers and coding agents

## 1. Purpose

Define a configurable institutional operating model and specialty extension framework that preserves FacilityOS capabilities while supporting advanced clinical care, MedMD, medical simulation, digital twins, scientific visualization and medical research. This is a target specification, not an inventory of implemented features. Existing FacilityOS code and schemas have not been inspected.

## 2. Architectural invariants

- A department is an organizational unit, not a separate patient database or security tenant by default.
- A specialty is a reusable clinical capability definition; a department instance is a locally governed deployment of that definition.
- The clinical kernel remains the authoritative writer for clinical aggregates.
- Organization membership alone does not authorize access to patient records.
- Clinical privileges depend on verified credentials, scope of practice, appointment, facility, patient relationship, purpose and applicable consent or lawful authority.
- AI and simulation capabilities are optional, independently governed and never prerequisites for essential care.
- Research and clinical use have distinct authorization and data boundaries.
- Configuration changes are versioned, reviewed, reversible where safe, and auditable.
- Local configuration cannot weaken mandatory platform or jurisdictional safety controls.

## 3. Institutional topology

```mermaid
flowchart TD
 T[Tenant security boundary] --> O[Organization]
 O --> F[Facility or research site]
 O --> N[Network governance]
 F --> U[Organizational unit]
 U --> D[Department instance]
 U --> W[Ward or service unit]
 D --> C[Care teams]
 D --> S[Specialty package assignments]
 F --> L[Physical locations and equipment]
 N --> P[Policy and service agreements]
 S --> K[Clinical kernel contracts]
 C --> K
 S --> M[MedMD capability gateway]
 S --> V[Simulation and visualization gateway]
 S --> R[Research governance gateway]
```

Tenant, legal organization, facility and department are separate concepts. A tenant can host several organizations only where contracts and isolation policy permit. A hospital network may span tenants; cross-tenant exchange requires explicit agreements and authorized interoperability, not shared database queries. Organizational units form a validated acyclic hierarchy; matrix relationships such as shared laboratories and multidisciplinary teams use explicit links rather than multiple ambiguous parents.

## 4. Institution profiles

| Profile | Typical configuration | Required adaptation |
|---|---|---|
| Independent practitioner | One facility, general service, small team | Compact navigation, multiple scoped roles |
| Rural clinic | Registration, triage, consultation, pharmacy, referral | Low bandwidth, downtime workflows, external diagnostics |
| Specialist clinic | Specialty packages, appointments, procedures | Specialty documentation and follow-up |
| General hospital | ED, wards, theatre, laboratory, pharmacy | Bed management, handoffs, shared services |
| Teaching hospital | Multiple specialties, trainees, research | Supervision, co-signatures, teaching and ethics controls |
| Hospital network | Multiple facilities and shared services | Local policy, cross-facility referrals and reporting |
| Diagnostic centre | Laboratory or imaging services | Order intake, specimen or imaging lifecycle, verified results |
| Pharmacy | Dispensing and medication services | Prescription verification and reconciliation |
| Research institution | Studies, computational laboratories | Ethics approval, isolated datasets and compute |
| Public health organization | Surveillance and population analytics | Purpose-limited aggregate or authorized case data |

Profiles are onboarding templates, not hard-coded product editions. A facility can combine approved capabilities without changing its underlying data model.

## 5. Organizational domain model

| Entity | Responsibility |
|---|---|
| Tenant | Isolation, subscription and deployment boundary |
| Organization | Legal identity, ownership, governance |
| Facility | Licensed site, timezone, service availability |
| OrganizationalUnit | Hierarchy and administrative ownership |
| Department | Local clinical or research service instance |
| SpecialtyDefinition | Versioned reusable specialty semantics |
| DepartmentPackageAssignment | Approved package version and configuration |
| PractitionerAppointment | Professional assignment and effective dates |
| Credential | Verified qualification, issuer, expiry, restrictions |
| ClinicalPrivilege | Permitted activity and scope |
| CareTeam | Longitudinal or episode-specific collaboration |
| ServiceAgreement | Authorized service and referral relationship |
| Location | Ward, room, bed, theatre or virtual service location |
| Resource | Equipment, capacity, maintenance and availability |
| PolicyBinding | Effective policy and applicable scope |

Administrative hierarchy is not a substitute for patient access policy. Department heads may manage schedules without automatically gaining access to every patient chart.

## 6. Proposed relational contracts

Use opaque UUID identifiers, UTC timestamps, effective dates, optimistic versions and tenant-qualified foreign keys. Illustrative schema; reconcile with MED-ARCH-003 and legacy migrations before DDL.

| Table | Key fields and constraints |
|---|---|
| organizations | tenant_id, id, legal_name, status, version; unique tenant/id |
| facilities | tenant_id, id, organization_id, timezone, license_ref, status |
| org_units | tenant_id, id, facility_id, parent_id, type, status; prevent cycles |
| departments | tenant_id, id, unit_id, service_code, display_name, lifecycle, version |
| specialty_packages | id, package_key, version, manifest_digest, approval_state; immutable published versions |
| department_packages | tenant_id, department_id, package_id, config_revision, effective_from, effective_to |
| appointments | tenant_id, practitioner_id, department_id, role_id, valid_from, valid_to, status |
| credentials | practitioner_id, issuer, credential_type, verification_state, expires_at |
| privilege_grants | tenant_id, appointment_id, activity_code, constraints, approval_ref, validity |
| care_teams | tenant_id, id, patient_id, encounter_id nullable, purpose, status |
| care_team_members | tenant_id, team_id, appointment_id, responsibility, validity |
| service_agreements | source_org_id, target_org_id, service_scope, exchange_policy_ref, validity |
| resources | tenant_id, facility_id, location_id, type, operational_state, version |
| config_revisions | tenant_id, scope_id, revision, digest, approved_by, effective_at |

Cross-tenant service agreements require separately authorized records on both sides. Do not create unrestricted foreign-key traversal across tenant boundaries. Credential records must be access-controlled. Historical encounters retain the department and package version effective at the time of care.

## 7. Department extension framework

A package declares capabilities and references approved implementations. It must not contain arbitrary executable code, raw SQL or unrestricted model prompts. Extensions requiring code run through reviewed, versioned modules or isolated services with explicit permissions.

```yaml
apiVersion: medryon.omnexa/v1alpha1
kind: SpecialtyPackage
metadata:
  key: cardiology
  version: 0.1.0
spec:
  requiredKernelContract: v1
  terminologySets: [cardiology-core]
  roles: [cardiologist, cardiac-nurse]
  encounterTypes: [specialist-consultation, follow-up]
  templates: [cardiac-assessment]
  workflows: [cardiac-diagnostic-review]
  orderCatalogs: [cardiac-diagnostics]
  views: [cardiac-summary, imaging-review]
  intelligenceCapabilities: [cardiac-evidence-review]
  visualizationCapabilities: [reference-heart, authorized-dicom-viewer]
  simulationCapabilities: [reference-hemodynamics]
  researchCapabilities: [approved-cardiovascular-cohort]
  requiredPolicies: [clinical-review, model-purpose-restriction]
  defaultActivation: disabled
```

Identifiers are illustrative registry references, not assertions that these capabilities exist. Validate manifest schema, dependency versions, terminology licensing, required privileges, resource prerequisites, clinical review and security before activation. A package cannot grant privileges by itself.

## 8. Package and department lifecycle

```mermaid
stateDiagram-v2
 [*] --> Draft
 Draft --> Review
 Review --> Draft: changes requested
 Review --> Approved
 Approved --> Active: local readiness checks
 Active --> Suspended: safety or operational issue
 Suspended --> Active: approved remediation
 Active --> Retiring
 Suspended --> Retiring
 Retiring --> Retired: safe handover complete
```

Package publication and local department activation are separate approvals. Activation requires accountable owner, staffing, applicable credentials, configured resources, workflow tests and local policy approval. Suspending an AI capability must not suspend the entire department. Retiring a department blocks new assignments while preserving historical records and safely transferring active work. In-flight clinical workflows remain pinned to their approved version unless an explicit migration is reviewed.

## 9. Specialty catalogue

The catalogue is extensible and not a commitment to implement every specialty immediately.

| Family | Specialty packages |
|---|---|
| Primary and internal medicine | General practice, family medicine, internal medicine, geriatrics, infectious diseases, endocrinology, rheumatology, nephrology, gastroenterology, pulmonology, hematology |
| Cardiovascular | Cardiology, electrophysiology, cardiovascular surgery, vascular medicine and surgery |
| Neurological | Neurology, stroke medicine, neurosurgery, neurophysiology |
| Surgical | General surgery, orthopaedics, urology, plastic surgery, transplant surgery, anaesthesiology, perioperative care |
| Women and children | Obstetrics, gynaecology, maternal-fetal medicine, reproductive medicine, paediatrics, neonatology |
| Acute care | Emergency medicine, trauma, intensive care, ambulance coordination |
| Diagnostics | Radiology, pathology, microbiology, clinical chemistry, molecular diagnostics, nuclear medicine, transfusion medicine |
| Cancer and precision medicine | Medical, surgical and radiation oncology, clinical genetics, genomic medicine |
| Other clinical services | Dermatology, ophthalmology, ENT, dentistry, psychiatry, palliative care, rehabilitation, physiotherapy, occupational therapy, nutrition |
| Research and public health | Clinical research, epidemiology, biostatistics, bioinformatics, pharmacology, translational and computational medicine |

Nursing, pharmacy, laboratory and imaging are cross-cutting professional/service domains as well as potential departments. Do not duplicate their authoritative records for each specialty.

## 10. Specialty capability examples

| Department | Clinical workspace | Intelligence and visualization | Simulation or research |
|---|---|---|---|
| Cardiology | ECG, echo, cardiovascular history | Evidence review, heart anatomy and verified imaging | Validated hemodynamics and electrophysiology models |
| Neurology | Neurological exam, EEG, seizure history | Neuroimaging, anatomical layers, signal review | Approved neural or physiological models |
| Oncology | Staging, tumour board, treatment history | Pathology and imaging comparison | Research tumour models; validated treatment planning integrations |
| Orthopaedics | Musculoskeletal assessment, imaging, procedures | Bone reconstruction and measurements | Biomechanics and implant planning where validated |
| Emergency | Acuity, queues, resuscitation documentation | Time-critical observations and alerts | Training sandbox only by default; no delay to urgent care |
| Pharmacy | Reconciliation, dispensing, formulary | Interaction evidence and medication review | Approved PK/PD or PBPK models; no autonomous prescribing |
| Research | Protocols, cohorts, experiments | Scientific visualization and provenance | Isolated exploratory solvers, virtual cohorts and reproducible experiments |

These are intended capability categories. Clinical indications, accuracy and validation requirements belong to the relevant clinical and simulation specifications.

## 11. Workforce and authorization

Separate identity, credential verification, employment or affiliation, appointment, role and clinical privilege. A role is a bundle of potential permissions, not proof of clinical competence. Support temporary coverage, visiting specialists, trainees, supervision and delegation with explicit validity and constraints.

Authorization evaluation: authenticated identity -> tenant and facility scope -> active appointment -> verified credential and privilege -> patient relationship and purpose -> consent/lawful authority -> resource-specific policy -> safety constraints. Deny by default; enforce server-side on every request and subscription. Re-evaluate sensitive actions at commit time. Revocation must invalidate sessions or cached privileges within a defined and tested bound.

A rural clinician may hold several roles. Required independent checks must not be silently bypassed; if unavailable, use approved escalation or referral policies. Emergency break-glass access is time-limited, reason-coded, audited and reviewed; it does not automatically grant procedural privileges.

## 12. Multidisciplinary collaboration

Care teams can span departments and facilities where authorized. Membership records responsibility, purpose, patient or episode scope, effective dates and handover status. Support consultations, shared care plans, tumour boards, secure discussions, task assignments, result acknowledgements and escalation. Messages are not clinical orders; clinically relevant decisions must be signed into the authoritative record. Separate team communication from general staff channels.

## 13. Referrals and transfers

```mermaid
stateDiagram-v2
 [*] --> Requested
 Requested --> Triaged
 Triaged --> Accepted
 Triaged --> Declined
 Accepted --> HandoverPrepared
 HandoverPrepared --> InTransit: physical transfer
 HandoverPrepared --> Received: consultation or internal handoff
 InTransit --> Received
 Received --> Completed
 Requested --> Cancelled
 Accepted --> Cancelled: safe cancellation
```

Distinguish referral (request for expertise), transfer (change of care responsibility), and consultation (shared responsibility). A referral does not automatically discharge a patient. Capture urgency, reason, sending and receiving teams, minimum necessary clinical summary, pending results, medications, allergies, transport requirements where relevant, acceptance and handover acknowledgement. Maintain explicit responsibility until handover is confirmed. Emergency workflows must permit locally approved urgent escalation without waiting for optional administrative steps. Cross-facility exchanges use authorized FHIR or legacy adapters and track acknowledgement, retries and reconciliation.

## 14. Shared resources and operations

Model wards, beds, theatres, rooms, diagnostic devices and staff capacity separately from department hierarchy. Shared laboratories and imaging services accept orders from multiple departments through service contracts. Resource booking uses transactional conflict checks, maintenance status and capability constraints. Emergency overrides require authorized policy and audit. Integrate staffing, shift coverage, inventory, billing and service availability without making payment a technical prerequisite for emergency care.

## 15. MedMD, simulation and visualization integration

Department packages advertise approved tools and model purposes. The clinical kernel provides authorized versioned snapshots. MedMD requests typed investigations; the simulation gateway validates model version, intended use, input completeness, calibration, authorization and compute policy. Results return as evidence artifacts or proposals, never as signed diagnoses or orders.

Visualization must label observed, reconstructed, reference, simulated and hypothetical content. Patient-specific anatomy requires suitable imaging and verification. For pericardial effusion, a cardiology workspace may display reference anatomy alongside actual echo images and, if appropriate, a validated simulation. It must not present inferred anatomy as measured anatomy or delay urgent assessment.

Research mode permits exploratory models in isolated environments under approved data access. Promotion to clinical use requires separate verification, validation, risk assessment and approval. Clinical and research results retain model versions, inputs, provenance, uncertainty and limitations.

## 16. API contracts (proposed)

| Method and path | Purpose |
|---|---|
| POST /v1/organizations | Provision authorized organization |
| POST /v1/facilities | Register facility |
| GET /v1/facilities/{id}/departments | List authorized department instances |
| POST /v1/departments | Create draft department |
| POST /v1/departments/{id}/package-assignments | Request package assignment |
| POST /v1/departments/{id}/activation-requests | Submit readiness review |
| POST /v1/appointments | Create scoped appointment |
| POST /v1/privilege-grants | Request or approve privilege according to policy |
| GET /v1/me/workspace-context | Resolve authorized navigation and active context |
| POST /v1/care-teams | Create authorized care team |
| POST /v1/referrals | Submit clinical referral |
| POST /v1/referrals/{id}/transitions | Execute validated state transition |
| GET /v1/departments/{id}/capabilities | Resolve enabled and permitted capabilities |

Mutations require idempotency keys, expected versions where applicable, correlation IDs and authenticated actor context. Tenant scope is derived from trusted identity and validated resource context. Return structured errors for conflicts, missing prerequisites and forbidden actions without leaking protected resource existence. Clinical mutations use MED-ARCH-003 contracts rather than duplicating ownership here.

Example workspace context response (synthetic):

```json
{
  "facility_id": "facility-demo",
  "department_id": "cardiology-demo",
  "configuration_revision": 7,
  "navigation": ["overview", "patients", "encounters", "diagnostics"],
  "capabilities": [
    {"key": "reference-heart", "state": "available"},
    {"key": "patient-hemodynamics", "state": "unavailable", "reason": "not_approved"}
  ]
}
```

Navigation is a presentation projection, never an authorization token.

## 17. Events and consistency

| Event | Consumer examples |
|---|---|
| organization.created.v1 | Provisioning, audit |
| facility.registered.v1 | Administration, integration registry |
| department.activated.v1 | Workspace projections, scheduling |
| department.package_changed.v1 | Configuration cache, workflow registry |
| appointment.revoked.v1 | Identity and session invalidation |
| privilege.changed.v1 | Policy engine, audit |
| care_team.membership_changed.v1 | Access policy, task projections |
| referral.accepted.v1 | Care coordination, notification |
| transfer.received.v1 | Responsibility and capacity projections |
| resource.availability_changed.v1 | Scheduling |

Use the kernel transactional outbox, versioned envelopes, at-least-once delivery and idempotent consumers. Events carry minimum necessary identifiers, not unrestricted clinical payloads. Authorization-critical decisions must not rely solely on eventually consistent projections. Reconcile failed projections and monitor event lag.

## 18. UI/UX information architecture

The global shell remains consistent across institutions. A persistent context switcher identifies organization, facility, department and active professional role. Patient context is clearly separated from institutional context. Switching contexts clears unauthorized cached content and requires explicit confirmation before abandoning unsaved clinical work.

```text
+------------------------------------------------------------------+
| Medryon | Facility / Department | Search | Tasks | Profile        |
+-------------+-----------------------------------+----------------+
| Overview    | Department workspace              | Context panel  |
| Patients    | Work queue / patient timeline     | Care team      |
| Encounters  | Specialty tabs and actions        | MedMD evidence |
| Diagnostics | Imaging / scientific canvas       | Alerts         |
| Care teams  | Clinical documentation            | Pending tasks  |
| Research*   |                                   |                |
+-------------+-----------------------------------+----------------+
* Visible only when enabled and authorized.
```

| Workspace | Primary UX requirements |
|---|---|
| Department overview | Prioritized queues, staffing, pending results, service availability |
| Patient workspace | Persistent identity, allergies, timeline, orders, evidence and signed notes |
| Nursing | Triage, observations, handovers, medication administration |
| Diagnostics | Order queues, specimen tracking, imaging review, verification |
| Care coordination | Referral inbox, handover status, responsibility and deadlines |
| Simulation | Model provenance, scenario configuration, scientific canvas, uncertainty and review |
| Research | Clearly distinct research mode, approved datasets, experiments and compute quotas |
| Administration | Institution tree, onboarding, package configuration, credential and policy review |

Use progressive disclosure, keyboard accessibility, responsive layouts, visible data freshness, clear urgency labels, draft preservation and interruption recovery. Desktop supports split views and multi-monitor imaging; tablets prioritize bedside workflows. Avoid icon-only critical actions and color-only status. Design for low-bandwidth environments with explicit stale-data indicators and safe downtime procedures.

## 19. Institutional onboarding workflow

1. Verify organization identity, deployment boundary and applicable agreements.
2. Register facilities, licenses, locations and available services.
3. Choose institution profile and department templates.
4. Configure terminology, local workflows, resources and integrations.
5. Verify staff credentials and approve scoped appointments and privileges.
6. Configure consent, data residency, emergency and research policies.
7. Validate package dependencies, clinical workflows and downtime procedures using synthetic cases.
8. Obtain accountable institutional approval before activation.
9. Monitor readiness, access, safety and operational quality; review changes periodically.

## 20. Deployment and resilience

Begin with logical Rust modules in the clinical backend; avoid a microservice per department. Separate scientific workers and research compute from transactional care workloads. Tenant isolation must extend to storage, caches, search indexes, queues, logs, backups and model context. Use facility-local timezone for scheduling and UTC for event storage. Offline access requires encrypted scoped data, expiry, device authorization and explicit reconciliation; never silently merge conflicting orders or privileges. Local policy determines which actions are safe during downtime. Essential care remains available without MedMD or simulation.

## 21. FacilityOS migration mapping

Inventory actual legacy facility, department, practitioner, role, triage, referral, prescription and transfer entities. Build a mapping register containing source identifiers, target entities, transformations, ownership, reconciliation rules and rollback strategy. Preserve legacy identifiers and API consumers through adapters. Do not infer privileges from legacy job titles without review. Migrate one domain or facility cohort at a time using MED-ARCH-002 single-writer rules. Validate historical department references and active care responsibilities before cutover.

## 22. Proposed implementation structure

```text
crates/
  organization/
  department-registry/
  specialty-packages/
  workforce-appointments/
  identity-policy/
  care-coordination/
  facility-operations/
departments/
  manifests/
  templates/
  workflows/
  terminology/
packages/
  clinical-components/
  workspace-shell/
  specialty-renderers/
contracts/
  organization/
  department-packages/
  events/
tests/
  institutional-isolation/
  specialty-compatibility/
  clinical-workflows/
```

Names are provisional; reuse existing modules rather than creating parallel implementations. Keep simulation and MedMD integrations behind their existing governed gateways.

## 23. Implementation sequence and acceptance criteria

| Increment | Acceptance criteria |
|---|---|
| Institutional core | Tenant-qualified hierarchy; cycles rejected; cross-tenant access tests pass |
| Workforce | Expired credentials and revoked appointments block restricted actions; rural multi-role scenario passes |
| Package registry | Invalid manifests rejected; approved versions immutable; activation checks enforced |
| Department workspace | Role-aware navigation; direct unauthorized API access denied; context switching clears protected content |
| Care coordination | Referral and transfer state transitions validated; responsibility retained until acknowledgement |
| Shared services | Conflicting bookings rejected; diagnostic orders route without duplicate patient records |
| Advanced capabilities | Unapproved models blocked; simulation results cannot create orders; provenance visible |
| Research boundary | Clinical data inaccessible without approved export; research results cannot silently enter chart |
| Migration | Source/target reconciliation passes; legacy clients remain compatible; rollback rehearsed |
| Resilience | AI outage does not block essential workflows; stale/offline state clearly identified |

Additional tests: concurrent configuration changes, event replay, privilege revocation during active session, package suspension with active encounters, cross-facility transfer failure, unauthorized search and notification leakage, accessibility and low-bandwidth UX. Clinical acceptance requires qualified professional review; synthetic tests alone do not establish clinical safety.

## 24. Coding-agent instructions

Read MED-ARCH-001 through 003 and inspect the actual repository before changes. Produce an inventory of existing modules, schemas, routes, tests and migrations. Identify reuse opportunities and conflicts. Implement the smallest compatible increment with tests and documented ADRs. Do not replace working FacilityOS functionality, invent clinical rules, introduce arbitrary package execution or enable unvalidated medical models. Use synthetic fixtures, not real patient data. Report changed files, migration impact, test results, unresolved dependencies and rollback steps. Obtain review before destructive migrations or clinical activation.

## 25. Decisions and open questions

Proposed decisions: separate specialty definitions from department instances; use declarative versioned packages; retain shared clinical kernel; enforce scoped appointments and privileges; isolate research; use role-aware unified workspaces. Open questions: actual FacilityOS hierarchy and schema, tenant deployment model, credential verification providers, jurisdictional requirements, local specialty terminology, workflow runtime, offline authority rules, first pilot institution, clinical validation partners and package governance ownership. Cardiology is a candidate first advanced specialty, not an approved implementation priority.

## 26. Next specification

MED-ARCH-005 — Patient State and Clinical Data Model will define longitudinal records, clinical aggregate schemas, temporal semantics, terminology bindings, provenance, FHIR mappings, snapshot contracts and data boundaries for MedMD, simulation, digital twins and research.
