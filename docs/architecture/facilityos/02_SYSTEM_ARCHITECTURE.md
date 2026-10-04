# FacilityOS system architecture

**Version:** 1.0 · **Date:** 2026-10-04 · **Status:** selected engineering design for review; no FacilityOS application code or deployment is created by this document.

**Input baseline:** [reconciled specification](01_RECONCILED_SPECIFICATION.md), committed as `3c8d0ad` before this architecture was written; specification SHA-256 `c975a1fa2a0fb66f033d81374467c086080c1a826fc4b9d08624448d463cbd6c`. Original source hashes and all 372 section mappings are in [traceability](SOURCE_TRACEABILITY.json).

Read with the [decision register](03_DECISIONS_AND_TRADEOFFS.md), [contracts and state machines](04_CONTRACTS_AND_STATE_MACHINES.md), and [validation/migration gates](05_VALIDATION_AND_MIGRATION.md). Decisions D01–D30 are choices made for this design, not clinical, legal or hosted acceptance claims.

## 1. Design thesis and operating assumptions

Build one new clinical kernel and staff workspace, preserve independently qualified PMS/EHR/administrative behaviors, and connect them through explicit authority contracts. Keep FacilityOS as one bounded service product inside the existing MedAPP service platform. Domain modules inside that service use local transactions for patient/encounter/order/responsibility invariants. AI, provider verification, patient identity/delegation and external integrations remain separate owned services.

The essential distinction is between **clinical authority** and **connected projections**. An external LIS can own a final result; FacilityOS owns its local review task. MedAPP can own the portable patient record without becoming the writer of the originating facility's signed chart. The MIL can interpret approved facts without becoming a second clinical record.

Planning assumptions, to be revised with evidence:

- First manual slice: one practitioner using an authorized patient panel, encounter and signed outcome.
- First facility pilot: a Ghana outpatient clinic, up to 25 logged-in staff, with a qualified pharmacy and basic specimen/result workflow. No initial inpatient, transfusion, theatre or emergency department claim.
- Existing Python/FastAPI, SQLAlchemy/Alembic, PostgreSQL 16 baseline, React/Next.js portal conventions, GCS-compatible object storage, RabbitMQ/CloudEvents and OpenTelemetry remain suitable candidates. Pin actual supported versions at implementation kickoff; no dependency upgrade is performed here.
- Cloud pilot and edge pilot are separate acceptance profiles. A rural hospital requires the additional P6 gates; loss of internet is a required scenario for a site that depends on local operation.
- No trusted production capacity, regulator API, clinical policy pack, LLM PHI approval, electronic signature acceptance or payment-provider integration is assumed.

This architecture preserves [ADR 0001](../../adr/0001-microservices-from-day-1.md)'s service ownership and API/event boundaries. It interprets a service boundary around the cohesive facility clinical product, rather than making each of its clinical tables a distributed microservice. [ADR 0028](../../adr/0028-facilityos-reconciled-system-design.md) supersedes proposed ADR 0021's instruction that the existing HMS implementation must be the core and its blanket offline deferral.

## 2. System context and trust boundaries

```mermaid
flowchart TB
  Staff[Clinical and operational staff] --> UI[FacilityOS staff workspace]
  Patient[Patient / authorized caregiver] --> App[MedAPP patient app]
  UI --> Entry[Gateway and portal BFF]
  App --> Entry
  Entry --> Core[FacilityOS clinical API]
  Entry --> Network[Provider Network API]
  Entry --> User[Identity / PatientProfile / delegated authority]
  Core --> Store[(Tenant clinical database)]
  Core --> Files[Regional document storage]
  Core --> AI[Existing Agent Runtime]
  AI --> MIL[Existing Medical Intelligence Layer]
  Core --> Bridge[Integration and continuity gateway]
  Bridge --> External[Partner HIS / PMS / LIS / RIS / national adapters]
  Bridge --> EHR[MedAPP EHR / Health Memory / Care Journey]
  Network --> Registry[(Network registry)]
```

Trust domains:

1. **Public/network:** public verified directory and capability metadata; no patient chart. Private licence evidence resides in a restricted regional verification store, not in the public directory or unrestricted global control plane.
2. **Regional clinical:** tenant chart, staff/workflow configuration, audit/provenance, documents and clinical events under the approved regional data placement.
3. **Patient authority:** MedAPP PatientProfile/link/delegated access and commercial entitlements owned by user/family services. Facility membership cannot override them.
4. **AI/knowledge:** approved knowledge and minimized authorized patient working context. Provider processing passes the existing PHI policy gate.
5. **External partners:** untrusted protocol input until authenticated, mapped, scoped and validated. An external “verified” label is evidence to evaluate, not unconditional trust.
6. **Managed edge/device:** a separately enrolled authority/cache with restricted keys, policies and physical access. Connectivity loss changes what can be guaranteed.

No service receives a database credential for another service's system of record. A cloud UI never discovers a tenant database URL or signing secret. Network identifiers are correlated references, not sufficient access credentials.

## 3. Deployable boundaries and internal modules

### Containers and processes

| Deployable | Responsibility | Data and failure boundary |
| --- | --- | --- |
| `facilityos_service` (new target) | Clinical commands, authorized queries, workflow state and local read models | One database per clinical tenant by default; no dependency on LLM to perform manual care |
| `facilityos_worker` | Outbox drain, timers/escalation, safe projection rebuilds, integration jobs | Same code/domain contracts and tenant DBs; independent scaling/restart; leased jobs |
| `provider_network_service` (target) | Canonical practitioner/role registry, verification, public directory, connection registry/certification | Regional private verification plus approved public metadata; adapters maintain old directory API compatibility |
| `integration_gateway` (target service/worker) | Protocol adapters, quarantines, mapping, command receipts and MedAPP bridge delivery | Own inbox/outbox/mapping store; no direct chart writes; dispatches typed core commands |
| `facilityos_web` (new target) | One shell with role workspaces and server BFF | Reuse qualified `@medapp/portal-server`; server-held sessions; no persistent PHI on unmanaged browser |
| Existing `user_service`, EHR, notification, booking, payment/telemedicine | Their existing identities and owned workflows | Transition façades and capability registry route to the declared owner |
| Existing `medapp_ai` and MIL | Governed runtime, approved knowledge, claim validation | Facility tools/context adapter added later; no parallel AI/terminology stack |
| Edge runtime | Qualified deployment of core/worker/local identity-verification components on managed LAN | Single local authority for enrolled tenant partition; cloud is its projection/router |

These names are planned boundaries. They are not instructions to create placeholder services immediately. An integration worker may initially share deployment infrastructure with the provider service, but its persisted ownership and credentials remain distinct. Extract a core module only when its invariants can be protected across the new boundary and a measured scaling/ownership requirement justifies it (D01, D26).

### Core module responsibilities

| Module | Owns locally | Public boundary inside core |
| --- | --- | --- |
| Configuration/workforce | Units/services/CareNodes, local memberships, privileges, duty and policy versions | Bootstrap, eligibility and coverage query/commands |
| Patient registry | FacilityPatient, MRNs/identifiers, matching cases and local link references | Register/resolve/correct identity |
| Flow/responsibility | Visit, activity, queue, assignment, scope, handoff/transfer coordination | Route/claim/handoff; accountable-owner resolver |
| Clinical record | Encounter, observation/condition/allergy facts, draft/signed note and provenance | Versioned chart commands and authorized snapshot |
| Orders/medications | ServiceRequest, MedicationRequest, repeats/authorization ledger, administration authority | Create/sign/withdraw/finalize authorized order |
| Pharmacy | Canonical product mappings, batch ledger/reservation, review, dispense, sale/correction | Qualified PMS behaviors; internal pharmacy uses local transactions |
| Diagnostics | Specimen, lab observations/reports and review/escalation tasks; imaging order/report links | Verify/finalize/amend and accountable closure |
| Care/collaboration | CarePlan/goals/tasks, consults, patient threads, acknowledgement and communication | Work queue and participation with scope |
| Inpatient/safety/specialty | Admission/bed/nursing and enabled specialty workflows | Pack-specific commands, same patient/order/authority foundations |
| Documents/forms/billing | Attachments, versioned forms, charge/receipt facts and downstream provider refs | Controlled upload/sign/release; care finance commands |
| Infrastructure | Transaction/unit of work, command receipts, audit, outbox/inbox, leases, sync policies | Shared mechanisms with no independent clinical authority |

Module repositories are private. Other modules call typed application interfaces under one unit of work when a transaction spans their invariants. They do not invoke each other's HTTP routes or scatter ORM writes. Local projections can join owned modules; cross-service joins remain forbidden.

## 4. Source-of-truth and authority matrix

| Fact/workflow | Authoritative owner | Other stores | Change rule |
| --- | --- | --- | --- |
| Human authentication account | `user_service` / qualified regional identity authority | BFF session and enrolled edge verification cache | Session identity never determines patient by itself |
| MedAPP patient subject/delegated grant | `user_service.family_care` per ADR 0027 | Facility link reference, scoped bridge payload | Live check for platform disclosure/delegation; no role/plan-derived grant |
| Practitioner canonical identity/credential/role | Provider Network | Versioned eligibility mirror in clinical tenant | Local privilege can narrow eligibility; cannot restore expired/suspended global credential |
| Facility structure/duty/clinical privilege | FacilityOS tenant | Approved public service/role projections | Local administrative commands; public publication is separately reviewed |
| Local patient identity and signed chart | Originating FacilityOS tenant/edge or external HIS | MedAPP EHR authorized provenance-preserving copy | Link/correction never rewrites the source silently |
| MedAPP longitudinal record | Existing EHR/Health Memory | MIL rebuildable working projection | Facility-origin facts keep source/version/verification; no second signed origin |
| Appointment | Declared native FacilityOS or external schedule owner | Booking service request/status projection | Router may request; only schedule owner confirms capacity |
| Medication request | Declared originating FacilityOS/EHR/external issuer | Pharmacy read-only intake copy; MedAPP source copy | Cancel/repeat/allocation commands go to origin authority |
| Internal inventory and dispense | FacilityOS pharmacy module | Public freshness-qualified stock projection, patient supply facts | Same transaction with native issued-request quantity constraints |
| Connected independent PMS inventory/dispense | Qualified PMS deployment | Facility/MedAPP source-linked projections | Global request allocation mediated by issuing authority; local ledger stays local |
| Laboratory final report | Native lab or qualified external LIS | Local clinical review task and MedAPP released copy | External finality requires verified source/profile; corrections are versioned |
| Result review/clinical action | Responsible clinical tenant/service | Work queue, notification delivery, analytics | Report owner and reviewing clinician are separate responsibilities |
| Transfer | Each facility owns its local responsibilities; coordinator owns protocol state | Peer signed receipts and patient continuity | No distributed claim that both databases commit atomically |
| AI knowledge/rules/releases | Existing MIL and reviewed facility policy registry | Pinned signed policy snapshots | No model-generated clinical rule enters production automatically |
| AI conversation/proposals | Existing Agent Runtime plus core proposal acceptance receipts | Redacted traces; draft working data | Proposals have no authority until core authorizes/signs action |
| Payment charge/refund | Selected payment provider/service | Invoice/receipt/refund record | Manual payment recording never means instrument charged |

**CapabilityAuthority** includes tenant/facility/service, capability, origin, authority endpoint reference, epoch, effective interval, direction, status and supported contract/profile version. Unique active authority prevents ambiguous routing. Authority transfer is controlled and fenced (see §13), never inferred from service reachability.

A new independent practitioner uses a private practice data tenant with a virtual service/location where appropriate; no fabricated licensed hospital is required. Existing independent EHR prescriptions remain EHR-owned until an explicit issuer migration. One global practitioner identity can access several tenants by separately authorized role contexts.

## 5. Data design and clinical identity

### Key relationships

```mermaid
erDiagram
  ORGANIZATION ||--o{ FACILITY : operates
  FACILITY ||--o{ ORGANIZATIONAL_UNIT : structures
  FACILITY ||--o{ FACILITY_PATIENT : registers
  FACILITY_PATIENT ||--o{ PATIENT_IDENTIFIER : identifies
  FACILITY_PATIENT ||--o{ IDENTITY_LINK : links
  FACILITY_PATIENT ||--o{ VISIT : attends
  VISIT ||--o{ CARE_ACTIVITY : branches
  VISIT ||--o{ ENCOUNTER : contains
  ENCOUNTER ||--o{ OBSERVATION : records
  ENCOUNTER ||--o{ NOTE_VERSION : documents
  ENCOUNTER ||--o{ SERVICE_REQUEST : requests
  ENCOUNTER ||--o{ MEDICATION_REQUEST : prescribes
  FACILITY_PATIENT ||--o{ RESPONSIBILITY_SCOPE : accountable
  RESPONSIBILITY_SCOPE ||--o{ TASK : owns
  MEDICATION_REQUEST ||--o{ DISPENSE_ALLOCATION : authorizes
  DISPENSE_ALLOCATION ||--o{ MEDICATION_DISPENSE : supplies
  MEDICATION_REQUEST ||--o{ MEDICATION_ADMINISTRATION : administers
  SERVICE_REQUEST ||--o{ SPECIMEN : collects
  SERVICE_REQUEST ||--o{ DIAGNOSTIC_REPORT : reports
  DIAGNOSTIC_REPORT ||--o{ RESULT_REVIEW : closes
```

This is a conceptual model, not a complete migration. Optional encounter context is allowed for longitudinal care/independent pharmacy, with an explicit clinical basis. A native facility prescription requires its configured encounter/context; the API cannot attach a different patient's visit.

### Keys, identifiers and temporal facts

- Generate stable opaque UUIDs client-side where offline drafts need them. Use `(origin_authority, resource_type, resource_id)` for exchanged resource identity. A UUID match without origin/patient validation is insufficient.
- Clinical tables carry `tenant_id`, `facility_id`, `patient_id` where relevant and independent `actor_id`, `practitioner_role_id`, source and version. Tenant DB placement and row checks both apply. Cross-patient association constraints use composite foreign keys, e.g. `(tenant_id, patient_id, visit_id)` against a unique Visit tuple; do not repeat the current HMS FK-free model.
- Local identifiers use issuer + type + value + active interval, with facility-scoped MRN uniqueness. Temporary MRNs include a device/site namespace; later permanent MRN is another identifier, not replacement of history.
- Store effective time, entered/recorded time, server receipt time and time uncertainty where applicable; audit uses trusted receipt/commit time. A historical measurement's effective time may precede entry. Never make client clock determine exclusive ownership.
- Store exact decimal clinical quantities and explicit units/pack conversions. Stock counted in indivisible units uses constrained integer quantity. Money uses bounded integer minor units plus currency exponent metadata, never floats. Cross-currency totals require an explicit exchange policy and are disabled initially.
- Relational columns represent patient/order/owner/status/time/quantity invariants. JSONB is for versioned form responses, structured draft payloads and snapshots; it does not replace foreign keys or queryable critical facts.
- Signed notes/orders/reports have append-only version tables. Amendment/retraction is a separate signed relation. Clinical deletion/retention is controlled and audited separately from an ordinary CRUD delete.
- OrganizationalUnit parentage has tenant/facility constraints and cycle prevention. Structural team is a unit type; operational team and patient CareTeam are separate entities with dated memberships.
- Identity merge/split stores reviewed case, original IDs, redirects and affected links. Original clinical facts retain their recorded subject; corrected clinical views show an audited attribution overlay, and downstream exports receive correction events. Ambiguous identity never enters AI context as a definitive link.

### PostgreSQL enforcement and query discipline

Use separate per-tenant credentials, bounded connection pools and a tenant router derived from verified membership/authority. Runtime roles are non-owner and lack superuser/BYPASSRLS privileges. Within multi-facility tenant DBs, RLS guards tenant/facility scope with transaction-local trusted context; application policy adds patient relationship, privilege, purpose and field sensitivity. RLS is defense in depth, not the clinical policy engine. Owner/BYPASSRLS exceptions require explicit handling and tests. [PostgreSQL RLS documentation](https://www.postgresql.org/docs/16/ddl-rowsecurity.html).

Only trusted service code sets database session context; request headers cannot supply it verbatim. `SET LOCAL` and pool reset tests prevent context surviving checkout. A background job receives its own tenant/facility/purpose scope; there is no default unrestricted worker policy.

Critical constraints: positive/nonnegative quantities; reservations no greater than allocatable stock; unique command receipt per actor/authority/operation/key; unique source event/version; one active exclusive scope interval; no overlapping occupied bed interval; appointment resource interval/capacity protection; patient-context composite FKs; no mutation of finalized versions. Cross-row totals need a lock-protected ledger/transaction, not a misleading row-only CHECK. [PostgreSQL constraints](https://www.postgresql.org/docs/16/ddl-constraints.html).

Optimistic revisions protect ordinary drafts/configuration. Row locks protect stock/request balances, capacity and responsibility transitions. Acquire aggregate locks in the documented order, keep transactions short and do not call a model, KMS, broker or partner while holding domain locks. Serialization/deadlock retry reuses the command ID and is bounded. [PostgreSQL locking](https://www.postgresql.org/docs/16/explicit-locking.html).

Index the scoped access paths: active work `(facility, owner/service, state, priority, due_at, id)`; timeline `(patient, effective_at, id)`; encounter/version tuples; batch `(product, usable_state, expiry, id)`; pending outbox/job deadlines. Index FK columns explicitly. Keyset pagination with complete sort tuple and optional snapshot watermark replaces bounded first-page joins. Safety-critical queues include a direct durable overdue query even if a convenience projection lags.

Default database-per-tenant isolation costs migration fleet and connection capacity. Use bounded idle-evicting pools, a per-cell connection budget, migration registry/checksums, canary tenant migration and tenant-targeted restore drills. A group shares a data tenant only when its approved organization/region boundary allows it; separate legal/residency scopes use separate tenants under the same network organization. Cross-tenant access always uses authorized interfaces.

## 6. Transaction model, workflow and durable events

Domain state machines and durable timers live in PostgreSQL. Redis accelerates sessions, rate limits and short-lived projections; losing Redis does not erase queues, owners or acknowledgements. A workflow definition references typed reviewed commands, guards and permitted transitions; customer configuration cannot inject Python/SQL/javascript. No external workflow platform is needed for the first release (D07, D25).

Every command runs the following shape:

1. Authenticate actor; resolve authority, membership, role, patient relationship/purpose and current policy.
2. Look up existing command receipt; same key/different payload is a conflict. Reauthorize before disclosing an old receipt.
3. Begin a short unit of work, lock/version-check relevant resources, enforce scope/patient/clinical invariants and fresh authoritative eligibility as needed.
4. Write domain state, audit/provenance, required owned work/timers and publication intent atomically; save the operation result receipt.
5. Commit. Return authoritative success/version and asynchronous delivery status. Failure before commit leaves no clinical effect.

Global role/credential checks are fetched before the transaction with a short-lived signed eligibility assertion bound to action/context/version/expiry. Local privileges/revocations are rechecked under the tenant's transaction. Define the credential-status decision's linearization point and allowed assertion age in the approved policy; high-risk actions with missing/expired evidence fail closed. Do not claim instantaneous global revocation in a disconnected edge.

The outbox retains the **same event ID across every retry**. This requires qualifying the shared outbox: current `backend/shared/shared/events/outbox.py` constructs a new `DomainEvent` at drain time, so it cannot be adopted unchanged as the identity guarantee. Preserve the atomic enqueue interface; add persisted envelope/ID, tenant/authority/aggregate version, leased publication and durable publisher confirmation semantics. Use the existing PMS claim → release transaction → network send → lease-token finish pattern instead of holding clinical locks during I/O.

RabbitMQ delivery is **at least once**. Each consumer stores an inbox receipt with its domain/projection update in one transaction; duplicates return the stored result. No exactly-once physical-action claim. Ordering is per aggregate/authority version, not global. A missing version triggers reconciliation; an older event cannot resurrect cancelled/retracted/revoked state. Full snapshots need explicit monotonic version rules; incremental events buffer gaps. Poison events retain redacted error, quarantine owner and replay evidence.

Publication intent can exist while notification/bridge delivery is down. The clinical UI distinguishes “recorded locally”, “awaiting delivery”, “accepted by recipient” and “requires reconciliation”. Broker failure produces backlog alarms, not a misleading clinical failure after a committed write. Critical-result escalation timers execute against local authoritative work; broker/push outage exposes a fallback contact/manual acknowledgement workflow.

## 7. Patient flow and shared staff experience

Arrival atomically creates/reuses Visit, arrival record and initial queue activity. Triage observations append to the chart and reference intake/form version. Routing creates activity/queue/task, resolves a service and eligible available role, then assigns the relevant responsibility. A routing change affects the selected branch, not every patient's service activity.

Visit records care-flow/disposition and can outlive one encounter. Encounter records clinical interaction and participants. A lab activity can remain pending after doctor consultation ends. At closure/discharge, remaining work is explicitly kept by the service or handed off with acknowledgement; it does not disappear when the visit becomes completed.

```mermaid
sequenceDiagram
  participant Desk as Front desk
  participant Core as Clinical core
  participant Nurse as Nursing workspace
  participant Doctor as Doctor workspace
  participant Work as Durable work/timers
  Desk->>Core: Start arrival (command ID, local patient)
  Core->>Core: Commit visit + queue + receipt + outbox
  Nurse->>Core: Record intake observations and reviewed triage
  Core->>Core: Commit observation versions + route + service responsibility
  Core-->>Doctor: Scoped patient context and assigned work
  Doctor->>Core: Review/sign encounter outcome
  Core->>Work: Commit pending-result/follow-up owners
  Core-->>Desk: Disposition and continuing-work status
```

### Frontend architecture

One responsive staff shell contains active organization/facility/role/patient header, identity certainty, safety alerts, authorized summary/timeline, My Clinical Work and workspace navigation. Modules render commands over a shared typed context; they do not maintain separate patient truths. Backend supplies display identities, allowed actions and denial/staleness reasons. UI capabilities aid navigation but never authorize API execution.

Doctor, nurse, pharmacy, lab, care-coordination, front-desk, records and operations workspaces share patient selection with role-specific disclosure. Switching role/facility/patient aborts pending fetch/SSE, invalidates query caches, clears context-bound AI working state, and quarantines saved drafts under their original identity. A draft from patient A cannot be applied to patient B. Show unsynced/unsigned work before closing or switching; allow safe recovery from its own scoped draft list.

Use the established portal BFF package after qualification: HttpOnly secure cookies, CSRF/origin checks, server-held tokens, refresh CAS/leases, scoped upstream routing. Redis session failure denies cloud authentication rather than exposing tokens; managed edge sessions are a separate enrolled local mechanism. No raw JWT or PHI in analytics/browser error logs.

Event updates use scoped SSE with resume cursor, bounded replay and polling fallback. A reconnect refetches current version; it does not imply replayed notifications are current tasks. Push previews are generic; acknowledgement requires an authenticated clinical command. Prioritize exceptions while preserving unreviewed-result counts. Workspace tests use real role journeys, keyboard access, scanning, slow network and context switches, not just screenshot parity.

Unmanaged browsers do not persist patient caches. Selected offline drafts/read snapshots are permitted only on approved managed staff devices with encrypted storage, explicit unlock/key lifecycle and expiry. Browser storage is not a substitute for the managed edge profile needed for sustained clinic operation.

## 8. Prescribing, signing and pharmacy correctness

### Signing boundary

Manual and AI-assisted actions use the same professional signing command. A signing intent freezes a reviewed draft/version and captures actor/role/patient, content digest, required evidence/policy versions, challenge and expiry. Key service invocation happens outside domain locks. Finalization rechecks intent, content hash, current authority and safety context, then atomically issues the immutable version, ledger and outbox. Failure/staleness leaves an unissued intent for correction; it never publishes a partially signed clinical action.

A tenant/edge HSM/KMS signature seals institutional evidence of authenticated professional attestation. It is not described as possession of the clinician's personal private key. Portable artifacts include issuer, content/version hash, attestation, key ID/trust chain and verification/status endpoint. An independently trusted signature method is added when the approved jurisdiction/partner contract requires it. Historical trust/revocation/compromise intervals remain available. **Legal sufficiency requires separate approval.** [FHIR Provenance](https://hl7.org/fhir/R4/provenance.html) supplies an exchange representation; it does not confer legal validity (D12).

Medication safety records medication/ingredient mapping, patient snapshot references, approved knowledge/rule release and decision/override evidence. An unavailable DDI source must appear as unavailable, not “no interaction”. A patient's new allergy or request amendment invalidates stale acceptance. No dose, critical threshold or permitted override is invented by this document.

### Native internal pharmacy

When prescribing and pharmacy share the same FacilityOS tenant authority, dispense commits reviewed prescription version + remaining/refill ledger + usable product/batch allocation + stock movement + MedicationDispense + sale/correction facts + receipt/outbox in one transaction. All stock writers take parent product/batch locks in stable order, retaining PMS's useful FEFO/quote behavior. A review decision is bound to the exact prescription and safety-context versions; it is reevaluated when those change.

The canonical prescription is not a pharmacy Product SKU. An approved product mapping includes ingredient/form/strength/unit equivalence; substitution requires the authorized decision and patient/prescriber workflow where policy demands it. Expired, quarantined, recalled or ambiguous stock is not allocatable. Patient collection and shipment require independent fulfillment evidence.

### Connected independent pharmacy and multiple recipients

An external PMS retains its inventory database. The issuing medication authority owns a global **DispenseAllocation** ledger. Without it, two pharmacies could each supply the full remaining quantity. Grant capacity subtracts finalized supply and all outstanding allocations; the issuer allocates exact line/unit/refill quantities to one certified pharmacy and request version under a lock. Product/batch reservation stays with that pharmacy.

The external supply protocol is a saga:

1. Pharmacy authenticates request/patient and persists clinical review.
2. Issuer reserves allocation against remaining authority; duplicate allocation command returns the same grant.
3. Pharmacy prepares usable local stock and durable intended supply attempt; no patient is told it is supplied yet.
4. Immediately before supply, pharmacy requests issuer's final authorization for that attempt. Issuer serializes this with cancellation and consumes the authorized quantity once. It returns a receipt tied to grant, pharmacy, request version and attempt.
5. Pharmacy records supply/stock/sale atomically in its own DB, then sends physical-supply evidence. A crash or lost response exposes **authorized, supply outcome uncertain**, requiring pharmacy reconciliation before a replacement allocation.

Cancellation before step 4 blocks final authorization. Cancellation after step 4 blocks further authorization and creates urgent reconciliation/recall work for that in-progress attempt; it cannot reverse physical supply by deleting a row. The final authorization is an action commitment with a short permitted execution window defined by reviewed policy. Outcome reconciliation distinguishes supplied, not supplied, partially supplied and uncertain. Unused allocation is released only with verifiable never-used/cancelled evidence and fencing, not merely because a timer expired. This sacrifices some availability to prevent duplicate supply.

External connected e-prescription supply is **online-authority required initially**. An offline third-party PMS cannot guarantee awareness of an issuer's recent withdrawal. Native enrolled edge prescribing/pharmacy can operate locally under the same qualified authority. Other offline manual supply belongs to an approved downtime protocol and explicit subsequent reconciliation; it is not silently treated as certified electronic supply.

Repeats have explicit number/quantity/effective interval/remaining balances at the issuer. Dispense returns distinguish never-collected stock from patient-returned stock; returned items enter quarantine unless approved release inspection allows restocking. Clinical history retains prior supply even when finance has a credit/refund. Restoring prescribing quantity requires an explicit qualified never-supplied correction, not a refund alone.

Keep FHIR request and supply distinct: [MedicationRequest](https://hl7.org/fhir/R4/medicationrequest.html), [MedicationDispense](https://hl7.org/fhir/R4/medicationdispense.html). Administration/statement remain separate clinical concepts and have their own evidence.

## 9. Diagnostics and result accountability

Native specimen workflow binds order/patient/identifiers/collection/accession, with verified laboratory role and correct units/method/reference context. External LIS import authenticates source, terminology mapping, patient match, status and correction semantics; “final” is accepted only for a certified source profile.

Finalizing a native report commits verified observation/report versions, ResultReview ownership, critical-rule result, acknowledgement deadline/escalation schedule and outbox together. Receiving an external final report commits its source-linked copy and owned review work in one local transaction. Thus broker failure cannot prevent creation of the local clinical obligation.

ResultReview owns report version, responsible care scope/service, resolved recipient, urgency, due/ack times, action task refs and clinical resolution. Notification sent, delivered, read, acknowledged and clinically resolved are distinct. An acknowledgement can accept review responsibility but cannot close required treatment/follow-up without evidence or permitted no-action rationale.

Coverage changes reroute the open obligation without erasing its original owner/history. Timer workers claim due jobs with leases; unique `(review_id, escalation_stage, policy_version)` prevents duplicate stage creation. Two workers can send duplicate external notifications; clinical acknowledgement remains idempotent. If nobody is eligible, the work stays in a visible service exception queue, escalates to configured clinical lead and uses fallback contact procedure. No invented default critical timers.

Amended reports link prior versions, re-run approved critical rules and create/reopen review work when prior decisions may change. Old notification acknowledgement does not acknowledge the amendment. Discharge and transfer include named pending-result responsibilities. Imaging reports use this same closure mechanism with qualified report/study links.

## 10. Responsibility, consultation and transfer protocol

**ResponsibilityScope** records patient, episode/visit/clinical context, scope type/service, accountable team/service/person, interval, coverage policy and active version. Scope exclusivity is defined per care context/service, not global patient ownership. Primary/nursing/medication/specialty scopes can coexist.

Within one tenant authority, receiving handoff acceptance and atomic old-scope end/new-scope start occur in one transaction with version/interval constraints. A consult grants scoped participation and care-team membership; it does not change primary scope. Duty coverage determines the current actor, while the service remains accountable if a named clinician is absent. Shift handoff requires open-task inventory and receiving acknowledgement; silent reassignment is insufficient.

Between separate authorities, exact simultaneous ownership changes are impossible during partitions. Favor a temporary **overlap** of documented responsibilities over a responsibility vacuum:

1. Sender signs a scoped transfer package identifying pending work and retains its sending responsibilities.
2. Receiver accepts destination/capacity and proposed scope but this is not yet sender release.
3. After actual arrival/handoff, receiver commits receiving clinical responsibility locally and a signed **ReceivingResponsibilityReceipt**, including patient link, scope, boundary time, sender package version and epoch.
4. Sender validates the receipt and explicitly retires only the accepted scopes, retaining any pending-result/follow-up obligations not accepted.
5. Coordinator marks administrative closure only after both receipts; uncertain delivery retries/reconciles with the same IDs. Receiver's care does not wait for sender's network response.

After step 3 during a network failure, sender records “receiving care started; sender release pending” when evidence arrives; continued sending coordination is safe documented overlap. Never claim a database-held sender can physically care for an already departed patient: transport/escort accountability and receiving/emergency contact are explicit during transit. A decline, timeout or redirect keeps the original scope and creates escalation work.

Emergency transfer uses identity/condition/reason/vitals/interventions/allergies/critical medications/needed capability/contact as a manual minimum. The full AI draft is optional and runs later. External facilities without APIs use witnessed call/read-back/arrival evidence under approved policy; the system labels that evidence as manual and queues completion, not fabricated connected acceptance.

## 11. Clinical AI and knowledge architecture

Reuse the existing Agent Runtime/MIL ownership and validated output gate. Add a FacilityContextProvider and scoped typed facility tools; reuse approved terminology/releases/DDI/lab rule ports. Native EHR snapshot and facility chart are independent origin records, assembled into an **AuthorizedClinicalSnapshot** carrying source versions, certainty, effective time, sensitivity and authorized scope. Contradictory facts remain visible rather than merged by model confidence.

The context builder reads only allowed fields from the authoritative core/EHR interfaces. External text, scans, audio transcripts and patient messages are untrusted content, unable to change tools/policy. Session is bound to actor, active role, tenant/facility, patient, clinical mode and purpose; switch or revocation invalidates reuse. General medical reference mode contains no patient facts.

```mermaid
flowchart LR
  Context[Authorized versioned clinical snapshot] --> Gate[Feature and safety gate]
  Knowledge[Approved pinned knowledge release] --> Gate
  Gate --> Runtime[Existing governed Agent Runtime]
  Runtime --> Verify[Claim and action validation]
  Verify --> Draft[Visible typed draft / proposal]
  Draft --> Review[Professional review and edits]
  Review --> Core[Fresh core validation and signing]
```

Clinical segments leave the runtime only after required support/effective/jurisdiction/licence checks. Model-selected labels cannot reduce risk classification. Proposal stores payload schema version, context resource versions, knowledge/rule/policy versions, support refs, safety decision, intended-use feature, permitted actor role, expiry and content hash. Accepting a proposal creates a professional-owned draft or signing intent; it never substitutes for sign/finalize. Reauthorization and current-data safety checks happen at execution. An accepted proposal is consumed once by a command receipt; stale/rejected/superseded proposals cannot run.

The AI credential lacks sign/issue/dispense/administer/transfer-release/payment permissions. Tools can read scoped context and draft; deterministic commands enforce professional authority outside model control. Analytics tools expose curated approved metrics only, not arbitrary SQL. Audit stores reproducible input/source/model/prompt/policy versions and structured decisions; no private chain-of-thought or unnecessary raw PHI in telemetry.

Feature enablement is the intersection of global approval, jurisdiction approval, tenant policy, role privilege, knowledge/provider availability and patient disclosure. Current inform-only approval does not enable differential/treatment support by implication. Platform and tenant kill switches disable individual features, autonomy or providers immediately on connected paths. An offline edge follows signed lease/revocation limits and cannot promise instantaneous cloud kill-switch receipt. Manual chart, note, local reviewed orders and qualified local dispensing remain available when AI is disabled.

No clinical thresholds are encoded by this architecture. WHO's [SMART Guidelines](https://www.who.int/teams/digital-health-and-innovation/smart-guidelines) provide an adaptation approach, not authorization to apply a particular pathway. Ghana FDA's [SaMD guideline](https://fdaghana.gov.gh/wp-content/uploads/2024/09/GUIDELINE-FOR-REGISTRATION-OF-SOFTWARE-AS-MEDICAL-DEVICE.pdf) is a governance input; feature classification and permitted intended use need competent review.

## 12. Security, disclosure and consent boundaries

Authentication supports OIDC/MFA and the existing platform auth transition. Gateway and core independently verify audience/issuer/signature/expiry. Server scopes tenant routing from current membership; user-supplied facility/patient/role IDs must match allowed context. Privileged administrators cannot obtain clinical privileges by editing their own role or a credential mirror.

Authorization inputs: actor account/session, practitioner identity, current role and credential, local clinical privilege, facility/service, care relationship/accepted participation, purpose, resource sensitivity, active workflow, policy/evidence versions and any necessary platform disclosure/delegated-care context. Field minimization occurs before queries/projection/export/AI, not by hiding fields after retrieval in the UI.

Use local care authority for local patients and the facility's legally permitted chart. Access to MedAPP-held patient/dependent records invokes ADR 0027's live authority. If that service fails, remote disclosure/delegated access fails closed; an eligible practitioner can still use the independently authorized facility chart. Linking a patient does not make all platform history local. There is no cached positive grant that reopens revoked family access.

Break-glass is time-bound eligible-clinical access to the reviewed emergency subset, with reason, incident/review work and immutable audit. It cannot override a missing licence or automatically create remote guardian/insurer access. Clinical consent (procedure/blood/recording/care preferences) and data release authorization have separate objects and checks.

Document upload has bounded media validation, malware/quarantine inspection, digest and patient/source binding. Download resolves scoped authorization at request time; signed URLs are short-lived and bounded to one object/version. Never include durable public links in notifications. An already downloaded file cannot be remotely undownloaded; expiry/minimization/managed-device controls limit future exposure.

KMS/envelope encryption, secret manager references, workload identity, private service/database networks and regional buckets align with existing infrastructure patterns. Clinical staff and privileged administrators have separate duties; migrations/key management use separate roles. Audit of denied reads, cross-tenant attempts, signing, override, export, correction, break-glass and secret/authority changes is mandatory. Clinical payloads do not enter generic bus topics, metrics labels or public logs; recipient-specific queues and minimized resource refs protect distribution.

Financial/commercial entitlements can control optional product features. They cannot grant clinical authority, expose another patient's record, or remove emergency/downtime procedures by accident. Selecting or integrating a payment provider remains a separate decision.

## 13. Interoperability, continuity and ownership routing

The Integration Gateway routes the canonical interface to a native core or qualified external owner per capability. It supports FHIR **R4 4.0.1 as the first explicit exchange baseline**, then negotiated R4B/R5 profiles when actual partners require them. R4 selection is a compatibility starting point, not a claim of universal partner compatibility. Native domain concepts are FHIR-aligned rather than opaque FHIR JSON as the sole write model. [FHIR Encounter](https://hl7.org/fhir/R4/encounter.html) and [Task](https://hl7.org/fhir/R4/task.html) preserve the encounter/owned-work distinction.

A connector manifest specifies capability/direction, source authority, protocol/profile/version, identity and terminology mappings, auth/secret/certificate refs, timeout/rate limit, freshness threshold, retry/status-lookup semantics, known-loss behavior and certification evidence. Capability activation needs actual contract and workflow acceptance. SMART OAuth launch, selected HL7 messages, DICOMweb and national adapters are separately negotiated capabilities; do not substitute a development-build spec for a pinned accepted profile.

Inbound: authenticate/signature/replay check → validate version/profile → persist receipt/raw restricted reference → map identifiers/codes → verify patient/eligibility/source status → typed command or quarantine. Unknown codes/ambiguous patients do not become definitive clinical facts. Use separate technical reception and domain acceptance receipts; partners can query an uncertain operation. Egress validates recipient, current disclosure, minimized payload and latest source version on every retry; stale grants do not authorize release.

MedAPP bridge maintains delivery receipts per destination and source/version. EHR receives origin facts; Health Memory records authorized clinical events; Care Journey creates idempotent continuing work. A dispense event updates supply truth without inventing administration/adherence or courier dispatch. Correction/withdrawal and identity-link revocation use tombstones/versioned supersession; old replay cannot resurrect them. Backfill after linking is an explicit reviewed disclosure job with deduplication, not automatic full-chart transfer.

Global control plane contains tenant routing, deployment versions, capability/authority manifest, service public metadata, certificate refs and health without routine patient facts. Regional data planes contain clinical PHI, private verification, bridge/mapping stores and regional AI working context. Exact GCP region is selected from approved law/contracts and available services; no unsupported promise of Ghana residency is made.

**Authority changes** use a new monotonically increasing epoch: freeze old writes → settle/reconcile open commands/allocations/outbox → export and validate → activate new authority → publish routing epoch → fence old write credentials → verify owner lookup and replay behavior. Cloud and edge never both auto-promote on missed heartbeats. An isolated old authority cannot be assumed stopped; promotion requires fencing evidence or stays blocked. Interfacility transfer exchanges care responsibility but does not move or overwrite an originating signed chart.

## 14. Offline and edge operating model

Choose two explicit modes rather than vague offline-first marketing (D18–D20):

**Cloud-authoritative:** facility browsers use core online. Approved managed devices can append queued observations/drafts with actor/device provenance. Final signing, shared capacity/stock, cross-facility changes and regulated external transactions require reachable authority. Internet outage uses configured minimal cached read/draft and manual downtime procedure.

**Edge-authoritative:** a qualified facility partition runs the same core/domain/worker code, local PostgreSQL and documents on managed LAN with enrolled identity, local policy snapshots, signing capability and backups. Its clinical aggregates/stock are written only there. Cloud hosts routing and authorized asynchronously updated projections. WAN outage does not create a cloud writer. Local LAN/power/hardware failure uses paper/downtime capture and reconciliation; edge operation requires UPS/device/backup/support acceptance, not just a container.

For the first edge pilot, one facility data partition has one authority. Multi-site organizations can route each approved partition independently; cross-partition visits/referrals/stock are distributed protocols, never local transactions across two databases. A patient's local facility record remains facility-originated even if linked to another site. Cross-site enterprise chart projections need explicit access and freshness.

| Operation | Disconnected cloud client | Qualified local edge without WAN |
| --- | --- | --- |
| Authorized cached chart subset | Managed device, expiry and provenance only | Local authoritative chart; external imported subset retains approved lease limits |
| Patient registration/vitals | Provisional register/append commands, reviewed collisions on sync | Local durable registration/observations with temporary-identifier namespace |
| Notes/forms/prescription draft | Encrypted context-bound draft | Local draft; qualified signing if current local eligibility/policy/key permits |
| Native internal dispense/eMAR | Draft/manual downtime; no independent stock/request authority | Local atomic authority and recorded patient verification; safety eligibility limits apply |
| Cross-facility booking/stock/payment/insurance | Online required; no success guess | Online remote authority required |
| Identity merge, remote MedAPP grant/disclosure | Online/review required | Local matching candidates only; remote delegated access/disclosure unavailable |
| Transfer/critical result | Local manual escalation/call evidence, reconcile | Local owned tasks/timers; remote contact requires explicit manual evidence |
| AI needing cloud/expired grounding | Disabled/degraded | Disabled unless separately approved local provider/knowledge profile exists |

OfflineCommand includes command ID/schema, authority/epoch, tenant/facility, actor/role/device, patient/context, original resource versions, locally signed policy/eligibility evidence, local/effective time, monotonic device sequence and sync state. Commands are appended durably before the client says “saved on device”; final acceptance is separate. On sync, reauthorize, validate original evidence and current policy, deduplicate, classify conflict and return individual receipts. Late observation capture can be retained as provenance-qualified evidence after staff suspension; it does not execute a new privileged action.

Conflict policies: append observations after duplicate detection; retain both draft branches for review; amendments never overwrite signed source; authoritative appointment/stock/order balances reject stale independent writes; identity collisions/manual merges require reviewed cases; physical administration/supply uncertainty blocks automatic repetition until witnessed reconciliation. Clock drift cannot order exclusive state; authority version and device sequence do.

Remote revocation cannot instantly reach a disconnected device. Offline eligibility/cache leases have reviewed maximum age, scope and expiry; high-risk actions stop or enter approved manual downtime when those limits expire. Local staff termination revokes local sessions immediately, while cloud/global suspension may be delayed until receipt or lease expiry. Acceptance must include this limitation and loss/theft controls. Unreviewed lease policy means no enabled offline privileged action.

Recovery is a workflow: enter RECOVERY → ingest local/manual logs and commands → resolve identity/patient/date/quantity/capacity conflicts → reconcile physical supply/administration and outstanding work → validate journal/event coverage → renew policy/credentials → clinical lead accepts return to NORMAL. A successful bulk HTTP upload is not recovery completion.

## 15. Reliability, scaling and operations

### Dependency failure behavior

| Failure | Safe behavior | Required operator visibility |
| --- | --- | --- |
| LLM/AI runtime | Manual care continues; drafts marked unavailable | Feature/provider health and retry controls |
| MIL/expired knowledge or DDI | High-risk AI/safety-dependent actions stop or use reviewed manual policy; never “no risk” by default | Missing source/age and required reviewer |
| User/family authority | No remote platform/delegated disclosure; authorized local care continues | Scope denial and service health |
| Network credential service | Bound eligibility assertion/edge lease; expiry blocks dependent privileged actions | Credential freshness and unresolved review |
| Redis | Cloud session reauthentication/failure; clinical facts/timers remain in PG | Session outage; durable work reachable by approved fallback |
| RabbitMQ/notification provider | Commit local care/outbox; owned critical work/timer remains; manual contact fallback | Backlog age, critical undelivered acknowledgements |
| External booking/dispense response timeout | Unknown/pending; query same operation ID; no blind new command | Reconciliation queue and owner |
| Tenant database | Fail affected authority's writes; do not promote cloud/edge automatically | Tenant incident/downtime mode, recovery owner |
| KMS/signature service | Keep frozen unissued intent; manual unsigned documentation available | Signing backlog and expiry; no falsely issued request |
| Edge clock/disk/power failure | Halt unsafe finalization, preserve uncertainty, use approved downtime | Disk space/UPS/clock alerts and reconciliation log |

### Proposed measurable engineering budgets

Numbers are **design targets to test**, not measured service performance or clinical timers.

| Item | Initial target and measurement |
| --- | --- |
| W1 facility workload | 25 logged-in staff, 12 active, 300 visits/day; sustained 5 writes/s + 25 reads/s; 60-second burst 20 writes/s + 100 reads/s; realistic observation/order mix |
| W2 regional cell workload | Initial planning ceiling 25 W1 facilities / 300 active users; test 100 writes/s + 500 reads/s and 2× burst; admit fewer tenants if budgets fail |
| Manual chart/API latency | p95 < 1 s for scoped chart/command server path at W1; p99 < 2 s; slow-link device timings separately measured |
| Clinical authority availability | Proposed 99.9% monthly cloud API availability; scheduled maintenance counts unless contract explicitly defines otherwise |
| Bridge freshness | p95 < 60 s while all required dependencies are healthy; exact delivery age visible during outage; no hard critical-clinical guarantee from this budget |
| Critical work scheduling | Durable timer lag ≤ 5 s in load/fault tests; actual urgency/ack/escalation deadlines are reviewed clinical policy |
| Database connections | Reserve 30% instance budget for workers/migrations/admin; total per-pod/per-tenant pools admitted within remaining ceiling; idle eviction; verify no state leakage |
| Cloud DR | Proposed RPO ≤ 5 min, RTO ≤ 4 h for regional restore; prove actual managed backup/WAL/object/key restoration, no assumption from IaC |
| Edge DR | Proposed RPO ≤ 15 min, RTO ≤ 2 h with qualified local encrypted backup and replacement hardware; WAN projection lag does not provide local recovery |
| Outage acceptance | 24-hour WAN outage + restart/recovery drill for edge profile; lease expiry exercises manual downtime, rather than pretending credentials stay fresh |

Storage planning example: 300 visits/day × 365 × 100 KB of structured record/version/audit per visit ≈ 11 GB/year/facility before indexes/replicas. If 40% produce a 1 MB document, add ≈ 44 GB/year; audio and imaging are additional explicitly budgeted services. At 25 facilities this assumption is ≈ 1.4 TB/year before indexes/backups. Measure actual volume/compression/retention before procurement; do not use estimates as a guaranteed bill.

Regional cells isolate admitted tenant populations with explicit database/key/queue capacity. Horizontal scale stateless APIs; scale workers by aged backlog, not merely message count; protect signing/stock/critical-timer lanes from analytics/bulk import. Tenant fair-use quotas avoid one import monopolizing the cell. Chart/work queries read from authoritative PG for safety-critical writes; read replicas/projections show lag and never adjudicate quantities/authority.

Observe tenant/authority health, command latency/rejected conflicts, denied access, outbox/inbox age/gaps, uncertain physical actions, ownerless-work exceptions, signing/verification freshness, critical acknowledgement/escalation, edge disk/lease/sequence backlog and projection age. Use bounded non-PHI labels; identifiable audit is in restricted regional storage. Definition/version of every adoption indicator stays with the metric.

Back up tenant DBs, origin artifacts, private evidence, policy releases, audit checkpoints, mappings/receipts and keys/restore access together. Restore tests cover a single tenant without neighboring tenant exposure, objects matching hashes and no replayed charge/dispense/task duplication. Freeze side-effect egress after restore until operation ledger reconciliation. Backup existence is not restoration evidence.

## 16. Advanced clinical pack contracts

Advanced capabilities remain in the target and share the same primitives. A pack adds owned subtype records, approved forms/workflows/rules and workspace surfaces; it cannot invent another patient, signature, medication or task ledger.

| Pack | Shared contracts used | Additional gate that prevents a superficial implementation |
| --- | --- | --- |
| Inpatient/ward/nursing/eMAR | Encounter, ResponsibilityScope, bed interval, MedicationRequest/Administration, observations/tasks | Bed conflicts, signed order changes, bedside ID, held/refused/missed/PRN and pending-work discharge |
| Emergency/deterioration | Rapid identity, approved observation scoring, priority route, escalation and transfer | Population-specific rule approval, stale/missing data, manual response during outage |
| IPC/AMS | Restricted infection facts, drug indication/review/culture task, knowledge release | Surveillance validation, isolation state, restricted-antimicrobial authorization and review closure |
| Transfusion | Blood product request adapter, consent, patient/product identity, administration/reaction observation | Crossmatch authority, chain of custody, bedside match and haemovigilance; all-or-disabled |
| Perioperative/anesthesia | ServiceRequest, schedule resources, consent, Procedure, observations, medication/blood, handoff | Time-out/counts/implants/specimens/PACU and postoperative responsibility |
| Maternity/newborn | EpisodeOfCare, distinct patient records/relationship, observations, emergency pathway | Independent newborn identity, mother-child linkage, population policy and postpartum/neonatal closure |
| Nutrition/allied health | Diet/service order, assessment/form, Goal/CarePlan/task, session/outcome | Reviewed therapeutic constraints and private downstream nutrition sharing |
| Immunization | Product/batch/expiry, administration, adverse-event/task and registry adapter | Series policy, stock exceptions, duplicate dose detection and export correction |
| HIM/coding | Signed versions, record deficiency/task, controlled correction/export/retention | Legal hold/retention approvals, qualified coding verification and audited release |
| Public health/devices | Approved indicator/export adapter; patient-device linkage/observation quality | Accepted recipient profile, correction/ack; no autonomous device control by imported data |
| Imaging/telemedicine | Order/report review, signed encounter and qualified provider adapters | Scoped study/media access and accepted real partner workflows |

These mappings cover F17–F38. Design a pack's detailed clinical rules and interface extension before enabling it. The common architecture is complete at the ownership/invariant level; it is not a fabricated implementation specification for devices or specialty clinical protocols we have not qualified.

## 17. Implementation boundaries and retirement destination

Target repository placement is `backend/services/facilityos_service`, `frontend/facilityos_web`, the provider/integration services and qualified shared packages. No files are created there in this task. Architecture owns dependency direction: API → application commands → domain policy/invariants → repository/adapters; clinical code does not import web/UI/model SDKs. AI uses typed APIs, not ORM access.

Build order follows [specification profiles](01_RECONCILED_SPECIFICATION.md) and [validation gates](05_VALIDATION_AND_MIGRATION.md): foundation/manual clinical journey → practitioner continuity → qualified pharmacy/results → clinic pilot → required edge/collaboration → hospital/specialty profiles. Network/integration capabilities can proceed independently behind their own acceptance gates. Neither existing engineering effort nor number of screens determines qualification.

Retire our HMS and PMS standalone applications **per facility after cutover acceptance**. Native pharmacy can reuse adapted PMS domain behavior within the core transaction boundary. Existing independent PMS stays authoritative behind its connector until migrated; mature external partners may stay external indefinitely. Historical archives, unresolved financial/clinical ledgers and reliable rollback/recovery remain required. Detailed ownership cutover and reconciliation are in the migration document.

The first implementation should be authorized only against a reviewed baseline of these documents and its enabled capability manifest. Open clinical/legal/vendor/pilot approvals are listed as actual release dependencies, not silently decided by engineering. Hosted/device/clinician acceptance, capacity benchmarks and production-cluster verification remain unperformed.
