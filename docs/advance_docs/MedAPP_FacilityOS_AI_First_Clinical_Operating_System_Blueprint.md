# MedAPP FacilityOS
## AI-First Clinical Operating System — Full Functional Implementation Blueprint

> **Status:** Target product and implementation architecture  
> **Scope:** Full clinical and care-operations platform for hospitals, clinics, pharmacies and connected facilities — excluding general HR/payroll/enterprise ERP  
> **Product position:** AI-first clinical operating system for the entire health workforce  
> **Primary rollout:** Ghana / Africa-first  
> **Architecture:** Global, standards-based, offline-capable, interoperable  
> **Backend:** Python + FastAPI  
> **Web:** modern responsive web application  
> **Mobile/tablet:** role-aware staff applications where useful  
> **Primary transactional store:** PostgreSQL  
> **Cache / transient workflow state:** Redis  
> **Documents / images:** object storage  
> **Search / retrieval:** structured search + approved vector retrieval  
> **Clinical grounding:** MedAPP Medical Grounding & Compliance Layer  
> **Interoperability:** FHIR R4/R4B/R5 adapters, HL7 v2 where needed, DICOM for imaging, REST/webhooks/vendor adapters  
> **Workflow / CDS:** deterministic workflow engine + FHIR PlanDefinition/Library/CQL-compatible artifacts where appropriate  
> **Offline:** encrypted edge store + sync engine  
> **Audience:** Codex, backend engineers, frontend engineers, ML/AI engineers, solution architects, clinical informaticians, security engineers, facility operations teams and clinical governance teams

---

# 1. Product Definition

MedAPP FacilityOS is not simply:

```text
hospital administration software
```

and it is not simply:

```text
an EHR with an AI chatbot
```

FacilityOS is:

> **An AI-first clinical operating system through which an entire healthcare facility performs patient-facing clinical work, care coordination, medication management, diagnostics, scheduling, facility operations and longitudinal care — while remaining directly connected to MedAPP's patient ecosystem.**

The system is designed for:

- doctors;
- nurses;
- pharmacists;
- laboratory professionals;
- radiology/imaging staff;
- midwives;
- allied-health professionals;
- reception/front desk;
- medical records teams;
- care coordinators;
- billing/cashier staff;
- facility clinical administrators;
- operational administrators;
- facility leadership.

It deliberately does **not** attempt to become a general corporate ERP/HR/payroll suite.

---

# 2. Strategic Position

The target product is:

```text
                    MedAPP FacilityOS

           Clinical Operating System
                    +
              AI Clinical Layer
                    +
            Facility Operations
                    +
             Provider Network
                    +
          Patient / MedAPP Bridge
                    +
          Interoperability Platform
                    +
              Offline Edge
```

The system should support:

```text
Small Clinic
Community Facility
Specialist Clinic
Hospital
Multi-site Hospital Group
Pharmacy
Diagnostic Centre
Laboratory
```

through configuration and modular packs, not customer-specific forks.

---

# 3. The "AI Doctor" Concept

The user's phrase **AI Doctor** is intentionally strong.

FacilityOS should interpret it technically as:

> **A professional-grade clinical AI that can reason over a patient's authorized longitudinal record, current encounter, medications, labs, observations, clinical guidelines and medical evidence; ask and answer medical questions; identify missing information; surface differentials and risks; draft plans/orders/notes; and coordinate tools — while remaining grounded, auditable and governed by clinical safety policy.**

This is much more than:

```text
generic LLM chat
```

It is:

```text
Patient Chart
    +
Medical Grounding Layer
    +
Current Encounter
    +
Clinical Pathways
    +
Facility Policy
    +
Tools
    +
Safety Supervisor
        ↓
Clinical AI
```

However, product naming and autonomy must remain jurisdiction-aware.

Internal/product architecture may call the capability:

```text
AI Doctor
Clinical AI
MedAI Clinical
Clinical Copilot
```

but external claims must match the approved intended use and regulatory status.

---

# 4. AI Doctor Is Not a Standalone Bot

The AI Doctor should be available across the system.

Examples:

```text
Doctor workspace
→ "Summarize this patient's last 6 months."

Nurse workspace
→ "What changed since the night shift?"

Pharmacist
→ "Check this medication list for conflicts."

Lab professional
→ "Show previous potassium values and specimen context."

Care coordinator
→ "What is still pending before discharge?"
```

Same AI platform.

Different:

- permissions;
- patient context;
- workflow tools;
- allowed actions;
- professional scope;
- safety policies.

---

# 5. Core Architectural Principle

FacilityOS should have **one shared clinical platform** with role-specific workspaces.

Do not create disconnected applications for:

```text
Doctor
Nurse
Pharmacy
Lab
Reception
```

that each maintain separate patient truth.

Instead:

```text
                    Shared Clinical Platform

                           Patient
                              │
              ┌───────────────┼────────────────┐
              ▼               ▼                ▼
          Doctors           Nurses         Pharmacists
              │               │                │
              ├───────────────┼────────────────┤
              ▼               ▼                ▼
          Lab Staff      Care Team        Admin/Records
                              │
                              ▼
                  One Longitudinal Record
```

---

# 6. FacilityOS Functional Domains

The complete target system contains:

1. Organization & Facility Configuration
2. Identity, Staff & Clinical Roles
3. Patient Registry & Master Patient Index
4. Scheduling & Appointments
5. Check-in & Queue
6. Triage
7. Outpatient Encounters
8. Emergency / Acute Care
9. Inpatient / Ward / Bed Management
10. Nursing
11. Medication & Prescribing
12. eMAR / Medication Administration
13. Pharmacy
14. Laboratory
15. Imaging / Radiology Integration
16. Clinical Orders
17. Procedures
18. Surgery / Theatre Scheduling
19. Referrals
20. Care Plans & Care Coordination
21. Discharge & Transition of Care
22. Telemedicine / Virtual Care
23. Clinical Documents
24. Clinical Forms
25. Professional Communication / Handover
26. Billing / Payments / Claims Foundation
27. Clinical Inventory Where Necessary
28. Patient Engagement / MedAPP Bridge
29. Clinical Decision Support
30. AI Clinical Platform
31. Operational Command Centre
32. Clinical / Operational Analytics
33. Interoperability
34. Offline Edge
35. Security, Consent, Audit & Compliance

---

# 7. What FacilityOS Does NOT Initially Own

FacilityOS should not initially build:

```text
Payroll
Recruitment
Performance management
General ledger
Corporate accounting
Tax management
Enterprise procurement suite
Fleet management
Facilities maintenance
Generic project management
Corporate HRIS
```

Integration points should exist.

These capabilities should only move into FacilityOS if they directly become necessary to support clinical operations and there is a strong strategic business case.

---

# 8. Facility Hierarchy

```text
Organization
    │
    ├── Facility
    │     ├── Department
    │     │     ├── Service
    │     │     ├── Room
    │     │     └── Clinical Unit
    │     │
    │     └── Location
    │
    └── Facility
```

Example:

```text
Teaching Hospital
    │
    ├── Emergency Department
    ├── Cardiology
    ├── Pharmacy
    ├── Laboratory
    ├── Radiology
    ├── Ward A
    └── Theatre
```

---

# 9. Identity & Workforce

FacilityOS needs workforce identity and authorization, not HR/payroll.

Core objects:

```text
UserIdentity
Practitioner
PractitionerCredential
PractitionerRole
FacilityMembership
ClinicalUnitMembership
AccessPolicy
ShiftContext
```

One practitioner may work across multiple organizations.

FHIR alignment:

```text
Practitioner
PractitionerRole
Organization
Location
HealthcareService
```

---

# 10. Authorization

Use RBAC + contextual authorization:

```text
Role
+
Facility
+
Department
+
Patient relationship
+
Encounter participation
+
Purpose of use
+
Resource sensitivity
+
Current workflow
```

A facility admin is not automatically allowed to read all clinical records.

---

# 11. Patient Registry & Master Patient Index

Facility patient identity and MedAPP patient identity remain separate but linkable:

```text
Facility Patient Record
        ↕
Identity Link
        ↕
MedAPP PatientProfile
```

Support deterministic/probabilistic matching.

Never auto-merge ambiguous patients.

---

# 12. Patient Summary

Authorized professionals see a fast structured summary:

```text
Demographics
Allergies
Active conditions
Current medications
Critical alerts
Recent visits
Recent labs
Recent vitals
Care plans
Upcoming tasks
Recent admissions
```

AI summaries are supplementary, never the authoritative record.

---

# 13. Patient Timeline

One longitudinal timeline covers:

```text
Encounter
Lab
Medication order
Medication dispense
Medication administration
Procedure
Imaging
Referral
Admission
Discharge
Clinical document
Care-plan activity
```

---

# 14. Front Door

```text
Appointment / Walk-in / Referral / Emergency
                 ↓
              Arrival
                 ↓
            Registration
                 ↓
              Check-in
                 ↓
        Triage if applicable
                 ↓
                Queue
                 ↓
              Encounter
```

---

# 15. Scheduling & Queue

Canonical objects:

```text
HealthcareService
PractitionerRole
Schedule
Slot
Appointment
```

Queue states:

```text
registered
checked_in
waiting
called
in_service
paused
transferred
completed
left_without_being_seen
```

---

# 16. Triage

Capture:

```text
presenting complaint
vitals
pain
consciousness
red flags
pregnancy status where relevant
allergies
medications
triage category
destination
```

AI may identify missing information and rule matches.

Critical triage logic remains clinically validated and policy-driven.

---

# 17. Outpatient Encounter

Doctor workspace:

```text
Patient Summary
      │
      ├── Chief Complaint
      ├── History
      ├── Review
      ├── Examination
      ├── Vitals
      ├── Problems
      ├── Assessment
      ├── Orders
      ├── Prescriptions
      ├── Procedures
      ├── Referrals
      ├── Care Plan
      └── Follow-up
```

---

# 18. Encounter Workspace

```text
┌──────────────────────────────────────────────┐
│ Patient Header + Safety Alerts               │
├───────────────┬──────────────────────────────┤
│ Timeline      │ Encounter Workspace          │
│ Labs          │ Complaint                    │
│ Medications   │ History                      │
│ Conditions    │ Assessment                   │
│ Documents     │ Plan / Orders                │
├───────────────┴──────────────────────────────┤
│ Clinical AI / AI Doctor                     │
└──────────────────────────────────────────────┘
```

---

# 19. AI Doctor Capabilities

The doctor's clinical AI can:

```text
summarize chart
summarize current encounter
answer clinical questions
identify missing history
surface relevant prior events
generate differential candidates
explain candidate relevance
surface red flags
retrieve guidelines
retrieve evidence
review medication list
check interactions
interpret lab trends
identify temporal changes
suggest order-set candidates
draft orders
draft prescription candidates
draft assessment/plan
draft referral
draft patient instructions
draft follow-up plan
draft discharge summary
draft clinical note
```

High-risk actions remain confirmation/signature gated.

---

# 20. Clinical AI Autonomy Levels

```text
LEVEL 0
No AI

LEVEL 1
Explain / summarize

LEVEL 2
Suggest

LEVEL 3
Draft structured action

LEVEL 4
Execute only after professional confirmation

LEVEL 5
Narrow policy-approved automatic execution
```

High-risk workflows default to Level 3–4.

Level 5 requires separate validation and regulatory authorization.

---

# 21. AI Action Proposals

AI creates typed proposals, not silent state changes.

```python
class ClinicalActionProposal:
    proposal_id: UUID
    proposal_type: str
    payload: dict
    evidence_refs: list[str]
    rule_refs: list[str]
    safety_status: str
    requires_signature: bool
```

Flow:

```text
AI proposes
   ↓
Professional reviews
   ↓
Modify / reject / accept
   ↓
Clinical validation
   ↓
Professional signs
   ↓
Action created
```

---

# 22. Ambient Documentation

Optional:

```text
Consultation audio
      ↓
Consent / recording policy
      ↓
Transcription
      ↓
Speaker separation
      ↓
Structured note draft
      ↓
Clinician review
      ↓
Sign
```

Never auto-finalize.

---

# 23. Nursing Workspace

Functions:

```text
assigned patients
ward list
triage
vitals
nursing assessment
care tasks
medication administration
fluid balance
intake/output
wound care
pain
falls risk
pressure injury risk
handover
escalation
discharge education
```

---

# 24. AI Nursing Copilot

Capabilities:

```text
summarize patient changes since last shift
identify overdue nursing tasks
surface abnormal vital trends
prepare handoff summary
explain medication administration instructions
identify missing documentation
surface care-plan goals
draft nursing note
```

---

# 25. Inpatient / Ward / Bed

Admission:

```text
Decision to Admit
      ↓
Admission request
      ↓
Bed / ward assignment
      ↓
Inpatient encounter
      ↓
Care team
      ↓
Orders
      ↓
Nursing plan
```

Bed states:

```text
available
reserved
occupied
cleaning
blocked
maintenance
isolation
```

---

# 26. Emergency / Acute Care

Emergency workspace supports:

```text
rapid registration
triage
resuscitation alerts
emergency encounter
orders
medications
procedures
imaging
lab
consults
admission/discharge/transfer
```

Core emergency workflows must remain usable during connectivity degradation.

---

# 27. Medication Model

Preserve distinct medication states:

```text
MedicationRequest
MedicationDispense
MedicationAdministration
MedicationStatement
```

Do not collapse them into one generic medication row.

---

# 28. Prescribing

```text
Medication search
      ↓
Canonical medication resolution
      ↓
Dose / route / frequency
      ↓
Patient context
      ↓
Allergy check
      ↓
Interaction check
      ↓
Duplicate therapy
      ↓
Relevant clinical constraints
      ↓
Clinician sign
      ↓
MedicationRequest
```

---

# 29. eMAR

```text
Signed MedicationRequest
       ↓
MAR schedule
       ↓
Due medication
       ↓
Nurse verifies patient
       ↓
Verify medication/dose/route/time
       ↓
Administer / hold / refuse / missed
       ↓
MedicationAdministration
```

---

# 30. Pharmacy Workspace

Functions:

```text
prescription queue
clinical verification
dispense
inventory
batch
expiry
stock
patient counseling
orders
pickup/delivery status where permitted
```

AI Pharmacist Copilot can support:

```text
medication reconciliation
interaction review
duplicate therapy
contraindication evidence
counseling draft
stock-compatible substitutions
```

Clinical substitution remains pharmacist/clinician governed.

---

# 31. Laboratory Workspace

Functions:

```text
order queue
specimen collection
accessioning
specimen status
test processing
result entry/import
verification
report finalization
critical result workflow
```

Lab workflow:

```text
ServiceRequest
      ↓
Collection task
      ↓
Specimen
      ↓
Processing
      ↓
Observation
      ↓
Verification
      ↓
DiagnosticReport
```

---

# 32. AI Lab Copilot

Capabilities:

```text
map test terminology
detect unit mismatches
compare with prior values
surface specimen/context issues
draft report comments where permitted
identify critical-value rule matches
```

Critical thresholds come from reviewed rules, not model memory.

---

# 33. Critical Result Workflow

```text
Critical result
     ↓
Rule match
     ↓
Verify result
     ↓
Notify responsible clinician
     ↓
Acknowledgement
     ↓
Escalation if not acknowledged
     ↓
Audit
```

---

# 34. Imaging / Radiology

FacilityOS should integrate PACS/RIS rather than initially build a full PACS.

FacilityOS owns:

```text
imaging order
schedule
workflow status
report
result link
```

PACS owns images when present.

Use:

```text
DICOM
DICOMweb
```

for imaging interoperability.

---

# 35. Unified Clinical Orders

Order composer supports:

```text
Lab
Imaging
Medication
Procedure
Consult
Referral
Diet
Nursing activity
```

Use `ServiceRequest` for suitable requested services.

---

# 36. Order Sets & Pathways

Facility-approved order sets and protocols are versioned clinical knowledge.

Potential representations:

```text
FHIR PlanDefinition
FHIR Library
CQL-compatible logic
native deterministic rules
```

Examples:

```text
admission order set
post-operative pathway
antenatal workflow
diabetes follow-up
```

---

# 37. WHO SMART Guidelines Integration

WHO Digital Adaptation Kits can contribute:

```text
personas
user scenarios
business workflows
core data dictionary
decision-support logic
indicators
functional/non-functional requirements
FHIR artifacts where available
```

Country/facility adaptation is required before production use.

---

# 38. Care Plan & Task Engine

```text
Problem
  ↓
Goal
  ↓
CarePlan
  ↓
Activities
  ↓
Tasks
  ↓
Progress / outcomes
```

Tasks can represent:

```text
collect specimen
administer medication
review result
prepare discharge
book follow-up
perform wound care
```

---

# 39. Referrals

Support:

```text
internal referral
external referral
specialist referral
diagnostic referral
```

States:

```text
draft
requested
accepted
scheduled
in_progress
completed
declined
cancelled
```

---

# 40. Discharge

Checklist:

```text
diagnoses
procedures
medication reconciliation
discharge medications
instructions
pending results
follow-up
referrals
warning signs
care-plan update
summary
```

AI may draft.

Clinician signs.

---

# 41. MedAPP Discharge Bridge

```text
FacilityOS discharge
      ↓
Longitudinal Health Memory
      ↓
Care Journey
      ↓
Medication Management
      ↓
Follow-up tasks
      ↓
MedAI context
```

---

# 42. Telemedicine

Support:

```text
virtual appointment
waiting room
video-provider adapter
clinical encounter
prescription
orders
follow-up
```

Clinical record remains in FacilityOS.

---

# 43. Clinical Documents

Support:

```text
referral
external result
discharge letter
prescription
imaging report
medical certificate
consent
procedure document
historical record
```

Use MedAPP Clinical Document Intelligence for extraction/classification.

---

# 44. Forms Engine

Dynamic forms:

```text
FormDefinition
FormVersion
FieldDefinition
Validation
Terminology Binding
Conditional Logic
FormResponse
```

This enables specialty adaptation without source-code forks.

---

# 45. Specialty Packs

Potential packs:

```text
Antenatal
Paediatrics
Cardiology
Diabetes
Hypertension
HIV
TB
Mental Health
Surgery
Emergency
Immunization
```

Each contains:

```text
forms
workflows
order sets
decision rules
indicators
dashboards
```

---

# 46. Professional Communication

Secure:

```text
care-team chat
patient-specific thread
handover
task comments
consult request
result acknowledgement
```

Patient-specific threads preserve patient and encounter context.

---

# 47. Patient MedAPP Integration

Patient may receive authorized:

```text
appointments
encounter summaries
prescriptions
medication history
lab results
imaging reports
referrals
care plans
follow-ups
billing/payment
```

Disclosure remains facility/jurisdiction dependent.

---

# 48. Billing Foundation

FacilityOS supports care-related billing:

```text
charge catalog
encounter charges
invoice
payer
payment
receipt
discount
claim status
```

It does not initially become a full accounting suite.

---

# 49. Clinical Inventory

FacilityOS may own limited clinical inventory necessary for care:

```text
medications
consumables
specimen supplies
procedure supplies
```

Not enterprise procurement.

---

# 50. Operational Command Centre

Dashboards:

```text
patient arrivals
queues
wait times
bed occupancy
appointments
no-shows
encounters
pending lab results
critical alerts
pharmacy status
service utilization
connection health
offline sync
```

---

# 51. Clinical Quality Dashboard

Possible measures:

```text
follow-up completion
medication reconciliation
critical-result acknowledgement
care pathway completion
documentation completeness
turnaround time
readmission indicators where available
```

Every indicator has an explicit definition and version.

---

# 52. AI Operations Assistant

Facility leaders can ask:

```text
"Which clinics have the longest waiting times?"
"How many lab reports await verification?"
"Which wards have pending discharge tasks?"
```

AI queries curated semantic/analytics APIs.

No unrestricted production SQL.

---

# 53. AI Platform Architecture

```text
                           Clinical User
                                │
                                ▼
                         Clinical AI UI
                                │
                                ▼
                          AI Runtime
                                │
       ┌────────────────────────┼────────────────────────┐
       ▼                        ▼                        ▼
 Context Builder          Tool Registry           Clinical Grounding
       │                        │                        │
       ▼                        ▼                        ▼
 Patient Snapshot       FacilityOS APIs          Knowledge/Guidelines
       │                        │                        │
       └────────────────────────┼────────────────────────┘
                                ▼
                       Clinical Safety Supervisor
                                │
                                ▼
                              LLM
                                │
                                ▼
                       Structured Response
                                │
                                ▼
                     Claim / Action Validation
                                │
                                ▼
                        Clinician Workspace
```

---

# 54. Clinical AI Tool Registry

Example tools:

```text
get_patient_summary
get_encounter
get_conditions
get_medications
get_allergies
get_labs
get_vitals
get_imaging_reports
get_care_plan
get_pending_tasks
get_guideline_context
get_medication_safety

draft_order
draft_prescription
draft_referral
draft_note
draft_discharge
```

Permissions depend on professional role.

---

# 55. General vs Patient-Context Medical Chat

FacilityOS supports both.

## General Medical Chat

No patient selected.

Grounded in reference medical knowledge.

## Patient-Context Chat

Clearly displays active patient.

Grounded in:

```text
authorized patient data
+
current encounter
+
medical knowledge
+
facility policy
```

The UI must make the difference unmistakable.

---

# 56. Clinical AI Modes

```text
GENERAL_REFERENCE
PATIENT_REVIEW
ENCOUNTER_ASSIST
MEDICATION_REVIEW
RESULT_REVIEW
DOCUMENTATION
HANDOVER
DISCHARGE
CARE_PLAN
```

Mode determines tools/context.

---

# 57. AI Safety

All clinical AI calls use the shared Clinical Safety Supervisor.

Possible decisions:

```text
allow
allow_with_caution
needs_information
needs_clinician_review
urgent_route
emergency_route
block
```

---

# 58. AI Failure Policy

If AI fails:

```text
FacilityOS must continue operating.
```

The AI is never required merely to:

```text
open a chart
record a vital
write a manual note
place a manual clinician order
administer medication
complete an encounter
```

---

# 59. Medical Grounding Failure

For high-risk AI:

```text
grounding unavailable
→ block/degrade clinical reasoning
```

Do not silently fall back to ungrounded model memory.

---

# 60. Interoperability

Support:

```text
FHIR R4/R4B/R5
HL7 v2
DICOM/DICOMweb
SMART App Launch
REST
webhooks
national adapters
```

Use a stable internal domain model behind adapters.

---

# 61. Core FHIR Resources

```text
Patient
Practitioner
PractitionerRole
Organization
Location
HealthcareService

Schedule
Slot
Appointment
Encounter
EpisodeOfCare

Condition
Observation
DiagnosticReport
Procedure

ServiceRequest
Task

Medication
MedicationRequest
MedicationDispense
MedicationAdministration
MedicationStatement

CarePlan
Goal

DocumentReference
Consent
Provenance
AuditEvent
PlanDefinition
Library
```

---

# 62. SMART on FHIR

Later-stage SMART-compatible integration can support:

```text
capability discovery
OAuth authorization
scoped access
EHR launch
standalone launch
```

---

# 63. Event Architecture

Examples:

```text
patient.registered

appointment.created
appointment.checked_in

triage.completed

encounter.started
encounter.completed

observation.recorded

medication.request.created
medication.dispensed
medication.administered

service_request.created

lab.result.finalized
critical_result.detected
critical_result.acknowledged

patient.admitted
patient.transferred
patient.discharged

care_task.created
care_task.completed

referral.created
referral.completed
```

---

# 64. Transactional Outbox

```text
DB transaction
├── clinical mutation
└── outbox event
```

Publish only after durable commit.

---

# 65. Data Architecture

```text
PostgreSQL
├── facility config
├── patients
├── encounters
├── tasks
├── orders
├── medications
├── lab workflow
├── inpatient
├── billing
└── audit metadata

Object Storage
├── documents
├── scans
├── reports
└── attachments

Redis
├── sessions
├── caches
├── queue state
└── locks

Medical Grounding
├── clinical knowledge
├── terminology
├── rules
└── evidence
```

---

# 66. PostgreSQL Schemas

Recommended:

```text
facility
identity
patients
scheduling
encounters
nursing
medications
pharmacy
laboratory
imaging
orders
care
inpatient
documents
billing
notifications
interoperability
ai
audit
```

---

# 67. Offline-First Architecture

```text
Facility Client
     │
     ▼
Encrypted Local Store
     │
     ├── read cache
     ├── allowed local writes
     └── command queue
     │
     ▼
Sync Engine
     │
     ▼
FacilityOS Cloud
```

Classify operations:

```text
OFFLINE_SAFE
OFFLINE_DRAFT_ONLY
ONLINE_REQUIRED
```

Do not use universal last-write-wins for clinical conflicts.

---

# 68. Offline Provenance

Capture:

```text
actor
device
local timestamp
server receipt timestamp
client sequence
sync status
```

---

# 69. Workspaces

## Front Desk

```text
search/register patient
appointments
check-in
queue
payments
referral arrival
```

## Doctor

```text
summary
encounter
orders
prescribing
AI Doctor
care plan
referral
discharge
```

## Nursing

```text
patient list
triage
vitals
tasks
eMAR
notes
handover
```

## Pharmacy

```text
prescription queue
safety
dispense
stock
orders
```

## Laboratory

```text
orders
specimens
results
validation
critical results
```

## Imaging

```text
orders
schedule
study status
report
PACS links
```

## Care Coordination

```text
care plans
referrals
pending tasks
follow-ups
discharge
```

## Clinical Admin

```text
services
forms
pathways
order sets
clinical policies
```

## Facility Operations

```text
queues
beds
utilization
connection health
operational metrics
```

---

# 70. AI Personas Over One Runtime

```text
Doctor
→ Clinical AI / AI Doctor

Nurse
→ AI Nursing Copilot

Pharmacist
→ AI Pharmacy Copilot

Lab
→ AI Lab Copilot

Care Coordinator
→ AI Care Coordination

Facility Leader
→ AI Operations Assistant
```

These are not unrelated LLM systems.

They are role-specific surfaces over one governed AI runtime.

---

# 71. Security

Minimum:

```text
OIDC
MFA
role/context authorization
tenant isolation
encryption at rest
TLS
secrets management
device/session control
audit
rate limiting
security monitoring
backups
disaster recovery
SBOM
dependency scanning
vulnerability management
```

---

# 72. Break-Glass

Emergency access requires:

```text
eligible clinical role
reason capture
time limitation
audit
post-event review
```

Facility admin status alone does not grant break-glass.

---

# 73. Audit & Provenance

Audit answers:

```text
who accessed or changed what
```

Provenance answers:

```text
who created/reported/verified/signed the clinical data
```

Keep separate.

---

# 74. Signed Clinical Records

```text
draft
  ↓
signed
  ↓
amendment
```

AI drafts are never considered signed records.

---

# 75. Regulatory / SaMD Boundary

Not every FacilityOS function is SaMD.

Examples:

```text
queue management
→ operational

appointment scheduling
→ operational

AI differential support
→ potentially regulated depending on intended use

diagnostic recommendation
→ higher regulatory concern

treatment recommendation
→ potentially regulated medical-device function
```

Each AI feature needs its own intended-use record.

---

# 76. AI Feature Registry

```python
class FacilityAIFeature:
    feature_id: str
    name: str
    users: list[str]
    intended_use: str
    decision_role: str
    input_types: list[str]
    output_types: list[str]
    autonomy_level: int
    human_review_required: bool
    jurisdictions: list[str]
    regulatory_status: str
```

---

# 77. Clinical Governance

FacilityOS requires governance functions for:

```text
clinical safety
medication safety
lab/diagnostics
nursing
AI
privacy/security
regulatory/quality
```

---

# 78. Clinical Knowledge Governance

Order sets, pathways and rules need:

```text
owner
source
jurisdiction
version
effective date
review date
approval
```

No permanent unversioned clinical logic.

---

# 79. Evaluation

Four layers:

```text
workflow correctness
clinical safety
AI quality
operational resilience
```

Golden journeys:

```text
walk-in outpatient
scheduled outpatient
emergency
admission
ward transfer
medication administration
lab critical value
prescription-to-dispense
referral
discharge
telemedicine
offline clinic day
```

---

# 80. AI Doctor Golden Cases

Include:

```text
simple chart summary
multi-morbidity
medication conflict
contradictory records
critical lab
missing context
pregnancy
paediatrics
fake medical claim
fake citation
outdated guideline conflict
```

---

# 81. Release Gate

No clinical AI release without:

```text
offline evaluation
safety regression
clinical review
security review
prompt/model traceability
rollback plan
```

---

# 82. Backend Folder Structure

```text
facilityos/
│
├── domain/
│   ├── facilities/
│   ├── workforce/
│   ├── patients/
│   ├── scheduling/
│   ├── queue/
│   ├── encounters/
│   ├── nursing/
│   ├── medications/
│   ├── pharmacy/
│   ├── laboratory/
│   ├── imaging/
│   ├── orders/
│   ├── procedures/
│   ├── care/
│   ├── inpatient/
│   ├── documents/
│   ├── forms/
│   ├── billing/
│   └── audit/
│
├── clinical_ai/
│   ├── runtime/
│   ├── context/
│   ├── tools/
│   ├── proposals/
│   ├── safety/
│   ├── prompts/
│   └── evaluation/
│
├── pathways/
│   ├── definitions/
│   ├── rules/
│   ├── cql/
│   └── runtime/
│
├── interoperability/
│   ├── fhir/
│   ├── hl7v2/
│   ├── dicom/
│   ├── smart/
│   └── connectors/
│
├── offline/
│   ├── sync/
│   ├── conflict/
│   └── policies/
│
├── api/
├── repositories/
├── events/
├── jobs/
├── infrastructure/
├── migrations/
└── tests/
```

---

# 83. Frontend Folder Structure

```text
app/
├── shell/
├── patient_context/
├── workspaces/
│   ├── front_desk/
│   ├── doctor/
│   ├── nursing/
│   ├── pharmacy/
│   ├── laboratory/
│   ├── imaging/
│   ├── care_coordination/
│   ├── clinical_admin/
│   └── operations/
├── clinical_ai/
├── timeline/
├── forms/
├── orders/
├── notifications/
└── offline/
```

---

# 84. High-Level API Groups

```text
/api/v1/facilities
/api/v1/staff
/api/v1/patients
/api/v1/services

/api/v1/schedules
/api/v1/appointments
/api/v1/queue

/api/v1/encounters
/api/v1/observations
/api/v1/conditions
/api/v1/procedures

/api/v1/orders
/api/v1/tasks

/api/v1/medications
/api/v1/pharmacy

/api/v1/laboratory
/api/v1/imaging

/api/v1/care-plans
/api/v1/referrals
/api/v1/admissions
/api/v1/discharges

/api/v1/documents
/api/v1/forms

/api/v1/billing
/api/v1/payments

/api/v1/clinical-ai
/api/v1/analytics

/api/v1/interoperability
```

---

# 85. Clinical AI APIs

```text
POST /api/v1/clinical-ai/sessions
POST /api/v1/clinical-ai/sessions/{id}/messages

POST /api/v1/clinical-ai/sessions/{id}/proposals/{proposal_id}/accept
POST /api/v1/clinical-ai/sessions/{id}/proposals/{proposal_id}/reject

GET /api/v1/clinical-ai/sessions/{id}/trace
```

---

# 86. Draft vs Execution API Separation

AI can call:

```text
POST /draft/orders
POST /draft/prescriptions
POST /draft/referrals
```

Licensed/professional actions call:

```text
POST /orders
POST /medication-requests
POST /referrals
```

with explicit authorization/signature.

---

# 87. Implementation Roadmap

## Stage 0 — Platform Foundation

Build:

- organization/facility/unit;
- workforce identity;
- PractitionerRole;
- authorization;
- patient registry;
- audit;
- event envelope.

## Stage 1 — Front Door

Build:

- MPI;
- registration;
- appointments;
- check-in;
- queue.

## Stage 2 — Outpatient

Build:

- encounter;
- notes;
- vitals;
- conditions;
- orders;
- prescriptions;
- referrals;
- follow-up.

At this point FacilityOS is a functional clinic system.

## Stage 3 — Clinical AI Foundation

Build:

- AI runtime;
- context builder;
- grounding client;
- safety;
- general medical chat;
- patient-context chat;
- chart summary;
- note drafting.

## Stage 4 — Pharmacy

Build:

- prescribing;
- safety;
- pharmacy queue;
- inventory;
- dispensing.

## Stage 5 — Laboratory

Build:

- orders;
- specimen;
- results;
- verification;
- critical-result workflow.

## Stage 6 — Nursing

Build:

- nurse lists;
- assessments;
- tasks;
- vitals;
- handover;
- Nursing Copilot.

## Stage 7 — Inpatient

Build:

- admission;
- wards;
- beds;
- transfers;
- inpatient encounter;
- discharge.

## Stage 8 — eMAR

Build medication-administration workflow.

## Stage 9 — Care Plans & Pathways

Build:

- Goal;
- CarePlan;
- Task;
- pathway engine;
- order sets;
- SMART guideline adaptation.

## Stage 10 — Imaging

Integrate PACS/DICOM and imaging reports.

## Stage 11 — Discharge / MedAPP Integration

Build complete longitudinal transition.

## Stage 12 — Emergency

Build dedicated emergency workspace and offline resilience.

## Stage 13 — Procedures / Theatre

Build procedure scheduling/checklists/documentation.

## Stage 14 — Billing / Claims

Build care-related billing and payer adapters.

## Stage 15 — Offline Edge

Productionize encrypted offline storage, sync and conflict handling.

## Stage 16 — Specialty Packs

Start with high-value local clinical programs.

## Stage 17 — SMART/FHIR App Ecosystem

Support trusted external clinical apps where valuable.

## Stage 18 — Multi-Site Enterprise

Cross-facility identity, referral, roles and analytics.

## Stage 19 — Global Country Packs

Add regulatory, pharmacy, payer, national HIE and data-residency integrations.

## Stage 20 — Advanced AI Autonomy

Only after evidence, governance and regulatory clearance.

---

# 88. Outpatient MVP Definition of Done

```text
Facility created
      ↓
Professionals onboarded
      ↓
Services/schedules configured
      ↓
Patient registered
      ↓
Appointment/walk-in
      ↓
Check-in/queue
      ↓
Doctor opens patient
      ↓
Clinical AI summarizes history
      ↓
Encounter documented
      ↓
Vitals recorded
      ↓
Prescription checked
      ↓
Lab ordered
      ↓
Referral/follow-up created
      ↓
Encounter completed
      ↓
MedAPP longitudinal record updated
```

---

# 89. Full Clinical Definition of Done

FacilityOS can support:

```text
Patient arrival
   ↓
Registration
   ↓
Triage
   ↓
Outpatient / Emergency
   ↓
Clinical encounter
   ↓
Orders
   ├── Medication
   ├── Laboratory
   ├── Imaging
   ├── Procedure
   └── Referral
   ↓
Results
   ↓
Care plan
   ↓
Admission where required
   ↓
Nursing / eMAR
   ↓
Transfer
   ↓
Discharge
   ↓
Follow-up
   ↓
MedAPP longitudinal care
```

while every professional has an AI-first, grounded assistant relevant to their role.

---

# 90. Final Architecture

```text
                              PATIENT
                                 │
                    ┌────────────┴────────────┐
                    ▼                         ▼
                 MedAPP                  FacilityOS
                    │                         │
                    │                  Patient Registry
                    │                         │
                    │       ┌─────────────────┼──────────────────┐
                    │       ▼                 ▼                  ▼
                    │   Front Desk         Clinical           Diagnostics
                    │       │                 │                  │
                    │   Scheduling       Doctor/Nurse       Lab/Imaging
                    │       │                 │                  │
                    │       └─────────────────┼──────────────────┘
                    │                         ▼
                    │                    Orders / Tasks
                    │                         │
                    │          ┌──────────────┼─────────────┐
                    │          ▼              ▼             ▼
                    │       Pharmacy      Inpatient      Referrals
                    │          │              │             │
                    │          └──────────────┼─────────────┘
                    │                         ▼
                    │                      Discharge
                    │                         │
                    └─────────────────────────┼───────────────┐
                                              ▼               │
                                   Longitudinal Health Memory │
                                              │               │
                                              ▼               │
                                         Care Journey         │
                                                              │
══════════════════════════════════════════════════════════════╪═════
                                                              │
                    AI-FIRST CLINICAL LAYER                   │
                                                              │
                    Clinical AI / AI Doctor ◄─────────────────┘
                              │
                 ┌────────────┼─────────────┐
                 ▼            ▼             ▼
            Chart Context   Tools       Medical Grounding
                 │            │             │
                 └────────────┼─────────────┘
                              ▼
                     Safety Supervisor
                              │
                              ▼
                    Structured Proposals
                              │
                              ▼
                  Professional Review/Sign

════════════════════════════════════════════════════════════════════

                     INTEROPERABILITY LAYER

FHIR R4/R4B/R5
HL7 v2
DICOM/DICOMweb
SMART App Launch
REST/Webhooks
National Adapters

════════════════════════════════════════════════════════════════════

                      RESILIENCE LAYER

Encrypted Offline Edge
Sync Engine
Conflict Resolution
Audit
Security
Data Residency
```

---

# 91. Final Product Principle

> **FacilityOS is an AI-first clinical operating system for the whole healthcare workforce. It digitizes the complete patient-care journey — from registration, scheduling and triage through clinical encounters, medications, diagnostics, nursing, inpatient care, referrals and discharge — while embedding grounded clinical intelligence throughout the workflow. The AI is not a decorative chatbot: it is a context-aware clinical reasoning and workflow layer that can understand the chart, use medical knowledge, call tools, create structured proposals and support professionals. Core clinical actions remain attributable, auditable and governed by professional authority, safety policy and jurisdiction-specific regulation.**

---

# 92. Standards & Research Basis — September 2026

## WHO SMART Guidelines

WHO SMART Guidelines translate evidence-based guidance into machine-readable, reusable digital-health components. Their Digital Adaptation Kits include business workflows, core data needs, decision-support logic, indicators, and functional requirements.

- https://www.who.int/teams/digital-health-and-innovation/smart-guidelines
- https://smart.who.int/

FacilityOS should use this pattern for country-adapted clinical pathways rather than encoding important guidance only inside prompts.

## WHO African Region Health Information Systems

WHO reports continuing fragmentation and interoperability/data-governance challenges in the African Region; 2024 regional assessment placed overall HIS maturity at 58%, in the "early" category.

- https://www.afro.who.int/health-topics/health-information-system

This supports standards-based and offline-capable FacilityOS design.

## Ghana Digital Health Strategy

Ghana's Ministry of Health Policy and Strategy on Digital Health 2023–2027 recognizes clients and health-service providers as core stakeholders in digital-health transformation.

- https://extranet.who.int/countryplanningcycles/planning-cycle-files/policy-and-strategy-digital-health-2023

## Ghana FDA SaMD

Ghana FDA's Software as a Medical Device guideline requires regulated software manufacturers to demonstrate appropriate quality management, technical documentation, post-market surveillance and conformity evidence where the function qualifies as SaMD.

- https://fdaghana.gov.gh/wp-content/uploads/2024/09/GUIDELINE-FOR-REGISTRATION-OF-SOFTWARE-AS-MEDICAL-DEVICE.pdf

FacilityOS should therefore classify each AI clinical function by intended use rather than treating the whole system as one homogeneous regulatory feature.

## HL7 FHIR

FHIR provides relevant workflow/resources including:

- Patient
- Practitioner / PractitionerRole
- Organization / Location / HealthcareService
- Appointment / Schedule / Slot
- Encounter
- ServiceRequest / Task
- MedicationRequest / MedicationDispense / MedicationAdministration / MedicationStatement
- Observation / DiagnosticReport
- CarePlan / Goal
- DocumentReference / Provenance / AuditEvent
- PlanDefinition / Library

- https://hl7.org/fhir/R5/

FacilityOS preserves these distinctions in its internal domain model.

## FHIR Clinical Reasoning

FHIR `PlanDefinition` and `Library` support shareable clinical decision-support rules, order sets, protocols and CQL-based logic.

- https://fhir.hl7.org/fhir/clinicalreasoning-module.html
- https://fhir.hl7.org/fhir/plandefinition.html
- https://fhir.hl7.org/fhir/library.html

## SMART App Launch

SMART App Launch supports scoped FHIR authorization and EHR/standalone application launch patterns.

- https://build.fhir.org/ig/HL7/smart-app-launch/

## DICOM

DICOM is the international standard for medical images and related information and is widely implemented by imaging systems.

- https://www.dicomstandard.org/

FacilityOS should integrate PACS/DICOM systems rather than create a proprietary imaging standard.

## OpenMRS Reference

OpenMRS demonstrates a modular EMR architecture with REST and FHIR modules.

- https://openmrs.org/

FacilityOS is not based on OpenMRS, but its modularity and interoperability support the same design lesson: clinical systems deployed across diverse environments benefit from modular architecture and standards-based exchange.

---

# 93. Scope Boundary Summary

FacilityOS **does** own:

```text
clinical workflows
care operations
clinical workforce interaction
patient flow
patient record
medications
diagnostics
nursing
clinical facility operations
care coordination
billing required for care
AI clinical assistance
interoperability
offline resilience
```

FacilityOS does **not initially own**:

```text
general HR
payroll
corporate accounting
general procurement ERP
corporate project management
non-clinical enterprise administration
```

That boundary should remain explicit during implementation.
