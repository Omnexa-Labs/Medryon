# FacilityOS implementation ledger — manual outpatient increment

**2026-10-04 · Main repository checkout · `manual_outpatient_v0` · engineering milestone, not a clinical release.**

The new [clinical core](../../../backend/services/facilityos_service/README.md) and [staff workspace](../../../frontend/facilityos_web/README.md) implement the first cohesive manual-care journey under the [reconciled specification](01_RECONCILED_SPECIFICATION.md). The original sources and frozen baseline remain unchanged. [Implementation coverage](IMPLEMENTATION_COVERAGE.json) tracks all 46 requirement families separately from [design coverage](ARCHITECTURE_COVERAGE.json).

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
| F02 — Verification, eligibility and agreements | partial | Live eligibility dates, credential reference/version and privileges reject expired/off-duty/suspended actors. | Credential evidence review, verifier decisions, facility agreements and restriction administration. |
| F03 — Organization, bootstrap and readiness | partial | Explicit operator authority routing, isolated stores, migration-head readiness and bounded tenant pools. | Organization/location/service configuration, bulk onboarding and readiness simulations. |
| F04 — Workforce identity and professional authority | partial | Subject-bound local memberships distinct from professional action privileges; server-only session and MFA reuse. | Canonical practitioner/credential workflow, invitations, leave/termination and cross-facility authority. |
| F05 — Teams, duty and coverage | partial | Live on-duty eligibility and accepted same-facility successor. | Structural/operational/patient teams, schedules, service inboxes and escalation/absence coverage. |
| F06 — Patient identity and controlled linking | partial | Local walk-in patient/MRN with identity certainty, independent of MedAPP login. | Reviewed linking/merging, identifier history, duplicate resolution and cross-origin identity. |
| F07 — Authorization, privacy and disclosure | partial | JWT session-bound opaque context, current membership, list/direct/receipt scope guards, read/write audit, private BFF. | Break-glass approval, sensitive segmentation, approved disclosure policies, retention and full authorization matrix. |
| F08 — Scheduling, availability and appointments | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F09 — Front door, arrival and visit | partial | Register local patient, create outpatient visit, assign eligible responsibility and persist receipt/event. | Appointments/check-in/priority queue, locations, routing/escalation and broader arrival channels. |
| F10 — Intake, triage and clinical routing | partial | Repeated manual observations with approved concept-unit pairs, fact times and linked corrections; nursing scope. | Approved triage scoring/routing, history/allergy intake, risk escalation and service-specific protocols. |
| F11 — Responsibility and practitioner panels | partial | Distinct visit/encounter and active service responsibility, assigned panel, exact scope revocation and accepted transfer. | Parallel service panels, delegated CareTeams, consult participation and location/interval policies. |
| F12 — Structured clinical chart | partial | Explicit relational observations, encounters, drafts and signed documentation with composite patient-context references. | Problems, diagnoses, allergies, medication reconciliation, complete longitudinal/history projection and terminology integration. |
| F13 — Documentation, signature and amendment | partial | Frozen exact-content review, challenge/hash, professional confirmation, authority/approval binding, immutable signed notes and linked amendments. | Clinical/legal approval of signature scheme, key lifecycle, full document/version/template/retention governance and hosted signer qualification. |
| F14 — Orders and fulfillment | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F15 — Prescribing and medication safety | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F16 — Pharmacy operations and patient supply | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F17 — Nursing and medication administration | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F18 — Laboratory and closed-loop results | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F19 — Imaging and diagnostic integration | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F20 — Clinical collaboration and consults | not_started | No FacilityOS implementation in this increment. | Implement and qualify the reconciled requirement; existing legacy behavior is not FacilityOS parity. |
| F21 — Tasks, care plans and continuing work | partial | Named continuing-care tasks, due date, completion evidence and visit completion requiring signed encounters and retained owners. | Durable timers/escalations, service inboxes, care-plan activities, dependency closure and broad reassignment/recall. |
| F22 — Referrals, handoffs and transfers | partial | Explicit same-facility offer/accept handoff keeps sender responsible until atomic scope/open-task transfer. | External referral/transport/arrival protocols, cancellation/rejection/timeout, credential/location restriction matching and cross-origin receipt reconciliation. |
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
| F46 — Platform operations, deployment and evolution | partial | Readiness, metrics/request IDs, bounded leased tenant pools, private responses, separate migrations, CI/registry/container/chart wiring. | Representative load/restore/security testing, tenant provisioning control plane, multi-region fencing/fairness, operational dashboards and deployment acceptance. |

## Verification and its limits

| Check | Result | Scope |
| --- | --- | --- |
| New backend on PostgreSQL 16 | 28 passed | Synthetic walk-in/sign/follow-up/handoff, revoked scopes/receipts, changed signing review, signer-outage receipt recovery, unfinished-documentation/completed-task handoff guards, expiry during lock waits, real row-lock races, idempotency, API headers/inputs, independent shipped migrations, immutable evidence, stable outbox and tenant-pool limits |
| New backend on SQLite | 25 passed, 3 skipped | Fast functional suite; PostgreSQL-only races/migrations skipped |
| Frontend tests | 19 passed | Component review/edit behavior, exact unknown-outcome retries, committed reload failure, revoked-chart refresh, server credential privacy, stale tab isolation and MFA challenge/device/replay guards |
| Frontend TypeScript/ESLint | Passed | New workspace |
| Next.js production build | Passed | Without private demo environment; standalone output produced |
| Runtime npm audit | 0 vulnerabilities | `npm audit --omit=dev` at verification time |
| Gateway regression suite | 76 passed | Existing gateway behavior after adding the FacilityOS prefix |
| Helm rendering tests | 5 passed | Default dev/staging/prod pause, explicit control branch and approved read-only API-only key mount |
| Migration orchestration tests | 6 passed | Explicit FacilityOS control branch and existing orchestration behavior |
| Service registry / Compose configuration | Passed | 23 backend services, unique ports; explicit FacilityOS profile |
| Design verifier | Passed | Frozen design/source hashes, mappings and local links; not runtime acceptance |
| Browser/visual journey | Pending | Saved user browser preference denied local origin twice, including after chat approval; see [visual ledger](design/README.md) |
| Hosted identity/MFA/Redis, RabbitMQ failure/consumer journey, containers and live deployment | Pending | Mocked upstream/unit evidence does not qualify those systems |
| Physical/device, load/restore and clinical/legal acceptance | Not performed | Separate named acceptance owners/environments required |

Next.js was pinned to 16.3.8 during implementation. The full development audit still reports five high-severity entries rooted in the unpatched `braces` stack-exhaustion advisory in ESLint's file-globbing dependencies ([upstream advisory](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)). Runtime auditing is clean; forcing an incompatible ESLint/Next downgrade is not an accepted fix. Recheck the dependency chain before CI/release use of untrusted patterns.

## Remaining prerequisites and next implementation order

1. Finish the rest of the manual practitioner/outpatient profile: governed facility/workforce provisioning, names and credential evidence, full patient linking/duplicate controls, structured allergies/history/problems, operational queue/triage, durable timers/escalation and service inbox ownership. Complete representative chart/history/roster pagination; the current chart projection fetches its authorized visit history in one request.
2. Qualify actual MedAPP platform sign-in/MFA and refresh against hosted identity plus production Redis; verify grants, expiry, revocation and session rotation with real upstream contracts. Bind approved institutional signing to the institution's documented intended use and key lifecycle. Engineering configuration is not clinical/legal approval.
3. Implement order/result/prescription/pharmacy owners and closed-loop safety, then the explicit MedAPP consent/disclosure bridge, using the approved contracts. Preserve qualified PMS purchasing/stock/correction behaviors. Add genuine broker publication/inbox, crash/restart, restore and reconciliation experiments.
4. Add governed AI only through the existing Agent Runtime/MIL interfaces after the deterministic workflows and feature approvals; implement enrolled offline authority/journals and advanced inpatient/specialty packs under their own gates.
5. Exercise browser desktop/mobile workflows once the saved site permission is changed; complete hosted, device, clinical and migration acceptance before any cutover. HMS/PMS retirement remains per facility after parity and reconciled history/open work.

Current command recovery is tab memory, not durable offline storage. Closing/reloading the tab can lose an unresolved request. Patient directory search filters loaded rows; visits/history, roster and offered-handoff volume have not been load-qualified. UI labels currently show practitioner references pending canonical workforce display names. These are explicit engineering limitations, not production acceptance results.
