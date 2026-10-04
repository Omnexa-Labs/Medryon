# FacilityOS: functional assessment and build decision

**Date:** 2026-10-04. **Checkout assessed:** the main repository at `5f33343d5428b8ee9c36bfee480d788c1802dbe1`, on `codex/adaptive-meal-planner-completion`; neither elm nor oak was used. “Main repository” here means the primary checkout, not an assertion that the checked-out branch is named `main`.

**Decision status:** recommendation for discussion; this assessment does not start a FacilityOS implementation or approve a clinical deployment.

## 1. Recommendation

Design FacilityOS as a new clinical product, with a shared patient context, care-flow engine, responsibility model and role-specific workspaces. Preserve existing capabilities only where their behavior fits that product. The strongest candidate is PMS's pharmacy operations; hospital registration, access onboarding and basic billing also contain useful functionality.

The present HMS is a useful hospital administration and basic care tracker. It is **not yet the clinical operating system described in the three documents**. Its central care representation is a mutable Visit with one assigned doctor, a vitals JSON object, diagnosis/treatment text and ward/bed strings. That representation cannot currently deliver accountable multidisciplinary care, signed encounter records, orders/results closure, medication administration or safe responsibility transfer.

PMS is substantially more complete within its operational scope. Purchasing, receiving, inventory, expiry-aware allocation, POS, partial dispensing, corrections and reliable MedAPP delivery are real implemented workflows. However, it still needs a clinical verification layer and integration into the shared FacilityOS context. It is not an already-complete FacilityOS Pharmacy Pack.

**Do not select modification merely because the existing apps have many screens, endpoints or tests. Do not select a full rewrite merely because the target is called FacilityOS.** Choose the target clinical behavior first. Modification is viable if it is allowed to replace the legacy care semantics and workspace experience completely. A new implementation with the same disconnected records would fail equally.

My preferred product direction is **new FacilityOS clinical core and workspace, with functionally qualified pharmacy and administrative capabilities carried forward**. This is a functionality recommendation, not a framework, database-tenancy or repository-layout mandate.

## 2. What was reviewed and how requirements were combined

All three documents were read in full:

| Document | Size | Functional contribution |
| --- | ---: | --- |
| [Partner Network & FacilityOS](../advance_docs/MedAPP_Partner_Network_FacilityOS_Implementation_Blueprint.md) | 4,118 lines | Verified practitioner/facility network; native and external connected-care paths; capability trust; patient continuity; outpatient/pharmacy journeys |
| [AI-First Clinical Operating System](../advance_docs/MedAPP_FacilityOS_AI_First_Clinical_Operating_System_Blueprint.md) | 2,695 lines | Shared clinical record; role workspaces; orders, nursing, inpatient and diagnostics; governed clinical AI; interoperability and resilience |
| [Master Implementation Plan](../advance_docs/MedAPP_FacilityOS_Master_Implementation_Plan.md) | 2,774 lines | Workforce orchestration; care nodes; responsibility; collaboration; consults/transfers; adoption MVP; hospital safety and advanced clinical packs |

Their different implementation sequences and module boundaries were not used to disqualify requirements or favor an existing implementation. The combined functional target is:

1. A practitioner can get useful clinical work done without requiring an entire hospital migration.
2. A small facility can run the complete arrival-to-follow-up journey.
3. A larger hospital can expand that same journey across teams, departments, wards and services.
4. A mature existing HIS/PMS/LIS can connect selected capabilities without being replaced.
5. Authorized care events reach the patient's MedAPP record and future care work.
6. AI saves work inside those journeys, while manual workflows remain usable independently.

Reviewed implementation paths include HMS/PMS models, services, routers, schemas, events, access/session controls, migrations and tests; both web portals and BFFs; onboarding/admin activation; hospital, doctor and pharmacy directories; booking; EHR prescriptions and health-memory hooks; lab workflows; relevant mobile facility, practitioner and prescription surfaces; shared pharmacy contracts; and the existing AI/medical-grounding integration surfaces.

The [proposed facility-product ADR](../adr/0021-facility-product-line.md) was read as context. Its instruction to evolve HMS/PMS was **not** treated as the decision. Its endpoint count and existing tenancy investment are not measures of functional suitability.

### Evidence labels

- **Implemented:** a real mutation/read workflow exists, with relevant current tests. This does not mean a facility has accepted it in production.
- **Partial:** usable pieces exist, but the complete target journey or clinical semantics do not.
- **Adjacent:** capability exists elsewhere in MedAPP, but is not wired into the facility workflow.
- **Absent in facility path:** no relevant facility domain/workspace/contract was found in the assessed paths. Similar names in nutrition, household care or agent orchestration do not count as facility clinical implementations.

No production cluster, physical device, real external HIS, regulator system or clinician usability session was used. Negative inventory findings concern this checkout, not uninspected external deployments. The regulatory references in the blueprints are requirements inputs here, not independently reverified legal conclusions.

## 3. What the current products actually provide

### Hospital management system

Real functionality includes hospital activation and tenant provisioning; workspace login and staff invitation/join/offboarding; departments and staff schedules; local patient registration with MRNs; patient search/edit; appointments and overlap checks; queue entries and a polling queue board; referral intake with accept/decline; versioned visit transitions and care roster; assigned follow-up tasks; basic diagnosis/treatment recording; internal drug/batch/prescription/dispensing records; invoices, line items and recorded payments; and directory-profile publication/history.

These are not all placeholders. In particular, [patient_service.py](../../backend/services/hms_service/app/services/patient_service.py) implements actual referral decisions, transition validation, optimistic versions, follow-up assignment and completion. [The care page](../../frontend/hms_web/src/app/(dashboard)/care/page.tsx) calls those APIs and exposes intake, care status, notes and follow-ups.

The limitation is their reach and meaning. The care roster is not a responsibility-aware clinician panel; the intake referral is not an outbound tracked referral; an admitted Visit with a ward string is not bed management; a history of status changes is not signed clinical provenance; and a queue status update is not a clinical route/handoff.

### Pharmacy management system

Real functionality includes standalone local staff login and MedAPP workspace access; product/customer/supplier management; purchase orders, partial receiving and reconciliation; batches and stock movements; inventory adjustments; FEFO allocation excluding expired stock; prescription intake; partial dispensing with remaining-quantity checks; sale quotes using the same allocation/pricing plan as the write; POS restrictions on prescription-only products; sale void/return/correction/refund records; operational reports; directory publication; signed prescription/stock integration; durable outbound dispensing delivery and operator retry visibility.

[dispensing_service.py](../../backend/services/pms_service/app/services/dispensing_service.py), [transaction_pricing.py](../../backend/services/pms_service/app/services/transaction_pricing.py) and [inventory_service.py](../../backend/services/pms_service/app/services/inventory_service.py) implement these operations. The [prescription detail UI](../../frontend/pms_web/src/components/transactions/prescription-detail.tsx) provides preparation, quote review, dispensing and delivery visibility.

PMS dispensing is stronger than HMS's separate hospital-pharmacy implementation. These should not become competing clinical truths. Whether a hospital has an internal pharmacy or uses a connected independent pharmacy, the clinical request, verified supply and patient identity must remain linked.

### Existing MedAPP bridges

The strongest clinical bridge is **outside HMS**:

```mermaid
flowchart LR
  D[Approved doctor and patient sharing] --> E[EHR draft and issued prescription]
  E --> H[Durable prescription handoff]
  H --> P[PMS intake and dispense]
  P --> S[Signed dispensing sync]
  S --> M[Patient pharmacy history and order progress]
  E --> L[Prescription events in Health Memory]
```

The EHR prescription service supports draft/issue/cancel/correct/route/retry, author approval identity, patient authorization, immutable issued contents and durable delivery. That is a meaningful capability to preserve. It is not equivalent to the blueprint's complete cryptographic signature, medication safety, repeat/refill and facility-scoped prescription lifecycle. The patient-export copy explicitly says it has no verification signature.

PMS sync stores a patient-visible pharmacy prescription history and advances a matching pharmacy order. **A pharmacy report appearing in the app is not the same as automatically updating EHR MedicationDispense, medication reconciliation and all care-journey tasks.** No such complete projection was found in the inspected receiver path.

HMS emits durable registration/appointment/prescription/billing events, but its prescription event contains identifiers and item count, rather than a signed clinical prescription payload. No corresponding HMS clinical-continuity consumer was found in the inspected backend/AI paths. Visit completion, discharge and care-follow-up creation also lack the required continuity publication in their service paths.

HMS's lab screen calls the platform lab service using the platform identity. It only orders for a Visit with `patient_medapp_user_id`, and clinical actions depend on the platform doctor/admin role. The hospital's local lab technician role does not become a facility lab workbench. This matters for patients who have never created a MedAPP account and staff whose hospital clinical role differs from their platform role.

## 4. Functional coverage matrix

PN = Partner Network document; AI = AI-First document; M = Master Plan. Section references identify requirements, not claims of current completion.

| Functional area | Backend state | Frontend / journey state | Requirement references and remaining behavior |
| --- | --- | --- | --- |
| Hospital/pharmacy partner activation | Implemented for current types | Admin review and workspace entry exist | PN 130–132; expand capability acceptance beyond application approval |
| Professional verification | Partial: reviewed applications and approved doctor eligibility | Onboarding/review exists | PN 6–11, 102–103; credential expiry/suspension/reverification and canonical multi-role identity |
| Organization → multiple facilities → units | Partial: hospital tenants, flat departments, singleton pharmacy deployments | Separate HMS/PMS workspaces | M 7–10; flexible hierarchy, service/location/ward/team configuration |
| PractitionerRole and clinical privileges | Absent as a shared facility domain | Fixed HMS/PMS role menus | PN 11, 91; M 10; multiple service-specific roles and privilege enforcement |
| Staff invitations and access changes | Implemented in HMS; PMS local/federated memberships | HMS team management and PMS staff controls | PN 147; M 10; unify clinical credential and duty context with access lifecycle |
| Teams, duty and on-call coverage | Partial schedules; no duty-resolution engine | Staff schedule editor, no service coverage workspace | M 11–12; route to current role holder, preserve historical coverage |
| Facility patient registration | Implemented local registry/MRN | Patient register/search/detail | PN 50–51; support app-independent care and controlled later linking |
| MPI / identity linking and correction | Partial nullable MedAPP user link | No match/review/merge/split workflow found | PN 52; AI 11; prevent ambiguous merges and preserve identifiers |
| Smart chart summary and unified timeline | Adjacent EHR vitals/conditions/health memory | HMS demographics/visits; mobile records separate | AI 12–13; M 26, 39; allergies, medication truth, results and work in one context |
| Scheduling and availability | Partial HMS appointments; separate MedAPP booking/calendar | Manual HMS booking; patient booking elsewhere | PN 36–38, 53; one authority across services, roles, locations and retries |
| Arrival/check-in/queue | Partial persisted queue/status | Board can update existing entries; no complete front-door chain | AI 14–16; M 19–25; atomic visit/arrival/queue link and clinically meaningful routing |
| Triage and repeated observations | Partial priority and mutable JSON vitals | Intake/status forms, no complete nurse triage workbench | M 24–25; validated inputs, repeated timestamped measurements, destination and escalation |
| CareNode routing, capacity and assignment | Absent beyond department/doctor fields | No configurable care map | M 19–25; role/service/resource routing, receiving queue and accountable assignment |
| Outpatient clinical encounter | Partial flat Visit, no distinct Encounter | Care notes/status; no complete doctor encounter workspace | AI 17–18; M 38; structured findings, problems, decisions, orders and disposition |
| Clinical notes/sign/amendment | Partial versioned Visit changes | Save notes; no signing/amendment workbench | PN 57–59; AI 73–74; immutable signed versions, professional author and amendment reason |
| Internal hospital prescribing | Partial local drug IDs and text dosage | Repository has create API, but no HMS prescription composer call found | M 28–29; safe structured prescription, sign, validity, repeat/refill and routing |
| MedAPP clinical prescribing | Adjacent implemented EHR lifecycle | Mobile clinician/patient prescription flows exist | Useful behavior; connect facility patient/encounter/role and medication checks |
| Canonical medication and clinical safety | Adjacent grounding infrastructure | No integrated HMS/PMS safety-review surface found | PN 61, 135–136; AI 27–30; canonical ingredient/form/strength and patient-context checks |
| Pharmacist clinical verification | Partial operational review, role-gated dispense | Prepare/review dispense, not a persisted verification decision | PN 73–75; assess authenticity, clinical safety, override reason and authority |
| PMS inventory/batches/FEFO | Implemented | Inventory and batch workflows | PN 70–72; qualify for pack with clinical/catalogue linkage and stock reservation |
| PMS purchasing/receiving | Implemented | Orders, partial deliveries, reconciliation | Retain care-relevant procurement; no need for unrelated ERP expansion |
| PMS POS, partial dispense and corrections | Implemented for current contracts | Quote/record/correct/report workflows | Retain; professional verification and clinical record linkage still required |
| HMS internal dispensing | Partial with confirmed invalid-supply acceptance | Batch UUID entry rather than usable batch selection | Must not qualify as safe Pharmacy Pack in current form; see section 6 |
| Patient pharmacy ordering | Partial state machine and history | Mobile request and owner progress exist | PN 77; valid prescription binding, reservation, pharmacy staff work queue and fulfillment evidence |
| Prescription/dispense continuity | Partial: EHR issue memory; pharmacy history/order sync | Separate issued and pharmacy-report views | PN 141, 172; request/dispense/administration/statement remain distinct and linked |
| Medication administration / eMAR | Absent in facility path | No bedside administration workspace | M 43–44; verified patient and due/administered/held/refused/missed records |
| Lab order/report upload/review | Adjacent platform lab implementation | HMS linked-patient order/results/report/review UI | PN 62–63; connect local patient, encounter, specimen and responsible clinical service |
| Lab specimen/accession/verification | Absent as facility lab workflow | No specimen/processing/verification workspace | AI 31–33; M 46; structured verified observations and report finalization |
| Critical-result closure | Absent as facility accountability workflow | Review notes exist, no acknowledge/escalate/close chain | M 46, 83; explicit owner, timer, coverage fallback, action and closure |
| Imaging | Absent as facility order/report/PACS path | No imaging workspace | AI 34; M 47; orders/status/report links with actual external integration |
| Unified orders and procedures | Absent beyond separate prescriptions/platform lab | No common order composer/fulfillment chain | AI 35–36; M 48; request/perform/result/cancel lineage |
| Care plans and goals | Adjacent patient/agent capabilities, not facility engine | Local follow-ups only | M 49; goal/activity/task/progress with multidisciplinary accountability |
| Follow-up tasks | Implemented local create/assign/resolve; continuity partial | HMS queue exists | PN 65; M 31; patient instructions, booking/reminders, overdue escalation and completion |
| Consults and temporary participation | Absent as facility clinical domain | No specialist service inbox | M 16; retain primary responsibility, scope access, accept and complete consult |
| Outbound referral | Partial intake referral only | Create/accept intake; no recipient/outcome chain | AI 39; M 32–37; destination eligibility, acceptance, outcome and continuity |
| Transfers / responsibility handoff | Absent | Changing doctor/ward does not implement receiver acceptance | M 32–37; sender remains responsible until receiving boundary is satisfied |
| CareTeams / multiple responsibility scopes | Absent as facility model | No primary/consult/nursing/pharmacy ownership view | M 11, 26–27; concurrent responsibilities rather than one global doctor |
| Channels, patient threads, unified clinical work | Adjacent communication/notification rails | No facility task/consult/result/handoff inbox | M 13–18; communication must create accountable work where appropriate |
| Nursing | Partial permission to record care fields | Shared care page, not nursing workspace | M 42; assignments, observations, assessments, care tasks and shift handoff |
| Inpatient and bed operations | Partial admitted status and ward/bed strings | Admission/discharge state fields | AI 25; M 50; beds, occupancy, receiving nurse, inpatient encounter and discharge tasks |
| Emergency and treatment room | Partial emergency visit type/priority | No resuscitation/treatment fulfillment/transfer workbench | M 24, 35, 51; rapid identity, tasks, capability routing and accountable handoff |
| Discharge | Partial visit closure/reason | Care status action | AI 40–41; reconciliation, pending results owner, signed summary and MedAPP delivery |
| Telemedicine | Adjacent booking/video-provider service | Patient/professional booking flows separate from HMS | AI 42; connect virtual encounter, orders, summary and follow-up |
| Forms / pathways / order sets | Absent as facility configuration engine | Hardcoded forms | AI 36–37, 44–45; versioned configured forms, reviewed deterministic rules |
| Documents and record operations | Adjacent EHR/document services | Patient records/report download exist | M 66–67; chart completion, correction, release, legal hold, retention and coding work queues |
| Patient sharing and MedAPP bridge | Partial across individual services | Directory, prescriptions and lab surfaces | M 30, 70; purpose-scoped, verified encounter/result/plan/discharge delivery |
| Facility clinical AI | Adjacent MedAI/grounding/safety runtime | No facility chart/encounter/proposal workspace | AI 19–22, 53–59; M 39–41, 71; professional context, typed proposals and confirmed actions |
| Billing/recorded payments | Implemented basic HMS invoices/PMS sales; broader care billing partial | Billing/POS/report UIs | PN 66–67; AI 48; charge catalog, clinical charge linkage, payer/claims connectors |
| Operations/quality/adoption analytics | Partial counts, revenue, queue wait and stock reports | Current dashboards | M 85; attention/results/referrals/coverage and measured work saved |
| Clinical authorization and audit | Partial role/tenant controls and some caseload scoping | Role-gated modules | PN 105–110; M 76–77; contextual access, purpose, privileges and break-glass review |
| External HIS/LIS integration | Partial custom PMS connector; no general facility registry | Operator PMS binding, no capability certification console | PN 28–42, 95–99; per-capability authority, mapping, identity, health and freshness |
| Offline / downtime recovery | Absent encrypted client store and reconciliation | Server-dependent portals; local PMS deployment is a different property | M 69, 75; selected safe writes, emergency snapshot, recovery and conflict review |
| Hospital safety services | Absent as facility workflows | No safety workspaces | M 52–59; patient ID, incidents, IPC, AMS, deterioration, transfusion, perioperative |
| Specialty clinical packs | Absent in facility path | No maternity/newborn, rehab/nutrition, immunization or specialty workspaces | M 60–65; use shared kernel and responsibilities, not independent patient truth |
| Public-health reporting and devices | Absent as facility clinical adapters | No facility reporting/device reconciliation console | M 63, 68; reviewed country mappings and attributable measurements |
| Multi-site/country deployment behavior | Partial country fields and independent tenants | No organization-wide care/role/routing view | PN 122–126; M 82, phases 25–26; governed cross-site identity, service and reporting behavior |

The implemented inventory is broad enough to preserve useful work, but the **clinical journeys are not closed**. Domain counts would obscure this: a “referral” table and an “admitted” status do not deliver a specialist handoff or ward medication workflow.

## 5. End-to-end journey assessment

| Journey | What works now | Where the required journey stops | Verdict |
| --- | --- | --- | --- |
| Practitioner adoption without hospital migration | Approved professional identity, mobile booking/record/prescription features, EHR sharing | No unified FacilityOS patient panel, attention inbox, chart AI, encounter drafting and consult/handoff | Partial adjacent capability; adoption MVP not met |
| Rural walk-in, no MedAPP account | Local registration, visit creation, department/triage priority, care notes, invoice | No connected nurse-to-doctor flow, local lab service workflow, signed outcome, accountable treatment tasks or later identity link | Rural-hospital definition of done not met |
| MedAPP hospital appointment → visit | Patient clinician booking elsewhere; hospital appointments separately | Booking has no hospital/service/PractitionerRole linkage into the HMS appointment/arrival lifecycle | Facility-connected outpatient loop not met |
| HMS prescription → patient → pharmacy | Hospital prescription records and internal dispense API | No composer in HMS UI, signed safety-checked request or route into the EHR/PMS handoff | Not met |
| EHR prescription → PMS → patient report | Approved doctor issuance, durable routing/intake, partial supply and signed sync/history | Pharmacist verification, canonical safety, complete medication/care projection and hosted acceptance remain | Strongest connected clinical slice, still partial |
| Pharmacy purchasing → stock → sale/correction | PO/partial receiving, stock ledger, usable FEFO batches, quote, sale/dispense, corrections | Broader clinical verification and facility context are outside current workflow | Implemented operational slice; candidate for retention |
| Lab order → critical result → action → closure | Linked-patient orders, upload, download and ordering-doctor review notes | No specimen workflow, verified structured final result, duty fallback, acknowledgement timers or tracked corrective action | Closed-loop lab requirement not met |
| Consult / internal / interfacility transfer | Intake accept/decline; single doctor/ward fields can change | No service/duty receiver, handoff acceptance, temporary access or explicit responsibility boundary | Not met |
| Admission → nursing → medication → discharge | Admitted/in-care/discharged statuses and ward/bed text | No controlled occupancy, bedside identity, eMAR, nursing work or complete discharge package | Hospital-grade requirement not met |
| Existing HIS connects only scheduling/results | Custom PMS connection is real | No common connection/capability/mapping/certification model for HIS/LIS workflows | External connected-care definition of done not met |
| Network outage and recovery | A local PMS server can keep its own DB operations running if locally reachable | Browser/client outage handling, encrypted local writes, clinical conflict review and recovery not implemented | Offline-clinic requirement not met |

## 6. Confirmed defects and consequential functional gaps

### Five local adversarial probes

The [probe artifact](./probes/facilityos_functional.py) uses synthetic records, the existing HMS ASGI fixtures and an isolated in-memory database. It asserts behavior the intended product should enforce. All five cases **failed those assertions**, reproducing the following current behavior:

| ID | Probe | Observed result | Consequence |
| --- | --- | --- | --- |
| FOS-01 | Dispense a batch expired yesterday | HTTP 201 | Expired supply is accepted by HMS |
| FOS-02 | Dispense prescription drug A using a batch belonging to drug B | HTTP 201 | Batch existence/stock do not establish medication identity |
| FOS-03 | Dispense six units against five prescribed | HTTP 201 | Remaining prescription authorization is not enforced |
| FOS-04 | A tenant doctor with no assigned caseload reads Visit and care roster after patient list returns zero | Visit HTTP 200; roster total 1 | Patient-list scope is bypassed by other clinical entry points |
| FOS-05 | Create a prescription for patient B using patient A's Visit | HTTP 201 | Prescription/visit/patient identity can disagree |

FOS-01–03 are visible in [HMS dispense](../../backend/services/hms_service/app/services/pharmacy_service.py): it locks records and checks stock, but does not check expiry, batch drug equality or aggregate remaining prescribed quantity. FOS-05 follows from prescription creation not validating the clinical links. FOS-04 follows from [patient access helpers](../../backend/services/hms_service/app/services/access.py) being applied to patient-list/detail paths, while [Visit/roster routes](../../backend/services/hms_service/app/routers/patients.py) call unscoped services. These are within-tenant fixture demonstrations, not claims that authentication or database-per-tenant isolation was bypassed.

The probes do not fix application behavior. They are deliberately outside the normal service test discovery and document unresolved requirements. Use them as future regression cases when implementation is authorized.

### Other source-established gaps

| ID | Gap | Functional effect / evidence |
| --- | --- | --- |
| FOS-06 | Visit doubles as encounter, chart fragment and inpatient state | [patient.py](../../backend/services/hms_service/app/models/patient.py): no separate encounters, observation history, clinical note/signature/amendment, ward/bed entities or parallel responsibility scopes |
| FOS-07 | Clinical provenance is weaker than transition history | `_visit_snapshot` records current status and flags such as `has_vitals`/`has_diagnosis`, not immutable clinical contents with author/reviewer/signature |
| FOS-08 | Schedules and booking remain separate islands | HMS scheduling checks appointments but does not resolve services/roles/availability; [MedAPP Booking](../../backend/services/booking_service/app/models/booking.py) represents a clinician/time window, without a facility appointment link |
| FOS-09 | HMS overlap check is not a concurrency guarantee | `_assert_slot_free` locks matching rows, which cannot protect an empty range from two inserts; code acknowledges missing exclusion constraint. Sequential tests do not prove the slot-race requirement |
| FOS-10 | HMS front desk cannot complete the arrival chain from existing UI | Appointment list has create/filter/read but no check-in mutation; queue page updates entries but has no `addToQueue` call; new Visit does not enqueue automatically |
| FOS-11 | No HMS prescribing composer | `createPrescription` exists in its repository, with no calling `.tsx` component found; UI lists/views/dispenses instead |
| FOS-12 | Hospital dispensing asks users to paste batch UUIDs | [prescriptions/page.tsx](../../frontend/hms_web/src/app/(dashboard)/prescriptions/page.tsx) explains that batch listing is unavailable. This adds manual lookup and selection risk rather than removing work |
| FOS-13 | Clinical operations depend on patient platform account and role | [care/page.tsx](../../frontend/hms_web/src/app/(dashboard)/care/page.tsx) gates lab actions on MedAPP user linkage and platform doctor/admin; [platform proxy](../../frontend/hms_web/src/server/platform-proxy-policy.ts) exposes lab routes only |
| FOS-14 | Follow-up is local task tracking | `create_care_follow_up` persists a due task; no patient delivery/booking/reminder/Care Journey publication occurs there. A UI task row alone does not close follow-up |
| FOS-15 | Referral intake is credited too broadly | Accepting an intake creates one local Visit; no destination facility/service, tracked receiving consultation, sender responsibility or referral outcome |
| FOS-16 | Multiple clinical participants are missing | One assigned doctor and one access role per user/tenant do not express primary, consult, nursing, pharmacy and temporary-cover participation |
| FOS-17 | Administrator role grants clinical authority too broadly | HMS `hospital_admin` can prescribe/dispense and is unscoped for reads; a clinical privilege/treatment/purpose check is not present. Lab technician/department-head frontend visibility also disagrees with patient-route role gates |
| FOS-18 | PMS operational review is not pharmacist clinical verification | Local prescription creation enters `pending`; dispense checks state/version/expiry/quantity/stock. No durable authenticity/allergy/DDI/clinical review decision is required beforehand |
| FOS-19 | Medication products lack a canonical shared clinical identity | HMS/PMS catalogues are local strings/IDs. PMS handoff resolves name/strength/form ambiguity, which is useful, but is not terminology/ingredient resolution or medication safety |
| FOS-20 | Patient order and clinical prescription handoff are separate | [orders.create_order](../../backend/services/pharmacy_service/app/services/orders.py) stores an optional prescription UUID and item payload without loading an authorized issued prescription or reserving inventory; reliable EHR handoff does not automatically supply this validation |
| FOS-21 | Dispensed is conflated with delivery dispatch in one path | `pms_target` can turn a dispensed delivery-mode prescription into `out_for_delivery`; actual courier/dispatch evidence is not required by that mapping |
| FOS-22 | Dispensing history is not full clinical continuity | [dispensing receiver](../../backend/services/pharmacy_service/app/routers/dispensing.py) stores history, applies order progress and acknowledges; no complete MedicationDispense/medication reconciliation/Health Memory projection in that path |
| FOS-23 | Lab review does not close accountable results work | [lab review](../../backend/services/lab_service/app/services/lab_service.py) saves an ordering-doctor note; no critical result acknowledgement/escalation/coverage/closure model |
| FOS-24 | Facility AI integration is absent | The existing MedAI/grounding runtime is adjacent infrastructure, not an HMS/PMS chart-context tool/proposal/signature workflow |
| FOS-25 | Several HMS lists stop at the first page | Appointment, queue, prescription and Visit repositories/UI do not expose a complete paging workflow; name joins use bounded patient/staff lookups and can fall back to UUIDs. Large facility work can disappear from the working view |
| FOS-26 | Public facility discovery is not capability-aware service routing | Hospital/pharmacy profiles and staff listings exist; no common HealthcareService/PractitionerRole/connection trust/availability authority model |
| FOS-27 | Reviewed onboarding is not ongoing licence governance | Application approval/document verification exists; canonical credentials with expiry/reverification/suspension-driven service restrictions are not implemented in these facility paths |
| FOS-28 | Local deployment is being confused with offline capability | A locally hosted PMS is useful, but it does not implement encrypted client cache, offline command sequencing, clinical reconciliation or recovery drills |

These gaps affect capability, safety, task ownership and work saved. They are not cosmetic naming or framework disagreements.

## 7. Adoption analysis

The strongest adoption mechanism is a closed loop:

```mermaid
flowchart LR
  F[Facility work becomes easier] --> O[Trusted clinical outcome]
  O --> P[Patient receives authorized information in MedAPP]
  P --> C[Medication, results and follow-up continuity]
  C --> R[Return visit or referral completed]
  R --> F
```

Currently, onboarding and public discovery are present, but several outcome/continuity links are missing. More management screens would not complete that loop.

### Four adoption paths the product must support

1. **Individual practitioner:** an assigned patient panel, fast summary/timeline, grounded help, draft-and-sign documentation, prescription, sharing, follow-up and consult/referral. Works alongside an existing facility system where appropriate.
2. **Paper-first clinic:** local registration without app signup; nurse intake once; route and assign; doctor encounter; prescription/treatment/lab; reviewed result; summary and follow-up. MedAPP linking is an authorized later action, not a condition of care.
3. **Pharmacy:** retain daily inventory/POS/purchasing value; add verified prescriptions, clinical review, reliable connected orders and patient supply continuity.
4. **Digitally mature facility:** connect selected scheduling/result/prescription capabilities; make authority, freshness, patient mapping and failure behavior explicit; avoid duplicate clinical documentation.

### Frontend product requirements

The current HMS navigation is module-centric: patients, care, appointments, queue, staff, pharmacy, prescriptions and billing. FacilityOS needs a stable active-patient header and role workspaces over shared context: **My Clinical Work**, **My Patients**, encounter, nursing, pharmacy and lab. A patient should not need to be searched again on each screen.

Use backend-provided identity/context/permission information, rather than reproducing role logic and bounded name joins throughout the client. Display source, verification and current version beside clinical facts. Show AI drafts separately from signed facts and accepted actions. Provide a focused manual path when AI or an external integration is unavailable.

No claim of measured clinician time saving can be made from code or component tests. Establish a baseline with real staff, then measure documentation minutes, repeated fields, clicks/screens, critical-information lookup, prescription verification time, result acknowledgement, task/referral closure and patient wait. AI acceptance/edit/rejection rates are useful supporting measures; prompt count is not the adoption outcome.

## 8. New build versus modifying the existing products

| Option | Functional result if followed narrowly | Decision |
| --- | --- | --- |
| Rename HMS/PMS and add more pages | Keeps fragmented patient truth, Visit-centric care, weak clinical authority and incomplete continuity | Reject |
| Incrementally extend existing schemas/workspaces while preserving their semantics | Gains individual features but still lacks shared care responsibility and reliable cross-service journeys | Reject as the target approach |
| Modify existing implementation with full permission to redesign the clinical kernel, workspaces and contracts | Can meet every functional requirement if legacy assumptions are removed and journeys pass | Viable; no functional reason to rule it out |
| New FacilityOS clinical core/workspace, retain qualified PMS/admin behavior through explicit contracts | Starts from the required patient/encounter/order/task/responsibility model and preserves working daily operations | Preferred product direction |
| Rewrite all existing pharmacy/admin behavior from scratch | Could meet the same requirements; may discard useful functions or introduce feature regressions | No extra functional benefit demonstrated |

**Important limit of this decision:** new code and modified code can be functionally equivalent. Functionality alone cannot prove which code-production method is best before their designs and acceptance journeys exist. The evidence supports replacing the current clinical product model; it does not establish that every existing file must be replaced.

### Functional qualification for retained capabilities

| Existing area | Functionally worth retaining | Required qualification |
| --- | --- | --- |
| PMS operations | Purchasing, receiving, ledger, FEFO, quotes, POS, partial dispense, corrections, reports | Shared patient/request identifiers; clinical verification; canonical medication; reservation/fulfillment semantics; scope and provenance |
| EHR prescribing/handoff | Draft/issue/withdraw/correct, patient authorization, approved author, durable delivery | Facility patient/encounter/role; clinician signature requirements; medication safety; repeats/refills; clinical projections |
| HMS administrative functions | Registration/MRN, staff invitations, local appointments, queue primitives, basic invoices | Flexible organization/service model, identity resolution, care-linked flow, consistent scope and complete UI access |
| Directory/onboarding | Application evidence, review, activation and profile publication | Credential lifecycle; capabilities and services; maturity assessment; actual connected-workflow certification |
| MedAI/grounding | Existing governed knowledge, safety and validation interfaces | Facility-specific context/tools, allowed professional actions, typed proposals, review/sign and traceability |

Do not award “retained” status automatically to HMS pharmacy or the current Visit model. Their behavior must change before qualification.

## 9. Recommended functional build sequence

This is an outcome sequence, not a sprint estimate or commitment to the competing document phase numbers.

### A. Define the clinical kernel and prove one manual journey

Organization/facility/unit/service/location; canonical practitioner/role/privilege; local patient/identifiers/link review; Visit separate from Encounter; repeated observations and problems; clinical notes with sign/amend; Task and multiple ResponsibilityScopes; contextual authorization; audit/provenance; durable events.

**Exit:** a walk-in with no MedAPP account completes register → nurse intake → accountable assignment → doctor encounter → reviewed signed outcome → disposition. Staff can tell who owns each open item. Repeated measurements and corrected notes retain their history.

### B. Practitioner adoption and outpatient continuity

Unified work/patient panels and timeline; configurable front-door queues; prescriptions and medication checks; authorized sharing; follow-up; role/service consults and basic accepted referrals; platform bridge; grounded chart summary and note drafting with review/sign. A manual workflow is always available.

**Exit:** the practitioner adoption MVP works without whole-hospital migration, and an outpatient outcome reaches the authorized patient record and future work without re-entry.

### C. Qualify pharmacy and diagnostic closure

Connect the established PMS operational functions; prescription authenticity/clinical verification; inventory reservation where promised; cancellation and duplicate handling; dispense projections; actual fulfillment states. Add local patient lab orders, specimens, structured verified results, result ownership/acknowledgement/escalation/closure. Integrate imaging order/report links where a real partner provides them.

**Exit:** prescription-to-supply and lab-to-action journeys are demonstrably closed. Uploaded or unsigned documents never automatically authorize supply or become verified clinical truth.

### D. Collaboration, transfers and resilience

CareTeams, duty/on-call resolution, patient threads, service inboxes, accepted consult participation, handoff packages, transfers with responsibility boundaries, emergency minimal handoff. Selected encrypted offline/downtime operations and explicit reconciliation.

Offline operation policy and provenance must be designed in A; the implementation depth must match the first pilot's connectivity needs. Do not claim readiness for a paper-first unreliable-connectivity site while postponing its essential downtime behavior.

**Exit:** a missing/off-duty receiver and a network outage cannot silently orphan clinical work.

### E. Expand to hospital-grade and specialty care

Controlled admissions/beds; nursing assessments and due work; bedside identity/eMAR; discharge reconciliation; emergency workbench; patient safety and deterioration; then IPC/AMS, maternity/newborn, transfusion, perioperative, nutrition/allied health, immunization, HIM/coding, public-health and device adapters as the pilot's required services justify them.

**Exit:** use “hospital grade” only after the actual required safety/clinical journeys are implemented and accepted. An admitted status or the existence of a hospital tenant is insufficient.

The provider-network integration path must run alongside these stages: directory-only capability can ship separately; native/external scheduling and results need explicit authority/mapping/freshness and acceptance. Payroll, generic accounting and unrelated enterprise ERP do not improve these clinical exits.

## 10. Acceptance gates for either implementation route

| Gate | Required observable outcome |
| --- | --- |
| G1 Identity | Register an unknown local patient; detect/review a possible duplicate; link/unlink to MedAPP without silently merging records |
| G2 Bootstrap | Configure a one-doctor clinic and a multi-department hospital without code edits; resolve an off-duty clinician to an authorized coverage holder |
| G3 Front door | Scheduled and walk-in patients reach the correct queue/assigned encounter; retries do not duplicate visits/appointments; race tests protect capacity |
| G4 Chart and signing | One intake feeds all authorized workspaces; repeated observations retain author/time; signed notes stay immutable and amendments are linked |
| G5 Prescribing and supply | Verified authority, patient/encounter match, medication safety, pharmacist review, correct unexpired stock, authorized remaining quantity, cancellation and idempotent retry |
| G6 Results | Order → specimen → verified report → named owner → acknowledgement/action → closure; critical unacknowledged results escalate to current coverage |
| G7 Collaboration | Consult adds scoped participation without stealing primary responsibility; work threads create accountable tasks; shift handoff has a receiver |
| G8 Transfer | Sender retains required responsibility until the configured acceptance/arrival/handoff boundary; decline/redirect/timeout keeps work owned |
| G9 Patient continuity | Authorized summary/prescription/result/follow-up reaches MedAPP with source/version/provenance; revoked access stops future disclosure; local care still works without app signup |
| G10 Existing-system mode | A selected external capability passes identity/mapping/authority/retry/failure tests; stale availability is visibly stale; directory stays usable during connector failure |
| G11 AI | Active patient and role are clear; outputs use grounded authorized context; proposals require proper acceptance/signature; rejected/stale proposals do not execute; AI outage preserves manual care |
| G12 Resilience and adoption | Run the first pilot's real outage/recovery scenarios and role-based usability journeys; measure time/clicks/re-entry/task closure against the manual baseline |

For an inpatient/hospital release, add occupied-bed conflicts, patient wristband/identifier checks, due/held/refused/missed administration, pending-result discharge ownership, rapid response and the relevant specialty safety journeys. Do not imply they are covered by outpatient gates.

## 11. Verification performed

| Check | Result | Evidence limits |
| --- | --- | --- |
| HMS backend current suite | **243 passed, 8 skipped** | SQLite/ASGI fixture defaults; skipped tests require disposable PostgreSQL provisioning validation |
| PMS backend current suite | **199 passed** | Existing operational/integration contracts; not complete clinical acceptance |
| HMS web current suite | **291 passed, 4 skipped** | Component/BFF/session tests; optional Redis tests skipped |
| PMS web current suite | **195 passed, 4 skipped** | Component/BFF/session tests; optional Redis tests skipped |
| HMS and PMS TypeScript checks | **Both passed** | Type agreement does not prove clinical semantics |
| Additional HMS functional probes | **5 failed safety/identity/access expectations** | All five current defects reproduced locally; assertions are intentionally requirements checks |
| Full three-document read and implementation trace | Completed | Static absence/connection findings are bounded to assessed source paths |
| Hosted/device/external-facility/clinical acceptance | Not performed | No production readiness or measured adoption claim |

**928 existing tests passed in total; 16 skipped.** Those successes establish the current narrower contracts. They do not negate the five additional failed requirements or the missing FacilityOS journeys.

For verification, locked frontend dependencies were installed and the shared portal package's documented prepare/build was run. An initial run before that package was built failed module resolution; final results above are after the package build. Missing PMS test-runtime dependencies were installed in the existing ignored Python environment. No tracked application source, lockfile, architecture decision or blueprint was changed by this assessment.

### Reproduce the extra probes

From the repository root, with the existing test dependencies available:

```bash
PYTHONPATH="$PWD/backend/shared:$PWD/backend/services/hms_service" \
  medapp_ai/.venv/bin/python -m pytest \
  -c backend/services/hms_service/pyproject.toml \
  docs/audits/probes/facilityos_functional.py -q --tb=short
```

At the assessed commit this command returns five failures. It uses the existing fixtures and creates synthetic test data, not hosted data. Normal service tests run in separate Python processes because different services use the same top-level `app` package name.

### Document snapshot

| Source | SHA-256 |
| --- | --- |
| Partner Network | `cd84970fe53deb0e65021199db19f75eed68c66d4cf5e84cabc40681e32dbe0c` |
| AI-First | `69ae5943430193c584c835d1e41627b672519b879218c3ef21c8745f8864c41a` |
| Master Plan | `e999da7757b4d15b015e4c27b023bf4e89abfa7c991178982ab108555ad8f949` |

The Master Plan was already an **untracked user file** at audit start. It was read without alteration; its hash records the input assessed. Publishing this audit does not by itself put that source document under version control.

## 12. Decision to make next

Agree on the first adoption path and the functional gates, then choose the implementation route that honors them:

- **Recommended:** a new FacilityOS clinical core/workspace, retaining qualified PMS/EHR/admin capabilities.
- **Equally acceptable on functionality:** modify the current implementation with explicit freedom to replace its clinical model, user journeys and contracts; accept no legacy behavior merely to preserve the old build.

The decision should not be “keep HMS because it exists” or “discard PMS because FacilityOS is bigger.” It should be whether the resulting product can remove real clinical work, keep care accountable and close the patient's MedAPP care loop.
