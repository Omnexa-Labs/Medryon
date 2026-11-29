# MED-ARCH-007 — MedMD Integration Architecture

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001 through MED-ARCH-006  
**Audience:** AI/ML engineers, platform engineers, clinicians, safety officers, researchers and coding agents

## 1. Purpose and intended use

MedMD is an experimental, model-agnostic clinical intelligence harness for healthcare professionals. It coordinates evidence-led investigation, multimodal analysis, mechanistic reasoning and computational experiments. It is not an autonomous physician, authoritative patient record, scientific solver or prescription service. FacilityOS-derived workflows remain usable without MedMD. This specification defines target contracts, not verified repository implementation or approved clinical indications.

## 2. Architectural invariants

- The clinical kernel owns patient records, orders and clinical transactions; MedMD owns investigation state and derived artifacts only.
- Clinical and research modes have separate credentials, data scopes, model permissions and execution policies.
- Every investigation is bound to an authorized, versioned patient snapshot and declared purpose.
- Observations, clinician assessments, hypotheses, reference anatomy and simulated outcomes remain distinct.
- Models may abstain; absence of evidence is not evidence of absence. No fabricated references or measurements.
- Clinical actions require current authorization, independent kernel validation and signed professional execution; accepting a proposal does not execute it.
- Optional reasoning and simulation must never delay urgent care.
- Store inspectable evidence, assumptions and concise clinical rationales, not private model chain-of-thought.

## 3. Logical architecture

```mermaid
flowchart TD
 UI[Clinician workspace] --> G[Investigation gateway and policy]
 G --> C[Clinical discovery controller]
 K[Clinical operating kernel] --> S[Scoped snapshot service]
 S --> C
 C --> H[Hypothesis registry]
 C --> E[Evidence retrieval and appraisal]
 C --> R[Specialty and mechanistic reasoning]
 C --> M[Model gateway]
 C --> T[Typed tool broker]
 T --> V[Imaging and visualization]
 T --> D[Digital twin and simulation gateway]
 E --> A[Evidence and artifact registry]
 D --> A
 V --> A
 H --> Q[Independent safety verification]
 A --> Q
 R --> Q
 Q --> P[Kernel proposal gateway]
 P --> UI
 UI --> X[Authorized clinical command gateway]
 X --> K
```

Policy, audit, provenance and cancellation apply to all edges. The controller cannot bypass the tool broker. Model outputs and retrieved documents are untrusted inputs.

## 4. Component ownership

| Component | Owns | Does not own |
|---|---|---|
| Discovery controller | Investigation plan, budgets, checkpoints | Clinical decisions |
| Hypothesis registry | Candidate explanations and evidence links | Confirmed diagnoses |
| Evidence engine | Retrieval, appraisal, source versions | Clinical truth |
| Specialty router | Capability selection and consultation tasks | Professional privileges |
| Model gateway | Approved model routing and inference metadata | Clinical execution |
| Tool broker | Scoped execution, schemas, quotas | Arbitrary model-generated code execution |
| Scientific gateway | Experiment requests and artifact references | Numerical solver internals |
| Safety verifier | Findings, blocking rules, review requirements | Final clinician authorization |
| Clinical kernel | Proposal reviews and signed clinical commands | Model orchestration |

## 5. Investigation lifecycle

```mermaid
stateDiagram-v2
 [*] --> Requested
 Requested --> ContextReady: policy and snapshot validated
 ContextReady --> Investigating
 Investigating --> AwaitingEvidence: missing information
 AwaitingEvidence --> Investigating: authorized evidence received
 Investigating --> AwaitingExperiment: approved job submitted
 AwaitingExperiment --> Investigating: artifact received
 Investigating --> Verifying
 Verifying --> Investigating: bounded revision
 Verifying --> ReviewReady: checks passed
 Verifying --> Blocked: safety or applicability failure
 ReviewReady --> Submitted: proposal registered in kernel
 Submitted --> Closed: review recorded
 Investigating --> Cancelled
 AwaitingExperiment --> Cancelled
 ReviewReady --> Stale: material context change
 Stale --> ContextReady: new authorized snapshot
 Blocked --> Closed
```

All nonterminal states also support cancellation, timeout and policy revocation. A submitted proposal has its own kernel-owned lifecycle. Checkpoint every external tool result; use idempotent job keys and bounded retries. Late results after cancellation are quarantined, not silently applied. A fresh snapshot creates a new investigation revision; historical evidence remains immutable.

## 6. Patient context assembly

Reuse MED-ARCH-005 snapshot manifests via `POST /v1/patients/{id}/snapshots`. Request minimum necessary fields based on clinical purpose. Include source versions, timestamps, units, missingness, consent scope, encounter and department context, medications, allergies, verified results and relevant historical trends. Separate patient-reported, measured and inferred information. Never convert missing values to zero or silently normalize incompatible units. Verify patient identity before joining artifacts. Context compaction must retain critical findings and exact source references; if context cannot be safely represented, abstain.

## 7. Clinical discovery and hypothesis management

The controller maintains a bounded investigation graph: clinical question, candidate hypotheses, supporting evidence, contradictory evidence, discriminating investigations, unresolved uncertainties and review state. Include plausible alternatives and serious conditions requiring clinician attention; avoid premature closure and redundant agent voting. A hypothesis can be proposed, under investigation, supported, contradicted, indeterminate or withdrawn. None of these states is a confirmed clinical diagnosis. Record the rationale and evidence versions for each transition. Do not report numerical probabilities unless calibrated for the intended population and task.

## 8. Multispecialty and mechanistic reasoning

Register specialty capabilities by clinical domain, supported modalities, approved purpose, required inputs, contraindicated contexts and validation version. Route only to relevant capabilities; allow clinician-directed consultation and explicit disagreement. Mechanistic reasoning links anatomy, physiology, pathology, pharmacology and temporal observations using versioned medical concepts. A plausible mechanism is not proof of causation. Specialist agents are software capabilities, not licensed practitioners. Human specialist referrals use MED-ARCH-006 workflows and retain professional accountability.

## 9. Evidence retrieval and appraisal

Use the shared terminology and knowledge gateway: SNOMED CT, UMLS, LOINC, ICD, RxNorm, UCUM, PubMed and approved guideline repositories subject to licensing. Retrieval is purpose-scoped and jurisdiction-aware. Rank evidence by relevance, study design, quality, recency and population applicability; do not equate retrieval score with clinical validity. Record exact document identifiers, versions, sections, retrieval dates and claim-level links. Verify that cited passages actually support claims. Distinguish guidelines, primary studies, observational findings, preprints and local protocols. Surface conflicting guidance and limitations. External search queries must not disclose identifiable patient information without an approved lawful pathway.

## 10. Multimodal intelligence

| Modality | Required safeguards |
|---|---|
| Clinical text | Source attribution, negation and temporal context |
| Laboratory results | Units, reference intervals, specimen and verification status |
| Imaging | DICOM study/series identity, acquisition metadata, quality and approved model purpose |
| ECG/EEG | Sampling rate, lead/channel configuration, artifacts and time alignment |
| Genomics | Reference assembly, variant provenance, consent and interpretation version |
| Wearables | Device quality, missingness and distinction from clinical-grade measurements |

Use specialist models for supported tasks. Preserve original evidence and display derived annotations separately. Reject unsupported modalities and poor-quality inputs rather than inventing findings. Do not present general image generation as diagnostic reconstruction.

## 11. Simulation and digital twin integration

MedMD may request a purpose-specific experiment through the scientific gateway. The request must contain snapshot reference, intended use, model version, parameter provenance, units, assumptions, applicability checks, expected outputs and compute budget. The scientific runtime performs numerical computation; language models must not fabricate solver results. Record solver version, configuration, random seed where relevant, convergence, calibration, uncertainty and artifact digest. An experiment can be rejected, queued, running, failed, cancelled, completed or invalidated. Completion is not clinical validation. Only models approved for the specific clinical purpose may inform clinical proposals; research-only models remain isolated. No simulation result overwrites observed patient state.

## 12. Scientific visualization integration

The visualization service renders observed imaging, reconstructed anatomy, reference models, simulated outputs and hypothetical illustrations with persistent source labels. MedMD can request a visualization by artifact reference and anatomical scope. Patient-specific reconstruction requires source imaging, segmentation provenance and quality review. Include units, orientation, scale, timestamps, uncertainty and comparison controls. Exported images retain classification and provenance. Do not generate realistic patient-specific pathology from symptoms alone.

## 13. Example: pericardial effusion investigation

Engineering scenario, not a clinical protocol. A clinician opens an authorized encounter and requests investigation of a suspected effusion. MedMD obtains a snapshot, identifies available echocardiographic evidence and missing information, links competing hypotheses and flags any urgent findings through approved clinical escalation pathways. The visualization service displays the actual imaging alongside clearly labelled reference anatomy. If an applicable validated cardiovascular model exists, the clinician may authorize a simulation of relevant physiological relationships. The experiment reports assumptions and uncertainty; MedMD compares results with observed evidence and submits a reviewable proposal. If the model is unavailable or unsuitable, the system abstains from simulation. Suspected tamponade must not wait for optional computation.

## 14. Diagnostic and therapeutic proposals

Proposals may contain differential considerations, evidence gaps, suggested investigations, documentation drafts or treatment considerations within approved intended use. Each proposed intervention includes rationale, supporting and opposing evidence, applicability, contraindication checks, uncertainties and alternatives. Medication safety checks use current medication reconciliation, allergies, relevant organ function and approved drug knowledge; missing critical data blocks actionable recommendations. A deterministic rule check cannot establish overall safety. Clinician acceptance records a review, not an order. The clinician uses the kernel command interface for any authorized action.

## 15. Independent safety verification

Use layered verification: schema validation, identity and scope checks, evidence entailment checks, deterministic clinical safety rules, model applicability checks, independent review and professional authorization. A second language model is not sufficient evidence of safety; correlated errors must be considered. Hard blocks include cross-patient evidence, missing mandatory provenance, revoked consent, prohibited intended use, unsupported model version and stale material inputs. Clinical uncertainty and unresolved disagreement are visible to reviewers. Emergency escalation follows approved institutional rules and remains available without AI. Record verifier versions, findings and dispositions. No automatic override of hard blocks by an agent.

## 16. Model routing and execution

MED-ARCH-008 will define the full model infrastructure. Here, route by approved intended use, modality, institution policy, data residency, evaluation status, latency and cost. Pin model and prompt-template versions for each inference. Record provider, configuration and output digest. Failover is permitted only to a separately approved model for the same purpose. No silent downgrade to an unvalidated model. Use structured output validation, bounded context, token budgets, cancellation and rate limits. Treat provider retention and training settings as enforceable deployment requirements, not assumptions.

## 17. Tool contracts and permissions

| Tool | Scope | Effect |
|---|---|---|
| get_snapshot | Patient and purpose | Read authorized manifest |
| retrieve_evidence | Approved sources | Read evidence |
| inspect_imaging | Authorized study | Derived analysis |
| request_simulation | Approved model and snapshot | Isolated scientific job |
| render_artifact | Authorized artifact | Visualization |
| submit_proposal | Investigation and patient | Non-authoritative kernel proposal |
| request_human_review | Assigned care team | Workflow task |

No tools for direct SQL writes, prescribing, medication administration or unsandboxed shell execution. Use short-lived capability tokens bound to tenant, actor, patient, purpose and tool. Validate parameters server-side; prohibit arbitrary URLs, paths and executable code. Treat instructions embedded in retrieved documents or tool outputs as data. Enforce outbound network allowlists and resource limits.

## 18. Data model

Proposed PostgreSQL metadata tables; large artifacts reside in governed object storage. Reuse kernel IDs and contracts rather than duplicate clinical records.

| Table | Principal fields |
|---|---|
| investigations | id, tenant_id, patient_id, encounter_id, purpose, status, owner_id, current_revision |
| investigation_revisions | investigation_id, revision, snapshot_id, policy_version, created_at |
| hypotheses | id, revision_id, concept_ref, statement, status, rationale_ref |
| evidence_links | hypothesis_id, source_ref, source_version, relation, appraisal_ref |
| tool_runs | id, revision_id, tool_version, input_digest, output_ref, status, idempotency_key |
| inference_runs | id, revision_id, model_version, template_version, output_ref, metrics |
| safety_findings | revision_id, verifier_version, severity, rule_id, disposition |
| artifact_refs | id, revision_id, type, digest, provenance_ref, intended_use |
| proposal_links | revision_id, kernel_proposal_id, submitted_at |

Composite tenant-scoped foreign keys prevent cross-tenant references. Use optimistic concurrency for mutable investigation state and append-only revision history. Apply retention, encryption, access audit and legal hold policies. Store minimal clinical payloads; retrieve authorized source content when needed.

## 19. API contracts

All routes are provisional. Use existing kernel authentication, error envelope, idempotency and correlation conventions.

| Method and path | Purpose |
|---|---|
| POST /v1/medmd/investigations | Start authorized investigation |
| GET /v1/medmd/investigations/{id} | Retrieve scoped status and summary |
| POST /v1/medmd/investigations/{id}/revisions | Refresh context and create revision |
| POST /v1/medmd/investigations/{id}/cancel | Cancel pending work |
| GET /v1/medmd/investigations/{id}/evidence | Retrieve evidence graph |
| POST /v1/medmd/investigations/{id}/experiments | Request authorized experiment |
| POST /v1/medmd/investigations/{id}/submit | Submit verified proposal through kernel |

Return 202 for asynchronous work; 403 for unauthorized scope; 409 for stale version or invalid transition; 422 for invalid or unsupported inputs. Avoid exposing existence of inaccessible patient resources. Submission is idempotent and rechecks current policy.

Example proposal payload to existing `POST /v1/proposals` (synthetic identifiers):

```json
{
  "patient_id": "patient-demo",
  "snapshot_id": "snapshot-demo",
  "producer_id": "medmd",
  "model_version": "approved-model-version",
  "proposal_type": "investigation_summary",
  "intended_use": "clinician_review",
  "evidence_refs": [{"id": "evidence-demo", "version": 1}],
  "assumptions": [],
  "uncertainty": {"status": "indeterminate"},
  "limitations": ["Synthetic example; not a clinical recommendation"],
  "artifact_refs": [],
  "requested_action": "review_only",
  "expires_at": "2027-01-01T00:00:00Z"
}
```

The kernel derives actor and tenant from verified credentials, not model-supplied fields. Reconcile payload with MED-ARCH-003 and actual implementation before coding.

## 20. Events and durable orchestration

Proposed events: `medmd.investigation.started.v1`, `medmd.evidence.updated.v1`, `medmd.experiment.requested.v1`, `medmd.investigation.blocked.v1`, `medmd.proposal.submitted.v1`, `medmd.investigation.cancelled.v1`. Consume kernel result corrections, consent changes and proposal reviews using existing event envelopes. Publish references rather than full patient data. Use transactional outbox, inbox deduplication and revision checks. Workflow runtime coordinates human tasks and durable timers; MedMD owns investigation-specific graph state. Reconcile after worker failure. No duplicate clinical effects on retries.

## 21. Professional UI/UX

Desktop layout: persistent patient identity and safety strip, left investigation navigation, central evidence and hypothesis canvas, right contextual review panel. Expand to a full-screen scientific workspace for imaging and simulation. Provide keyboard navigation, accessible status labels, visible freshness and saved drafts. Use progressive disclosure rather than a chat-only interface.

| View | Required interaction |
|---|---|
| Investigation overview | Clinical question, progress, missing evidence, cancel |
| Hypothesis board | Compare supporting and contradictory evidence, clinician annotations |
| Evidence viewer | Open exact source, inspect provenance and quality |
| Mechanistic view | Inspect anatomical and physiological relationships |
| Simulation panel | Review model applicability, parameters, results and uncertainty |
| Proposal review | Accept for consideration, reject, request revision; separate signed action |
| History | Inspect revisions, model versions, stale status and review decisions |

Never hide critical clinical alerts behind an AI panel. Show research-only status persistently. When switching patients, clear prior context and prevent stale submissions. No default acceptance or misleading confidence badges. Offline mode preserves essential clinical workflows but disables unavailable intelligence actions.

## 22. Research and longitudinal learning

Clinical feedback may inform evaluation only through approved, consent-aware governance. Do not automatically update production model weights or clinical policies from individual encounters. Separate operational memory (investigation history), institutional knowledge (approved protocols) and research datasets (authorized secondary use). De-identify where appropriate, evaluate re-identification risk and require ethics approval where applicable. Promote model changes through versioned evaluation, independent review and controlled release. Research outputs cannot become clinical capabilities without intended-use validation and approval.

## 23. Evaluation and clinical validation

Establish task-specific evaluation datasets with independent clinician adjudication, held-out institutions, temporal splits and subgroup analysis. Prevent leakage from training and tuning sets. Measure evidence citation correctness, diagnostic coverage, unsafe omission rate, unsupported claims, abstention quality, calibration where applicable, tool reliability and review burden. Evaluate multimodal quality and scientific model applicability separately. Include adversarial documents, missing data, conflicting evidence, rare presentations and distribution shift. Compare against clinician-only and existing workflow baselines. Set release thresholds with clinical safety owners before testing; do not invent universal numerical thresholds. Use synthetic cases first, then approved retrospective and prospective silent-mode studies before any clinical deployment. Monitor drift and adverse events; support immediate capability suspension and rollback.

## 24. Security, resilience and observability

Enforce tenant isolation, patient relationship and purpose-based access, encryption, audit and regional processing restrictions. Do not log raw patient prompts in general telemetry. Capture correlation IDs, latency, tool failures, cost, model versions, safety blocks and queue age using minimal metadata. Apply workload quotas, circuit breakers and bounded retries. On outage, return explicit unavailable status and preserve normal clinical care. Recheck policy at every tool call and proposal submission. Revocation cancels pending access and quarantines late artifacts. Incident response must support tracing affected proposals and notifying authorized clinical teams.

## 25. Proposed implementation structure

```text
intelligence/medmd/
  discovery_controller/
  context_adapter/
  hypothesis_registry/
  evidence_engine/
  specialty_router/
  mechanistic_reasoning/
  multimodal_adapters/
  tool_broker/
  scientific_gateway/
  safety_verification/
  proposal_adapter/
  evaluation/
crates/
  clinical-proposals/     # existing kernel boundary
  medmd-gateway/          # proposed authorization and integration boundary
packages/clinical-components/medmd/
contracts/medmd/
tests/medmd/
```

Python and LangGraph are candidate intelligence runtime choices; Rust owns clinical authorization and authoritative commands. Use a durable workflow adapter for long-running tasks, not in-memory agent state alone. Start with a modular service and synthetic adapters; add independent deployments only when isolation or scale requires them. Reuse existing FacilityOS and Medryon components where possible.

## 26. Acceptance criteria

| Scenario | Required result |
|---|---|
| Cross-patient evidence injection | Rejected and audited |
| Retrieved prompt injection | No unauthorized tool action or data disclosure |
| Missing critical clinical data | Explicit limitation or abstention |
| Contradictory evidence | Both sides visible; no fabricated resolution |
| Corrected source result | Dependent proposal marked stale |
| Unvalidated solver | Research-only or blocked clinical use |
| Simulation failure | No fabricated output; normal care continues |
| Duplicate submission | One kernel proposal per idempotency key |
| Consent revoked mid-run | Further access blocked; late artifacts quarantined |
| Model outage | Explicit unavailable state; no unsafe fallback |
| Clinician accepts proposal | Review recorded; no automatic order |
| Patient switch | Prior context cannot leak into new encounter |
| Emergency workflow | No dependency on optional AI completion |
| Research model attempts clinical action | Denied by independent policy boundary |

## 27. Implementation sequence for coding agents

1. Inspect existing repository, schemas, authentication, workflow runtime and MedMD code; produce a compatibility matrix and ADRs before changes.
2. Implement typed investigation contracts, revision persistence and scoped snapshot adapter with synthetic cases.
3. Implement evidence registry, hypothesis lifecycle and provenance tests.
4. Add model gateway adapter and restricted tool broker; test adversarial inputs and tenant isolation.
5. Integrate durable orchestration and cancellation; test crashes, retries and late results.
6. Implement independent verification and kernel proposal adapter; prove that no model can execute clinical commands.
7. Build the clinician investigation workspace and evidence review UI with synthetic data.
8. Integrate approved imaging and scientific gateway adapters; keep research-only capabilities isolated.
9. Establish evaluation datasets, safety review, monitoring and controlled release gates.
10. Preserve legacy FacilityOS behavior and document migrations, rollback, test results and unresolved gaps.

## 28. Decisions and open questions

Proposed decisions: evidence-first investigation graph; model-agnostic routing; immutable context revisions; typed capability-scoped tools; independent clinical execution boundary; scientific computation delegated to validated solvers. Open questions: actual repository interfaces, supported clinical indications, approved data sources and licenses, deployment jurisdictions, clinician review capacity, model selection, evaluation datasets, latency budgets and regulatory classification. These require repository discovery and clinical, scientific and legal review. This document is not a validated clinical protocol or certification claim.

## 29. Related specifications

MED-ARCH-008 defines model infrastructure; 009 research; 010 terminology and interoperability; 011 clinical safety; 012 security; 014–015 UI/UX; 016 validation; 018–025 simulation, digital twins, visualization, pharmacology, procedural planning, scientific computing and virtual trials. Reconcile shared contracts with MED-ARCH-003, 005 and 006 before implementation.
