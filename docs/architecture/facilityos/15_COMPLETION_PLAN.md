# FacilityOS completion plan

2026-10-06 · Written after increment `orders_laboratory_v1` (commit `7fefce3`). This is the implementer's working plan. It orders the remaining work; it does not change the [reconciled specification](01_RECONCILED_SPECIFICATION.md), approve a release or replace the [implementation ledger](06_IMPLEMENTATION_STATUS.md), which stays the record of what exists.

## Target

The first thing to complete is an **engineering candidate for the outpatient clinic profile (P3) in the testing environment**: a walk-in or booked patient goes from registration to a signed outcome, with laboratory, prescribing and supply, follow-up, and an authorized copy reaching the patient's MedAPP record.

P3 needs F05–F15, F18, F20–F22, F37, F40–F42, F45–F46, qualified F16, and the necessary parts of F25, F34, F39 and F44. Hospital profiles (P6 and above) are out of scope for this plan and are listed at the end.

"Complete" in this plan means engineering-complete: implemented, tested on PostgreSQL, documented with its limits. It never means clinically approved. The external gates in the last section decide that.

## Where it stands

| State | Families |
| --- | --- |
| Partial, usable in the P3 journey | F02–F14, F18, F21, F22, F25, F43, F46 |
| Not started, needed for P3 | F15, F16, F20, F34, F37, F39, F40, F41, F42, F44, F45 |
| Not started, needed only for later profiles | F01, F17, F19, F23, F24, F26–F33, F35, F36, F38 |

## Order of work

Stages run in this order because each one depends on the one before or removes a risk for the test deployment. Each stage is one or more increments. An increment is finished when the working rules below are met.

### Stage A — Make what exists safe to run in the testing environment

The built increments have gaps that a test deployment would hit on the first day.

| Increment | Closes |
| --- | --- |
| A1 Worker heartbeat | Escalation, raising and duty expiry silently stop when the worker stops. Record a heartbeat, show its age in readiness and to administration |
| A2 Link-code attempt limit | The account-holder confirm route accepts unlimited guesses. Limit failed attempts per account |
| A3 Result amendment screen | The laboratory can amend only through the API. Add a reported-orders lookup and amendment form |
| A4 Demographic correction | A registered name, birth date or sex cannot be corrected. Add correction with reason and history, and re-run duplicate matching |

**Exit:** a stopped worker is visible within minutes; the three workflows have screens and tests.

### Stage B — Prescribing (F15)

Structured prescription by the responsible clinician: medication, form, strength, dose, route, frequency, duration, quantity, indication, validity and repeats. Frozen review and institutional attestation reuse the note-signing mechanism. Issued content is immutable; cancel and replace are new records.

Safety review is deterministic and honest about what it has. It shows the patient's recorded allergies and current medication statements and requires the prescriber's recorded acknowledgement. **Interaction, duplicate-therapy and dose checking are reported as unavailable** until an approved knowledge source is connected; no rule is invented and nothing is taken from model memory.

**Exit:** issue, cancel and replace with signing; the allergy and medication list the prescriber saw is bound into the signed content; a changed chart invalidates the review.

### Stage C — Pharmacist review and supply (qualified F16)

Pharmacist role and worklist. Persisted clinical verification of an issued prescription with accept, query or reject. Supply records with quantity against the issued and repeat authorization, partial supply, and collected evidence; concurrent supply cannot exceed what was authorized.

Stock is the hard part. The audit found PMS stock handling worth keeping and HMS dispensing unsafe (probes FOS-01 to FOS-03). **Decision needed before C2:** supply against PMS stock through a contract, or a native batch ledger in FacilityOS. C1 (review and supply authorization without stock) does not depend on it.

**Exit C1:** prescription → pharmacist verification → recorded supply within authorization, with a race test. **Exit C2:** wrong, expired or insufficient batch is refused.

### Stage D — Collaboration and referral outcomes (F20, F22)

Consult request to a service, accepted by an eligible clinician, giving scoped temporary participation without moving primary responsibility, closed with findings. Handoff and referral gain decline, cancel and timeout so work never sits with nobody. Outbound referral to another facility as a tracked record with a printable package; no external system is called.

**Exit:** consult adds access only while accepted and open; a declined or expired offer returns to its sender visibly.

### Stage E — Consent, care preferences and visit documents (F34, F37)

Consent and care-preference records with scope, author, validity and withdrawal; nothing about age or capacity rules is invented. A visit summary document assembled from signed notes, diagnoses, results, prescriptions and follow-up, as the approved non-app output for unlinked patients.

**Exit:** a signed visit can produce one versioned summary; consent state is visible at the point of care.

### Stage F — MedAPP continuity bridge (F40)

Disclosure is a separate, explicit authorization on top of the account link. For a linked patient with an active disclosure grant, signed summaries, issued prescriptions, verified results and follow-ups are delivered through the outbox to a MedAPP inbox with source and version, so retries and corrections do not duplicate or resurrect facts. Revocation stops future delivery.

This stage needs a consumer in the MedAPP platform services, which is outside the FacilityOS service. **Decision needed:** which platform service owns the inbox.

**Exit:** a linked, consenting patient's signed outcome arrives once; an unlinked patient's does not; revocation stops delivery.

### Stage G — Charges and recorded payments (necessary F39)

Charge catalogue, charges raised from visits, orders and supply, invoice, recorded cash or external payment, receipt, correction. No payment provider and no claims adapter.

**Exit:** a visit's charges reconcile to an invoice and recorded payments with corrections kept.

### Stage H — Operational measures and downtime basics (F45, necessary F44)

Read-only measures from existing records: waits by service, no-shows, queue and inbox backlog, result acknowledgement time, open work by owner, worker and outbox lag. Each has a written definition. For downtime: a printable downtime pack and a durable browser journal for unresolved commands, so a reload does not lose an uncertain request. No offline clinical writing.

**Exit:** each measure matches a hand count in tests; an unresolved command survives a reload.

### Stage I — Governed clinical AI (F41, F42)

Only after the manual journey above is complete, and only through the existing Agent Runtime and grounding layer: chart summary and note drafting as proposals that a professional accepts, edits or rejects. Needs feature-level intended-use approval.

**Exit:** defined when Stage H is done; not started before.

## Working rules

1. **Every increment is committed** when its tests pass. Nothing is left uncommitted between increments.
2. Each increment ships its contract document, ledger and coverage update, backend tests on SQLite and PostgreSQL, frontend tests, lint and build.
3. Tenant migrations are additive and frozen once committed. `fos_tenant_0004` to `fos_tenant_0009` are now frozen.
4. No migration grants a privilege or sets a clinical limit.
5. No clinical threshold, score, dose rule or interaction rule is invented. Where an approved source is missing, the feature says "unavailable".
6. A feature that widens who can see patient data states that in its contract's access table.
7. Deployment configuration stays paused. Enabling FacilityOS in an environment is the owner's action.

## Decisions the owner must make

| Needed by | Decision |
| --- | --- |
| Stage B use | Which medication knowledge source, if any, is approved for interaction and dose checks |
| Stage C2 | Stock: contract with PMS, or a native FacilityOS batch ledger |
| Stage F | Which MedAPP service receives disclosed facility facts |
| Before any clinical use | Second reviewer for identity merges; whether one person may enter and verify a laboratory result; triage categories, waiting limits and capacities; who may mark a result critical |

Work continues on stages that do not depend on an open decision.

## External gates this plan cannot close

Hosted MedAPP sign-in, MFA and Redis qualification; the Provider Network credential issuer; institutional approval of the signing scheme and key custody; browser, device and accessibility acceptance; load, restore and failover tests; clinical and legal acceptance for the pilot facility. Until these pass, no G-gate or release profile is declared passed, whatever this plan completes.

## Not in this plan

Nursing and medication administration, admission and beds, emergency care, imaging, deterioration, infection control, transfusion, perioperative, maternity, nutrition and allied health, immunization, devices, record operations and coding, statutory reporting, telemedicine, and the Provider Network itself (F01, F17, F19, F23, F24, F26–F33, F35, F36, F38). They belong to later profiles and get their own plan after P3.
