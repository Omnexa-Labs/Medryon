# FacilityOS reconciled product and functional specification

**Version:** 1.0 · **Date:** 2026-10-04 · **Status:** design baseline prepared at the owner's request; implementation and clinical deployment have not begun.

This document reconciles the three FacilityOS inputs **before** selecting the system architecture. It defines required behavior, release boundaries and acceptance conditions. The architecture must satisfy these requirements; the current HMS/PMS implementation does not set the limits of the product.

## 1. Authority and source snapshot

| Code | Input | Numbered sections | SHA-256 of input read |
| --- | --- | ---: | --- |
| PN | [Partner Network & FacilityOS](../../advance_docs/MedAPP_Partner_Network_FacilityOS_Implementation_Blueprint.md) | 189 | `cd84970fe53deb0e65021199db19f75eed68c66d4cf5e84cabc40681e32dbe0c` |
| AI | [AI-First Clinical Operating System](../../advance_docs/MedAPP_FacilityOS_AI_First_Clinical_Operating_System_Blueprint.md) | 93 | `69ae5943430193c584c835d1e41627b672519b879218c3ef21c8745f8864c41a` |
| M | [Master Implementation Plan](../../advance_docs/MedAPP_FacilityOS_Master_Implementation_Plan.md) | 90 | `e999da7757b4d15b015e4c27b023bf4e89abfa7c991178982ab108555ad8f949` |

All three were read in full. The [functional assessment](../../audits/2026-10-04-facilityos-functional-assessment.md) supplies implementation evidence, including defects; it is not a fourth source of product authority. [Source traceability](SOURCE_TRACEABILITY.json) maps **every numbered source section** to the requirements below. A mapping establishes coverage of a topic, not implementation completion.

For FacilityOS functional scope and sequencing, this reconciliation supersedes conflicting statements in PN, AI and M. Preserve the original documents as historical inputs. The architecture and its decision record will define physical boundaries separately. Existing accepted platform decisions, especially [agent/grounding ownership](../MEDAPP_AGENT_PLATFORM_ARCHITECTURE.md) and [live delegated-care authority](../../adr/0027-live-family-care-authority.md), continue to apply until explicitly amended.

Precedence: approved jurisdiction and clinical policy → these functional invariants → capability release gates → chosen architecture → illustrative source folders, phase numbers and examples. This precedence is a design rule, not an assertion that jurisdiction approval already exists.

## 2. Reconciled product contract

FacilityOS is the native clinical operating product in one MedAPP Provider Network. It supports a shared clinical context, accountable care movement, role workspaces, governed intelligence and patient continuity. A facility with an adequate existing system can remain on that system and connect selected capabilities. A partner can be a verified practitioner, a directory facility or a connected facility without acquiring every FacilityOS module.

The complete target includes the advanced clinical and safety capabilities in M and AI. The first release does not have to implement all of them. A product name, activated tenant or installed module does not establish a clinical capability. Capability claims require tested workflows and an accepted deployment profile.

One product line means common semantics, contracts and patient context across workspaces. It does not require one executable, one global database, or replacement of a mature external HIS/PMS. Retiring our legacy HMS/PMS applications is a migration outcome with per-facility gates; preserving useful code remains compatible with retirement.

### Universal care journey

```mermaid
flowchart LR
  A[Appointment / walk-in / referral / emergency] --> B[Identify and start visit]
  B --> C[Intake and triage]
  C --> D[Route and assign responsibility]
  D --> E[Clinical encounter]
  E --> F[Orders and treatment]
  F --> G[Results and reassessment]
  G --> H[Disposition and continuing work]
  H --> I[Authorized MedAPP continuity]
```

Care can branch: lab collection, pharmacy preparation and consultation can run concurrently. Every branch has context and an accountable owner. Closing a visit must not close unfinished results, medication work or follow-up by implication.

## 3. Reconciliation decisions and justification

These decisions settle product ambiguity. Storage engines, service deployment and API mechanics are deliberately left to the architecture.

| ID | Disagreement or ambiguity | Reconciled decision | Justification and consequence |
| --- | --- | --- | --- |
| R01 | PN's narrower connected-care product versus AI/M's full clinical OS | Preserve the full target; release by certified capability/profile | Keeps strategic breadth without pretending an outpatient pilot is hospital grade |
| R02 | PN starts with network onboarding; M starts with kernel/workforce | Network and clinical product are complementary tracks; neither depends on completing every other track | A directory can launch independently; local care can work before national connectivity |
| R03 | M adoption MVP versus PN/AI outpatient MVP | Define separate practitioner, outpatient, pharmacy, external-connected, rural-hospital and hospital profiles | A useful practitioner workspace does not demonstrate a complete facility journey |
| R04 | M puts outpatient Phase 8 after prescribing/transfer/productivity | Make basic encounters, notes, observations and responsibility prerequisites of clinical productivity, prescribing and transfer | Those features require an actual clinical context; the source phase numbering is superseded |
| R05 | Offline is foundational but hardening appears very late | Design offline policy at foundation; qualify essential downtime behavior before each affected pilot | A rural site cannot be accepted while its essential outage workflow remains deferred |
| R06 | Inpatient/eMAR appear before safety foundations | Positive identification, signed medication authority, result ownership and downtime precede the inpatient capabilities that need them | Safety dependencies define release order |
| R07 | Rural initial package includes admission; narrower plans defer inpatient | Outpatient rural pilot has no inpatient claim; rural-hospital profile requires admission, nursing, eMAR and discharge gates | Small hospital does not mean smaller clinical accountability |
| R08 | Proposed ADR 0021 mandates HMS/PMS evolution | Replace the clinical model and workspace; adopt independently qualified legacy behavior | Functionality controls the decision, as requested; prior engineering investment grants no exemption |
| R09 | M's Visit has one current node; real care has parallel work | Visit is a care-flow container; separate encounters and service activities represent parallel work | One field cannot represent concurrent lab, pharmacy and specialty care |
| R10 | One assigned doctor versus multiple responsibilities | Responsibility is scoped by patient, care episode/service and interval; one accountable holder per exclusive scope, several scopes per patient | Consult, medication management and nursing must coexist without stealing primary responsibility |
| R11 | Teams are hierarchy nodes and patient collaborators | Distinguish structural teams, duty/coverage teams and patient CareTeams; membership alone grants no clinical access | Avoids organizational membership becoming a disclosure loophole |
| R12 | Broad administrator roles versus contextual clinical permission | Administrative management and clinical authority are separate; credentials, privilege, relationship and purpose constrain clinical actions | Corrects current HMS assumptions and follows all three documents' privacy requirements |
| R13 | Canonical network identities versus local care without app signup | Global practitioner identity; local facility patient identity; controlled link to the independent MedAPP PatientProfile | Neither a phone number nor an app account is a sufficient patient matching rule |
| R14 | Clinical access, consent, guardian access and subscription benefits can be conflated | Separate treatment authority, patient disclosure, delegated-care grants and commercial entitlements | Plan membership/payment is not clinical consent or a licence; existing family authority remains authoritative |
| R15 | Network and facility scheduling both describe ownership | One declared scheduling authority per service/resource/capability; confirmation comes from that owner | Availability is an estimate until reservation/booking is confirmed |
| R16 | Four medication resources versus generic prescriptions/stock | Preserve request, dispense, administration and statement as distinct facts; pharmacy fulfillment has its own states | Issued, supplied, courier-dispatched and actually taken are different events |
| R17 | Internal HMS prescriptions and richer EHR prescriptions | One authoritative issued request per origin; unify through contracts and identifiers, with explicit origin routing | Do not create a competing prescription by copying an existing signed request |
| R18 | Suggested substitutions and repeats versus clinical authority | Substitution needs approved equivalence and authorized review; repeats consume issued authorization; future-effective requests retain their validity boundaries | AI or a timer cannot manufacture prescribing authority |
| R19 | Signing fields versus cryptographic/legal signature assumptions | Require attributable review, immutable content/version and amendment history; separately qualify portable cryptographic evidence and jurisdiction legal sufficiency | An author timestamp or HMAC transport is not automatically a legally sufficient signature |
| R20 | Lab availability/notification versus closed-loop care | Finalization creates owned review work; acknowledgement, clinical action and closure are distinct | Uploading a report or delivering push does not resolve a critical result |
| R21 | Transfer acceptance versus clinical responsibility transfer | Consultation adds participation; explicit handoff/arrival boundary moves only the agreed scope; pending work retains named responsibility | Prevents ownership gaps on rejection, timeout, transport delay or partial transfer |
| R22 | AI first versus manual continuity | AI embeds in workspaces but never becomes a prerequisite for deterministic care | Adoption must survive unavailable models, grounding or provider approval |
| R23 | AI differential/treatment aspirations versus existing inform-only approval | Preserve proposed professional features as disabled until their own intended-use, evidence and policy approvals exist | Facility branding cannot bypass the platform's existing feature registry/governance |
| R24 | Review exceptions versus professional approval | Prioritize exceptions in the UI; routine results still retain defined acknowledgement/closure policy | Prioritization does not authorize autonomous clinical dismissal |
| R25 | FHIR-first versus differing versions and mature systems | Stable internal concepts; negotiated version/profile adapters; implement actual partner capabilities | Do not impose R5, build every HL7 message, or claim generic compliance from field names |
| R26 | Full LIS/PACS/blood bank versus complete clinical journeys | Own required clinical work and closure; integrate specialized engines where qualified; never remove relevant safety semantics | A transfusion workflow can be mandatory without building a blood-bank ERP |
| R27 | Dynamic forms/pathways versus arbitrary customization | Versioned reviewed definitions with terminology, validation and release controls; no customer code forks | Configurability must preserve signature, authorization and safety invariants |
| R28 | Global rollout versus Ghana-first deployment | Global core, explicit country policy/adapters, regional placement by approved contract; Ghana is the initial planning assumption | A country code does not establish approved clinical rules or legal residency |
| R29 | Basic payments/claims versus enterprise ERP and current payment mocks | Care charges/receipts/refunds/claims interfaces are in scope; provider choice remains open; general ledger/payroll stay external | Avoids inventing a payment provider or treating recorded payments as actual charges |
| R30 | Redis queue state versus durable work and acknowledgement | Durable clinical/workflow facts are required; caches and notifications are replaceable projections | Cache loss must not erase a patient waiting, an owner or an escalation deadline |

## 4. Functional requirements catalogue

Each F-number is a persistent requirement family. Source references are section numbers, not current implementation status. “Initial” below means required when that capability is enabled; it is not a promise of one release date.

<a id="f01"></a>
### F01 — Provider Network and participation

One network exposes practitioners, organizations, facilities, locations, services and connection capabilities. Practitioner, verified-directory and connected programs remain distinct trust levels. Support native, external and mixed capability modes; truthful freshness/certification appears in discovery. Clinical suitability precedes labeled commercial promotion. Independent practitioner services must work without whole-hospital migration. **Sources:** PN 1–7, 12–16, 21–28, 40–46, 89–94, 125–129, 185–189; AI 1–7; M 1–4, 86, 90.

<a id="f02"></a>
### F02 — Verification, eligibility and agreements

Credential/facility identity, licence, specialty and service checks have evidence, verifier, source, dates, expiry and restriction states. Reverification/suspension changes executable capabilities and public status. Agreements record permitted capabilities, processing roles, jurisdictions and validity. A manual documented verification route is necessary when regulator APIs are unavailable; never imply a live regulator connection exists. **Sources:** PN 8–10, 19–20, 76, 102–103, 123–124, 130–132, 150–153; AI 75–78; M 7, 10, 76.

<a id="f03"></a>
### F03 — Organization, bootstrap and readiness

Configure organization → facilities → flexible units, departments, clinical units, wards and structural teams. Services, locations, operating hours, capacity, care settings, consult policies and routing templates are versioned configuration. Bulk onboarding validates before activation. Readiness simulations must resolve off-duty consults, critical results, transfer and outage scenarios for enabled capabilities. **Sources:** PN 17–23, 40–49, 104, 118, 121; AI 8–9; M 7–10, 82–83.

<a id="f04"></a>
### F04 — Workforce identity and professional authority

A canonical practitioner can hold multiple time-bounded roles across facilities. Membership is distinct from a clinical privilege. Required authority combines credential, specialty/service privilege, role, location and permitted action. Invitations, leave, suspension and termination have explicit effects on access and future duty assignment. Clinical administration does not confer prescribing or dispensing authority. **Sources:** PN 6–14, 91, 104–106, 147; AI 9–10; M 10–12.

<a id="f05"></a>
### F05 — Teams, duty and coverage

Keep structural, operational and patient CareTeams separate. A service request resolves current eligible duty holders from schedules/on-call assignments, with effective intervals and historical evidence. Off-duty or absent receivers have explicit escalation/fallback rules. Removing a staff member must transfer open work to an accepted successor/service inbox; access revocation must not silently abandon work. **Sources:** AI 9, 23, 46; M 11–18, 26–27, 83.

<a id="f06"></a>
### F06 — Patient identity and controlled linking

Care works for unknown, temporary and local patients without MedAPP signup. Preserve local MRNs/issuer identifiers and MedAPP PatientProfile subject independently. Matching produces candidates with reasons; ambiguous matches require review. Link/unlink, merge/split and mistaken identity correction preserve original records and provenance. Linking does not automatically import all MedAPP history. **Sources:** PN 50–52, 96, 107–109; AI 11–13; M 6, 23, 53, 66.

<a id="f07"></a>
### F07 — Authorization, privacy and disclosure

Every read, mutation, export, search, AI context and offline projection enforces tenant/facility, role/privilege, care relationship, purpose, sensitivity and applicable policy. Lists and direct reads enforce the same scope. Break-glass is eligible-role, reason, duration and review controlled; it does not manufacture prescribing privileges. MedAPP guardian/adult grants remain subject to live delegated-care authority and reviewed jurisdiction policy. Disclosure/revocation and legal retention are distinct. **Sources:** PN 35, 104–110, 145–153, 180; AI 10, 71–75; M 65–66, 76–77.

<a id="f08"></a>
### F08 — Scheduling, availability and appointments

Schedules bind services, practitioner roles, locations and resources with closures/leave/capacity. Appointments have authority, idempotent request/confirmation/cancel/reschedule and uncertain-outcome recovery. Availability includes source/time/freshness; directory-only capacity is unknown. Appointment creation alone grants no chart access. **Sources:** PN 36–39, 53, 92–94, 113–114, 139, 166; AI 15; M 19, 70.

<a id="f09"></a>
### F09 — Front door, arrival and visit

Scheduled, walk-in, referral and emergency arrival create a linked care-flow Visit once. Registration, check-in and visit context reuse captured identity. Visit workflow and clinical Encounter are separate; a visit can contain several encounter/service activities. Rapid registration must flag uncertain identity. **Sources:** PN 50, 54–57, 78; AI 14–18, 26; M 19–25, 38.

<a id="f10"></a>
### F10 — Intake, triage and clinical routing

Capture complaint/duration, observations/vitals, pain, consciousness, allergies, medications and applicable population context once. CareNodes define roles/services/queues/capacity/hours. Acuity takes precedence over routine specialty routing using reviewed rules; assignment requires eligible authority and receiving capacity. Parallel service work and waiting/paused/left-unseen outcomes stay visible. An algorithmic routing suggestion requires an override/audit path. **Sources:** PN 54–55; AI 14–16; M 19–25, 83.

<a id="f11"></a>
### F11 — Responsibility and practitioner panels

Assignment, care participation and responsibility are separate facts. Every active care scope and important work item has an accountable person/team/service and coverage resolution; one patient can have several scopes. My Patients/My Clinical Work derives from authorized assignments, accepted consult/referral/transfer and continuing care. Historical care access has its own policy; panel membership is not a perpetual grant. **Sources:** AI 10, 18, 38, 46, 69; M 13, 17, 26–27, 32–37.

<a id="f12"></a>
### F12 — Structured clinical chart

Encounters capture history, examination, assessments, plans and disposition. Observations are timestamped repeatable measurements with units, method, performer, effective/recorded time and correction links. Conditions, allergies and medication facts preserve certainty, status, source and contradictions. Summary/timeline show authoritative facts and their provenance; an AI summary supplements them. **Sources:** PN 56–57, 135; AI 12–13, 17–18, 61; M 6, 24, 26, 38.

<a id="f13"></a>
### F13 — Documentation, signature and amendment

Manual and assisted drafts are saved independently of signed record versions. Review/sign captures professional role, authority, version, content hash and time. Amendment preserves the signed original, reason and author. Withdrawal/entered-in-error has evidence and downstream correction. Audit records access/action; provenance records clinical creation/verification/signing. Signature legal adequacy and key custody are release gates. **Sources:** PN 57–59, 110; AI 22, 43, 73–74; M 38, 41, 66.

<a id="f14"></a>
### F14 — Orders and fulfillment

One composer covers medications, labs, imaging, procedures, consults, referrals, diets and nursing activity while preserving domain-specific authority/lifecycles. Each order identifies patient, encounter/context, requester, priority, intended service, constraints and status; fulfillment, cancellation and result/action closure remain distinguishable. Versioned order sets/pathways require reviewed rules and terminology. **Sources:** PN 60–65; AI 35–38; M 43–49.

<a id="f15"></a>
### F15 — Prescribing and medication safety

Canonical medication/ingredient/form/strength, structured dose/route/frequency/duration/quantity, validity, indication and repeat authorization are required. Review allergy, interactions, duplicate therapy and applicable constraints against approved data. Unavailable safety inputs are explicit and follow reviewed stop/override rules; no model-memory substitute. Future-effective requests and authorized refills never create fresh prescribing authority. Issued contents are immutable; cancellation/replacement reaches recipients. **Sources:** PN 60–61, 135–136; AI 27–30; M 28–29, 43–45.

<a id="f16"></a>
### F16 — Pharmacy operations and patient supply

Retain useful purchasing, partial receiving/reconciliation, products/suppliers, batch ledger, FEFO, expiry/quarantine, pricing/quotes, POS, partial dispense, corrections, return/write-off/refund records and reports. Add verified patient/request identity, persisted pharmacist review and exact medication equivalence. Reserve and release stock explicitly; concurrent supply cannot exceed stock or issued remaining/refill authorization. Uploaded prescriptions need review. Supplied, collected and courier-delivered states require their own evidence. Returns do not automatically restore usable stock or prescribing authorization. **Sources:** PN 68–77, 115, 149, 171, 183; AI 30, 49; M 43–45.

<a id="f17"></a>
### F17 — Nursing and medication administration

Nursing covers assignment, assessments, triage, repeated vitals, care tasks, fluid balance/intake-output, wound/pain/falls/pressure risk, education and handover. eMAR derives due work from signed authority and records verified patient/medication/dose/route/time, performer and administered/held/refused/missed outcomes. PRN, stopped/changed orders and uncertain offline administration need governed handling. **Sources:** PN 79, 177; AI 23–29; M 42–44, 50, 69.

<a id="f18"></a>
### F18 — Laboratory and closed-loop results

Local patients and facility laboratory roles can complete order → collection/specimen/accession → processing → observations → verification → finalized/amended report. Reviewed units, thresholds and patient/specimen matching precede critical result detection. Each report creates owned review work with acknowledgement timer, coverage escalation, clinical action or explicit no-action reason, and closure evidence. Later amended reports reopen affected work. **Sources:** PN 62–63, 142; AI 31–33; M 46, 52, 83.

<a id="f19"></a>
### F19 — Imaging and diagnostic integration

Own imaging order, scheduling, status, report/review work and study links. Integrate qualified RIS/PACS/DICOMweb; report corrections preserve history. Viewing images requires scoped authorization independently of the URL. FacilityOS initially has no full PACS claim. **Sources:** PN 16, 29, 80; AI 34, 60; M 47, 74.

<a id="f20"></a>
### F20 — Clinical collaboration and consults

Organizational channels are operational communication. Patient threads carry patient/encounter/purpose and access scope. Consult requests target services/roles, resolve current duty holders, grant temporary reviewed participation on acceptance and close with findings. Messages/mentions can create formal work only through explicit typed conversion. Message delivery/read is distinct from clinical acknowledgement. **Sources:** AI 46, 69; M 11–18, 32.

<a id="f21"></a>
### F21 — Tasks, care plans and continuing work

Problem → goal → CarePlan/activity → tasks → outcome. Tasks have owner, urgency, due time, acceptance, completion evidence and escalation policy. Follow-up generates future review/booking/reminder work and preserves care relationship boundaries. A discharged/completed encounter can have open continuing work. **Sources:** PN 65, 137–140, 172; AI 38, 40–41; M 17–18, 26–27, 31, 49.

<a id="f22"></a>
### F22 — Referrals, handoffs and transfers

Support consultation, shared management, specialty transfer, internal unit transfer, temporary coverage, interfacility transfer and transition of care, with independent location/urgency/scope dimensions. Requested/accepted/departed/arrived/handoff complete/responsibility transferred are distinct. Sender retains required scope until the configured receiving boundary; declined/redirected/failed/cancelled work remains owned. Transfer package includes identity, current condition, interventions, risks, medication and pending work. Emergency minimal handoff must work without AI; transport/receiving contact are recorded. **Sources:** PN 64, 97–99; AI 39–41; M 32–37, 83.

<a id="f23"></a>
### F23 — Admission, bed management and discharge

Separate admission decisions, inpatient encounters, ward/room/bed assignment and occupancy/cleaning/reservation/isolation states. Prevent simultaneous occupancy. Internal handoff includes receiving acceptance. Discharge reconciles medication, instructions, pending results, goals, follow-up/referrals and a signed summary; it preserves ownership of continuing work. **Sources:** PN 79, 177; AI 25, 40–41; M 24, 50, 87–88.

<a id="f24"></a>
### F24 — Emergency and acute care

Rapid identity, triage, resuscitation/escalation, emergency encounter, urgent orders/interventions and admission/discharge/transfer are integrated with manual/downtime operation. Emergency access does not bypass professional scope. Critical alert/routing thresholds and clinical pathways need reviewed jurisdiction/facility policies. **Sources:** PN 129; AI 26; M 25, 35, 51, 57, 83.

<a id="f25"></a>
### F25 — Positive identification and patient safety

Two-identifier workflows and wristband/barcode/QR matching bind bedside/specimen/medication/procedure work to the right patient; mismatch blocks the relevant action with reviewed emergency handling. Incident/near-miss reporting, investigation, harm classification, corrective/preventive actions and trend analysis preserve confidentiality and relevant record links. **Sources:** AI 71, 79; M 52–54.

<a id="f26"></a>
### F26 — IPC and antimicrobial stewardship

Infection/isolation flags, organism/device-associated surveillance, exposure/outbreak and IPC workflows coexist with appropriate restricted visibility. Antimicrobial requests capture indication/start/duration/culture/review/stop and reviewed restricted-drug approval, culture review, renal-dose review, IV-to-oral and duplicate coverage workflows. Automated clinical rules are versioned and reviewed. **Sources:** M 55–56, 88; AI 36–37, 51.

<a id="f27"></a>
### F27 — Deterioration and rapid response

Use timestamped observations, labs, oxygen, mental status, urine output, nursing and device facts in reviewed population-specific scoring/routing. Record detection, responsible coverage, acknowledgement, response and resolution. Missing/stale data is explicit; notification outages have manual escalation. No threshold is supplied by this design. **Sources:** M 57, 83; AI 16, 26, 57.

<a id="f28"></a>
### F28 — Transfusion

Blood request, type/screen, crossmatch, qualified unit allocation/issue/transport, consent and bedside patient/product verification, administration/vitals/reaction monitoring, completion and haemovigilance are an indivisible capability gate. A blood-bank system may own compatibility/inventory through a qualified adapter. **Sources:** M 58, 65, 88; PN 80.

<a id="f29"></a>
### F29 — Perioperative and anesthesia

Request, preoperative/anesthesia assessment, consent/investigations, theatre resource schedule, team, safety checklist/time-out, anesthesia record, medications/fluids/blood, implants/counts/specimens, procedure note, PACU, postoperative orders and handoff share the clinical context. No theatre capability claim from a scheduling calendar alone. **Sources:** M 59, 65, 88; AI 6, 87.

<a id="f30"></a>
### F30 — Maternal and newborn care

Pregnancy episodes, antenatal, labour monitoring, delivery/obstetric emergency, postpartum/postnatal and neonatal workflows maintain independent mother and newborn records with explicit relationship. Capture birth details, follow-up and immunization. Clinical scales/forms/rules are reviewed for the relevant population. **Sources:** M 60, 64, 88; AI 45.

<a id="f31"></a>
### F31 — Nutrition and allied health

Nutrition screening/assessment, therapeutic diet, food allergy, texture/consistency, fluids, enteral/supplement goals and monitoring produce clinical orders/tasks. Allied health uses assessment, functional status, goal, intervention/session, outcome, home program, progress and discharge for physiotherapy, occupational/speech therapy, dietetics, psychology and social work. MedAPP household nutrition remains a separate consented downstream product. **Sources:** M 61–62; AI 35, 45.

<a id="f32"></a>
### F32 — Immunization

Administration records dose/series/product/batch/expiry/site/performer, adverse events and next-dose recommendation. Vaccine stock/cold-chain exceptions and registry exports require approved local policy. Do not infer immunization from stock depletion. **Sources:** M 64, 68; AI 45.

<a id="f33"></a>
### F33 — Medical devices

Qualified adapters bind monitor/ECG/ventilator/pump/glucometer/scale/fetal/dialysis readings to device, patient and time, with quality/unit/source provenance. Imports requiring verification do not silently become orders. Device control is outside initial scope and needs separate intended-use and safety design. **Sources:** M 63, 74, 80.

<a id="f34"></a>
### F34 — Clinical consent and care preferences

Procedure, surgery, anesthesia, blood, research and photography consent are distinct from data-sharing grants. Capacity/representative evidence, advance directives and resuscitation preferences include scope, author, validity and withdrawal/amendment; governed visibility applies to point-of-care work. No consent-age/DNR rule is invented here. **Sources:** AI 71, 75; M 65.

<a id="f35"></a>
### F35 — Record operations, coding and retention

Track chart deficiencies/unsigned notes/missing summaries, coding/CDI review, amendments/corrections, release-of-information/export, scanning/indexing, legal hold and approved retention. AI coding suggestions need qualified review. Patient-access revocation does not erase a legally retained signed record; retention duration remains a reviewed policy input. **Sources:** M 66–67; AI 43, 73–74.

<a id="f36"></a>
### F36 — Public health and statutory reporting

Country adapters generate versioned approved indicators and reports for applicable DHIMS2, notifiable disease, immunization and maternal programs. Required legal basis, recipients, field minimization, deadlines, correction and submission acknowledgement are explicit. Data export is not evidence of national system acceptance. **Sources:** PN 122–124, 175; M 68; AI 51.

<a id="f37"></a>
### F37 — Clinical documents, forms and pathways

Documents carry source, patient matching, attachment integrity, extraction/verification and disclosure state. Prefer trusted structured feeds over verified documents over OCR. Versioned forms bind terminology, conditional fields and validation; responses retain the exact form version. Pathways/order sets have clinical owner, jurisdiction, evidence, effective/review dates and approval; compatibility with WHO SMART/FHIR artifacts does not mean automatic guideline approval. **Sources:** PN 134–136, 142; AI 36–37, 43–45, 78; M 41, 66, 74.

<a id="f38"></a>
### F38 — Telemedicine

Virtual scheduling/waiting room/video-provider adapter links to the same encounter, prescription/order and follow-up model. Media credentials are scoped/short-lived; consultation record stays authoritative in the clinical system. Recording requires explicit policy/consent. **Sources:** PN 12–13, 53; AI 42.

<a id="f39"></a>
### F39 — Care billing, payments and claims

Charge catalog, service/encounter charges, invoices, payer/insurance metadata, discounts, recorded payments/receipts, credits/refunds and claim status support care operations. Recorded cash/external payment and payment-provider confirmed charging/refunding are distinguishable. Payment and claims adapters are country/provider selected separately. No subscription/payment provider is chosen by this specification. **Sources:** PN 66–67, 77, 174; AI 48–49; M 2, 70, 78.

<a id="f40"></a>
### F40 — MedAPP continuity bridge

Authorized, verified encounter summaries, prescriptions/dispenses, results/reports, referrals, care plans/follow-ups and discharge update patient Health Memory, medication domains and Care Journey through durable source/version-aware contracts. Unlinked local patients receive local care and approved non-app outputs. Linking/consent can trigger reviewed retrospective disclosure; it never releases a whole chart by default. Correction, revocation and retry cannot recreate obsolete facts or duplicate patient tasks. **Sources:** PN 63, 65, 107–109, 137–142, 172; AI 41, 47; M 30–31, 70.

<a id="f41"></a>
### F41 — Clinical AI capabilities and workspaces

One governed runtime provides role-contextual chart/encounter summary, clinical reference Q&A, missing-information review, evidence/guideline retrieval, differential/risk candidates, medication/lab review and draft notes/orders/prescriptions/referrals/instructions/care plans/discharge/handover. Ambient audio requires consent, approved processing and clinician sign. General-reference mode and patient-context mode are unmistakable. Operations AI queries curated analytics APIs. Each feature is enabled only within its approved intended use and permitted role. **Sources:** AI 3–4, 19–24, 32, 52–59, 70; M 39–41, 71.

<a id="f42"></a>
### F42 — AI grounding, safety and governance

Reuse the accepted MedAPP agent/MIL architecture. Authorized source facts, licensed/effective jurisdiction-specific knowledge and claim-level support precede release of clinical text. Typed proposals require fresh authorization/context, reviewed validation and professional sign before execution. Preserve model/prompt/tool/policy/knowledge versions and decision trace without private chain-of-thought. High-risk grounding failure blocks/degrades AI; manual care continues. Feature/jurisdiction approval, evaluation, rollback and global/facility kill switches are mandatory; advanced automatic execution remains disabled pending separate approval. **Sources:** PN 61, 135–136, 143; AI 20–21, 53–59, 75–81, 85–86; M 39–40, 76, 80.

<a id="f43"></a>
### F43 — Interoperability and connected capability contracts

Connections declare capability, authority, direction, protocol/version/profile, mapping, patient/provider links, freshness, endpoint-secret references, health and certification. FHIR R4/R4B/R5, selected HL7 v2, vendor APIs/webhooks, SMART and DICOM are adapter targets by actual need. Unknown/ambiguous codes, duplicate/replayed events and uncertain command responses are quarantined/reconciled. Circuit breakers isolate capability failures; directory remains usable. No direct partner table writes or screen scraping. **Sources:** PN 26–39, 90–100, 117, 125–126, 131–132, 157–159, 181; AI 60–64; M 74, 78–79.

<a id="f44"></a>
### F44 — Offline, downtime and recovery

Classify operations as offline safe, draft only, authority-confirmed or manual downtime. Encrypted managed devices/edge hold minimized authorized caches and sequenced durable commands with actor/device/local/effective/server-received time. Clinical conflicts use append/version/manual-review/authority rules rather than universal last-write-wins. External bookings/payments/shared reservations/identity merges need authoritative confirmation. Selected local clinical actions require a qualified local authority and explicit stale-policy limits. Recovery reconciles duplicates, identity, medication/supply, work ownership and audit before normal operation. **Sources:** PN 82–88, 120, 173, 179; AI 67–68; M 69, 75, 83.

<a id="f45"></a>
### F45 — Operational quality and adoption

Role-appropriate dashboards cover flow/waits/no-show/utilization, bed/diagnostic/pharmacy/work backlog, incident/quality indicators, connector health and sync lag. Indicator definitions and source versions are explicit. Establish actual staff baselines for documentation minutes, repeated entries, screens/clicks, information lookup, result acknowledgement, handoff/task/referral closure, medication review and patient wait; report AI edit/reject/accept as supporting evidence. No measured time-saving claim from component tests. **Sources:** PN 127–128, 144, 154–156; AI 50–52, 79–81; M 3–4, 17–18, 84–85.

<a id="f46"></a>
### F46 — Platform operations, deployment and evolution

OIDC/MFA, device/session lifecycle, encryption, secrets, audit, isolation, rate limits, dependency/SBOM/security controls, monitoring, backup/restore and disaster recovery apply to enabled profiles. Cloud, hybrid edge and private/regional deployments use common semantics/configuration rather than customer forks. Country packs/forms/workflow/knowledge/adapter/platform versions are recorded. Set and measure different SLOs/freshness for directory, booking, clinical work, bridge and offline recovery. General HR/payroll/corporate accounting/full procurement/fleet/maintenance remain integration boundaries. **Sources:** PN 48–49, 88, 120–124, 133, 146, 154–162; AI 7, 63–68, 71, 82–87; M 2, 72–81.

## 5. Clinical and operational invariants

| ID | Required invariant | Example that must be rejected or handled explicitly |
| --- | --- | --- |
| I01 | Actor, practitioner/role and patient are independent identities | A selected patient UUID or administrator role creates no treatment privilege |
| I02 | All dependent clinical resources refer to the same patient/context | Patient B prescription attached to patient A visit |
| I03 | A signed/verified clinical version is immutable | Editing a signed note in place or overwriting a final lab value |
| I04 | Every active exclusive care scope and important open work item has an accountable owner/coverage | Transfer requested or staff removed with no successor |
| I05 | A consult/message never implicitly transfers primary care responsibility | Accepting cardiology consult removes primary physician |
| I06 | Supply stays within unexpired usable stock and valid authorized remaining quantity | Wrong medication batch, expired units, duplicate dispense, excess refill |
| I07 | Clinical request, supply, administration, statement and fulfillment remain distinct | Dispense implies courier dispatch or medication ingestion |
| I08 | A critical result remains open until acknowledged and clinically resolved by the defined policy | Push receipt or report upload marks the result closed |
| I09 | Durable mutation and its publication intent have one commit outcome | Patient receives success but clinical bridge work disappears |
| I10 | Retry preserves operation identity and cannot multiply effects | New receipt/visit/appointment/action for the same command |
| I11 | Identity uncertainty preserves history and requires reviewed resolution | Same phone number silently merges records |
| I12 | UI, direct APIs, search, documents and AI use consistent disclosure scope | Empty panel but unrestricted direct patient read |
| I13 | Manual care is independent of AI/provider/cloud knowledge availability | Clinician cannot save a manual note when the LLM fails |
| I14 | AI cannot create clinical authority or self-approve content | Model label “nonclinical” bypasses validation or calls sign endpoint |
| I15 | A capability has a single declared authority; partitions do not create silent dual masters | Edge and cloud both book last slot or spend the same repeat authorization |
| I16 | Revocation affects future access/disclosure without falsifying retained history | Revoked grant recreated from an old event or signed source deleted to hide history |
| I17 | Stale/unknown capability and safety context remain visible | Old stock/availability advertised as guaranteed live |
| I18 | Physical event uncertainty is retained rather than guessed | Offline dose with lost response becomes “not administered” and is repeated |

## 6. Release profiles and dependency gates

These are capability milestones, not delivery dates. The planning default is a **Ghana outpatient clinic pilot plus qualified pharmacy**, with a practitioner workspace slice proven first. Change the pilot assumption by amending its capability manifest and acceptance scenarios, rather than silently widening the release claim.

| Profile | Mandatory capability and dependency gate | Explicit claim boundary |
| --- | --- | --- |
| P0 Design baseline | Reconciled spec, traceability, architecture, failure analysis, migration strategy, decisions and unresolved approvals | Documentation only; no deployable FacilityOS claim |
| P1 Verified network | F01–F04/F07/F43/F46 as relevant; directory eligibility and capability labels; independent identities | No executable booking/results unless separately certified |
| P2 Practitioner adoption | F05–F07/F11–F15/F20–F22/F37/F40–F42/F45–F46; manual encounters and signing precede AI; owned results and transfer boundary exist | Selected practitioners/services; no complete hospital claim |
| P3 Outpatient clinic | P2 plus F08–F10, qualified F16/F18, necessary F25/F34/F39/F44; full walk-in and scheduled arrival-to-follow-up acceptance | No inpatient/eMAR/ED claim; referrals to unsupported services stay explicit |
| P4 Pharmacy | F02/F04/F06–F07/F15–F16/F37/F39–F40/F43–F46; pharmacist review, stock/quantity concurrency, actual fulfillment evidence | Independent or internal pharmacy; electronic ordering separately qualified |
| P5 External connected capability | F01–F02/F06–F08/F40/F43/F46 plus each enabled clinical capability; actual partner identity/mapping/security/failure acceptance | Certified capabilities only; mature partners retain their systems |
| P6 Rural hospital | P3 plus nursing/eMAR/admission/discharge (F17/F23), positive ID, deterioration and applicable emergency care (F24–F25/F27); essential F44 outage operations accepted before go-live | A rural clinic P3 cannot be relabeled a rural hospital |
| P7 Hospital foundation | P6 plus multi-department coverage/collaboration/internal transfer, diagnostics, required clinical safety/IPC/AMS, consent and record operations | Specialized procedures disabled until their full gates pass |
| P8 Hospital grade | P7 plus all services actually offered: transfusion/perioperative/maternity/other packs; M 88's full breadth remains a separate full-profile gate | No broad “hospital grade” claim while M 88 requirements remain missing |
| P9 Enterprise/global expansion | Multi-site responsibility/identity routing, appropriate country/residency/provider/payer/reporting/device/SMART capabilities | Per-country/partner approval; advanced AI autonomy separate |

Foundation requirements F02/F06/F07/F11–F14/F42–F44/F46 start before dependent features. Nursing triage is in outpatient scope; complete ward nursing is gated with inpatient. Result closure is required as soon as results are accepted. Essential safety and outage operation cannot be deferred behind release of their dependents.

## 7. Qualification of existing functionality

Evidence is bounded to the [2026-10-04 assessment](../../audits/2026-10-04-facilityos-functional-assessment.md); successful legacy tests do not prove compliance with these requirements.

| Current capability | Adoption decision | Qualification needed before use in FacilityOS |
| --- | --- | --- |
| PMS purchasing/partial receipt/reconciliation | Preserve behavior and suitable implementation | Shared product/units, audit and inventory authority; no regression in partial deliveries |
| PMS FEFO/stock ledger/locked quotes/POS | Preserve behavior and suitable implementation | Canonical medication, reservations/quarantine, facility scope, currencies/units and concurrency |
| PMS partial dispense/corrections/refund records | Preserve behavior and suitable implementation | Persisted pharmacist review, signed request version, refill/remaining authority, physical supply evidence and clinical correction projections |
| PMS leased durable delivery/cancellation tombstones | Preserve pattern | Stable event identity, ordering, receipt/replay semantics and authorized recipient-specific payloads |
| EHR draft/issue/cancel/replace/route lifecycle | Preserve behavior and contracts | Facility context/privileges, reviewed safety/signature, one origin owner, global repeat supply constraints |
| HMS registration/MRN/invitations/billing primitives | Preserve qualified behavior | New identity/unit/privilege model, source mapping, full scoping and reconciliation |
| HMS Visit/vitals JSON/global assigned doctor | Replace clinical semantics | Separate encounter/observations/parallel work/scoped responsibility; preserve imported legacy evidence |
| HMS internal prescribing/dispensing | Do not qualify current behavior | Resolve assessment's wrong-patient/wrong-batch/expiry/excess/access failures before any reuse |
| Provider onboarding/directories/booking | Adopt through transition adapters | Canonical roles/credential validity, single capability owner, explicit acceptance/freshness |
| Agent Runtime and MIL | Reuse owned runtime/knowledge contracts | Facility authorization/context/proposals/feature gates; no second terminology or autonomous signing stack |
| Shared portal session/BFF package | Candidate reuse | Verify facility scope, session revocation, context switch, CSRF and downtime client behavior |

Retirement requires accepted functional parity and reconciled records **for each facility**. Preserve an accessible audited legacy record archive. No unsafe legacy clinical action is grandfathered merely to make the transition faster.

## 8. Acceptance evidence required before building and releasing

Before implementation starts, the architecture must specify owners, transactions, APIs/events, state transitions, failure behavior, trust boundaries and rollout gates for the requirements it enables. Acceptance suites must include the assessment's five reproduced defect expectations, with actual PostgreSQL concurrency tests where locks/constraints matter.

Before a capability is released, demonstrate complete journeys, authorization denial, conflicting/reordered/repeated commands, dependency outage and recovery, corrected/withdrawn data, operator visibility and rollback. A source-to-requirement mapping, design walkthrough, SQLite test or mock connector is insufficient evidence of hosted clinical readiness.

Acceptance includes local/unlinked patients, dependent patients under reviewed delegation, one practitioner at several facilities, off-duty/missing receivers, same-patient multi-service work, unknown identity, returned medication, missed acknowledgement and lost response after an irreversible physical action. Inpatient/specialty acceptance requires the additional actual bedside/service workflows.

## 9. Decisions intentionally left as external approval inputs

Engineering must support these choices but cannot approve them: pilot facility and patient volumes; legal controller/processor/retention/residency terms; regulator/credential source access; clinical privileges, dose/triage/critical-result/scoring policies; independent prescribing/telemedicine scope; signature legal sufficiency; guardian/capacity/safeguarding rules; clinical AI intended use and evidence; medication terminology/DDI licences; payment/claims providers; national reporting/partner adapter access; device/edge inventory and outage ownership.

Missing approval disables the relevant executable capability, while unrelated qualified care remains available. No production cluster or physical-device/clinical acceptance has been performed by this reconciliation.
