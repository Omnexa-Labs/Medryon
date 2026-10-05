# FacilityOS implementation ledger — outpatient, workforce and structured chart

**2026-10-05 · Main repository checkout · `structured_outpatient_chart_v1` · engineering milestone, not a clinical release.**

The new [clinical core](../../../backend/services/facilityos_service/README.md) and [staff workspace](../../../frontend/facilityos_web/README.md) implement the manual-care journey and local facility/workforce administration under the [reconciled specification](01_RECONCILED_SPECIFICATION.md). The original sources and frozen baseline remain unchanged. [Implementation coverage](IMPLEMENTATION_COVERAGE.json) tracks all 46 requirement families separately from [design coverage](ARCHITECTURE_COVERAGE.json).

## Structured chart milestone

The [structured chart contract](08_STRUCTURED_OUTPATIENT_CHART.md) is implemented across separate domain, application, API, persistence and staff-feature modules:

- Manual allergies, reported medications, medical/surgical/family/social history, longitudinal problems and encounter diagnoses retain certainty, lifecycle status, source, effective/recorded times and author. Optional external codes remain explicitly unvalidated.
- Nursing can record unconfirmed reports; clinicians confirm/refute, document diagnoses and correct clinical evidence. Independent contradictory reports remain visible. Medication statements do not prescribe or dispense.
- Corrections append a uniquely linked successor with a mandatory reason. Entered-in-error preserves original content. Summary heads and cursor-paginated correction histories preserve provenance across local visits; old visit notes retain their original access rules.
- Per-visit section reviews distinguish reviewed, no current items reported and unable to review. They bind the exact fact IDs/hash and become stale after changes. A new fact or section review invalidates an outstanding frozen note review.
- The staff workspace shows an allergy summary, section review freshness, correction forms, author/source evidence and history. Lost scope removes writes; uncertain outcomes retain the shared exact request/key.
- Tenant migration `fos_tenant_0003` adds the five immutable evidence tables and a patient-context constraint. Existing notes and approved privilege lists survive the upgrade. New chart privileges require explicit approved administration; migration grants none.

These are engineering capabilities. F12 remains partial: approved terminology/mappings, sensitive segmentation, broader examination, longitudinal timeline/order links and representative-volume qualification remain open. Only the latest review per section/visit is projected; earlier reviews remain in immutable storage/audit and need a dedicated historical review viewer. Current summaries fail explicitly above 500 heads per section; existing visit/narrative projection pagination remains incomplete. No full FacilityOS gate or release profile is declared passed.

## Workforce administration milestone

The [workforce implementation contract](07_WORKFORCE_ADMINISTRATION.md) and backend/frontend now support:

- Operator bootstrap of a facility and initial administrator, followed by versioned facility details, units and services in the staff workspace.
- Invitations bound to an existing account, role and service; authenticated acceptance, expiry and revocation. Control grants are rebuilt from tenant-owned memberships, so a failed projection does not lose the invitation.
- Independent credential review against pinned-issuer Ed25519 evidence, with immutable normalized claims, key ID, assertion hash, reviewer, decision and private evidence reference. Local administrators cannot create eligibility or review their own subject.
- Credential-capped local privileges, time-bounded duty, leave, suspension and final termination. Nonrestrictive evidence renewal preserves the current shift without extending it.
- Immediate local authorization removal and durable service coverage; expiry sweeps run independently of broker delivery. Eligible successors explicitly accept open scope/tasks. Original unsigned notes remain marked interrupted; replacement documentation requires its own author/review/signature.
- Separate administration and credential-review screens, fresh onboarding/session state, staff/coverage/review pagination, configured service selection and local staff display names.

This qualifies local engineering workflows. Canonical Provider Network publication, actual issuer/account integrations, institutional policy/freshness approval and hosted/browser/clinical acceptance remain open. There is no outbound invitation email. Deep facility hierarchies, clinical routing/capacity, recurring duty and clinical escalation are later requirements.

## Executable journey

1. A registrar registers a local patient with facility MRN and explicit identity certainty; no MedAPP account or patient link is required.
2. Registration opens an outpatient visit and assigns an eligible clinician. Nursing records repeated manual observations; notes and drafts are excluded from nursing intake.
3. The responsible clinician opens a separate encounter, writes/saves a draft and reviews a frozen exact payload. Professional confirmation finalizes an institutional attestation only after current patient/chart, membership, responsibility, challenge and signing-authority checks.
4. Signed notes and observations remain append-only; corrections reference original records. PostgreSQL also rejects evidence update/delete/truncate at the database boundary.
5. Continuing work has a named owner, due time and completion evidence. Visit disposition requires signed encounters, no remaining unsigned drafts and retained ownership of required work.
6. An offered same-facility handoff retains the sender until acceptance. Scope and open-task ownership move atomically. Unsigned encounter documentation must be finalized before scope removal in this increment; completed tasks do not retain access. The sender loses the transferred chart and old receipt access; another visit on the same patient does not restore that receipt.
7. Each clinical effect commits its receipt, audit and stable event envelope in the same transaction. Delivery retries preserve the original event ID. A lost HTTP response uses the same command key/body, with live authorization before receipt disclosure.

Routes deliberately cover this manual journey only. AI, prescriptions, dispensing, results, billing and unsupported specialty actions have no new FacilityOS route. The existing HMS/PMS retain their current ownership; no legacy clinical data was migrated or system retired.

## Project boundaries

Domain records/policies do not import HTTP/ORM/vendor libraries. Application workflows depend on ports. Transport maps typed requests to workflows. Persistence, signatures, control grants and delivery are adapters wired by the composition root. Frontend business features are separated from workspace composition and server-only session/BFF code. The shared MedAPP portal session package is reused; there is no dependency from FacilityOS features into HMS or PMS features.

The service uses a separate control store and one clinical database per operator-configured authority. A patient/JWT/header cannot choose a database. Independent frozen Alembic branches require `store=control`/`control@head` versus `store=tenant`, authority selection and `tenant@head`. The default Helm service/worker/web replicas are zero and its automatic migration hook is disabled; deployment requires explicit provisioning and activation.

## Requirement-family coverage

**Partial means only the named behavior below exists. No family is fully done; no release profile or G01–G30 gate is declared passed in full.** Existing MedAPP/legacy functionality can be qualified and adopted in later increments; its existence does not fill this new core's gaps.

| Requirement | Status | Present behavior | Remaining functionality |
| --- | --- | --- | --- |
| F01 — Provider Network and participation | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F02 — Verification, eligibility and agreements | partial | Pinned-issuer signed eligibility verification, independent subject-separated credential review, immutable bounded claim/evidence snapshots, monotonic versions, expiry and local restriction enforcement. | Canonical Provider Network issuer/publication and live revocation integration, regional evidence upload/retrieval, facility agreements, and approved freshness/verification policies. |
| F03 — Organization, bootstrap and readiness | partial | Operator bootstrap, versioned facility/organization details and physical units/services, service activation guards, isolated stores and explicit upgrade/readiness. | Deep organizational hierarchies, care-node capacity/hours/routing, bulk onboarding validation, readiness simulations and provisioning control plane. |
| F04 — Workforce identity and professional authority | partial | Account-bound invitations and explicit acceptance/expiry, independent review, credential-capped privileges, leave/suspension/final termination, subject-level self-administration denial, fresh session membership state. | Canonical practitioner registry and cross-facility global authority, practitioner/profile matching, account lookup and invitation delivery integrations; hosted identity acceptance. |
| F05 — Teams, duty and coverage | partial | Bounded duty assignments, immediate expiry checks, independent durable expiry sweeps, revocation-to-service-coverage cases and explicit successor acceptance with atomic work transfer. | Structural/operational/patient CareTeams, recurring/on-call scheduling, escalation policies and acceptance, richer service inbox workflows. |
| F06 — Patient identity and controlled linking | partial | Local walk-in patient/MRN with identity certainty, independent of MedAPP login. | Reviewed linking/merging, identifier history, duplicate resolution and cross-origin identity. |
| F07 — Authorization, privacy and disclosure | partial | JWT session-bound opaque context, current membership, list/direct/receipt scope guards, read/write audit, private BFF. Shared/exclusive facility locking serializes local revocation with reads/writes; administration receives no chart access; clinical coverage reasons are minimized. Same-facility longitudinal structured facts require a current care relationship, without widening old-note access; chart review retries and receipts recheck section privileges. | Break-glass approval, sensitive segmentation, approved disclosure policies, retention and full authorization matrix. |
| F08 — Scheduling, availability and appointments | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F09 — Front door, arrival and visit | partial | Register local patient, create outpatient visit, assign eligible responsibility and persist receipt/event. | Appointments/check-in/priority queue, locations, routing/escalation and broader arrival channels. |
| F10 — Intake, triage and clinical routing | partial | Repeated manual observations with approved concept-unit pairs, fact times and linked corrections; nursing scope. Nursing observation access is constrained to the assigned service. Nursing captures unconfirmed allergy, medication and history reports with source and explicit section review; clinical confirmations cannot be overwritten by nursing. | Approved triage scoring/routing, complaint/duration and population-specific intake, risk escalation and service-specific protocols. |
| F11 — Responsibility and practitioner panels | partial | Distinct visit/encounter and active service responsibility, assigned panel, exact scope revocation and accepted transfer. | Parallel service panels, delegated CareTeams, consult participation and location/interval policies. |
| F12 — Structured clinical chart | partial | Typed allergies, medication statements/reconciliation, medical/surgical/family/social history, problems and encounter diagnoses; certainty/status/source/author/time/code provenance; append-only correction chains and entered-in-error markers; exact per-visit section reviews and stale-state detection; longitudinal local summary with paginated fact history. | Approved terminology and mappings, sensitive segmentation, comprehensive longitudinal timeline and large-chart/visit pagination, diagnostic/medication order links, broader structured examination and institutional clinical acceptance. |
| F13 — Documentation, signature and amendment | partial | Frozen exact-content review, challenge/hash, professional confirmation, authority/approval binding, immutable signed notes and linked amendments. Structured fact and review changes invalidate a frozen note review; corrections preserve original authorship and signed-note content. | Clinical/legal approval of signature scheme, key lifecycle, full document/version/template/retention governance and hosted signer qualification. |
| F14 — Orders and fulfillment | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F15 — Prescribing and medication safety | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F16 — Pharmacy operations and patient supply | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F17 — Nursing and medication administration | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F18 — Laboratory and closed-loop results | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F19 — Imaging and diagnostic integration | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F20 — Clinical collaboration and consults | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F21 — Tasks, care plans and continuing work | partial | Named continuing-care tasks, due date, completion evidence and visit completion requiring signed encounters and retained owners. | Durable timers/escalations, service inboxes, care-plan activities, dependency closure and broad reassignment/recall. |
| F22 — Referrals, handoffs and transfers | partial | Explicit same-facility offer/accept handoff keeps sender responsible until atomic scope/open-task transfer. Requires completed documentation before scope removal; completed tasks do not retain access. | External referral/transport/arrival protocols, cancellation/rejection/timeout, credential/location restriction matching and cross-origin receipt reconciliation. |
| F23 — Admission, bed management and discharge | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F24 — Emergency and acute care | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F25 — Positive identification and patient safety | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F26 — IPC and antimicrobial stewardship | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F27 — Deterioration and rapid response | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F28 — Transfusion | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F29 — Perioperative and anesthesia | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F30 — Maternal and newborn care | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F31 — Nutrition and allied health | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F32 — Immunization | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F33 — Medical devices | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F34 — Clinical consent and care preferences | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F35 — Record operations, coding and retention | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F36 — Public health and statutory reporting | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F37 — Clinical documents, forms and pathways | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F38 — Telemedicine | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F39 — Care billing, payments and claims | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F40 — MedAPP continuity bridge | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F41 — Clinical AI capabilities and workspaces | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F42 — AI grounding, safety and governance | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F43 — Interoperability and connected capability contracts | partial | Persisted minimal CloudEvent envelope, fixed event ID and restart-safe leased retries. | Consumer inboxes, qualified FHIR/HL7/terminology/lab/pharmacy/partner adapters and real broker crash qualification. |
| F44 — Offline, downtime and recovery | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F45 — Operational quality and adoption | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F46 — Platform operations, deployment and evolution | partial | Readiness, metrics/request IDs, bounded leased tenant pools, private responses, separate migrations, CI/registry/container/chart wiring. Populated v1-to-v2 upgrade, imported-configuration preservation, idempotent operator bootstrap, indexed and broker-independent workforce expiry. Additive v2-to-v3 upgrade preserves populated signed evidence and existing privileges; PostgreSQL freezes all five new evidence tables. | Representative load/restore/security testing, tenant provisioning control plane, multi-region fencing/fairness, operational dashboards and deployment acceptance. |

## Verification and its limits

| Check | Result | Scope |
| --- | --- | --- |
| Backend on PostgreSQL 16 (2026-10-05) | 54 passed | Full clinical/workforce suite plus four chart record types, linked/competing corrections, role/service/receipt revocation, cross-visit history without old-note disclosure, exact/stale section reviews, and populated v1-v2-v3 migrations with immutable evidence |
| Backend on SQLite (2026-10-05) | 49 passed, 5 skipped | Full functional suite; PostgreSQL-only races/migrations skipped |
| Frontend tests (2026-10-05) | 37 passed | Prior clinical/workforce/session flows plus chart forms, correction evidence, explicit negatives, stale review reset, nursing privileges, selected encounter, history pagination/revocation and exact BFF routes |
| Frontend TypeScript/ESLint | Passed | New workspace |
| Next.js production build | Passed | Without private demo environment; standalone output produced |
| Runtime npm audit (2026-10-04) | 0 vulnerabilities | Prior increment; dependency locks unchanged |
| Gateway regression suite (2026-10-04) | 76 passed | Existing gateway behavior after adding the FacilityOS prefix |
| Helm rendering tests (2026-10-04) | 5 passed | Default dev/staging/prod pause, explicit control branch and approved read-only API-only key mount |
| Migration orchestration tests (2026-10-04) | 6 passed | Explicit FacilityOS control branch and existing orchestration behavior |
| Service registry / Compose configuration (2026-10-04) | Passed | 23 backend services, unique ports; explicit FacilityOS profile |
| Design verifier | Passed | Frozen design/source hashes, mappings and local links; not runtime acceptance |
| Browser/visual journey | Pending | Saved origin permission has not been re-enabled; no rendered verification in this increment. A fresh six-role chart demo was migrated/seeded and API/web startup confirmed; the previous demo databases/private environment are preserved. Rendered verification is still pending. See [visual ledger](design/README.md) |
| Hosted identity/MFA/Redis, RabbitMQ failure/consumer journey, containers and live deployment | Pending | Mocked upstream/unit evidence does not qualify those systems |
| Physical/device, load/restore and clinical/legal acceptance | Not performed | Separate named acceptance owners/environments required |

Next.js was pinned to 16.3.8 during implementation. The full development audit still reports five high-severity entries rooted in the unpatched `braces` stack-exhaustion advisory in ESLint's file-globbing dependencies ([upstream advisory](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)). Runtime auditing is clean; forcing an incompatible ESLint/Next downgrade is not an accepted fix. Recheck the dependency chain before CI/release use of untrusted patterns.

## Remaining prerequisites and next implementation order

1. Finish the outpatient chart and front door: full patient linking/duplicate controls, operational queue/approved triage, broader intake and approved terminology/sensitive-history policies, durable clinical escalation and richer service inboxes. Qualify canonical practitioner/issuer integration and expand configuration/workforce beyond the implemented local lifecycle. Complete representative chart/history/roster pagination; the current chart projection fetches its authorized visit history in one request.
2. Qualify actual MedAPP platform sign-in/MFA and refresh against hosted identity plus production Redis; verify grants, expiry, revocation and session rotation with real upstream contracts. Bind approved institutional signing to the institution's documented intended use and key lifecycle. Engineering configuration is not clinical/legal approval.
3. Implement order/result/prescription/pharmacy owners and closed-loop safety, then the explicit MedAPP consent/disclosure bridge, using the approved contracts. Preserve qualified PMS purchasing/stock/correction behaviors. Add genuine broker publication/inbox, crash/restart, restore and reconciliation experiments.
4. Add governed AI only through the existing Agent Runtime/MIL interfaces after the deterministic workflows and feature approvals; implement enrolled offline authority/journals and advanced inpatient/specialty packs under their own gates.
5. Exercise browser desktop/mobile workflows once the saved site permission is changed; complete hosted, device, clinical and migration acceptance before any cutover. HMS/PMS retirement remains per facility after parity and reconciled history/open work.

Staff/coverage/review records use cursor pagination; configuration lists and tenant-map discovery still need representative-volume qualification. Existing memberships imported from v1 retain their original bounded eligibility as `legacy`, and require approved new evidence for subsequent clinical duty/privilege administration.

Current command recovery is tab memory, not durable offline storage. Closing/reloading the tab can lose an unresolved request. Patient directory search filters loaded rows; visits/narrative history, roster and offered-handoff volume have not been load-qualified. Structured correction history is paginated, but section summaries and review timelines still need volume qualification. UI labels use locally administered staff display names; canonical practitioner profile integration remains pending. These are explicit engineering limitations, not production acceptance results.
