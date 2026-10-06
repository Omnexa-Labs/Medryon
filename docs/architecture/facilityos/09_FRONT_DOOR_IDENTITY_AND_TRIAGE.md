# Front door, patient identity and triage implementation contract

2026-10-05 · Increment `front_door_identity_triage_v1` · F06/F07/F09/F10/F11.

This additive contract implements part of the [reconciled specification](01_RECONCILED_SPECIFICATION.md); it does not change its frozen baseline or qualify a clinical release. It continues item 1 of the [implementation ledger](06_IMPLEMENTATION_STATUS.md) order after the [structured chart](08_STRUCTURED_OUTPATIENT_CHART.md).

## Patient identity

Registration still works for a local, unlinked patient. A patient now also carries sex, a record status and separate identifier records: phone, national ID card, health insurance number, or a record number from another facility. Identifiers keep the entered value, a comparison form, who recorded them and when. Retiring one needs a reason and keeps the value; nothing is deleted.

Before a record is created, the server compares it with existing local records and returns candidates with reasons:

| Reason | Meaning |
| --- | --- |
| `identifier` | Same national ID, insurance number or external record number |
| `name_and_birth_date` | Same name (order, case, accents and punctuation ignored) and date of birth |
| `name_and_phone` | Same name and phone number; national and international forms compare equal |
| `name_birth_date_unknown` | Same name where at least one date of birth is missing |

A shared phone alone and a shared name with two different known birth dates are not candidates. These are engineering comparison rules, not a validated matching algorithm; an empty result is not proof that no duplicate exists.

Registration fails with `possible_duplicate_review_required` until every candidate is named in the request with a reason. The new record is then created and **each pair stays open as an identity review**. Registration does not decide identity. Adding a strong identifier that another record already holds also opens a review. Registration staff later record one decision per pair, with a reason:

- **Different people** closes the pair.
- **Same person** names the continuing record. The other is marked `duplicate` and cannot receive new visits. Open visits on it continue. The structured chart view of both records is merged without moving evidence, as defined in the [merge contract](11_IDENTITY_MERGE_AND_ACCOUNT_LINK.md), which replaced the original rule that charts were not merged.
- A decided pair can be **reopened** with a reason, which restores the duplicate record. Every decision is appended to the review's history with its author and time.

Demographic correction history is not implemented. Merge, split and the MedAPP account link were added by the [later increment](11_IDENTITY_MERGE_AND_ACCOUNT_LINK.md). No MedAPP record is read or disclosed.

## Arrival and queue

A visit records its arrival mode: walk-in, scheduled, referral or emergency. Scheduled and referral are labels entered by registration; there is no appointment or referral owner behind them yet. A patient can have one waiting visit per service, so a repeated check-in returns `waiting_visit_exists` instead of a second place in the queue. A new visit on a duplicate record is refused.

The queue is a read of waiting visits from the clinical database, not a cache. Order is priority, then arrival time, then identifier, with cursor pagination over that same order.

| Priority | Visit |
| --- | --- |
| 0 | Triaged emergency, or an untriaged emergency arrival |
| 1 | Very urgent |
| 2 | Urgent, or any other untriaged arrival |
| 3 | Routine |

Placing untriaged arrivals with urgent ones is an engineering default so that unknown risk does not wait behind routine work. **The institution must approve the category set and this ordering before clinical use.** Once a professional triages an emergency arrival, the assessed category applies.

A waiting visit ends in one of three ways: registration assigns an eligible clinician; an eligible clinician of the same service **claims** it; or registration or nursing closes it as left before being seen or cancelled, with a reason. Assignment and claim apply the same eligibility, service and privilege checks and create the same responsibility scope. Two concurrent claims have one winner. A visit that a clinician has accepted can only end through that clinician's disposition.

## Triage

Triage is a manual assessment: main complaint, duration, category, level of consciousness (alert, voice, pain, unresponsive), optional pain score 0–10, warning signs and population context. **No score is calculated and no category is suggested**, so there is no algorithmic suggestion to override. The category is the professional's recorded judgement.

Each assessment is append-only evidence with author, role and time. Reassessment appends a new revision and must state its reason; earlier revisions stay visible. The latest category orders the queue. Recording triage increments the patient chart revision, which invalidates an outstanding frozen note review. PostgreSQL rejects update, delete and truncate on the triage table.

## Access decision

| Action | Registrar | Nurse | Clinician |
| --- | --- | --- | --- |
| Match preview, identifiers, identity reviews | Yes | No | No |
| Directory search | Whole registry | Own care scope | Own care scope |
| Queue | All services; category only, no assessment | Own service, with assessment | Own service, with assessment |
| `triage.record` | No | Own service, open visit | Own service, open visit |
| `visit.claim` | No | No | Own service, waiting visit |
| `visit.close` | Waiting visit | Own service, waiting visit | No |

Search uses the same visibility as the directory; it never widens a care scope. Search and match criteria travel in a request body, not a URL. The queue gives clinical staff the name, MRN, arrival and triage of waiting patients in their own service; it does not grant chart access, which still needs assignment or claim. A requested service filter cannot widen a clinical member's queue. Administration and credential review have no access to any of this.

`triage.record`, `queue.read`, `visit.claim` and `visit.close` are new privileges for clinical roles. **Migration grants none of them.** Existing nurses and clinicians need the approved workforce workflow and issuer ceiling before they see the queue. Registration staff need no clinical privilege.

A replayed claim returns its receipt only while the claimant still holds the scope. Other replays and operation lookups recheck role, service and visit state. Each effect commits its receipt, audit entry and minimal outbox envelope together.

## Routes

`POST /patients/search`, `POST /patients/matches`, `GET /patients/{id}/identity`, `POST /patients/{id}/identifiers`, `POST /patient-identifiers/{id}/retire`, `POST /identity-reviews/{id}/resolve`, `GET /queue`, `POST /visits/{id}/triage`, `POST /visits/{id}/claim` and `POST /visits/{id}/close`. `POST /patients` accepts sex, identifiers, acknowledged candidates and a reason; `POST /visits` accepts the arrival mode. Mutations keep the existing idempotency and `If-Match` contract. `GET /patients/{id}/chart` adds triage revisions and the identity notice. The staff workspace allowlist exposes exactly these routes.

## Migration

Tenant head `fos_tenant_0004` follows `fos_tenant_0003`. It adds the patient and visit columns, the identifier, identity-review and triage tables, and the queue and comparison indexes. Existing patients receive a comparison key computed from their name, so they appear as candidates and in search. Existing visits become untriaged walk-ins. No duplicate is decided and no record is rewritten by the upgrade. Readiness requires the new head; automatic tenant migration remains disabled.

## Known limits

- Two registrations of the same person committed at the same instant can both pass the comparison. The later match preview and search still find them; there is no background duplicate sweep.
- The same person may decide a review they opened. A small clinic may have one registrar, so independent review is not enforced.
- Up to 20 candidates are reviewable at registration. More returns `duplicate_candidates_exceed_review` and needs a birth date or identifier.
- The queue has no capacity rule. Waiting-time escalation was added by the [next increment](10_ESCALATION_AND_HISTORY_PAGING.md) and needs configured limits.
- Name comparison is exact after normalization. It does not handle spelling variants, transliteration or nicknames.

## Acceptance scope

Exercise each match reason and both non-candidates, acknowledged registration and its open review, duplicate decision without merge, reopening, identifier history and collision review, scoped search, queue order and pagination, service limits, triage revisions and signing staleness, claim replay and race, repeated check-in, unseen outcome, and a populated schema upgrade. The staff workspace must show similar records before creation, discard a stale comparison when a compared detail changes, and never create a record when the comparison fails.

Hosted, device, browser and institutional clinical-policy acceptance remain separate gates. G03 and G05 are not passed: merge and split, linking, appointments, capacity and approved triage rules remain open.
