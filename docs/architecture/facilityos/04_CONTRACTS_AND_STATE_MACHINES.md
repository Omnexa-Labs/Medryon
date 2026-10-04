# FacilityOS contracts and state machines

**Date:** 2026-10-04 · **Status:** design contracts, not implemented OpenAPI or migrations. Fields/routes below are target shapes; existing HMS/PMS clients keep their current contracts until an explicit transition adapter is released.

Companion to the [specification](01_RECONCILED_SPECIFICATION.md) and [architecture](02_SYSTEM_ARCHITECTURE.md). DTOs must become executable schema/contract tests before the corresponding implementation slice; clinical validators and state-machine guards remain server-owned.

## 1. Common request, response and authorization contract

Target gateway namespaces:

- `/v1/facilityos/*`: authenticated staff clinical/operational commands and queries.
- `/v1/provider-network/*`: public allowed discovery plus separately authorized partner/verification administration.
- `/v1/facility-integrations/*`: authenticated partner commands/status/receipts, not browser staff CRUD.
- Existing patient `/v1/me/*`, EHR and family endpoints retain their contracts; patient-visible FacilityOS projections use these owners or an explicitly scoped façade.

Headers include verified bearer (server-held by browser BFF), opaque `X-Facility-Context` for current tenant/facility/role/purpose, `Idempotency-Key` for mutations and `If-Match` for existing aggregate revision. The facility context is a target **server-resolved** session handle. UUIDs in body/path and a role name are selections, never proof of authority. When accessing MedAPP-held/dependent data, forward and revalidate the existing `X-MedApp-Acting-Context` under ADR 0027. Local facility authority is separate.

Every response identifies operation receipt, resource version, authority/epoch and committed/delivery state. Authorized queries identify provenance/freshness and complete pagination. Replays reauthorize access to the stored result; they cannot return a previously allowed patient's data to a revoked actor.

```json
{
  "operation_id": "6a000000-0000-4000-8000-000000000001",
  "state": "committed",
  "resource": {
    "type": "Encounter",
    "id": "6a000000-0000-4000-8000-000000000002",
    "version": 4
  },
  "authority": {"id": "facility-authority-example", "epoch": 3},
  "delivery": {"medapp": "pending"},
  "trace_id": "synthetic-example"
}
```

Durable CommandReceipt key is `(authority, actor/partner, operation_type, idempotency_key)`; canonical payload hash includes target/patient/context/revision, excluding transient transport metadata. Store command state and effect refs in the same transaction as effects. Retention must cover the actual retry/replay/correction horizon; archiving does not allow the same key to be reused with a new effect.

`201/200` means committed to the authority, not delivered to every consumer. `202` means an explicitly queryable asynchronous operation; it never means a prescription is issued, a dose administered or a patient accepted. A client timeout is an **unknown outcome**, resolved by `GET /operations/{operation_id}` or a replay with the same key. It must not invent a new operation.

| Error | Meaning | Client behavior |
| --- | --- | --- |
| 401/403 | Session/role/patient/purpose/privilege/credential disallowed | Stop; do not retry as another patient/role automatically |
| 404 | Resource unavailable in authorized scope | Avoid distinguishable cross-tenant enumeration |
| 409 + `idempotency_payload_conflict` | Same key changed payload | New intentional operation only after resolving original |
| 409/412 + `version_conflict` | Draft/context/resource changed | Refetch and review; never overwrite silently |
| 409 + `authority_changed` | Old authority/epoch or unfenced migration | Resolve current authority/operation status |
| 422 + structured safety/rule refs | Invalid patient association/units/action or reviewed safety stop | Correct/review; approved override is a different reasoned command |
| 503 + `required_authority_unavailable` | Required live approval/issuer unavailable | Keep draft/pending; use accepted manual downtime policy if applicable |

Safety errors disclose only fields permitted for that actor. Logs use error codes and trace references, not full request/chart text.

## 2. Aggregate minimum contracts and constraints

| Aggregate | Minimum semantic fields | Integrity / scope constraint |
| --- | --- | --- |
| CapabilityAuthority | tenant/facility/service/capability, origin, endpoint ref, epoch, valid interval, status, contract version | One active owner per declared capability/partition; no caller-controlled endpoint |
| PractitionerRole / ClinicalPrivilege | canonical practitioner, facility/service/location, role/credential refs, allowed action, effective interval, issuer/version | Privilege narrows current professional eligibility; admin cannot self-verify |
| FacilityPatient / IdentityLink | origin/local ID, MRN issuer/type/value, demographics certainty, link subject/evidence/status/version | Reviewed ambiguous links; platform subject is PatientProfile, not necessarily login user |
| Visit / CareActivity / Encounter | same tenant/facility/patient, parent visit, activity/service/node, clinical type/state, participants/times/revision | Composite patient/context FKs; concurrent activities allowed |
| Observation / Condition / Allergy | concept/code/version, value/units/status/certainty, effective/recorded time, performer/source, amendment ref | Repeat facts retained; approved mappings; final version immutable |
| NoteVersion / SignatureIntent | draft/record ID, exact content/version/hash, actor/role, challenge, evidence versions, expiry, signature ref | Sign intent content frozen; finalization revalidates authority; amendment links original |
| ServiceRequest | patient/context, requester, service/test/procedure/code, reason/priority, intended receiver, status/version | Clinical request distinct from operational fulfillment Task |
| MedicationRequest / RepeatAuthorization | issuer/request/line, patient/context/prescriber, canonical medication and dose/units, quantity/validity, repeat limits, safety/signature/version | Only issued current request authorizes new allocation; total allocations/supply within authorized limits |
| PharmacyReview / ProductMapping | request version, pharmacist role, authenticity/clinical safety decision, safety context/version, mapping equivalence/substitution evidence | Unreviewed image or ambiguous medication cannot authorize dispense |
| DispenseAllocation / SupplyAttempt | issuer/request/line/refill, exact units/quantity, target pharmacy, grant/status/expiry/fencing, attempt/authorization/physical evidence | Uncertain supply stays encumbered; no automatic release on timeout |
| InventoryBatch / StockMovement | product/unit, batch/expiry/usable state, on-hand/reserved/version; movement delta/reason/source/actor | Correct product, usable unexpired stock; ledger effects and balance atomic |
| MedicationDispense / Administration | patient/request/origin/context, quantity/units, performer, batch/effective time/outcome/evidence/version | Supply and bedside dose are separate; duplicate physical action never inferred from lost response |
| DiagnosticReport / Specimen | order/patient, specimen/accession/time, test observations/units, verifier, final/amended source/version/hash | Same patient/source; amendment preserves/reopens affected review |
| ResultReview | report version, care scope/service/owner/coverage, urgency/policy, ack/deadline/stage, decision/action/closure evidence | Notification delivery is not acknowledgement or closure |
| ResponsibilityScope | patient/context/service/scope, accountable holder, coverage policy, interval/active version | One holder per exclusive context/scope interval; several scopes per patient |
| Task / Consult / Handoff | focus/patient/context, requester/receiver service, owner, allowed participants, priority/due/state/reason/completion evidence | Each required open task has service/person accountability; accepted consult grants scoped participation |
| Transfer / ReceivingResponsibilityReceipt | sender/receiver origin, patient links, agreed scopes, package hash/version, acceptance/arrival/handoff evidence, retained pending work, receipt signature/epoch | Receiving scope commit precedes sender release; duplicate/reordered receipt cannot release wrong scope |
| AIProposal | feature/mode, actor/role/tenant/patient/context, payload schema/hash, source/context/knowledge/policy versions, support refs, safety, expiry, review/consumption receipt | Model identity/labels never grant execution/sign privilege; stale context rejected |
| FormResponse / ClinicalConsent | exact approved definition/version/subject/performer, answers/evidence/time/status; consent scope/capacity/representative/withdrawal | Signed response uses immutable definition; clinical consent and data grant separate |
| FinanceEntry | origin event, encounter/sale/invoice, amount/currency, method/provider ref, recorded/verified status, correction/reason | Refund record does not reverse physical supply automatically; duplicate event not charged twice |

Implementation migrations must encode structural constraints, while clinical-policy tests verify contextual guards. Never translate this table into FHIR-named JSON columns without the specified integrity rules.

## 3. Essential command/query inventory

All routes below are relative to `/v1/facilityos` unless a different owner is stated. Authorized audit/provenance and version query accompany every domain.

| Family | Representative routes | Required atomic or remote boundary |
| --- | --- | --- |
| Configuration/workforce | `/facilities/{id}/bootstrap`, `/units`, `/services`, `/roles`, `/privileges`, `/duty-assignments`, `/readiness-simulations` | Config version; network role/credential publication is a separate owned command |
| Identity | `POST /patients`, `GET /patients/search`, `/identity-cases/{id}/resolve`, `/patients/{id}/links` | Reviewed correction/link; live platform disclosure check where needed |
| Front door | `POST /arrivals`, `/appointments`, `/appointments/{id}/cancel`, `/visits/{id}/route`, `/activities/{id}/claim` | Arrival/visit/initial queue idempotent; appointment owner controls capacity |
| Clinical record | `/encounters`, `/encounters/{id}/observations`, `/notes/{id}/drafts`, `/signing-intents`, `/signing-intents/{id}/finalize`, `/records/{id}/amendments` | Freeze draft before external signing; finalize immutable version/receipt/outbox |
| Orders/prescribing | `/service-requests`, `/medication-requests`, `/medication-requests/{id}/withdraw`, `/medication-requests/{id}/repeat-authorizations` | Exact context/safety/authority; cancelled/expired requests reject new allocation |
| Pharmacy | `/pharmacy/reviews`, `/pharmacy/reservations`, `/pharmacy/dispenses`, `/pharmacy/supply-attempts/{id}/reconcile`, `/pharmacy/corrections` | Native stock/request/sale atomic; external issuer-grant boundary explicit |
| Results | `/laboratory/specimens`, `/laboratory/reports/{id}/verify`, `/laboratory/reports/{id}/finalize`, `/result-reviews/{id}/acknowledge`, `/result-reviews/{id}/resolve` | Final report and owned review/timers commit together |
| Care/work | `/my-work`, `/my-patients`, `/tasks/{id}/accept`, `/tasks/{id}/complete`, `/consults/{id}/accept`, `/handoffs/{id}/accept` | Authorized projection; acceptance not equal completion or primary transfer |
| Transfer | `/transfers`, `/transfers/{id}/accept`, `/transfers/{id}/arrival`, `/transfers/{id}/receiving-responsibility`, `/transfers/{id}/release-sending-scope` | Local scope atomic; cross-origin signed receipt saga |
| Patient release | `/releases`, `/releases/{id}/status`, `/releases/{id}/withdraw` | Scope/version/recipient/policy; bridge delivery reauthorizes each retry |
| AI | `/clinical-ai/sessions`, `/clinical-ai/proposals/{id}/accept`, `/clinical-ai/proposals/{id}/reject` | Core acceptance creates draft/intent, never autonomous issued action |
| Sync/operations | `/sync/commands`, `/sync/receipts`, `/operations/{id}`, `/authority-manifests` | Per-command validation/deduplication; authority/epoch fencing |

Patient chart snapshot provides a version vector by module/source, not an unjustified single globally ordered version. Command validators name precisely which versions matter: a newly unrelated invoice should not invalidate a note draft, while a new allergy must invalidate relevant medication safety acceptance.

External issuer allocation/status endpoints live at the declared issuer behind `/v1/facility-integrations`, with target-pharmacy mTLS/scoped credential. Partner credentials cannot call normal clinical sign/admin/identity-merge endpoints.

## 4. Lifecycle and guard contracts

### 4.1 Visit, encounter and work

| Aggregate | Normal states | Important guarded transitions |
| --- | --- | --- |
| Visit | registered → active → disposition_pending → completed | Completion inventories pending work/owners; cancelled/entered_in_error retains evidence; parallel activities can remain continuing work |
| Encounter | planned → in_progress → clinically_complete → signed → closed | Closing requires signed required documentation and named continuing work; addenda do not edit signed encounter facts |
| CareActivity/queue | waiting → called → in_service → fulfilled | paused/redirected/transferred/left_unseen/cancelled carry reasons; claim checks capacity/privilege and concurrent revision |
| Task | requested → received → accepted → in_progress → completed | Service owner exists at requested; rejected/cancelled/failed remains reasoned; accepted performer does not erase service accountability |
| Consult | draft → requested → accepted → in_progress → completed | Acceptance checks duty/privilege and grants scoped participation; rejection/more-info preserves source responsibility |
| Handoff | prepared → offered → accepted → responsibility_updated → closed | Same-authority responsibility change atomic with accepted receiver; decline/timeout does not end sender interval |

States are internal vocabulary. Adapters map them to exact partner/FHIR codes while retaining raw source status, mapping version and unmappable/unknown state. Do not claim these internal extensions are native FHIR statuses.

### 4.2 Clinical documents and prescribing

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> FrozenIntent: reviewed exact content/version
  FrozenIntent --> SignedIssued: signature evidence + fresh guard checks
  FrozenIntent --> Abandoned: expiry / stale policy / rejected signing
  Abandoned --> Draft: explicit corrected draft
  SignedIssued --> Amended: new signed linked version
  SignedIssued --> Withdrawn: authorized reason and recipient work
```

Signing endpoint verifies professional confirmation; the model/runtime cannot call it with its credential. Draft edits after intent creation create a new draft/version and invalidate use of the old content on that edited action. KMS response alone does not issue an order. Already signed content stays immutable even if future credential status changes; retraction/status warnings preserve evidence.

MedicationRequest clinical status: draft → issued/active → completed, expired, stopped/cancelled or entered_in_error. **Partial supply is derived from dispense/remaining ledgers**, not an edit of the issued medication payload. Future-effective request can be issued but not executable yet. Repeat/refill records have their own available/allocated/consumed/withdrawn/exhausted intervals and quantity constraints.

### 4.3 Pharmacy review and physical supply

PharmacyReview: pending → needs_information/blocked or approved → superseded. Approval binds request and safety version. Override records eligible actor, reviewed policy permission, reason and evidence; it is not a universal bypass.

Inventory reservation: requested → reserved → consumed or released; expiration prevents new consumption but uncertain physical outcomes need reconciliation before release. Stock batch state includes usable/quarantined/expired/recalled/exhausted with governed disposition; original movements are never edited.

External issuer allocation:

```mermaid
stateDiagram-v2
  [*] --> Reserved
  Reserved --> FinalAuthorized: issuer consumes quantity for exact supply attempt
  Reserved --> Released: never-used evidence and fencing
  Reserved --> WithdrawalBlocked: issuer withdrew before final authorization
  FinalAuthorized --> SuppliedConfirmed: pharmacy committed supply evidence
  FinalAuthorized --> OutcomeUncertain: crash / lost response / inconsistent evidence
  OutcomeUncertain --> SuppliedConfirmed: verified actual supply
  OutcomeUncertain --> NotSuppliedConfirmed: verified no supply and closed local attempt
  OutcomeUncertain --> PartialSupplyConfirmed: verified amount and remaining correction
```

Final authorization charges the issued quantity ledger, not a payment instrument. Release/correction after it requires issuer and pharmacy reconciliation evidence. Expiry or absent acknowledgement alone cannot restore quantity. A withdrawal after final authorization produces a reconciliation/recall task for that attempt rather than claiming it never happened.

Fulfillment independently tracks prepared → ready_for_collection → collected, or dispatched → delivered; failed/cancelled/returned branches retain evidence. A clinical dispense record identifies actual supply and its effective time; the UI distinguishes prepared/authorized/physically supplied/outcome uncertain. Do not derive dispatch from the mere fact that an order uses delivery mode.

### 4.4 Laboratory and critical review

Specimen: planned → collected → received/accessioned → processing → processed; rejected/lost/insufficient require reason and recollection work. Report: preliminary → verified → final → amended; final cannot be overwritten. Critical flag is reviewed rule output with source/rule/version, not model opinion.

ResultReview: open → acknowledged → action_planned → resolved. A policy-permitted `resolved_no_action` requires qualified reason and evidence. Escalation stage is orthogonal to review state; sender/coverage is updated without deleting prior stages. Finalized amendment creates a new report-version obligation and cannot inherit the prior acknowledgement automatically.

### 4.5 Transfer and responsibility

Keep M's progress labels but do not make them an unconditional sequential checklist: draft, requested, receiver_contacted, acknowledged, accepted, preparing, ready_for_transfer, in_transit, arrived, handoff_in_progress, handoff_completed, responsibility_transferred, closed. Each label has relevant actor/evidence; emergency flow may collapse administrative steps with a reason, never skip required receiving responsibility evidence. Declined/cancelled/redirected/failed are explicit branches with scope retained.

Transfer additionally has independent `sender_scope_state`, `receiver_scope_state`, `transport_responsibility`, `pending_work_disposition` and `coordination_state`. Receiver's accepted local responsibility can exist while sender release is pending. Consult transfer type cannot call the primary-scope release command. Receiving receipt must match agreed scope/package/patient link/version; an unrelated or replayed receipt is rejected/deduplicated.

### 4.6 AI and synchronization

AIProposal: generated → validated → presented → accepted_as_draft / rejected / expired / superseded; an accepted draft proceeds through independent professional signing. `consumed_operation_id` is unique. Acceptance rechecks relevant context/resource/feature/role versions and cannot be implied by viewing the text.

OfflineCommand: recorded_on_device → queued → submitted → accepted / duplicate / conflict_review / rejected. A physical event with uncertain acceptance goes to reconciliation; the client does not repeat it just to obtain a successful response. Device sequencing is per device/authority enrollment; aggregate versions handle cross-device concurrency.

## 5. Durable event envelope and delivery

Retain CloudEvents' stable context pattern and the existing topic bus; add typed domain data and persisted envelope IDs. [CloudEvents](https://cloudevents.io/) is an envelope standard, not a guarantee of ordering or transaction delivery.

```json
{
  "specversion": "1.0",
  "id": "6a000000-0000-4000-8000-000000000003",
  "source": "facilityos/authority-example",
  "type": "medapp.facilityos.diagnostic_report.finalized.v1",
  "subject": "DiagnosticReport/6a000000-0000-4000-8000-000000000004",
  "time": "2026-10-04T10:00:00Z",
  "datacontenttype": "application/json",
  "data": {
    "schema_version": 1,
    "tenant_id": "6a000000-0000-4000-8000-000000000005",
    "facility_id": "6a000000-0000-4000-8000-000000000006",
    "authority_epoch": 3,
    "aggregate_id": "6a000000-0000-4000-8000-000000000004",
    "aggregate_version": 2,
    "command_id": "6a000000-0000-4000-8000-000000000001",
    "correlation_id": "synthetic-example",
    "policy_version": "approved-policy-example",
    "resource_ref": "scoped-origin-resource-reference"
  }
}
```

This synthetic example deliberately contains no patient values. Internal recipient-specific delivery may include the minimum authorized patient/origin link. Even patient/resource references can be identifying and remain restricted. Actor/provenance details are resolved through authorized source refs; not broadcast on a public topic. Egress payload policy runs for each destination/retry.

| Event family | Local commit includes | Consumer obligation |
| --- | --- | --- |
| `visit.started`, `intake.completed`, `patient.routed/assigned` | Visit/activity/observation/owner + receipt/outbox | Scoped queue/panel projection; do not infer new chart access |
| `record.signed/amended/retracted`, `encounter.completed` | Immutable version, signature/evidence, continuing-work inventory | Source/version-aware EHR/Health Memory release, correction/tombstone handling |
| `medication.request.issued/withdrawn`, `allocation.final_authorized` | Exact request/remaining authority/grant receipt | Pharmacy authenticates source; delayed request cannot override tombstone |
| `medication.dispensed/corrected/administered` | Physical evidence/ledger and actor/source | Update distinct supply/administration facts; no inferred adherence/dispatch |
| `diagnostic_report.finalized/amended`, `critical_result.detected` | Final/amended report + local review owner/timers | External disclosure/notifications; local review creation does not depend on bus |
| `result_review.acknowledged/resolved`, `task.completed` | Version-bound acknowledgement/action evidence | Work/quality projection; duplicate event has one effect |
| `transfer.receiving_responsibility_committed`, `transfer.sender_scope_released` | Local scope + signed peer receipt refs | Validate origin/epoch/scope, reconcile both halves; no universal global commit claim |
| `access/link/release.revoked`, `credential.suspended` | Authority/status version and audit | Stop future disclosure, invalidate eligible projections; old replay cannot restore |

Publisher: short transaction claims eligible outbox row/lease → commit claim → network publish with stable persisted ID and publisher confirmation → short lease-token-checked finish. A crash after broker receipt creates a duplicate, not a missing business record. Inbox consumption and business effect commit together. Schema compatibility is checked by consumer contract tests before promotion; major incompatible event shapes use a new version/topic and controlled replay.

## 6. Integration manifest and patient bridge receipt

Connector manifest has: connection/capability ID, authority/origin/epoch, protocol + pinned profile/version, allowed operations, direction, auth/secrets/certificate refs, identifier/terminology mapping versions, confirmation/status lookup semantics, data age limits, breaker policy, retry policy, transport receipt semantics, domain receipt semantics, error/reconciliation owner and acceptance evidence.

Patient bridge receipt stores source `(authority, type, ID, version)`, verified patient link/version, recipient, purpose/legal basis/grant decision refs, released-field set, payload digest, projection/consumer operation ID, state/attempts and correction/revocation refs. A retry recomputes disclosure against current authority rather than trusting a previously serialized grant. An unknown patient link or missing required approval yields held-for-review, never “sent”.

Preserve external raw version/status and untrusted document reference in restricted storage. Quarantined input cannot appear as verified chart fact or enter a clinical AI summary without its uncertainty label and allowed purpose. Structured source should supersede OCR as the preferred representation only after identity/verification/mapping acceptance, while retaining provenance of both.

## 7. Contract implementation exit

Before implementing a capability: define executable schemas, transition guards, lock/constraint plan, source mapping and rollback-compatible event versions for its DTOs. Before enabling it: run same contract suite against native and actual partner adapters; include duplicate/reordered/cancel-before-send/response-lost/version-gap/unknown-patient/permission-denied cases on PostgreSQL. An OpenAPI file alone is not evidence of clinical correctness.
