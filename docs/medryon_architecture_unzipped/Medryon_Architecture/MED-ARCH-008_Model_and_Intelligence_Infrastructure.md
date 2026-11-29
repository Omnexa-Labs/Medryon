# MED-ARCH-008 — Model and Intelligence Infrastructure

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-001–007  
**Audience:** AI/ML, platform, security, clinical safety and research engineers

## 1. Purpose

Provide a shared intelligence platform for MedMD, clinical documentation, imaging, predictive models, research, digital twins and simulation. Support external frontier models, self-hosted biomedical models and future Omnexa Labs models without coupling clinical workflows to a provider. This specification defines proposed engineering contracts, not approved medical indications or verified FacilityOS implementation.

## 2. Non-negotiable boundaries

- The clinical kernel remains the sole authority for clinical transactions; model outputs are derived artifacts or proposals.
- Clinical, research, development and evaluation workloads use separate identities, data scopes and deployment policies.
- No model or agent receives unrestricted database, network, shell or clinical command access.
- Every inference is tied to a purpose, authorized context revision, model release and policy version.
- Models may abstain. Missing evidence, out-of-distribution inputs and unsupported populations must be surfaced.
- Scientific solvers, not language models, perform authoritative numerical calculations for simulations.
- Essential care remains available during intelligence outages. No optional AI job may block emergency care.
- No automatic production weight updates from clinical encounters or user feedback.

## 3. Logical architecture

```mermaid
flowchart TD
 A[MedMD / clinical applications / research] --> G[Intelligence gateway]
 G --> P[Policy and context authorization]
 P --> R[Capability router]
 R --> M[Model registry and release policy]
 R --> E[Execution scheduler]
 E --> X[Approved external providers]
 E --> Y[Private model serving]
 E --> Z[Specialized imaging and predictive models]
 G --> T[Governed tool broker]
 T --> K[Medical knowledge gateway]
 T --> S[Scientific computation gateway]
 X --> V[Output validation]
 Y --> V
 Z --> V
 V --> H[Artifact and provenance registry]
 H --> A
 H --> Q[Clinical proposal gateway]
 Q --> C[Clinical kernel and professional review]
 L[Evaluation and release pipeline] --> M
```

Audit, tenancy, consent, quotas and cancellation apply across all edges. The model gateway is not a replacement for the MedMD investigation controller defined in MED-ARCH-007.

## 4. Control plane and execution plane

| Component | Responsibility | Failure behavior |
|---|---|---|
| Intelligence gateway | Authentication, request validation, purpose binding | Reject unauthorized or malformed requests |
| Registry | Immutable model releases, capabilities and approvals | Deny unknown or revoked releases |
| Router | Select eligible model and execution location | Abstain if no eligible route |
| Scheduler | Priority, quotas, deadlines and admission | Queue or reject; never silently downgrade |
| Provider adapters | Normalize supported inference protocols | Typed errors and bounded retries |
| Tool broker | Scoped tool calls and result validation | Deny unauthorized actions |
| Artifact registry | Provenance, output classification, retention | Do not publish unverifiable artifacts |
| Evaluation service | Offline tests, shadow evaluation and release gates | Block failed releases |
| Monitoring | Operational and clinical quality signals | Alert, quarantine or suspend per policy |

Rust owns policy enforcement and durable control metadata; Python and specialized runtimes own inference, training and numerical computation. This is a proposed boundary subject to repository discovery.

## 5. Capability taxonomy

| Capability | Example inputs | Output contract |
|---|---|---|
| Language reasoning | Authorized clinical snapshot, evidence | Structured hypotheses with citations and limitations |
| Clinical extraction | Notes, documents | Candidate coded observations with source spans |
| Imaging | DICOM series, segmentation masks | Findings, geometry, uncertainty and source references |
| Physiological signals | ECG, EEG, waveform windows | Time-indexed findings with quality flags |
| Predictive modelling | Versioned features | Risk estimate, horizon, calibration and eligibility |
| Genomics | Authorized variant data | Variant annotations and evidence version |
| Speech | Consented encounter audio | Transcript with speaker uncertainty and timestamps |
| Embeddings and retrieval | Approved corpus | Ranked references, not clinical conclusions |
| Scientific surrogate | Solver inputs and model parameters | Approximation, validity domain and error bounds |
| Research generation | Approved research datasets | Experimental artifacts, never clinical orders |

Capabilities are independently approved. A model approved for note summarization is not thereby approved for diagnosis or treatment recommendation.

## 6. Model registry and release metadata

Each immutable release records provider, model identifier, weight or deployment digest where available, tokenizer and preprocessing versions, input modalities, output schema, intended use, contraindicated uses, supported populations, evidence of validation, residency, licensing, resource profile and expiry/review date. External providers that cannot guarantee immutable weights must be identified as such; provider drift triggers re-evaluation.

```yaml
model_release:
  id: example-imaging-v1
  status: experimental
  capabilities: [image_segmentation]
  intended_use: research_only
  allowed_modes: [research]
  modalities: [dicom]
  artifact_digest: sha256:<verified-digest>
  preprocessing_version: preprocess-v1
  output_schema: segmentation-v1
  validation_report_ids: []
  allowed_regions: []
  clinical_approval: null
```

Registry states: registered → evaluated → approved → deployed → suspended → retired. Research approval does not imply clinical approval. Revocation immediately blocks new requests and flags affected artifacts for review.

## 7. Model routing

Apply hard eligibility constraints before ranking candidates: tenant policy, purpose, clinical approval, modality, population, jurisdiction, data handling terms, model availability and required output schema. Rank eligible releases using measured task quality, latency, cost and resource availability. Record candidate exclusions and selected release. Fallback must satisfy the same constraints; otherwise return an explicit unavailable or abstained result.

```text
eligible = releases.filter(policy AND purpose AND capability AND data_scope)
if eligible.empty: return NO_APPROVED_MODEL
selected = rank(eligible, validated_quality, latency, cost)
reserve_budget(selected)
execute(selected, authorized_context)
validate_output_or_abstain()
```

Do not infer clinical competence from general benchmark rankings or provider branding. Multi-model agreement is not independent proof of correctness.

## 8. Provider and private serving adapters

Define a capability-based adapter contract: describe, validate_input, submit, stream, cancel, health and usage. Normalize errors, not scientific semantics. Preserve provider-specific restrictions and model identifiers. Candidate providers include OpenAI, Anthropic and Google; private serving candidates include vLLM, Triton and ONNX Runtime. Evaluate each against modality support, contractual privacy, licensing and measured performance. No automatic transmission of patient data to external providers; require explicit institutional approval, appropriate agreements and residency controls.

## 9. Inference API

Illustrative internal endpoints (versioned; reconcile with existing contracts):

| Endpoint | Purpose |
|---|---|
| POST /v1/intelligence/runs | Submit scoped inference with idempotency key |
| GET /v1/intelligence/runs/{id} | Read status and authorized artifact references |
| POST /v1/intelligence/runs/{id}/cancel | Request cancellation |
| GET /v1/intelligence/capabilities | Discover eligible capabilities for current purpose |
| POST /v1/model-releases/{id}/evaluations | Submit authorized evaluation job |
| POST /v1/model-releases/{id}/suspend | Governed emergency suspension |

```json
{
  "capability": "clinical_summary",
  "mode": "clinical",
  "purpose": "encounter_review",
  "snapshot_ref": "snapshot-opaque-id",
  "context_revision": 12,
  "output_schema": "clinical-summary-v1",
  "deadline_ms": 15000,
  "idempotency_key": "opaque-request-key"
}
```

Tenant and actor are derived from authenticated credentials, not trusted from request body. Return run ID, status, selected release, artifact references, warnings and provenance. Use 202 for accepted asynchronous work, 403 for denied scope, 409 for conflicting idempotency payload, 422 for invalid input and 429 for quota exhaustion. Never return raw patient data in error messages.

## 10. Run lifecycle and durable execution

```mermaid
stateDiagram-v2
 [*] --> Requested
 Requested --> Authorized
 Requested --> Denied
 Authorized --> Queued
 Queued --> Running
 Running --> Validating
 Validating --> Completed
 Validating --> Abstained
 Running --> Failed
 Queued --> Cancelled
 Running --> Cancelled
 Running --> Expired
```

Use durable run state, leases, heartbeat and bounded retries. Cancellation is cooperative; late results are quarantined and never published as current. Retry only transient failures and preserve idempotency. Recheck authorization and snapshot freshness before artifact publication. Streamed partial output is explicitly provisional and cannot trigger clinical actions.

## 11. Agent runtime

MedMD owns clinical investigation graphs; the shared runtime supplies typed tool invocation, checkpointing, execution budgets, model adapters and observability. LangGraph is a candidate, not a required dependency. Agent definitions declare allowed tools, input/output schemas, maximum steps, wall time, token and compute budgets, and review gates. Treat retrieved documents and tool responses as untrusted content; they cannot grant permissions. Separate agent memory by tenant, purpose and patient. Do not persist private model chain-of-thought; retain concise inspectable rationale, evidence and decision records.

## 12. Medical knowledge infrastructure

Reuse the governed terminology and knowledge gateway: SNOMED CT, UMLS, ICD, LOINC, RxNorm, PubMed, clinical guidelines and approved institutional protocols. Preserve source version, jurisdiction, publication date, retrieval time, licensing and exact supporting passages where permitted. Retrieval combines lexical and semantic search with metadata filtering and reranking. Apply access filters before retrieval and verify returned references. Distinguish guideline recommendations from observational evidence, preprints and hypotheses. Missing or contradictory evidence must remain visible. Corpus updates are versioned and evaluated; no uncontrolled live ingestion into clinical prompts.

## 13. Multimodal data pipeline

Use authorized object references rather than copying large images or genomic files into generic prompts. Validate modality, acquisition metadata, units, orientation, sampling rate, completeness and preprocessing compatibility. DICOM processing must preserve spatial transforms and source series references; waveform processing preserves time alignment. De-identification includes metadata and burned-in identifiers where relevant. Store derived artifacts separately from original clinical evidence. Models cannot label synthetic anatomy as patient-specific reconstruction.

## 14. Simulation and digital twin integration

Model inference may propose experiment parameters or select approved solver capabilities. Scientific gateway validates units, boundary conditions, parameter ranges, model version and context of use before submission. Numerical results carry solver version, mesh or model digest, calibration data, convergence checks and uncertainty. Learned surrogates require comparison with reference solvers and explicit validity domains. Research-only results cannot be promoted into clinical recommendations without separate validation and authorization. Visualization preserves observed/reconstructed/reference/simulated/hypothetical classifications.

## 15. Training and fine-tuning

Maintain isolated training environments, dataset manifests, consent and licensing records, lineage, code and environment digests, random seeds and evaluation splits. Split by patient and institution where appropriate to prevent leakage; evaluate temporal and external generalization. Candidate techniques include supervised fine-tuning, parameter-efficient adaptation, distillation and preference optimization. Select methods based on task and evidence, not novelty. Protect training data from memorization and unauthorized export. Training outputs enter the registry as experimental releases only.

## 16. Continuous learning and governed memory

Separate encounter context, longitudinal patient state, institutional knowledge and model improvement datasets. Patient state remains kernel-owned. Feedback records include reviewer role, artifact version, correction, outcome availability and consent. Feedback is not automatically ground truth; adjudicate disagreements and account for selection bias. Improvement pipeline: collect approved feedback → curate → train or revise retrieval → evaluate → independent review → release. No live self-modification of clinical models. Deletion and consent withdrawal propagate through derived indexes and datasets according to policy and applicable obligations; assess retraining needs rather than promising instant removal from weights.

## 17. Evaluation and clinical validation

| Evaluation dimension | Required evidence |
|---|---|
| Task performance | Prespecified task metrics and comparator |
| Calibration | Reliability curves and appropriate scoring rules |
| Safety | Critical omissions, unsafe suggestions, contraindication handling |
| Grounding | Citation accuracy and evidence entailment |
| Robustness | Missing data, noisy signals, adversarial content, distribution shift |
| Equity | Relevant subgroup performance with uncertainty and sample sizes |
| Workflow | Human factors, review burden, automation bias and downtime |
| Scientific validity | Solver comparison, error bounds and context-of-use validation |

Use synthetic cases for engineering tests, retrospective held-out data for initial validation and prospective studies where required. Clinical acceptance thresholds must be set by qualified clinical and safety teams before evaluation, not invented by coding agents. Report confidence intervals and failure examples. Shadow mode cannot affect clinical decisions. Release approval requires independent review and applicable regulatory assessment.

## 18. Release and rollback

Register immutable artifacts; verify supply-chain signatures and dependencies; run security and evaluation gates; approve intended use; deploy to isolated staging; perform shadow evaluation; roll out only within approved scope. Pin model, prompt, tool and retrieval versions together in a deployment manifest. Rollback restores a previously approved compatible manifest, not merely old weights. Suspend immediately for critical safety signals. Review affected historical artifacts and notify responsible clinical teams through governed procedures.

## 19. GPU and distributed infrastructure

Start with measured workload needs. Use separate CPU and GPU worker pools, resource requests, memory limits, admission control and per-tenant quotas. Candidate stack: Kubernetes Jobs for batch work, dedicated inference services for interactive work, PyTorch/JAX for training, Slurm for HPC where needed. Support batching, quantization and distributed inference only after validating numerical and clinical impact. Reserve capacity for time-sensitive approved clinical tasks; preempt research jobs where safe. Use encrypted artifact storage and isolated worker credentials. Never let research GPU saturation block ordinary clinical transactions.

## 20. Data model

Proposed PostgreSQL control-plane tables (UUID primary keys; tenant-scoped foreign keys and row policies where applicable):

| Table | Core fields |
|---|---|
| model_release | id, provider, model_key, digest, status, manifest_ref, created_at |
| capability_approval | id, release_id, tenant_id, purpose, mode, population_scope, region, expiry, approver |
| deployment_manifest | id, release_id, prompt_version, tool_policy_version, corpus_version, runtime_digest |
| inference_run | id, tenant_id, actor_id, snapshot_ref, context_revision, manifest_id, status, deadline, idempotency_key |
| inference_artifact | id, run_id, classification, object_ref, digest, schema_version, retention_class |
| evaluation_run | id, release_id, dataset_manifest_ref, protocol_version, metrics_ref, verdict |
| feedback_record | id, artifact_id, reviewer_id, correction_ref, adjudication_status |
| usage_record | id, run_id, resource_type, quantity, unit, recorded_at |
| safety_incident | id, release_id, run_id, severity, status, review_ref |

Unique constraint on tenant, actor and idempotency key; reject reuse with different request digest. Enforce legal state transitions and optimistic concurrency. Store sensitive payloads in encrypted governed stores, not general telemetry. Audit and transactional outbox records commit with state changes.

## 21. Event contracts

Events: intelligence.run.requested, intelligence.run.completed, intelligence.run.abstained, intelligence.run.failed, model.release.approved, model.release.suspended, intelligence.safety.flagged. Envelope includes event_id, schema_version, tenant_id, aggregate_id, aggregate_version, occurred_at, correlation_id and minimal payload references. At-least-once delivery; consumers deduplicate by event_id and handle out-of-order versions. No raw clinical payloads on shared topics. Use outbox and inbox patterns consistent with the clinical kernel.

## 22. Security and privacy

Enforce workload identity, least privilege, short-lived credentials, encrypted transport and storage, tenant isolation and controlled egress. Validate tool arguments against schemas and policy. Sandbox code execution and untrusted model artifacts; disable unsafe deserialization. Apply secrets management and dependency scanning. Threat model prompt injection, data exfiltration, model poisoning, cross-tenant retrieval, malicious images, model theft and denial of service. External providers require approved data processing arrangements. Audit access and release changes without logging sensitive prompts by default.

## 23. Observability, reliability and FinOps

Track queue time, latency percentiles, error rates, abstentions, model availability, GPU utilization, token and compute usage, artifact validation failures and safety incidents. Segment by capability and release without exposing patient identity. Establish SLOs through workload measurement and clinical risk assessment; do not assume one latency target fits all modalities. Apply circuit breakers, bounded retries and backpressure. Cost budgets operate per institution and workload; cost optimization cannot bypass clinical eligibility. Test backup restoration, regional failover and model-provider outages. Preserve manual clinical workflows.

## 24. Professional UI/UX

Clinical workspace: show capability purpose, source evidence, freshness, model limitations, uncertainty and review status in context. Distinguish provisional streaming output from completed artifacts. Provide accessible cancel, retry and report-concern actions. Never imply certainty through visual styling alone. Administration workspace: model catalogue, approval scope, deployment health, usage, evaluation reports and suspension controls. Research workspace: experiment manifests, reproducibility, comparison and resource usage; persistent research-only label. Avoid exposing infrastructure complexity to clinicians unless needed for safe interpretation.

## 25. Repository proposal

```text
intelligence/
  gateway/
  model-registry/
  capability-router/
  provider-adapters/
  serving/
  agent-runtime/
  tool-broker/
  knowledge-gateway/
  multimodal-processing/
  evaluation/
  training/
  feedback/
  safety-monitoring/
contracts/intelligence/
infrastructure/model-serving/
tests/intelligence/
```

Prefer a modular control plane and a small number of worker services initially. Extract services only for measured isolation, scaling or operational needs. Preserve existing FacilityOS interfaces during migration.

## 26. Implementation sequence

1. Inventory existing FacilityOS and MedMD code, contracts, providers and data flows; record compatibility gaps.
2. Implement registry, policy gateway, run metadata and mock adapter using synthetic data.
3. Implement one low-risk approved capability with structured output, provenance and evaluation harness.
4. Add scoped retrieval, tool broker, cancellation, quotas and failure handling.
5. Integrate MedMD investigation contracts and multimodal artifact references.
6. Introduce private serving and scientific gateway adapters as validated workloads justify them.
7. Add training, research isolation, release automation and monitoring.
8. Conduct independent clinical, security and regulatory review before any clinical deployment.

## 27. Acceptance criteria

- Unauthorized, expired or revoked model releases cannot execute; fallback cannot bypass policy.
- Cross-tenant retrieval and artifact access tests fail closed.
- Duplicate requests produce one logical run; conflicting payloads are rejected.
- Cancelled, stale or expired results cannot become current clinical proposals.
- Provider outage leaves essential clinical workflows operational.
- Every published artifact resolves to context, release, manifest and evidence provenance.
- Invalid output schemas, unsupported modalities and missing evidence cause explicit failure or abstention.
- Research models cannot enter clinical routing without independent approval.
- Simulation outputs retain solver provenance and cannot directly create orders.
- Release rollback restores a compatible approved manifest; suspension blocks new work.
- Logs and events contain no unauthorized patient payloads.
- Clinical evaluation gates are documented and independently approved before production.

## 28. Decisions and unresolved questions

Proposed decisions: model-agnostic gateway, capability-scoped approvals, immutable release manifests, separate clinical/research execution, Rust control plane and specialized inference workers. Open questions: actual repository compatibility, provider contracts, target deployment jurisdictions, clinical intended uses, dataset availability, GPU budget, serving benchmarks, retention policy and regulatory classification. No technology choice or clinical threshold is final without review.

## 29. Coding-agent instructions

Read MED-ARCH-001–007 and inspect actual repository before editing. Produce a contract inventory and ADRs for deviations. Do not create parallel patient stores, duplicate MedMD controllers or bypass kernel authorization. Implement one vertical slice with mock models and synthetic records first. Include migrations, typed contracts, threat-model tests, policy tests, failure injection and documentation. Do not enable real patient data, external model transmission, autonomous prescriptions or clinical deployment without explicit institutional authorization and validation. Report unresolved dependencies and test results rather than claiming production readiness.

## 30. Next specification

MED-ARCH-009 — Medical Research Architecture: study lifecycle, ethics approval, cohort discovery, electronic data capture, computational notebooks, reproducibility, genomics, virtual experimentation, research data governance and integration with the intelligence and simulation platforms.
