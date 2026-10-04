# FacilityOS validation, migration and release gates

**Date:** 2026-10-04 · **Status:** design verification and future acceptance plan. No FacilityOS runtime, migration, hosted test, production-cluster test or physical clinical/device acceptance is claimed.

This document makes the [specification](01_RECONCILED_SPECIFICATION.md), [architecture](02_SYSTEM_ARCHITECTURE.md), [decisions](03_DECISIONS_AND_TRADEOFFS.md) and [contracts](04_CONTRACTS_AND_STATE_MACHINES.md) reviewable through observable outcomes. Use requirement/profile IDs rather than conflicting source phase numbers.

The evidence below records the pre-implementation design baseline. Subsequent executable work and current verification limits are tracked separately in the [implementation ledger](06_IMPLEMENTATION_STATUS.md).

## 1. What has and has not been verified

This design task read all three sources, traced current relevant HMS/PMS/EHR/shared-platform implementation boundaries, reviewed their prior functional assessment, and checked selected PostgreSQL/FHIR/WHO/Ghana FDA primary references. Document validation checks source hashes, all numbered section mappings, requirement IDs, links, decision/profile references and whitespace. Tabletop analysis below checks logical failure handling against the documented transactions and guards.

Reproduce the document checks with `python3 docs/architecture/facilityos/verify_design.py` from the repository root. Its source is [kept with the design](verify_design.py); it checks the documentation rather than clinical runtime.

All seven Mermaid diagrams were separately parsed successfully with Mermaid 12.1.0 using temporary tooling outside the repository. This verifies diagram syntax, not SVG visual layout; no project dependency was added.

The prior [functional assessment](../../audits/2026-10-04-facilityos-functional-assessment.md) records 928 legacy tests passing, 16 skipped and five additional failed HMS requirements. Those results are historical evidence for the assessed checkout and narrower legacy contracts; **they are not FacilityOS acceptance results and were not rerun for a documentation-only change**.

No benchmark, formal model checker, real connector, signed policy/clinical approval, legal classification, prospective study or deployment is represented as passing. The new architecture still needs executable schemas, PostgreSQL concurrency tests, clinician review and real acceptance before release.

## 2. Tabletop failure analysis

These are design walkthroughs, not executed test outcomes. Each trace specifies a safe result, remaining limitation and the experiment that must later demonstrate it.

| Scenario / requirements | Trace through selected design | Expected safe state | Remaining limitation / required experiment |
| --- | --- | --- | --- |
| Lost HTTP response after arrival commit. F09/I09–I10 | Visit/queue/receipt/outbox committed; client retries same key; receipt reauthorized | One arrival/visit/queue; original result returned | PostgreSQL/ASGI crash injection before/after commit, different-payload conflict and revoked replay |
| RabbitMQ down during report finalization. F18/F43 | Report + owner + timers + outbox commit locally; publisher retries | Critical review still exists and local timer/manual fallback runs | Kill broker for > policy window; restart worker; show original event ID and no duplicate work |
| Publisher crash after broker receipt. F43/I10 | Outbox lease expires; same event ID resent; consumer inbox deduplicates | One consumer effect; possibly duplicate transport delivery | Test actual RabbitMQ publisher confirmation and consumer crashes on either side of commit |
| Two doctors alter same draft. F13 | If-Match/intent binds exact revision; one update/sign wins | Losing actor must rereview; signed content unchanged | Race real PG writers; intent expires/aborts without issued artifact |
| KMS succeeds but credential/context becomes invalid before issuance. F13/F15 | Frozen intent holds digest; finalization checks current local/current eligible evidence | Signed artifact is not issued; reasoned unissued intent retained | Simulate revocation, new allergy and signer response timeout; prove no issue event |
| Two pharmacies request remaining five units. F16 | Issuer serializes outstanding allocation totals | Combined allocations/supply cannot exceed five | Race actual issuer PG with two independently scoped pharmacy test clients |
| Issuer authorizes supply, pharmacy loses response/power. F16/I18 | Quantity remains encumbered by exact attempt; operation status query/reconciliation | Outcome uncertain; no automatic replacement allocation or stock “undo” | Restart after each saga step; inspect physically supplied/not-supplied evidence paths |
| Withdrawal crosses queued prescription delivery. F15/F16 | Issuer blocks new final authorizations; pharmacy tombstone rejects delayed intake | Old request cannot reopen; in-progress authorized attempts remain explicit | Duplicate/reorder/cancel-before-send tests with real receiving adapter |
| Patient-returned medication is credited. F16 | Original supply persists; return quarantined; separate finance credit/refund | No automatic stock usability or refill restoration | Test never-collected versus actual patient return with ledger/clinical history reconciliation |
| Final report is amended after acknowledged review. F18 | New report version and affected review created/reopened | Old acknowledgement does not close new obligation | Verified amended critical/routine reports with source/units/version mismatch |
| On-call practitioner unavailable. F05/F18/F20 | Service retains accountability; coverage fallback/escalation resolves | Work visible and owned; eligible receiver/contact or exception lead | Readiness simulator + real schedule transition + disabled staff race |
| Transfer accepted, patient not arrived. F22 | Acceptance is destination/capacity agreement; sender scope remains | No premature sender release | Cancel/delay/redirect after acceptance; verify transport and pending-result owner |
| Receiver begins care while sender is offline. F22/I04 | Receiver commits local scope/receipt; sender releases after evidence arrives | Receiving care proceeds; documented sending overlap until reconciled | Two authorities partitioned around arrival/handoff; duplicate/wrong-scope receipts |
| Facility admin opens a direct chart URL. F07/I12 | Role does not satisfy clinical relationship/privilege; list/direct query policy agree | Denied without chart leakage | Denial matrix across list/detail/export/document/SSE/AI paths |
| MedAPP guardian grant revoked during bridge retry. F07/F40 | Delivery rechecks live grant/link/purpose/version | Future disclosure held/denied; old payload does not recreate grant | Live family authority outage/revocation/reverification tests and dependent-link corrections |
| Unlinked rural patient treated during WAN outage. F06/F44 | Local enrolled edge patient/role/policy authority remains; no platform signup required | Qualified local care; remote disclosure/booking unavailable | 24-hour WAN outage and restart; test lease expiry/manual downtime rather than indefinite fresh status |
| Cloud health probe cannot reach edge. F44/I15 | Cloud retains routing/projection only; no automatic promotion | No dual writer; cloud new writes pending/unavailable | Partition with both sides healthy, attempt duplicate booking/stock/authority epoch |
| Offline dose has uncertain save response. F17/I18 | Unique dose attempt and witnessed reconciliation; no blind repeat | Dose outcome unknown until qualified staff resolve it | Actual managed device/UI scenario with interrupted power and duplicate attempt |
| Wrong-patient external report/unknown medication code. F06/F18/F43 | Mapping/identity validation quarantines before typed acceptance | No definitive chart fact or safety approval | Partner contract fixtures with ambiguous identifiers and forbidden mappings |
| AI uses valid ID for unsupported claim or labels output “nonclinical”. F42 | Server feature/risk policy + actual support verifier precede release | No unsupported clinical text reaches SSE; proposal stays blocked | Existing grounding regressions plus facility-context adversarial/effective/jurisdiction/version tests |
| AI proposal becomes stale after allergy/context change. F15/F42 | Accept/sign validates relevant version vector and safety evidence | Rereview required; one consumed operation only | Interleave proposal acceptance and clinical update on PG; patient-switch UI test |
| Tenant DB restored from older backup. F16/F40/F46 | Side-effect egress frozen; issuer/partner receipts and physical ledgers reconciled before reopening | No automatic replayed supply/charge/follow-up | Single-tenant restore with object/key verification and post-backup commands at peer |

Design limitation worth retaining: no distributed transaction can make a physical action, two independent databases and network acknowledgement occur exactly once together. This architecture makes the uncertainty explicit and accountable. Executable tests must preserve that state instead of deleting the uncertainty to make a happy-path test pass.

## 3. Acceptance matrix

| Gate | Requirement families | Required observable evidence | Release dependency |
| --- | --- | --- | --- |
| G01 Product/network authority | F01–F02/F43 | One practitioner with several roles; directory versus connected labels; licence expiry/suspension restricts affected services; actual capability certificate | P1/P5 |
| G02 Configuration/readiness | F03–F05 | One-doctor clinic and multi-department configuration without code fork; import error review; role/duty/privilege separation; off-duty receiver resolved | P2/P3; P6+ expands scenarios |
| G03 Patient identity | F06/F07 | Unlinked/temporary/dependent patient, ambiguous duplicates, reviewed link/unlink/merge/split, issuer/MRN preservation and corrections | Any clinical profile |
| G04 Access consistency | F07/F11 | Same scope across lists/direct APIs/search/export/files/SSE/AI; denied admin; live delegated grant and sensitivity checks; reviewed break-glass | Any clinical profile |
| G05 Arrival and routing | F08–F10 | Walk-in/scheduled/referral arrival, idempotent check-in/queue, capacity/slot race, acuity override and correct authorized assignment | P3/P6+ |
| G06 Clinical kernel | F09/F11–F14 | Parallel encounter/lab/pharmacy activities, repeated observations, conflicts/certainty, immutable sign/amend, open continuing-work ownership after closure | P2+ |
| G07 Medication authority | F15/F42 | Canonical identity/units, reviewed safety and unavailable-source behavior, sign/withdraw/replace, future-effective/repeat ledgers and origin routing | Prescribing enabled |
| G08 Pharmacy qualification | F16/F39/F40 | Purchasing/partial receipt/FEFO/locked quote/POS parity; wrong/expired/quarantined batch rejected; pharmacist review; remaining/refill/stock race; uncertain allocation; return/correction projections | P3 pharmacy/P4 |
| G09 Nursing/eMAR | F17/F23/F25 | Ward assignment, repeated nursing facts, two-identifier bedside verification, changed/stopped/PRN orders, administered/held/refused/missed and uncertain recovery | P6+; outpatient treatment-room subset separately qualified |
| G10 Laboratory | F18 | Local unlinked patient and facility lab professional; specimen/accession/units/verification; amended report; owned critical review/ack/action/closure under broker/provider outage | Lab enabled |
| G11 Imaging | F19/F43 | Real RIS/PACS/DICOMweb capability, correct patient/study, scoped links, report version and closed review | Imaging enabled |
| G12 Collaboration/work | F05/F20/F21 | Service inbox/consult/temporary participation, patient threads with no channel-access loophole, owned task/handoff/follow-up and duty transition | P2+ |
| G13 Transfer | F22/F23 | Local atomic scope update; cross-origin arrival/handoff receipt; decline/redirect/timeout; transit accountability and explicit pending-result scope | Transfer enabled |
| G14 Inpatient | F17/F23/F25/F34 | Admission/bed conflict/cleaning/isolation, receiving nurse, signed care/medication, reconciled discharge/pending-result and continued care | P6+ |
| G15 Emergency/deterioration | F24/F27 | Clinically reviewed population rules and destinations; temporary identity, manual resuscitation/escalation/transfer, stale data and outage scenarios | Emergency/rapid-response enabled |
| G16 Patient safety | F25 | Wrong-patient/specimen/product blocked; incident/near-miss, confidential investigation/CAPA and trend definitions | Applicable clinical profile; mandatory P6+ |
| G17 IPC/AMS | F26 | Isolation/surveillance validation, restricted drug approval, culture/antibiotic review and stop/de-escalation task closure | Relevant hospital services |
| G18 Transfusion | F28/F34 | Qualified compatibility/unit authority, consent, chain of custody, bedside patient/product match, reaction and haemovigilance | Complete transfusion gate; no partial claim |
| G19 Perioperative | F29/F34 | Resource conflict, consent/time-out/checklist, anesthesia/counts/implants/specimens/PACU and postoperative handoff | Theatre/anesthesia enabled |
| G20 Maternal/newborn | F30 | Independent mother/newborn identity, reviewed labour/emergency/postpartum/neonatal workflows and follow-up | Maternity/newborn enabled |
| G21 Nutrition/allied health | F31 | Therapeutic diet constraints; assessment/goals/session/outcomes; restricted household bridge privacy | Corresponding packs enabled |
| G22 Immunization | F32 | Approved series/product/dose/expiry, adverse event, next-dose task and registry correction | Immunization enabled |
| G23 Device/reporting | F33/F36 | Real adapter quality/patient/unit binding or actual national recipient validation/ack; source corrections; no unsolicited device control | Each individual adapter |
| G24 Consent/record operations | F34–F35 | Capacity/representative/clinical consent and withdrawal; deficiencies/coding review, signed corrections, legal hold/retention/export | Applicable capability; P7/P8 broadens |
| G25 Documents/forms/pathways | F37 | Quarantine/identity/extraction verification, immutable form release, approved rule provenance/version and invalid definition rejection | Any such feature |
| G26 Telemedicine/finance | F38–F39 | Actual media adapter/scoped tokens and encounter; receipt versus provider charge/refund/claim clearly distinguished, replay reconciliation | Each enabled provider/capability |
| G27 Patient continuity | F40/F07 | Authorized summary/prescription/dispense/result/referral/follow-up reaches actual EHR/Health Memory/Care Journey; no duplicate task/revoked release/stale resurrection | P2+ connected continuity |
| G28 Clinical AI | F41–F42 | Approved feature/PHI provider, general/patient mode, unsupported/false citation/missing/stale/contradictory cases, validated SSE, no execute privilege, stale proposal rejection, manual outage path | Each AI feature independently |
| G29 Interoperability/offline | F43–F44 | Real connector contract/version/mapping/identity/failure acceptance; actual managed edge/device 24-hour WAN outage and reconciled recovery; no dual authority | P5/edge profile |
| G30 Operational/adoption acceptance | F45–F46 | Workload/SLO/restore/security/tenant-pool tests; staff journey baseline versus observed time/click/work closure; safe capability rollback; per-facility parity and migration signoff | Every enabled release profile |

All 46 requirement families appear above. Test cases can serve more than one gate, but a shared test name is not a substitute for the actual role/service-specific acceptance.

### Regression probes that must become positive safety tests

The assessed HMS accepted expired supply, wrong-drug batch supply, six units against five prescribed, direct patient access outside the clinician's caseload and patient-B prescription on patient-A visit. Preserve these five exact expectations in the new clinical boundary and any retained adapter. Run quantity/stock/access/context tests against PostgreSQL, including concurrent commands. Passing legacy tests alone does not qualify HMS pharmacy reuse.

## 4. Test layers and evidence boundaries

| Layer | Purpose | Environment and acceptance limit |
| --- | --- | --- |
| Domain/property tests | State guards, quantity/unit conservation, amendment immutability, exclusive scope intervals, command replay semantics | Synthetic data; no external approval implied |
| PostgreSQL integration/race tests | Constraints/RLS/pool leakage/locking/deadlock retry/stock-capacity-responsibility/transactional receipts | Disposable PG using runtime roles; SQLite insufficient for these claims |
| Broker/worker fault tests | Leases, stable IDs, inbox effects, sequence gaps, DLQ/operator replay and durable critical timers | Actual RabbitMQ and workers killed at controlled points |
| Adapter contract tests | Same canonical capability against native/real partner implementation, known profile and mapping | Mock success useful in CI; capability activation needs real partner acceptance |
| UI/accessibility tests | Staff clinical journeys, scanning/context switch, duplicate retry/unknown outcome, meaningful draft/sign status | Rendered browser and relevant managed device; real clinician usability later |
| AI evaluation | Claim support, policy releases, stale source/context, PHI routing, role tools/proposals, false certainty and outage | Synthetic/offline eval first; reviewed approved feature/clinical evidence before PHI pilot |
| Edge/downtime tests | WAN partition, lease expiry, local disk/power/clock failure, restart and recovery | Actual intended hardware/client/key/backup setup; local Docker does not qualify it |
| Load/restore/security tests | Cell admission, fair-use/backlog/PG connection budgets, tenant restore and access consistency | Hosted representative environment; no production cluster needed to build/test design slices |
| Clinical/operational acceptance | Safety rules, duties, signatures, actual care outcomes and work removed | Named qualified facility/clinical reviewers and users; engineering cannot self-approve |

Use a design-level transition harness or formal state model for global allocations and cross-origin handoffs before implementing them. Model duplicate/reordered actions, competing withdrawals, partition, restart and clock expiry. Record the explored bounds; a passing bounded model is not a proof of arbitrary real-world physical behavior.

## 5. Migration strategy and ownership cutover

### 5.1 Source inventory and semantic mapping

Inventory each real facility's schema/versions, patient/identifier duplicates, staff accounts/roles/verification, visits/notes, appointments/queues, open follow-ups/results/referrals, prescriptions/supplies, pharmacy stock/receiving/corrections, invoices/payments/refunds, documents, leases/outbox and deployment secrets. Determine legal retention/export/processing authority and archive accessibility before migration.

| Existing source | Target mapping | Preserve uncertainty / avoid fabricated history |
| --- | --- | --- |
| HMS patient/MRN/nullable MedAPP user link | FacilityPatient + issued identifiers + reviewed PatientIdentityLink | Legacy linked user is resolved against PatientProfile subject contract; do not assume patient equals login; ambiguous links held |
| HMS Visit/status transitions | Imported Visit, suitable Encounter evidence and care-flow history | No inferred exact clinician event times/ward occupancy; status strings are imported evidence, not complete admission workflow |
| HMS `vitals_json`, diagnosis/treatment text | Source-labeled observation candidates and imported clinical note/problem evidence | No invented repeated measurements, certainty, final verification or professional signature |
| HMS assigned doctor/follow-ups/roster | Reviewed role map, open task and scope proposals | Staff approval does not prove clinical privilege; clinical lead confirms current responsibility |
| HMS pharmacy prescriptions/batches/dispensing | Source-linked legacy evidence; reviewed opening balances/open obligations | Reconcile known unsafe associations/quantities/expiry; do not legitimize them through new schema |
| EHR issued prescription/handoff | Preserve originating authority/resource ID, issued payload, author/approval and delivery/tombstone refs | Existing issuance evidence is not upgraded into a new legal cryptographic signature; ongoing origin remains single owner |
| PMS products/stock movement/batches | Canonical mapping cases, retained ledger and reconciled opening quantities/reservations | Ambiguous medication/unit mapping quarantined; expired/returned/recalled stock not usable |
| PMS purchase/receipt/sale/correction/refund | Preserve numbers, receipts, lines, currency, original/correction links and durable delivery receipts | Recorded payment/refund is not provider money movement; preserve actually supplied versus never collected |
| External patient/resources/codes | Origin/connection mapping with version/source/patient checks | No universal ID equality or automatic code equivalence |
| Documents/private credential evidence | Regional object/source/version/hash refs and disclosure/verification state | No new public link or silent jurisdiction change |

Migrator is deterministic and resumable: source `(deployment, type, ID, source_version)` maps to one target import receipt. Replay returns that receipt, rather than duplicating target records. Store source hash/counts and mapping version; failures enter named review queues. Preserve legacy IDs in provenance. Never sign imported notes on behalf of historical clinicians.

### 5.2 Rehearsal and qualification

1. Read-only extract into an approved encrypted staging boundary; migrate a synthetic/anonymized rehearsal before actual PHI.
2. Validate field mappings, record/document hashes, patient-context links, origin version, unit conversion and duplicate cases.
3. Reconcile financial totals by currency, stock by product/batch/usable state, prescription authorized/supplied/remaining quantities, receipt/correction ledger and open-work owners.
4. Run read-only shadow comparison against the legacy source and actual operational journeys. Shadow cannot create competing clinical writes.
5. Staff validate critical chart/stock/appointment/task projections; clinical reviewers resolve unverified facts and ownership. Record known limitations and capability manifest.
6. Dry-run freeze/delta import/routing epoch/fencing, external operation reconciliation, archive access and restore/recovery. Measure the downtime window with actual data volume.

Qualification preserves PMS functionality at the **behavior** level. Code adopted into the native pharmacy module must pass its former useful purchasing/POS/correction contracts plus the new clinical gates. A connected legacy PMS may retain its authority temporarily only under certified integration semantics; it cannot claim offline issuer-valid dispensing by default.

### 5.3 Per-facility cutover

1. Confirm gated capabilities, staffing, reviewed policies, operating manual fallback and accepted pilot evidence. Disable unsupported functions in both UI and API.
2. Put relevant legacy capability into explicit freeze/read-only mode. Stop old writable sessions/jobs and reject new routed commands; account for appointments, prepared stock, outstanding supply attempts and pending deliveries.
3. Drain or fence outbox/integration writers; inspect uncertain operations using peer receipts. Never discard unresolved grant/supply/finance events simply to achieve an empty queue.
4. Import final delta and reconcile balances/open-work/document hashes. Clinical/operational owners accept exception disposition.
5. Increment authority epoch, publish capability routing and activate new writers. Old tenant/API/partner write credentials are fenced; old database archives remain readable only through scoped audit access.
6. Verify one actual manual care journey, prescription/supply and result ownership/bridge at the new authority; observe backlog/error/adoption metrics during the pilot window.
7. Retire the legacy standalone workspace for that facility only after accepted parity, migrated history and support/restore readiness. Mature external partners that choose integration are not forced to retire their systems.

No dual-write period for the same clinical aggregate. If selected capabilities migrate separately, the capability manifest routes each one to a single owner and cross-owner interactions use the same contracts as other external integrations.

### 5.4 Rollback and forward recovery

Before new authoritative writes/physical actions, rollback may restore the old fenced authority through an approved epoch change after checking no new effects exist. Keep the new system read-only for diagnosis and preserve migration receipts.

After new encounters, signatures, supply, administration, payments or receiving handoffs occur, **a blind application/database rollback is unsafe**. Prefer forward correction/recovery. Returning ownership to legacy requires compatible export of new facts/receipts/open obligations, reconciliation of physical and financial events, verification that old software can represent them safely, and another fenced epoch transition. If it cannot, continue accepted manual downtime plus forward repair; do not erase the new clinical history.

AI rollback can disable a feature/provider/model/knowledge release independently of manual core. Core schema changes use expand/backfill/validate/contract sequencing and compatible consumers. Migration fleet canaries track checksums/state and pause on failure; never run unreviewed destructive fleet schema changes at API startup.

## 6. Build sequence with concrete exits

| Slice | Deliverable to be implemented later | Exit evidence before expanding |
| --- | --- | --- |
| S0 Architectural contracts | Reviewed baseline, schemas, dependency/lock map, authority/policy pack ports and first capability manifest | Product/engineering review of D01–D30; clinical/legal open gates clearly disabled |
| S1 Kernel and manual journey | Tenant/identity/role/privilege, local patient/link cases, Visit/Encounter/observations, scope/task, sign/amend, receipts/audit/outbox | Unlinked walk-in register → intake → assign → encounter → signed outcome → owned follow-up; PG access/context/sign races |
| S2 Practitioner workspace/continuity foundations | Panels/work queues/summary, scoped sharing/bridge, consult/basic handoff/referral and follow-up; optional approved summary/draft AI | Useful manual workspace and authorized summary continuity without hospital migration; full P2 acceptance waits for its prescribing and other required gates |
| S3 Medication/pharmacy/results | Issued request/safety/repeat, qualified PMS operations, issuer saga, specimen/report/review closure | G07 closes P2's prescribing dependency; G08–G10 qualify the additional pharmacy/lab profiles with quantity/stock/cancellation/uncertain physical outcomes and missing-coverage tests |
| S4 Outpatient pilot and chosen resilience | Scheduling/arrival/routing/configuration, care billing, actual selected connector, essential local downtime/edge profile | P3/P4/P5 as selected, all W1/restore/security/clinician gates; source data rehearsals accepted |
| S5 Collaboration and hospital foundation | Rich teams/duty/thread/escalation/transfer; nursing/admission/eMAR/discharge and required safety | P6/P7 full bedside/transfer/downtime journey accepted before retiring hospital care functions |
| S6 Specialty/enterprise/global | Individually gated advanced packs, cross-site/country/reporting/device/SMART/payer features | P8/P9 only at actual complete capability acceptance; no generic enabling of unfinished packs |

Directory/verification/integration tracks can advance alongside S1–S4 without making every protocol a prerequisite for manual native care. There is no calendar estimate: staffing, actual partner scope, policy review and acceptance evidence determine dates. S0 is the current documentation task; S1 onward has not begun.

## 7. Approval and external-input register

| Input / owner role | Why needed | Boundary until resolved |
| --- | --- | --- |
| Product owner + pilot facility | Actual services, staff/volumes/connectivity/devices, success baseline and supported migration scope | Planning assumption remains outpatient clinic; no broad hospital claim |
| Clinical lead/governance reviewers | Privileges/triage/dose/DDI/critical timers/early-warning/care pathways and override rules | Executable clinical pack needs reviewed policy, not permissive sample defaults |
| Legal/privacy/partner contracting | Controller/processor, consent/capacity/guardian/retention/residency/export terms and signature sufficiency | No inferred consent age/legal signature/data-country approval |
| Professional/facility verification operations | Actual regulator access, documented manual process, evidence freshness and restrictions | No fabricated live API or verified licence status |
| AI governance/provider contracting | Approved feature intended use, PHI processing/licences/evaluation and feature kill-switch operations | Existing inform-only approval remains; advanced proposals disabled |
| Medication terminology/DDI data owners | Product/equivalence/licence/jurisdiction/effective rules, source availability and manual safety policy | Unknown mapping/unavailable source is not a clean safety result |
| Actual HIS/PMS/LIS/RIS/device/telemedicine/national partners | Negotiated profiles, mapping, credential/endpoint access, real contract acceptance | Mock success cannot certify capability |
| Finance/product owner | Payment/refund/claims provider and country contract | Record external/cash evidence only where qualified; no implied instrument movement |
| Infrastructure/operations | Region/services/capacity/key custody/backup/edge hardware/support and incident procedures | Proposed SLO/RTO/RPO are unproven; cluster/device acceptance remains a gate |

Engineering can begin independently approved foundation work with synthetic data after design review. Missing external inputs do not justify inventing clinical/legal facts or leaving unrelated design work unfinished. They remain named release dependencies on the capability manifest.

## 8. Documentation acceptance and next decision

The architecture package is complete as a **reviewable system-design baseline** when requirement/source coverage, ownership, state/transaction contracts, alternatives/tradeoffs, failure paths, staged release scope and retirement strategy are present and internally consistent. It does not claim every specialty protocol is fully specified or every dependency is approved.

The next product decision is to accept/amend this baseline and confirm the pilot capability profile. The next engineering activity after that is executable domain/contracts and the S1 manual clinical journey, not a broad screen-building exercise.
