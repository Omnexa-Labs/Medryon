# MedAPP Partner Network & FacilityOS
## Full Implementation Blueprint

> **Status:** Target product, partnership, interoperability, and facility digitization architecture  
> **Scope:** Individual healthcare professional partners, verified facility partners, connected-care partners, existing-system integrations, MedAPP FacilityOS, hospital/clinic/pharmacy modules, offline-first operations, provider verification, FHIR interoperability, scheduling, pharmacy, care transactions, compliance, rollout, and global adaptation  
> **Primary rollout:** Ghana / Africa-first  
> **Long-term architecture:** Global, integration-first where mature digital infrastructure exists  
> **Primary backend:** Python + FastAPI  
> **Primary web frontend:** Web application for facility operations  
> **Mobile support:** MedAPP patient mobile application plus optional staff tablet/mobile surfaces  
> **Interoperability:** HL7 FHIR-first, HL7 v2 and vendor APIs where necessary  
> **Primary system of record:** PostgreSQL  
> **Offline edge:** local encrypted cache / edge database where deployment requires it  
> **Eventing:** transactional outbox + message/event bus  
> **Audience:** Codex, backend engineers, frontend engineers, solution architects, data engineers, security engineers, healthcare operations teams, facility onboarding teams, compliance and clinical governance teams

---

# 1. Executive Decision

MedAPP should maintain **three commercial partnership programs**, but architect them as participation levels inside **one MedAPP Provider Network**.

The three partnership programs are:

1. **Verified Practitioner Partner**
2. **Verified Facility Partner**
3. **Connected Care Partner**

A Connected Care Partner may connect in one of two ways:

```text
CONNECTED CARE PARTNER
        │
        ├── Integration Mode
        │      Existing HIS / EHR / PMS / Pharmacy System
        │                 ↓
        │      FHIR / HL7 / REST / Adapter
        │
        └── Native Mode
               MedAPP FacilityOS
```

This dual-path architecture is mandatory.

MedAPP should not force hospitals with mature EHR/HIS infrastructure to replace existing systems.

MedAPP should provide a native operational platform for facilities that lack adequate digital infrastructure.

---

# 2. Core Strategic Principle

> **MedAPP should own the universal healthcare-provider connectivity layer. FacilityOS should be the native operating layer for partners that do not already have adequate digital infrastructure.**

This is different from:

> "MedAPP must become a full hospital ERP vendor."

MedAPP should build the clinical and operational capabilities required to connect a facility into the MedAPP longitudinal-care ecosystem.

It should avoid unrelated enterprise software unless customer demand and strategy clearly justify expansion.

---

# 3. Market Reality Behind the Architecture

Africa and mature health markets require different integration strategies.

In the WHO African Region, health-information-system maturity remains in the early range, with fragmentation and lack of interoperability still major limitations.

This supports:

```text
Facility without adequate digital infrastructure
                    ↓
              FacilityOS
                    ↓
                MedAPP
```

In mature markets, most large hospitals already operate established EHR/HIS environments.

Therefore:

```text
Existing EHR/HIS
       ↓
FHIR / HL7 / Vendor API
       ↓
MedAPP Connectivity Layer
       ↓
MedAPP
```

Both paths must expose the same MedAPP canonical provider interface.

---

# 4. One Provider Network, Three Partnership Programs

Commercially:

```text
Program 1:
Verified Practitioner Partner

Program 2:
Verified Facility Partner

Program 3:
Connected Care Partner
```

Architecturally:

```text
                MEDAPP PROVIDER NETWORK

                         │
          ┌──────────────┴──────────────┐
          ▼                             ▼
    Practitioners                   Organizations
          │                             │
          │                         Facilities
          │                             │
          └────────── PractitionerRole ─┘
                         │
                         ▼
                HealthcareService
                         │
                         ▼
                      Location
                         │
                         ▼
                   Availability
                         │
                         ▼
                    Connection
                   /           \
             DIRECTORY        CONNECTED
                              /       \
                       External HIS   FacilityOS
```

---

# 5. Partnership Program 1 — Verified Practitioner Partner

## 5.1 Purpose

Enable individual healthcare professionals to participate in MedAPP independently or through one or more organizations.

Examples:

- doctor;
- nurse;
- pharmacist;
- dietitian;
- physiotherapist;
- psychologist;
- midwife;
- allied-health professional;
- other jurisdiction-approved professionals.

---

# 6. Practitioner Identity Is Global Within MedAPP

A practitioner receives one canonical MedAPP identity.

Example:

```text
Dr. Ama Mensah
    │
    ├── Independent Teleconsultation Role
    ├── Cardiologist — Hospital A
    ├── Consultant — Clinic B
    └── Visiting Specialist — Hospital C
```

Do not create separate practitioner identities for every organization.

---

# 7. Practitioner Domain Model

```python
class PractitionerProfile(BaseModel):
    practitioner_id: UUID

    user_id: UUID | None

    full_name: str

    professional_type: str

    verification_status: str

    primary_jurisdiction: str

    active: bool

    created_at: datetime
```

---

# 8. Practitioner Credential Model

```python
class PractitionerCredential(BaseModel):
    credential_id: UUID

    practitioner_id: UUID

    regulator_id: str
    license_number: str

    profession: str
    specialty: str | None

    jurisdiction: str

    issued_at: date | None
    expires_at: date | None

    verification_status: Literal[
        "pending",
        "verified",
        "expired",
        "suspended",
        "revoked",
        "unverifiable"
    ]

    verified_at: datetime | None
    verification_source_ref: str | None
```

---

# 9. Practitioner Verification Lifecycle

```text
APPLIED
  ↓
IDENTITY_VERIFIED
  ↓
PROFESSIONAL_LICENSE_CHECK
  ↓
SPECIALTY_CHECK where applicable
  ↓
MEDAPP_REVIEW
  ↓
ACTIVE
```

Periodic reverification:

```text
ACTIVE
  ↓
LICENSE_EXPIRY_APPROACHING
  ↓
REVERIFY
  ↓
ACTIVE / RESTRICTED / SUSPENDED
```

---

# 10. Ghana Practitioner Verification

For Ghana, adapters should support the appropriate professional regulator.

Examples may include:

- Medical and Dental Council;
- Nursing and Midwifery Council;
- Pharmacy Council;
- Allied Health Professions Council;
- other applicable professional bodies.

The implementation must use current regulator verification processes rather than hardcoded assumptions.

---

# 11. PractitionerRole

A practitioner may have many organizational roles.

```python
class PractitionerRole(BaseModel):
    practitioner_role_id: UUID

    practitioner_id: UUID

    organization_id: UUID | None
    facility_id: UUID | None
    location_id: UUID | None

    role_code: str

    specialty_codes: list[str]

    healthcare_service_ids: list[UUID]

    valid_from: datetime
    valid_until: datetime | None

    active: bool
```

FHIR alignment:

```text
PractitionerRole
```

should represent:

- practitioner;
- organization;
- location;
- role;
- specialty;
- healthcare service;
- availability;
- endpoint.

---

# 12. Independent Practitioner

An independent practitioner can participate without belonging to a facility.

Example:

```text
Practitioner
   ↓
Independent PractitionerRole
   ↓
Virtual HealthcareService
   ↓
Schedule
   ↓
MedAPP Booking
```

---

# 13. Practitioner Service Capabilities

Possible MedAPP services:

```text
teleconsultation
in-person consultation
medication counseling
nutrition consultation
follow-up
home care
physiotherapy
mental health session
nursing support
```

Jurisdiction and professional-scope rules determine which services can be offered.

---

# 14. Practitioner Public Profile

Public fields may include:

- verified name;
- profession;
- specialty;
- languages;
- facility affiliations;
- public services;
- public availability;
- consultation mode;
- location;
- approved biography;
- verified status.

Do not expose private credential documents.

---

# 15. Partnership Program 2 — Verified Facility Partner

## 15.1 Purpose

Allow a verified healthcare organization/facility to appear in MedAPP discovery even when it has no transactional technical integration.

Example user journeys:

```text
Find nearest hospital
Find open pharmacy
Find maternity facility
Find laboratory
Find diagnostic center
Find facility offering MRI
```

---

# 16. Facility Types

Initial:

```text
Hospital
Clinic
Pharmacy
Laboratory
Diagnostic Centre
Health Centre
Specialist Centre
```

Future:

```text
Dental Clinic
Physiotherapy Centre
Mental Health Facility
Home Care Provider
Imaging Centre
Blood Bank
Other regulated facility
```

---

# 17. Organization vs Facility

Use separate concepts.

```text
Organization
    │
    ├── Facility A
    ├── Facility B
    └── Facility C
```

An organization may operate multiple facilities.

---

# 18. Facility Model

```python
class Facility(BaseModel):
    facility_id: UUID

    organization_id: UUID

    facility_type: str

    name: str

    regulator_ids: list[str]

    license_status: str

    public_status: str

    primary_location_id: UUID

    verification_status: str

    connection_level: str

    active: bool
```

---

# 19. Facility Verification

A facility should not become a trusted search result merely because an administrator registered a name.

Lifecycle:

```text
CLAIMED
   ↓
IDENTITY_CHECK
   ↓
FACILITY_LICENSE_CHECK
   ↓
LOCATION_CHECK
   ↓
SERVICE REVIEW
   ↓
VERIFIED
   ↓
PUBLIC
```

---

# 20. Ghana Facility Verification

HeFRA is a primary regulatory source for licensed health facilities in Ghana.

MedAPP should maintain a Ghana facility-registry adapter capable of:

- checking facility license status;
- mapping official facility name;
- monitoring expiration/suspension where available;
- capturing source/version;
- triggering reverification.

Facility-specific regulators may also apply.

---

# 21. Facility Public Directory Profile

```python
class FacilityDirectoryProfile(BaseModel):
    facility_id: UUID

    public_name: str

    facility_type: str

    location: dict

    phone: str | None

    opening_hours: list[dict]

    emergency_capability: bool | None

    healthcare_services: list[UUID]

    specialties: list[str]

    accessibility_features: list[str]

    languages: list[str]

    insurance_metadata: list[str]

    verified_at: datetime
```

---

# 22. HealthcareService

Do not store facility capabilities as free-form tags only.

```python
class HealthcareService(BaseModel):
    healthcare_service_id: UUID

    organization_id: UUID
    facility_id: UUID

    service_code: str

    display_name: str

    specialties: list[str]

    delivery_modes: list[str]

    referral_required: bool | None

    active: bool
```

FHIR alignment:

```text
HealthcareService
```

---

# 23. Location

```python
class FacilityLocation(BaseModel):
    location_id: UUID

    facility_id: UUID

    name: str

    address: dict

    geo: dict

    location_type: str

    active: bool
```

FHIR alignment:

```text
Location
```

---

# 24. Facility Discovery

Search filters:

```text
distance
facility type
service
specialty
open now
emergency capability
insurance
language
accessibility
connected partner
appointment availability
pharmacy stock capability where appropriate
```

For directory-only partners, do not imply real-time availability.

---

# 25. Facility Search Trust Levels

Expose:

```text
VERIFIED_DIRECTORY
CONNECTED_REALTIME
FACILITYOS_CONNECTED
```

Do not make a directory-only facility appear as though MedAPP knows its real-time capacity.

---

# 26. Partnership Program 3 — Connected Care Partner

## 26.1 Definition

A Connected Care Partner allows MedAPP to execute or synchronize healthcare transactions.

Possible capabilities:

```text
availability
appointments
encounters
prescriptions
dispensing
lab orders
lab results
referrals
care plans
clinical documents
payments
claims
```

A facility does not need all capabilities to be connected.

---

# 27. Connected Capability Matrix

```python
class FacilityConnectionCapability(BaseModel):
    facility_id: UUID

    capability: Literal[
        "directory",
        "scheduling",
        "appointments",
        "encounters",
        "prescriptions",
        "dispensing",
        "lab_orders",
        "lab_results",
        "referrals",
        "care_plans",
        "payments",
        "claims"
    ]

    mode: Literal[
        "external_integration",
        "facilityos"
    ]

    status: str

    last_verified_at: datetime
```

---

# 28. Two Connectivity Modes

```text
                    CONNECTED CARE

              ┌────────────┴────────────┐
              ▼                         ▼

      EXTERNAL SYSTEM MODE        FACILITYOS MODE

      Existing EHR/HIS/PMS        MedAPP-native
      Pharmacy/LIS/etc.           operational stack
              │                         │
              ▼                         ▼
          Adapter Layer             Core APIs
              │                         │
              └────────────┬────────────┘
                           ▼
                MedAPP Canonical API
```

---

# 29. External Integration Mode

Use when facility already has adequate systems.

Priority interoperability:

```text
FHIR
    ↓
HL7 v2
    ↓
Vendor REST API
    ↓
Secure custom adapter
```

Do not screen-scrape production hospital systems.

---

# 30. Integration Gateway

```text
External System
      ↓
Integration Connector
      ↓
Protocol Adapter
      ↓
Canonical Mapper
      ↓
Validation
      ↓
Identity Resolution
      ↓
MedAPP Event/Command Layer
```

---

# 31. Canonical Facility Interface

Regardless of underlying system, MedAPP consumes common domain contracts.

```text
Provider
Organization
Facility
Location
HealthcareService
PractitionerRole
Schedule
Slot
Appointment
Encounter
ServiceRequest
MedicationRequest
MedicationDispense
Observation
DiagnosticReport
DocumentReference
Referral
CarePlan
```

---

# 32. FHIR Version Adapter

Do not force all partners to use FHIR R5.

```text
Partner FHIR R4/R4B/R5
         ↓
Version Adapter
         ↓
MedAPP Canonical Domain
```

---

# 33. HL7 v2 Adapter

Support selected message flows where required.

Examples:

```text
ADT
ORM
ORU
SIU
RDE/RDS
```

Only implement messages needed by real partner systems.

---

# 34. External API Connector Model

```python
class ExternalSystemConnection(BaseModel):
    connection_id: UUID

    facility_id: UUID

    system_type: str
    vendor_name: str | None

    interoperability_type: Literal[
        "fhir",
        "hl7v2",
        "rest",
        "webhook",
        "custom"
    ]

    base_endpoint_ref: str

    auth_type: str

    status: str

    capabilities: list[str]

    health_status: str

    last_sync_at: datetime | None
```

---

# 35. Connection Security

Never store raw partner credentials in application configuration.

Use:

- secrets manager;
- mTLS where applicable;
- OAuth2/OIDC;
- SMART-style patterns where available;
- signed webhooks;
- certificate rotation;
- scoped credentials;
- IP/network policy where needed.

---

# 36. Connected Booking Flow

```text
Patient
   ↓
MedAPP
   ↓
HealthcareService
   ↓
PractitionerRole
   ↓
Schedule
   ↓
Slot / availability
   ↓
Appointment request
   ↓
Facility system
   ↓
Confirmation
   ↓
MedAPP Care Journey
```

FHIR's scheduling model naturally maps:

```text
Schedule
Slot
Appointment
```

---

# 37. Booking Consistency

Do not assume:

```text
slot shown
=
appointment guaranteed
```

The owning facility system remains authoritative for final booking acceptance.

Use optimistic availability plus transactional confirmation.

---

# 38. Booking Idempotency

```text
POST appointment
```

must use:

```text
idempotency_key
```

Retries must not create duplicate appointments.

---

# 39. Facility Connection Health

Track:

```text
UP
DEGRADED
DOWN
AUTH_FAILED
SCHEMA_MISMATCH
RATE_LIMITED
UNKNOWN
```

Do not show stale real-time availability as current without indication.

---

# 40. Facility Digital Maturity Assessment

Every facility onboarding includes maturity assessment.

Recommended MedAPP levels:

```text
LEVEL 0
Paper/manual

LEVEL 1
Basic digital
Billing/Excel/simple standalone tools

LEVEL 2
Partial fragmented digital
Scheduling/EHR/pharmacy/LIS exist separately

LEVEL 3
Integrated HIS/EHR
Structured APIs may exist

LEVEL 4
Standards-based interoperable
FHIR/HL7/modern API ecosystem
```

---

# 41. Connectivity Recommendation

```text
Level 0
→ FacilityOS

Level 1
→ FacilityOS

Level 2
→ Hybrid:
   integrate useful modules
   + FacilityOS gap modules

Level 3
→ Integration-first

Level 4
→ Standards/API integration
```

Override is allowed after solution-architecture assessment.

---

# 42. Facility Maturity Model

```python
class FacilityDigitalMaturityAssessment(BaseModel):
    assessment_id: UUID

    facility_id: UUID

    level: int

    patient_registry: str
    scheduling: str
    clinical_documentation: str
    pharmacy: str
    laboratory: str
    billing: str
    interoperability: str

    connectivity_reliability: str

    assessment_evidence: list[str]

    recommended_connection_mode: str

    assessed_at: datetime
```

---

# 43. MedAPP FacilityOS

## 43.1 Mission

FacilityOS digitizes the minimum clinical and operational workflows required for a facility to participate fully in the MedAPP network.

It is **not initially a universal hospital ERP**.

---

# 44. FacilityOS Boundary

FacilityOS Stage 1 should own:

```text
organization/facility
staff/roles
patient registry
appointment/scheduling
queue
encounter
clinical documentation
orders
prescriptions
labs
referrals
basic billing/payment
pharmacy operations
FHIR/API interoperability
audit
offline resilience
```

Do not initially own:

```text
payroll
general ledger
HR suite
complex procurement
building maintenance
enterprise asset management
full supply chain ERP
tax accounting
```

Unless later justified.

---

# 45. FacilityOS Architecture

```text
                       MEDAPP FACILITYOS

                             CORE
                              │
         ┌────────────────────┼──────────────────────┐
         ▼                    ▼                      ▼
   Organization          Workforce              Locations
         │                    │
         │              PractitionerRole
         │                    │
         └────────────────────┼──────────────────────┘
                              ▼
                       Patient Registry
                              │
            ┌─────────────────┼──────────────────┐
            ▼                 ▼                  ▼
       Scheduling           Queue             Encounter
            │                                    │
            ▼                                    ▼
       Appointment                        Clinical Record
                                                 │
                       ┌─────────────────────────┼───────────────┐
                       ▼                         ▼               ▼
                  Prescription                  Labs          Referral
                       │                         │
                       ▼                         ▼
                   Pharmacy                   Results
                              │
                              ▼
                         Billing/Payment
                              │
                              ▼
                     Claims / Payer Adapter

════════════════════════════════════════════════════════════════

                       CONNECTIVITY

                 FHIR / HL7 / REST / Events
                              │
                              ▼
                           MedAPP
```

---

# 46. FacilityOS Modular Product Packs

```text
FacilityOS Core
    │
    ├── Clinic Pack
    ├── Hospital Outpatient Pack
    ├── Pharmacy Pack
    ├── Laboratory Pack [future]
    ├── Diagnostic Pack [future]
    └── Inpatient Pack [later]
```

---

# 47. FacilityOS Core

Mandatory shared modules:

```text
Tenant / Organization
Facility / Location
User / Staff Identity
Role-Based Access Control
Patient Registry
Practitioner Directory
Healthcare Services
Scheduling
Audit
Notifications
Interoperability
Offline Sync
Billing Foundation
```

---

# 48. Multi-Tenant Architecture

```text
MedAPP FacilityOS
        │
        ├── Organization Tenant A
        │      ├── Facility 1
        │      └── Facility 2
        │
        └── Organization Tenant B
               └── Facility 3
```

Tenant boundaries must prevent cross-facility unauthorized access.

---

# 49. Facility Identity

```python
class FacilityTenant(BaseModel):
    tenant_id: UUID

    organization_id: UUID

    jurisdiction: str

    data_region: str

    status: str

    deployment_mode: str
```

---

# 50. Patient Registry

FacilityOS must support patient registration without creating duplicate MedAPP patient identities.

Flow:

```text
Facility patient arrives
      ↓
Search local registry
      ↓
Search authorized identity bridge
      ↓
Match / create facility patient record
      ↓
Link to MedAPP PatientProfile if authorized
```

---

# 51. Facility Patient Record vs MedAPP PatientProfile

Keep separate IDs.

```text
Facility Patient ID
        ↕
Identity Link
        ↕
MedAPP PatientProfile
```

Do not overwrite facility identifiers with MedAPP IDs.

---

# 52. Master Patient Index

FacilityOS should include a controlled patient-identity resolution service.

Use:

- identifiers;
- demographics;
- phone where appropriate;
- date of birth;
- name;
- facility record IDs.

Do not automatically merge ambiguous matches.

---

# 53. Scheduling

Core objects:

```text
PractitionerRole
HealthcareService
Schedule
Slot
Appointment
```

Support:

- appointment types;
- in-person;
- virtual;
- walk-in;
- follow-up;
- capacity;
- exceptions;
- leave;
- closures.

---

# 54. Queue Management

FacilityOS should support facilities where appointments and walk-ins coexist.

```text
Registered
  ↓
Checked In
  ↓
Waiting
  ↓
Called
  ↓
In Service
  ↓
Completed
```

---

# 55. Queue Model

```python
class QueueTicket(BaseModel):
    ticket_id: UUID

    patient_id: UUID

    facility_id: UUID

    service_id: UUID

    practitioner_role_id: UUID | None

    state: str

    priority: str

    checked_in_at: datetime

    called_at: datetime | None

    completed_at: datetime | None
```

---

# 56. Encounter

```python
class EncounterRecord(BaseModel):
    encounter_id: UUID

    patient_id: UUID

    facility_id: UUID

    practitioner_role_ids: list[UUID]

    appointment_id: UUID | None

    encounter_type: str

    status: str

    started_at: datetime
    ended_at: datetime | None
```

FHIR mapping:

```text
Encounter
```

---

# 57. Clinical Documentation

Stage 1:

```text
chief complaint
history
observations/vitals
assessment
diagnoses/problems
plan
prescriptions
orders
referrals
follow-up
```

Use structured fields where possible.

Free-text notes remain supported.

---

# 58. Clinical Note Safety

FacilityOS clinical documentation is a clinician tool.

MedAPP AI may assist with:

- draft summarization;
- structured extraction;
- note formatting.

AI should not silently modify signed clinical documentation.

---

# 59. Clinical Signature

Signed documentation should capture:

```text
author
role
timestamp
version
signature status
```

Edits after signature create amendments.

---

# 60. Prescription Workflow

```text
Clinician
   ↓
Medication selection
   ↓
Dose/instructions
   ↓
Medication safety checks
   ↓
Sign prescription
   ↓
MedicationRequest
   ↓
Patient
   ↓
Pharmacy
```

---

# 61. Medication Grounding Integration

FacilityOS prescription workflows should call the MedAPP Medical Grounding Layer for:

- medication identity;
- interactions;
- allergy checks;
- drug-condition warnings where approved;
- formulary/product status where available.

The grounding layer supports, not replaces, clinician judgment.

---

# 62. Lab Order

```text
Encounter
   ↓
ServiceRequest
   ↓
Laboratory
   ↓
Specimen
   ↓
Observation
   ↓
DiagnosticReport
```

---

# 63. Lab Result Integration

Lab result becomes:

```text
FacilityOS
   ↓
MedAPP longitudinal record
   ↓
Lab Reader / Medical Grounding
   ↓
Care Journey
   ↓
Smart Recommendation
```

subject to verification and patient authorization.

---

# 64. Referral

```python
class ReferralRecord(BaseModel):
    referral_id: UUID

    patient_id: UUID

    source_facility_id: UUID

    destination_facility_id: UUID | None

    destination_service_id: UUID | None

    reason: str

    status: str

    created_at: datetime
```

FHIR mapping:

```text
ServiceRequest
```

---

# 65. Follow-Up

FacilityOS should create structured care tasks.

```text
Encounter
   ↓
Follow-up instruction
   ↓
Care Journey
   ↓
Booking / Reminder
```

This closes the facility-to-patient longitudinal loop.

---

# 66. Basic Billing Foundation

FacilityOS needs enough billing to support care transactions.

Stage 1:

```text
service charge
invoice
payment
receipt
payer
discount
basic insurance metadata
```

Do not initially build a full accounting suite.

---

# 67. Claims Adapter

Future:

```text
FacilityOS Billing
      ↓
Claims Adapter
      ↓
National/private payer
```

Country-specific implementation belongs behind payer connectors.

---

# 68. FacilityOS Pharmacy Pack

## Mission

Digitize pharmacy workflows required for safe ordering, stock visibility, prescription validation and dispensing.

---

# 69. Pharmacy Pack Architecture

```text
                   PHARMACY

                Facility Profile
                       │
                 Pharmacist Roles
                       │
                 Product Catalogue
                       │
          ┌────────────┼─────────────┐
          ▼            ▼             ▼
      Inventory    Prescription     Orders
          │            │             │
          ▼            ▼             ▼
      Batches       Validation      Reserve
      Expiry                        Stock
          │            │             │
          └────────────┼─────────────┘
                       ▼
                    Dispense
                       │
                       ▼
                 Patient Record
```

---

# 70. Pharmacy Product

```python
class PharmacyProduct(BaseModel):
    product_id: UUID

    canonical_medication_id: str

    facility_id: UUID

    sku: str

    brand_name: str | None

    strength: str
    dose_form: str

    price: Decimal | None

    active: bool
```

---

# 71. Inventory

```python
class PharmacyInventoryBatch(BaseModel):
    batch_id: UUID

    product_id: UUID

    batch_number: str | None

    quantity_on_hand: Decimal

    reserved_quantity: Decimal

    expiry_date: date | None

    acquisition_cost: Decimal | None

    sale_price: Decimal | None
```

---

# 72. Stock Status

Expose:

```text
IN_STOCK
LOW_STOCK
OUT_OF_STOCK
UNKNOWN
```

Avoid exposing exact stock counts publicly unless facility policy permits it.

---

# 73. Prescription Intake

Sources:

```text
MedAPP prescription
FacilityOS prescription
external verified prescription
uploaded prescription requiring review
```

Unverified prescription image must not automatically authorize dispensing.

---

# 74. Pharmacist Verification

```text
Prescription received
        ↓
Identity/validity
        ↓
Medication resolution
        ↓
Safety / duplication
        ↓
Pharmacist review
        ↓
Dispense
```

---

# 75. Dispense Event

```python
class MedicationDispenseRecord(BaseModel):
    dispense_id: UUID

    patient_id: UUID

    pharmacy_id: UUID

    medication_request_id: UUID | None

    product_id: UUID

    quantity: Decimal

    pharmacist_id: UUID

    dispensed_at: datetime
```

FHIR:

```text
MedicationDispense
```

---

# 76. Ghana Electronic Pharmacy Consideration

Ghana Pharmacy Council operates a registration process for electronic pharmacies and onboarding to the National Electronic Pharmacy Platform.

Therefore:

```text
MedAPP Pharmacy Capability
         ↓
Regulatory check
         ↓
Licensed / approved electronic pharmacy
         ↓
National platform integration/compatibility
         ↓
Patient ordering
```

MedAPP must not treat electronic pharmacy operations as merely ordinary e-commerce.

---

# 77. Pharmacy Ordering

```text
Patient
   ↓
Search medication/order
   ↓
Prescription requirement check
   ↓
Eligible connected pharmacy
   ↓
Stock/availability
   ↓
Order
   ↓
Pharmacist validation
   ↓
Payment
   ↓
Pickup / delivery where permitted
   ↓
Dispense
   ↓
Medication Management
```

---

# 78. Native Hospital Pack — Stage 1

Do not begin by building every possible hospital module.

Stage 1 hospital/clinic pack:

```text
registration
patient registry
provider/staff
services
scheduling
queue
encounter
vitals
clinical notes
diagnoses/problem list
prescriptions
lab orders
lab results
referrals
follow-up
basic billing
payment
```

This is sufficient to create a connected outpatient care loop.

---

# 79. Hospital Pack — Later

Potential Stage 2:

```text
inpatient admission
ADT
ward
bed
nursing
medication administration
discharge
emergency department
procedure/theatre scheduling
```

---

# 80. Modules to Delay

Do not prioritize unless contracts require them:

```text
PACS
full LIS
blood bank
CSSD
full procurement
enterprise inventory beyond clinical needs
general ledger
payroll
HR suite
enterprise asset maintenance
```

Integrate mature products where possible.

---

# 81. FacilityOS "Build vs Integrate" Rule

For every requested capability:

```text
Is this necessary to close the MedAPP patient-care loop?
        │
     yes/no
        │
        ├── no → integrate/leave external
        │
        └── yes
             ↓
Does facility already have adequate system/API?
        │
        ├── yes → integrate
        │
        └── no → consider FacilityOS module
```

---

# 82. Offline-First Requirement

Africa-first deployment requires resilience to unreliable connectivity.

FacilityOS should support local operation for selected workflows.

```text
Facility Client
     ↓
Encrypted Local Store
     ↓
Local Command Queue
     ↓
Sync Engine
     ↓
MedAPP Cloud
```

---

# 83. Offline-Capable Operations

Candidate safe operations:

```text
patient registration
queue
encounter draft
vitals capture
clinical note draft
prescription draft
basic dispensing
```

Final behavior depends on conflict/safety requirements.

---

# 84. Operations Requiring Strong Online Confirmation

Examples:

```text
real-time cross-facility appointment
real-time payment authorization
external insurer eligibility
shared-stock reservation
critical identity merge
regulated national-platform transaction
```

Support explicit degraded behavior.

---

# 85. Edge Sync Record

```python
class SyncCommand(BaseModel):
    command_id: UUID

    tenant_id: UUID

    aggregate_type: str
    aggregate_id: UUID

    command_type: str

    payload: dict

    created_at: datetime

    client_sequence: int

    status: str
```

---

# 86. Conflict Resolution

Do not use last-write-wins for all clinical data.

Classify:

```text
append-only
mergeable
authoritative-server
manual-review
```

Examples:

```text
new vital
→ append-only

appointment slot
→ authoritative-server

patient identity merge
→ manual-review

clinical note amendment
→ versioned
```

---

# 87. Offline Clinical Provenance

Every locally created clinical record must retain:

```text
device
user
local creation time
server received time
sync status
```

---

# 88. Data Residency

FacilityOS must support jurisdiction-aware data placement.

```text
Global Control Plane
        │
    regional data planes
```

Possible:

```text
Africa data region
EU data region
US data region
```

Actual deployment depends on law/contracts.

---

# 89. Provider Network Canonical Domain

Core:

```text
Practitioner
PractitionerCredential
PractitionerRole

Organization
Facility
Location
HealthcareService

Schedule
Slot
Appointment

Connection
ConnectionCapability

DigitalMaturityAssessment
```

---

# 90. FHIR Alignment

Recommended mappings:

| MedAPP | FHIR |
|---|---|
| PractitionerProfile | Practitioner |
| PractitionerRole | PractitionerRole |
| Organization | Organization |
| Facility/Department | Organization / Location |
| Healthcare Service | HealthcareService |
| Location | Location |
| Schedule | Schedule |
| Slot | Slot |
| Appointment | Appointment |
| Encounter | Encounter |
| Order | ServiceRequest |
| Prescription | MedicationRequest |
| Dispense | MedicationDispense |
| Lab value | Observation |
| Lab report | DiagnosticReport |
| Referral | ServiceRequest |
| Care plan | CarePlan |
| Clinical document | DocumentReference |

---

# 91. PractitionerRole Importance

PractitionerRole solves:

```text
same practitioner
+
multiple organizations
+
different specialties/roles
+
different services
+
different locations
+
different availability
```

MedAPP discovery/booking should query roles, not only practitioner identities.

---

# 92. Provider Availability

General availability:

```text
PractitionerRole.availability
```

Detailed transactional availability:

```text
Schedule
   ↓
Slot
```

---

# 93. Schedule Ownership

A Schedule may belong to:

```text
PractitionerRole
HealthcareService
Location
device/resource
```

Facility connector must declare scheduling model.

---

# 94. Appointment State

Recommended internal states:

```text
proposed
pending
booked
arrived
checked_in
fulfilled
cancelled
no_show
entered_in_error
waitlist
```

Map carefully to partner system semantics.

---

# 95. Integration Mapping Registry

```python
class ExternalCodeMapping(BaseModel):
    connection_id: UUID

    external_type: str
    external_code: str

    canonical_type: str
    canonical_code: str

    mapping_status: str

    verified_at: datetime
```

---

# 96. Identity Mapping

```python
class ExternalResourceLink(BaseModel):
    connection_id: UUID

    resource_type: str

    external_id: str

    medapp_id: UUID

    last_seen_version: str | None

    last_synced_at: datetime
```

---

# 97. External-System Source of Truth

Each capability declares authority.

Example:

```yaml
appointments:
  source_of_truth: external_his

providers:
  source_of_truth: medapp

lab_results:
  source_of_truth: external_lis
```

Do not create ambiguous dual masters.

---

# 98. Bidirectional Sync Policy

Every integration declares:

```text
READ_ONLY
WRITE_ONLY
BIDIRECTIONAL
EVENT_ONLY
```

Plus conflict strategy.

---

# 99. Webhook/Event Intake

```text
Partner Event
    ↓
Authentication/signature
    ↓
Schema validation
    ↓
Replay protection
    ↓
Mapping
    ↓
Idempotency
    ↓
Domain event
```

---

# 100. Outbox

FacilityOS mutations use:

```text
Transaction
├── domain mutation
└── outbox event
```

Publisher sends asynchronously.

---

# 101. Core Events

Provider:

```text
provider.verified
provider.role.created
provider.role.updated
provider.license.expiring
provider.suspended
```

Facility:

```text
facility.verified
facility.service.updated
facility.connection.updated
facility.connection.degraded
```

Appointments:

```text
appointment.created
appointment.confirmed
appointment.cancelled
appointment.completed
appointment.no_show
```

Encounter:

```text
encounter.started
encounter.completed
```

Medication:

```text
medication.request.created
medication.dispensed
```

Labs:

```text
service_request.created
lab.result.available
diagnostic_report.finalized
```

---

# 102. Provider Verification Registry

```python
class VerificationRecord(BaseModel):
    verification_id: UUID

    entity_type: str
    entity_id: UUID

    verification_type: str

    regulator: str

    external_reference: str

    status: str

    verified_at: datetime

    expires_at: datetime | None

    evidence_ref: str | None
```

---

# 103. Facility License Monitoring

Schedule automated checks where regulator sources permit.

Lifecycle:

```text
VERIFIED
  ↓
EXPIRING_SOON
  ↓
REVERIFY
  ↓
VERIFIED

or

SUSPENDED / EXPIRED
```

MedAPP public status should update accordingly.

---

# 104. Connected Facility Admin

Facility admins manage:

```text
facility profile
locations
departments
services
staff memberships
PractitionerRoles
public availability
integration settings
FacilityOS configuration
```

They do not receive arbitrary access to all MedAPP patient records.

---

# 105. Facility RBAC

Roles:

```text
Organization Owner
Facility Administrator
Clinical Administrator
Doctor
Nurse
Pharmacist
Lab Scientist
Reception
Billing
Records
Integration Administrator
Auditor
```

Jurisdiction/custom facility roles supported.

---

# 106. ABAC Context

Add attributes:

```text
facility
department
patient relationship
encounter membership
purpose of use
resource sensitivity
shift/role
```

Do not rely solely on RBAC for clinical access.

---

# 107. Patient Authorization

A connected facility must not gain access to the patient's entire MedAPP longitudinal record merely because an appointment exists.

Use purpose-scoped sharing.

```text
Appointment
   ↓
Care relationship / treatment context
   ↓
Authorized clinical projection
```

---

# 108. Clinical Data Sharing

Example pre-visit projection:

```text
identity
allergies
current medications
relevant conditions
reason for visit
recent relevant results
```

Not automatically:

```text
full MedAI chat history
all nutrition history
all unrelated notes
```

---

# 109. Consent / Legal Basis

Country and use-case policy determine:

- patient consent;
- treatment relationship;
- emergency disclosure;
- insurer access;
- pharmacy access;
- caregiver access.

Integrate with the MedAPP Consent & Authorization Layer.

---

# 110. Audit

Every partner clinical access logs:

```text
actor
organization
facility
patient
purpose
resource
action
time
authorization basis
trace
```

---

# 111. Facility Search API

```text
GET /api/v1/providers/facilities
GET /api/v1/providers/facilities/{facility_id}
GET /api/v1/providers/facilities/{facility_id}/services
GET /api/v1/providers/facilities/{facility_id}/practitioners
```

---

# 112. Practitioner API

```text
GET /api/v1/providers/practitioners
GET /api/v1/providers/practitioners/{id}
GET /api/v1/providers/practitioners/{id}/roles
GET /api/v1/providers/practitioner-roles/{id}
```

---

# 113. Availability API

```text
GET /api/v1/providers/availability

GET /api/v1/providers/practitioner-roles/{id}/availability
GET /api/v1/providers/services/{id}/availability
```

---

# 114. Booking API

```text
POST /api/v1/appointments
GET  /api/v1/appointments/{id}
POST /api/v1/appointments/{id}/confirm
POST /api/v1/appointments/{id}/cancel
POST /api/v1/appointments/{id}/reschedule
```

---

# 115. Pharmacy API

```text
GET  /api/v1/pharmacies
GET  /api/v1/pharmacies/{id}/medications/{medication_id}/availability

POST /api/v1/pharmacy-orders
GET  /api/v1/pharmacy-orders/{id}
POST /api/v1/pharmacy-orders/{id}/cancel
```

Medication availability must include freshness/source.

---

# 116. Facility Partner API

```text
POST /api/v1/partner/facilities
GET  /api/v1/partner/facilities/{id}

POST /api/v1/partner/facilities/{id}/claim
POST /api/v1/partner/facilities/{id}/verify

PATCH /api/v1/partner/facilities/{id}/directory-profile
```

---

# 117. Connection API

```text
POST /api/v1/partner/facilities/{id}/connections
GET  /api/v1/partner/facilities/{id}/connections

POST /api/v1/partner/connections/{id}/test
POST /api/v1/partner/connections/{id}/activate
POST /api/v1/partner/connections/{id}/disable
```

---

# 118. Maturity API

```text
POST /api/v1/partner/facilities/{id}/digital-maturity-assessments
GET  /api/v1/partner/facilities/{id}/digital-maturity-assessments/latest
```

---

# 119. FacilityOS API Groups

```text
/facilityos/patients
/facilityos/practitioners
/facilityos/services
/facilityos/schedules
/facilityos/appointments
/facilityos/queue
/facilityos/encounters
/facilityos/observations
/facilityos/prescriptions
/facilityos/lab-orders
/facilityos/lab-results
/facilityos/referrals
/facilityos/invoices
/facilityos/payments
/facilityos/pharmacy
```

---

# 120. FacilityOS Deployment Models

Support:

```text
Cloud SaaS
Hybrid Edge + Cloud
Private/Regional Deployment where contract/regulation requires
```

Avoid custom single-customer forks.

---

# 121. Configuration over Forking

Facility customization:

```text
workflow configuration
roles
forms
services
billing rules
local terminology
notification policy
country pack
```

Not:

```text
fork source code per hospital
```

---

# 122. Country Pack

FacilityOS uses global core plus country adapters.

```text
country/
├── ghana/
│   ├── regulators
│   ├── identifiers
│   ├── pharmacy
│   ├── claims
│   ├── payments
│   ├── terminology
│   └── reporting
├── kenya/
├── nigeria/
└── ...
```

---

# 123. Ghana-First FacilityOS

Initial Ghana integrations should account for:

- HeFRA facility licensing;
- practitioner regulators;
- Pharmacy Council;
- National Electronic Pharmacy Platform where applicable;
- Ghana health-data/privacy policy;
- Ghana digital-health interoperability direction;
- relevant insurer/NHIA integration when supported.

---

# 124. Ghana Digital Health Alignment

MedAPP should align FacilityOS with Ghana's Policy and Strategy on Digital Health 2023–2027.

Architectural implications:

```text
interoperability first
avoid isolated silos
standards-based exchange
national integration readiness
scalable architecture
data governance
```

---

# 125. Global Mode

In mature markets:

```text
MedAPP Provider Network
      ↓
Integration Gateway
      ↓
Existing EHR/HIS
```

FacilityOS becomes optional.

---

# 126. Global Integration Priority

For each market:

```text
1. Standards-based EHR APIs
2. dominant vendor connectors
3. national health exchange
4. custom facility integrations
5. FacilityOS only where strategically appropriate
```

---

# 127. Provider Network Search Ranking

Ranking inputs may include:

```text
distance
service match
specialty
verified status
availability freshness
open status
patient preference
insurance compatibility
accessibility
```

Do not rank based on opaque paid placement inside clinical relevance results without explicit labeling.

---

# 128. Clinical Routing vs Commercial Ranking

Separate:

```text
clinical suitability
```

from:

```text
commercial promotion
```

The Booking/Care Access Agent should use clinical/service eligibility before commercial considerations.

---

# 129. Emergency Facilities

Facility directory may tag:

```text
emergency department
24-hour
ambulance capability
```

But emergency routing must use jurisdiction-reviewed safety logic and current facility data.

Do not guarantee emergency capacity from a stale directory record.

---

# 130. Partner Onboarding

## Practitioner

```text
Apply
↓
Identity verification
↓
Credential verification
↓
Profile review
↓
Service setup
↓
Active
```

## Directory Facility

```text
Claim/create
↓
License verification
↓
Facility profile
↓
Services
↓
Public directory
```

## Connected Facility

```text
Verified Facility
↓
Digital maturity assessment
↓
Integration architecture
↓
External integration OR FacilityOS
↓
Capability certification
↓
Connected launch
```

---

# 131. Connected-Capability Certification

Before exposing a capability publicly:

```text
contract tests
security tests
data mapping
failure/retry tests
identity tests
authorization tests
clinical workflow acceptance
facility signoff
```

---

# 132. No "Integration = Connected" Shortcut

A technically reachable API does not mean capability is production-safe.

Connection status:

```text
CONFIGURED
TESTING
VALIDATED
ACTIVE
DEGRADED
DISABLED
```

---

# 133. FacilityOS Product Versioning

Version:

```text
core platform
module versions
country pack
FHIR adapter
clinical forms
workflow definitions
```

Record versions in operational audit.

---

# 134. Forms Engine

FacilityOS should support configurable clinical forms.

```text
FormDefinition
FormVersion
FormResponse
```

Do not hardcode all specialties into application code.

---

# 135. Terminology Integration

Use MedAPP Medical Grounding Layer for:

- diagnoses;
- symptoms;
- medications;
- labs;
- units;
- procedures.

FacilityOS should not maintain a competing terminology stack.

---

# 136. Medical Grounding Integration

```text
FacilityOS
   │
   ├── medication checks
   ├── lab terminology
   ├── clinical concepts
   └── guideline assistance
           │
           ▼
Medical Grounding Layer
```

---

# 137. Agent Integration

Connected facility workflows connect to:

```text
Concierge
Booking & Care Access
Care Journey
Medication Management
Lab Reader
Smart Recommendation
MedAI
Preventive Health
Nutrition
```

---

# 138. Concierge

Examples:

```text
"Find a nearby dermatologist."
"Book my follow-up."
"Find a pharmacy with my prescription."
```

Concierge queries Provider Network, not arbitrary web results, when a verified network option is required.

---

# 139. Booking Agent

Booking consumes:

```text
HealthcareService
PractitionerRole
Schedule
Slot
ConnectionCapability
```

and executes against the authoritative facility connection.

---

# 140. Care Journey

Connected events update:

```text
appointment completed
lab ordered
lab completed
prescription issued
referral created
follow-up requested
```

Care Journey owns continuity.

---

# 141. Medication Management

Connected pharmacy/facility events may update:

```text
MedicationRequest
MedicationDispense
MedicationStatement
```

subject to patient authorization and provenance.

---

# 142. Lab Reader

Facility-generated structured results should be preferred over OCR when available.

Priority:

```text
structured trusted feed
>
verified digital document
>
OCR extraction
```

---

# 143. FacilityOS AI

FacilityOS may provide AI assistance for:

```text
clinical note drafting
visit summarization
coding suggestions
patient education draft
workflow assistance
```

AI must remain grounded and auditable.

No silent changes to signed records.

---

# 144. Operational Analytics

Facilities may receive dashboards:

```text
appointment utilization
wait time
no-show
service demand
queue
encounter volume
pharmacy stock
dispensing
lab turnaround
revenue summaries
```

Keep operational analytics separate from clinical patient-level access.

---

# 145. Facility Privacy

Facility administrators should not automatically access all patient clinical content.

Roles and treatment relationship determine access.

---

# 146. Security Requirements

Minimum:

- OIDC/JWT;
- MFA;
- staff lifecycle;
- RBAC + contextual authorization;
- tenant isolation;
- encryption;
- audit;
- secrets manager;
- session control;
- device policy;
- vulnerability scanning;
- rate limiting;
- backups;
- disaster recovery.

---

# 147. Staff Lifecycle

```text
INVITED
ACTIVE
ON_LEAVE
SUSPENDED
TERMINATED
```

Termination should revoke access immediately.

---

# 148. Break-Glass

If required for facility clinical operations:

```text
BREAK_GLASS
```

requires:

- reason;
- high-risk permission;
- audit;
- notification/review.

Never equate facility admin with break-glass access.

---

# 149. Pharmacy Security

High-risk actions:

```text
dispense controlled/restricted medication
inventory adjustment
prescription override
refund
stock write-off
```

require role/policy controls.

---

# 150. Compliance Registry

Each partner has:

```text
verification
license
jurisdiction
data-processing agreement
connection agreement
service scope
privacy terms
regulatory requirements
```

---

# 151. Partner Agreement Model

```python
class PartnerAgreement(BaseModel):
    agreement_id: UUID

    partner_id: UUID

    agreement_type: str

    jurisdictions: list[str]

    permitted_capabilities: list[str]

    data_processing_terms_ref: str

    effective_from: datetime
    expires_at: datetime | None

    status: str
```

---

# 152. Data Processing Roles

Determine per workflow:

```text
controller
joint controller
processor
subprocessor
```

using jurisdiction/legal analysis.

Do not hardcode one role for every partner.

---

# 153. Patient Consent/Notice

Connected care must clearly explain:

```text
who receives data
what data
for what purpose
what actions the facility can perform
```

---

# 154. Observability

Core metrics:

```text
provider_search_requests_total
directory_facilities_active
connected_facilities_active

connection_uptime
connection_error_rate
sync_lag_seconds

availability_queries_total
booking_success_rate
booking_failure_rate

appointment_no_show_rate

facilityos_online_clients
facilityos_offline_commands_pending

pharmacy_orders_total
dispense_events_total
stock_sync_age

lab_result_sync_latency
```

---

# 155. Partner Health Dashboard

Internal MedAPP operations:

```text
verification status
license freshness
connection health
sync lag
API error rate
event backlog
booking success
facility contacts
support tickets
```

---

# 156. SLOs

Set different SLOs for:

```text
directory
search
real-time availability
booking
clinical event sync
offline sync
pharmacy order
```

Do not promise "real-time" without measured freshness.

---

# 157. Data Freshness

Every externally synchronized capability stores:

```text
last_updated_at
source
freshness_status
```

User UI can distinguish:

```text
Live
Recently updated
Unknown
```

---

# 158. Failure Policy

If facility connection is down:

```text
directory
→ continue

real-time booking
→ disable or show unavailable

availability
→ do not present stale data as live

critical clinical event
→ queue/retry + operations alert
```

---

# 159. Circuit Breakers

Per integration:

```text
availability
booking
clinical data
pharmacy
payments
claims
```

A failing pharmacy API should not necessarily disable public facility discovery.

---

# 160. Folder Structure

```text
provider_network/
│
├── README.md
│
├── domain/
│   ├── practitioners/
│   ├── credentials/
│   ├── practitioner_roles/
│   ├── organizations/
│   ├── facilities/
│   ├── locations/
│   ├── healthcare_services/
│   ├── schedules/
│   ├── appointments/
│   ├── connections/
│   └── verification/
│
├── directory/
│   ├── search/
│   ├── ranking/
│   └── profiles/
│
├── onboarding/
│   ├── practitioner/
│   ├── facility/
│   ├── verification/
│   └── maturity/
│
├── integrations/
│   ├── gateway/
│   ├── fhir/
│   │   ├── r4/
│   │   ├── r4b/
│   │   └── r5/
│   ├── hl7v2/
│   ├── rest/
│   ├── webhooks/
│   ├── mappings/
│   └── connectors/
│
├── api/
│   ├── providers/
│   ├── facilities/
│   ├── availability/
│   ├── appointments/
│   └── partner/
│
├── repositories/
├── events/
├── policies/
└── tests/
```

---

# 161. FacilityOS Folder Structure

```text
facilityos/
│
├── core/
│   ├── tenancy/
│   ├── identity/
│   ├── staff/
│   ├── rbac/
│   ├── organizations/
│   ├── locations/
│   ├── patients/
│   ├── services/
│   ├── scheduling/
│   ├── queue/
│   ├── encounters/
│   ├── clinical_docs/
│   ├── orders/
│   ├── referrals/
│   ├── billing/
│   └── audit/
│
├── modules/
│   ├── clinic/
│   ├── outpatient_hospital/
│   ├── pharmacy/
│   ├── laboratory/
│   └── inpatient/
│
├── offline/
│   ├── local_store/
│   ├── commands/
│   ├── sync/
│   ├── conflicts/
│   └── telemetry/
│
├── interoperability/
│   ├── fhir/
│   ├── events/
│   └── medapp/
│
├── country/
│   ├── ghana/
│   └── ...
│
├── api/
├── migrations/
└── tests/
```

---

# 162. PostgreSQL Domains

Provider Network:

```text
providers
organizations
facilities
facility_locations
healthcare_services
practitioner_roles

provider_credentials
verification_records

schedules
slots
appointments

external_system_connections
connection_capabilities
external_resource_links
external_code_mappings

digital_maturity_assessments
partner_agreements
```

FacilityOS:

```text
facility_tenants
staff_memberships
patients
facility_patient_identifiers

queue_tickets
encounters
clinical_notes
observations

service_requests
medication_requests
medication_dispenses
diagnostic_reports
referrals

invoices
payments

pharmacy_products
inventory_batches
pharmacy_orders

outbox_events
sync_commands
sync_conflicts
audit_events
```

---

# 163. Stage 0 — Provider Network Foundation

Build:

- Practitioner;
- Organization;
- Facility;
- Location;
- PractitionerRole;
- HealthcareService;
- verification framework;
- directory.

Exit:

```text
verified providers/facilities are discoverable.
```

---

# 164. Stage 1 — Practitioner Partnership

Build:

- professional onboarding;
- credential verification;
- multiple roles;
- public profiles;
- independent services.

Exit:

```text
one practitioner can safely operate across multiple facilities.
```

---

# 165. Stage 2 — Facility Directory Partnership

Build:

- facility verification;
- HeFRA adapter for Ghana where possible;
- public facility profile;
- services;
- specialties;
- location search.

Exit:

```text
MedAPP can provide trusted verified facility discovery.
```

---

# 166. Stage 3 — Scheduling Core

Build:

- Schedule;
- Slot;
- Appointment;
- availability API;
- Booking integration.

Exit:

```text
native or integrated schedules expose canonical availability.
```

---

# 167. Stage 4 — Integration Gateway

Build:

- connection registry;
- FHIR adapters;
- REST connector SDK;
- webhook intake;
- mapping registry;
- health monitoring.

Exit:

```text
existing hospital systems can become Connected Care Partners.
```

---

# 168. Stage 5 — Facility Maturity Assessment

Build partner assessment workflow.

Exit:

```text
MedAPP can recommend integration, hybrid, or FacilityOS.
```

---

# 169. Stage 6 — FacilityOS Core

Build:

- tenancy;
- staff;
- patient registry;
- services;
- schedule;
- queue;
- encounters;
- audit;
- offline foundation.

---

# 170. Stage 7 — FacilityOS Outpatient Clinical Pack

Build:

- clinical notes;
- vitals;
- diagnoses/problems;
- prescription;
- lab order/result;
- referral;
- follow-up.

---

# 171. Stage 8 — FacilityOS Pharmacy Pack

Build:

- catalog;
- inventory/batches;
- e-prescription intake;
- pharmacist validation;
- orders;
- dispensing;
- Ghana electronic-pharmacy regulatory integration.

---

# 172. Stage 9 — MedAPP Longitudinal Integration

Wire:

```text
Encounter
Prescription
Dispense
Lab
Referral
Follow-up
```

to:

```text
Longitudinal Health Memory
Care Journey
Medication Management
Lab Reader
Smart Recommendation
```

---

# 173. Stage 10 — Offline Production Readiness

Build:

- encrypted local cache;
- command queue;
- sync;
- conflict policy;
- offline telemetry.

Test in realistic unstable-connectivity environments.

---

# 174. Stage 11 — Billing/Payments

Build only required transactional billing.

Do not expand into full accounting.

---

# 175. Stage 12 — Ghana Regulatory/Partner Integration

Finalize:

- HeFRA;
- practitioner regulator verification;
- Pharmacy Council;
- electronic pharmacy requirements;
- Ghana privacy;
- applicable reporting/integration.

---

# 176. Stage 13 — Hybrid Facility Support

Allow facility to:

```text
keep existing billing
+
use FacilityOS scheduling
+
integrate external pharmacy
+
use MedAPP patient network
```

Modules must support composability.

---

# 177. Stage 14 — Inpatient Expansion

Only after outpatient/connected-care product proves demand.

Candidate modules:

- ADT;
- bed/ward;
- nursing;
- medication administration;
- discharge.

---

# 178. Stage 15 — Global Connectors

Prioritize based on target market:

```text
national exchanges
dominant EHR vendors
FHIR APIs
regional provider directories
```

FacilityOS remains optional.

---

# 179. Evaluation Scenarios

Provider:

```text
doctor works at 3 facilities
license expires
specialty changes
facility suspends role
```

Directory:

```text
facility license expires
service removed
location changed
```

Booking:

```text
slot race condition
duplicate retry
facility API timeout
cancellation conflict
```

Integration:

```text
FHIR version mismatch
webhook duplicate
partner sends unknown code
identity collision
```

Offline:

```text
24-hour outage
appointment updated while offline
patient duplicate created offline
note sync conflict
```

Pharmacy:

```text
out-of-stock
expired batch
invalid prescription
duplicate dispense retry
```

---

# 180. Security Tests

- cross-tenant access;
- fake facility admin;
- forged practitioner credential;
- appointment IDOR;
- patient-record overexposure;
- external webhook replay;
- partner secret leakage;
- offline database theft;
- unauthorized stock adjustment;
- facility admin reading clinical record without treatment context.

---

# 181. Contract Tests

Every connector must pass canonical contracts for enabled capabilities.

Example scheduling:

```text
list services
list practitioners/roles
query availability
book
confirm
cancel
reschedule
```

---

# 182. FacilityOS Definition of Done — Outpatient MVP

A FacilityOS partner can:

```text
configure facility
      ↓
onboard staff
      ↓
publish services
      ↓
configure schedules
      ↓
register patient
      ↓
MedAPP patient books appointment
      ↓
patient checks in
      ↓
queue
      ↓
clinician encounter
      ↓
record findings
      ↓
issue prescription
      ↓
order lab
      ↓
create follow-up
      ↓
MedAPP Care Journey updates
```

---

# 183. Pharmacy Definition of Done

```text
licensed pharmacy onboarded
      ↓
products/inventory
      ↓
patient submits valid prescription
      ↓
pharmacist verifies
      ↓
stock reserved
      ↓
payment/order
      ↓
dispense
      ↓
Medication Management updates
```

subject to jurisdiction rules.

---

# 184. Connected External Facility Definition of Done

```text
verified facility
      ↓
connection configured
      ↓
capabilities discovered
      ↓
mappings validated
      ↓
security approved
      ↓
scheduling tested
      ↓
clinical events tested
      ↓
facility accepts
      ↓
Connected Care status activated
```

---

# 185. Final Architecture

```text
                          MEDAPP PATIENT
                               │
                               ▼
                  Concierge / Care Access
                               │
                               ▼
                    MedAPP Provider Network
                               │
       ┌───────────────────────┼────────────────────────┐
       ▼                       ▼                        ▼
Practitioner Partners   Facility Directory      Connected Care
       │                       │                        │
       │                       │            ┌───────────┴──────────┐
       │                       │            ▼                      ▼
       │                       │       Existing System        FacilityOS
       │                       │       FHIR/HL7/API                │
       └───────────────────────┼────────────┴──────────────────────┘
                               ▼
                  Canonical Provider Interface
                               │
           ┌───────────────────┼────────────────────┐
           ▼                   ▼                    ▼
       Scheduling          Clinical Events       Pharmacy
           │                   │                    │
           ▼                   ▼                    ▼
       Booking           Care Journey        Medication Mgmt
                               │
                               ▼
                  Longitudinal Health Memory
```

---

# 186. Final Strategic Boundary

MedAPP should build FacilityOS when:

```text
the missing facility capability prevents MedAPP
from closing the patient's care loop
```

MedAPP should integrate instead when:

```text
the facility already has a mature adequate system
```

MedAPP should avoid building unrelated ERP capabilities unless there is a later strategic business case.

---

# 187. Final Product Rule

> **The three partnership programs are progressively deeper levels of participation in one MedAPP Provider Network: practitioners are verified professional identities; facilities are verified healthcare organizations discoverable by users; and Connected Care Partners expose executable healthcare workflows through either existing digital systems or MedAPP FacilityOS. FacilityOS exists to bridge infrastructure gaps, especially in lower-digitization markets, without forcing mature global providers to replace established systems.**

---

# 188. Web-Verified Reference Basis — September 2026

The architecture and market assumptions in this blueprint were checked against:

## Africa digital-health maturity

- WHO Regional Office for Africa — Health Information System
  https://www.afro.who.int/health-topics/health-information-system

WHO reports significant fragmentation and interoperability limitations across the region and places overall HIS maturity in the early range.

## Ghana digital-health strategy

- Ghana Policy and Strategy on Digital Health 2023–2027, Ministry of Health / Ghana Health Service, available through WHO Country Planning Cycle repository
  https://extranet.who.int/countryplanningcycles/planning-cycle-files/policy-and-strategy-digital-health-2023

The national strategy provides the Ghana-specific policy basis for digital-health modernization and interoperability.

## U.S. EHR maturity

- ONC Health IT — Non-federal Acute Care Hospital Electronic Health Record Adoption
  https://healthit.gov/data/quickstats/non-federal-acute-care-hospital-electronic-health-record-adoption/

As of 2024, more than 99% of U.S. non-federal acute-care hospitals had adopted certified EHR technology.

- ONC Health IT — Patient Engagement Capabilities
  https://healthit.gov/data/data-briefs/growth-health-it-enabled-patient-engagement-capabilities-among-us-hospitals-2021/

This supports the integration-first strategy in mature markets.

## Ghana facility licensing

- Health Facilities Regulatory Agency (HeFRA) — Licensed Facilities
  https://hefra.gov.gh/licensed-facilities/

- HeFRA Licensing Directorate
  https://hefra.gov.gh/licensing-directorate/

## Ghana electronic pharmacy

- Pharmacy Council Ghana — Registration of Electronic Pharmacies
  https://pcghana.org/epharmacy-application/

The Pharmacy Council states that existing retail pharmacies must register for electronic pharmacy operations and successful registrations are onboarded to the National Electronic Pharmacy Platform.

## HL7 FHIR provider and scheduling model

- PractitionerRole
  https://hl7.org/fhir/R5/practitionerrole-definitions.html

- Appointment
  https://hl7.org/fhir/R5/appointment.html

- Schedule
  https://hl7.org/fhir/R5/schedule.html

- Slot
  https://hl7.org/fhir/R5/slot-definitions.html

These resources provide a strong interoperability model for providers, organizational roles, services, schedules, slots and bookings.

---

# 189. Final Implementation Position

The target architecture is not:

```text
MedAPP
+
separate hospital software company
+
separate pharmacy software company
```

It is:

```text
                  MEDAPP HEALTH NETWORK

Patient Intelligence
       +
Provider Network
       +
Connectivity Platform
       +
FacilityOS where needed
       +
Longitudinal Health Memory
```

This lets MedAPP operate effectively across both low-digitization and digitally mature healthcare markets while keeping its strategic center on connected, intelligent, longitudinal care.
