# Medryon — Master Architecture and System Design

**Document:** MED-ARCH-001 | **Status:** Proposed architecture | **Organization:** Omnexa Labs

## 1. Vision and scope

Medryon is an AI-native professional healthcare and medical science platform evolving the existing FacilityOS foundation. It combines clinical operations, MedMD clinical intelligence, medical research, simulation, digital twins and scientific visualization. MedAPP remains the separate patient-facing application; ResearchOS remains internal general-purpose research infrastructure.

The platform must support independent practitioners, rural clinics, specialist clinics, general and teaching hospitals, hospital networks, laboratories, imaging centres, pharmacies, universities, research institutions and public health organizations. Essential care must remain available without AI.

## 2. Master architecture

```mermaid
flowchart TD
 U[Clinicians, institutions, researchers] --> UX[Unified professional experience]
 UX --> C[Clinical care / FacilityOS]
 UX --> M[MedMD clinical intelligence]
 UX --> R[Medical research]
 UX --> S[Simulation studio]
 UX --> V[Scientific visualization]
 S --> T[Digital twins]
 M --> S
 C --> K[Clinical operating kernel]
 M --> K
 R --> K
 T --> K
 V --> K
 K --> D[Clinical data and knowledge infrastructure]
 K --> I[Interoperability gateway]
 I --> E[MedAPP, external systems, medical devices]
 S --> H[Scientific compute / solvers / HPC]
 G[Safety, identity, consent, governance and validation] -.-> K
 G -.-> S
 G -.-> R
 G -.-> UX
```

Governance is cross-cutting. Clinical and scientific state must remain distinct; research and simulation outputs cannot silently become clinical facts.

## 3. Institutional architecture

Organization → facility/site → department or research unit → care/research team. Support multiple facilities, scoped roles, independent operations and shared institutional policies. Modules are configurable according to facility size and capability. Cross-facility sharing requires explicit authorization and lawful purpose.

## 4. Functional domains

| Domain | Responsibilities |
|---|---|
| Patient management | Registration, identity, demographics, longitudinal records |
| Clinical care | Encounters, examinations, diagnoses, care plans, documentation |
| Nursing | Triage, observations, medication administration, nursing plans |
| Emergency medicine | Acuity, resuscitation, trauma, emergency transfers |
| Diagnostics | Orders, specimens, pathology, laboratory results |
| Medical imaging | Radiology, DICOM, PACS, reporting |
| Pharmacy | Prescribing, dispensing, formulary, reconciliation |
| Surgery | Theatre scheduling, preoperative assessment, procedures, recovery |
| Inpatient care | Admissions, beds, wards, rounds, discharge |
| Specialized medicine | Specialty pathways and workspaces |
| Care coordination | Referrals, transfers, multidisciplinary collaboration |
| Virtual and remote care | Telemedicine, remote monitoring, MedAPP integration |
| Facility operations | Staffing, scheduling, equipment, inventory, billing |
| Clinical intelligence | MedMD, MedAI, evidence and decision support |
| Medical research | Trials, genomics, epidemiology, computational research |
| Governance | Consent, security, quality, compliance, safety |
| Medical simulation | Virtual experiments, treatment and procedural modelling |
| Digital twins | Patient-specific computational representations |
| Scientific visualization | Anatomy, imaging, physiology, molecular and temporal views |

These 19 logical domains are not necessarily separate deployable services.

## 5. Department architecture

- General/internal medicine: family medicine, geriatrics, infectious diseases, endocrinology, rheumatology, nephrology, gastroenterology, pulmonology, hematology.
- Cardiovascular/neurological: cardiology, electrophysiology, neurology, stroke, cardiovascular surgery, neurosurgery.
- Surgical: general surgery, orthopaedics, urology, plastic and transplant surgery, anaesthesiology, perioperative medicine.
- Women and children: obstetrics, gynaecology, maternal-fetal medicine, paediatrics, neonatology, reproductive medicine.
- Emergency/critical care: emergency, trauma, ICU, ambulance coordination.
- Diagnostics: radiology, pathology, clinical chemistry, microbiology, molecular diagnostics, nuclear medicine, transfusion.
- Cancer/precision medicine: medical, surgical and radiation oncology, genetics, genomic medicine.
- Other specialties: dermatology, ophthalmology, ENT, dentistry, psychiatry, rehabilitation, physiotherapy, occupational therapy, palliative care, nutrition.
- Research/population health: clinical research, epidemiology, public health, biostatistics, bioinformatics, pharmacology, translational research.

Department configuration includes roles, permissions, encounter types, templates, patient views, diagnostic/procedure catalogues, pathways, assessment instruments, devices, permitted AI tools, referrals and escalation policies. Departments extend shared records rather than creating isolated patient databases.

## 6. Clinical operating kernel

Own authoritative clinical transactions, patient identity, encounters, orders, workflows, care coordination and clinical events. Maintain versioned longitudinal state covering conditions, allergies, history, symptoms, vitals, diagnostic evidence, medications, interventions, admissions, referrals and patient-generated observations. Preserve authorship, timestamps, provenance, corrections and evidence links. Distinguish observed facts, patient reports, clinician assessments, AI hypotheses and confirmed diagnoses.

## 7. Workflow engine

Registration → triage → encounter → investigations → evidence review → authorized treatment → monitoring → discharge/referral/follow-up. Support branching, concurrent activities, reassessment, delegation, approval gates, emergency interruption, escalation and long-running care. Preserve FacilityOS nurse-to-doctor triage, single-doctor rural workflows, digital prescriptions, internal and external transfers, emergency and normal transfers, department onboarding and team collaboration. No rigid linear pathway should delay emergency care.

## 8. MedMD clinical intelligence

MedMD is the experimental multispecialty clinical discovery harness, not an autonomous prescriber. Components: discovery controller, versioned patient state model, hypothesis/evidence engine, mechanistic reasoning (anatomy, physiology, pathology, pharmacology), specialist reasoning, intervention analysis, independent safety verification and clinician authorization.

Capabilities: differential diagnosis, competing hypotheses, contradictory evidence, multimodal analysis, pharmacological reasoning, precision medicine, longitudinal changes, guideline/literature retrieval, documentation and validated prognosis. Support model-agnostic routing across frontier, medical, vision, biomedical, time-series, genomic and internally developed models. Register versions, intended purposes, evaluations, restrictions and monitoring. AI services submit typed proposals; authorized clinical interfaces enforce execution.

## 9. Medical research

Support clinical studies, protocols, recruitment, electronic data capture, trials, cohort discovery, genomics, bioinformatics, epidemiology, population surveillance, computational medicine, notebooks, statistical analysis, reproducible experiments, literature, model evaluation and publication support. Isolate research from production care; enforce consent, ethics approval, purpose limitation and appropriate de-identification.

## 10. Data and knowledge architecture

| Workload | Proposed infrastructure |
|---|---|
| Authoritative transactions | PostgreSQL |
| Imaging | DICOM/PACS and object storage |
| Physiological signals | Time-series infrastructure |
| Knowledge | Terminology, graph and retrieval services |
| Events | Transactional outbox; Kafka when justified |
| Research/analytics | Governed lakehouse |
| Simulation artifacts | Versioned object storage and experiment metadata |

Standards and sources: SNOMED CT (clinical concepts), UMLS (concept integration), ICD-10/11 (classification), LOINC (observations), RxNorm (medications), UCUM (units), PubMed (literature), ClinicalTrials.gov (studies), FHIR and HL7 v2 (exchange), DICOM (imaging), OMOP CDM (observational research). Reuse existing knowledge integrations subject to licensing and deployment conditions. Centralize terminology services.

## 11. Medical simulation and computational medicine

Simulation is a first-class domain serving clinical treatment and research with separate authorization and validation requirements. Scientific disciplines include computational physiology, systems biology, in silico medicine, pharmacology, biomechanics, fluid dynamics and virtual experimentation.

### Architecture

```mermaid
flowchart TD
 C[Clinical simulation] --> O[Experiment orchestrator]
 R[Research sandbox] --> O
 O --> T[Patient or reference model]
 O --> S[Solver gateway]
 S --> E[Scientific compute]
 T --> S
 E --> V[Visualization and results]
 V --> Q[Verification, validation and uncertainty]
 Q --> A[Clinician review or research analysis]
```

Components: simulation kernel, experiment orchestrator, model registry, solver gateway, physiology, pharmacology, biomechanics, hemodynamics, surgical simulation, disease modelling, molecular simulation, virtual cohorts, sensitivity analysis, uncertainty quantification and validation. Support scenario comparison, parameter sweeps, checkpointing, reproducible execution, solver versioning, quotas and asynchronous CPU/GPU/HPC jobs.

### Digital twins

Represent specific organs or physiological processes, not an assumed complete replica of a human. Biological scales: molecular (binding/dynamics), cellular (signalling/metabolism/electrophysiology), tissue (deformation/growth/transport), organ (heart/lung/kidney), organ systems, coupled whole-patient models within validated boundaries, and populations. Inputs may include imaging, ECG/EEG, labs, history, genomics, medications and physiological observations. Support anatomical reconstruction, multimodal fusion, parameter estimation, calibration and temporal synchronization. Track missing data and uncertainty.

### Pharmacological and treatment simulation

PK models absorption, distribution, metabolism and elimination; PD models biological effects; PBPK uses physiological compartments. Support drug exposure, interactions, organ impairment, regimen comparison, pharmacogenomics, therapeutic response, toxicity, combinations and population variability. Simulation is supplementary evidence, not proof of safety or efficacy and not a replacement for clinical trials. Synthetic exposure curves are educational only, not dosing calculators.

### Surgical and procedural simulation

Import imaging, reconstruct anatomy, compare approaches, assess constraints and rehearse procedures. Applications: cardiac hemodynamics and valve interventions; cardiothoracic planning; neurosurgical tumour localization; orthopaedic implant mechanics; oncology radiation planning; vascular flow; respiratory mechanics; obstetric emergency training; anaesthesia physiology; rehabilitation movement analysis. Consider VR/AR later. Clinical use requires model-specific validation and professional review.

### Research simulation

Virtual cohorts, in silico trials, molecular screening, disease progression, gene expression, systems biology, parameter optimization, sensitivity analysis, Monte Carlo experiments and AI-assisted scientific discovery. Research may explore unvalidated models only within isolated environments. Virtual experiments can prioritize physical studies, not universally replace them.

## 12. Scientific visualization

Independent shared infrastructure for 2D, 3D and 4D visualization, anatomy, medical imaging, physiology, molecular structures, neural pathways and disease progression. Support segmentation, volume rendering, mesh processing, anatomical layers, measurements, annotations, comparative views, animation and collaborative review.

| Classification | Meaning |
|---|---|
| Observed | Directly derived from measurements or imaging |
| Reconstructed | Computed from patient data |
| Reference | General educational anatomy |
| Simulated | Output of computational experiment |
| Hypothetical | Illustration of an unconfirmed condition |

Always display classification, provenance and limitations. Never present symptom-generated anatomy as actual patient anatomy.

### Example: pericardial effusion

Compare normal pericardial anatomy with a reference illustration of fluid accumulation; inspect actual echocardiography when available; reconstruct patient anatomy only from suitable imaging with verification. Explore fluid distribution and modelled effects of pressure on cardiac filling. Visualize possible tamponade as a complication, not an established diagnosis. Simulation must never delay urgent clinical assessment or treatment.

### MedMD integration

Patient evidence → hypotheses → model selection → experiment configuration → solver execution → visualization → uncertainty/evidence review → clinician decision. Refine hypotheses with new evidence. Foundation models coordinate; validated numerical models perform scientific calculations; clinicians retain authority.

## 13. Technology architecture

| Layer | Candidate technology |
|---|---|
| Clinical backend | Rust, Axum, Tokio, SQLx |
| Intelligence | Python, LangGraph, PyTorch |
| APIs | gRPC/Protobuf, REST, FHIR |
| Real time | WebSocket, WebRTC |
| Durable workflows | Temporal or equivalent |
| Streaming | Kafka, Flink where justified |
| Analytics | Polars, Spark |
| Storage/cache | PostgreSQL, S3-compatible storage, Redis |
| Frontend | React, TypeScript |
| Deployment | Containers, Kubernetes when justified |
| Observability | OpenTelemetry, Prometheus, Grafana |
| Identity | OIDC, OAuth 2.0, institutional SSO |

Rust owns clinical state, authorization, safety, audit, workflows and simulation metadata. Python/C++ and numerical runtimes handle AI and scientific computation. No direct AI writes to authoritative clinical records.

### Scientific computing candidates

| Technology | Application |
|---|---|
| OpenSim | Musculoskeletal modelling |
| OpenFOAM | Fluid dynamics |
| FEBio | Biomechanical finite elements |
| FEniCSx | PDE solutions |
| OpenCOR / CellML | Physiology |
| SBML / COPASI | Systems biology |
| Pulse Physiology Engine | Human physiology |
| Open Systems Pharmacology | PBPK |
| GROMACS / OpenMM | Molecular dynamics |
| 3D Slicer | Imaging and segmentation |
| ITK / VTK | Imaging and visualization |
| MONAI | Imaging AI |
| Cornerstone3D | Web DICOM viewer |
| vtk.js | Scientific web visualization |
| Three.js / WebGPU | Interactive rendering |
| PyTorch / JAX | Learned/differentiable simulation |
| CUDA | Accelerated computation |
| Slurm / Kubernetes Jobs | Scientific workload execution |

Evaluate licenses, accuracy, intended clinical use, interoperability and maintenance before adoption.

## 14. Repository architecture

```text
medryon/
├── apps/                         # clinical-web, research-web, administration-web, workstation,
│                                 # simulation-studio, visualization-workspace
├── crates/
│   ├── clinical-kernel/
│   ├── patient-state/
│   ├── organization/
│   ├── identity-policy/
│   ├── clinical-workflow/
│   ├── encounters/
│   ├── nursing/
│   ├── emergency/
│   ├── diagnostics/
│   ├── imaging/
│   ├── pharmacy/
│   ├── surgery/
│   ├── inpatient/
│   ├── care-coordination/
│   ├── facility-operations/
│   ├── terminology/
│   ├── clinical-safety/
│   ├── clinical-execution/
│   ├── consent/
│   ├── audit/
│   └── interoperability/
├── intelligence/
│   ├── medmd/                    # discovery, patient state, hypotheses, evidence,
│   │                             # specialist/intervention reasoning, evaluation
│   ├── medai/
│   ├── model-gateway/
│   ├── model-registry/
│   └── knowledge-gateway/
├── research/                     # studies, cohorts, genomics, computational medicine, governance
├── departments/                  # general medicine, cardiology, neurology, oncology, registry
├── simulation/
│   ├── simulation-kernel/
│   ├── experiment-orchestrator/
│   ├── model-registry/
│   ├── solver-gateway/
│   ├── physiology/
│   ├── pharmacology/
│   ├── biomechanics/
│   ├── hemodynamics/
│   ├── surgical-simulation/
│   ├── disease-modelling/
│   ├── molecular-simulation/
│   ├── virtual-cohorts/
│   ├── sensitivity-analysis/
│   ├── uncertainty-quantification/
│   └── validation/
├── digital-twin/                 # patient model, anatomy, physiological state, organ models,
│                                 # multimodal fusion, estimation, calibration, synchronization
├── visualization/                # rendering, atlas, DICOM, volume, meshes, scientific/molecular/
│                                 # temporal visualization, collaborative annotations
├── packages/                     # design system, clinical components, visualization,
│                                 # workflow builder, shared contracts
├── contracts/                    # protobuf, OpenAPI, FHIR, events
├── infrastructure/
│   └── scientific-computing/     # CPU/GPU workers, HPC, experiment storage
├── migrations/facilityos/
├── tests/                        # safety, integration, interoperability, synthetic cases, E2E
└── docs/
```

Logical structure only; reconcile with actual FacilityOS repository before creating or moving packages.

## 15. UI/UX architecture

Design a calm, modern professional operating environment rather than a conventional administrative dashboard. Use role-aware navigation, a primary workspace and contextual intelligence panel. Support desktop, multi-monitor scientific canvases, tablet bedside use, keyboard navigation, accessibility, interruption recovery, autosaved drafts, data freshness and low-bandwidth workflows.

### Proposed design system

| Token | Hex |
|---|---|
| Deep teal | #163D46 |
| Primary | #087F8C |
| Graphite | #14212B |
| Canvas | #F4F7F9 |
| Surface | #FFFFFF |
| Border | #CBD5E1 |
| Normal | #15803D |
| Caution | #D97706 |
| Critical | #DC2626 |
| Information | #2563EB |

Status must never depend on colour alone. Validate contrast and accessibility before finalizing.

### Navigation

Overview, Patients, Encounters, Departments, Diagnostics, Care Teams, MedMD, Research, Simulation Studio, Operations, Governance. Scientific visualization is accessible contextually and as a dedicated workspace. Adapt navigation to role, facility and permissions.

### Patient workspace

Persistent patient identity and allergy context; current observations and freshness; summary, timeline, results, medications, MedMD and relevant visualization/simulation views. Include active encounter, care plan, diagnostic evidence, medication reconciliation and clinical investigation. AI outputs visibly distinguish hypotheses from confirmed findings. Demonstration records must be synthetic.

### Simulation Studio

Central interactive scientific canvas; model hierarchy on left; experiment configuration on right; results timeline below. Support physiological parameters, boundary conditions, initial state, baseline/alternative scenarios, pressure/flow or other model outputs, uncertainty, evidence references, limitations, collaborative annotations and reproducible experiment history. Clearly separate clinical mode from research sandbox. Provide 3D rotation, layers, comparison, measurements and patient-specific provenance where applicable.

## 16. Safety, security and governance

- Verified professional and institutional identity; role, department, patient relationship and purpose-based authorization.
- Versioned consent, tenant isolation, data residency, encryption, tamper-evident audit and controlled break-glass access.
- Signed and validated clinical actions; AI uncertainty, abstention, independent verification and monitoring.
- Research ethics, approved datasets, de-identification and purpose limitation.
- Simulation verification (numerical correctness), validation (fitness for intended use), calibration, sensitivity and uncertainty analysis; record model/solver versions, inputs, assumptions and outputs. Restrict unvalidated models to research or education. Never allow simulation to delay emergency care.
- Backups, tested recovery, downtime procedures and essential clinical operation without AI.

Design for applicable Ghana Data Protection Act, GDPR, HIPAA, medical-device regulation, ISO 27001, ISO 14971 and IEC 62304. Architecture does not establish compliance or certification; jurisdiction-specific legal, clinical and regulatory review is required.

## 17. Deployment

Support cloud SaaS, private/on-premises, hybrid and edge deployment. Local care must survive remote AI and network outages. Offline synchronization requires explicit conflict resolution, authorization and audit. Scientific workloads run separately from latency-sensitive clinical transactions with quotas and resource isolation.

## 18. FacilityOS migration

1. Inventory existing APIs, schemas, workflows, dependencies and capabilities.
2. Establish Rust boundaries, identity, patient context, contracts and events.
3. Preserve consumers with versioned compatibility adapters.
4. Migrate domains incrementally with reconciliation and regression tests.
5. Introduce unified design system and workspaces.
6. Integrate MedMD using synthetic cases and governed interfaces.
7. Validate workflows, stage cutovers and retire legacy components only after acceptance.

Avoid destructive migrations, uncontrolled dual writes and breaking MedAPP integrations.

## 19. Engineering roadmap

| Phase | Program |
|---|---|
| 0 | Existing code assessment and architecture approval |
| 1 | Identity, organization, clinical kernel, audit |
| 2 | FacilityOS evolution and compatibility |
| 3 | Professional experience and patient workspace |
| 4 | Configurable department framework |
| 5 | Advanced diagnostics, inpatient, surgery, emergency |
| 6 | Governed MedMD integration |
| 7 | Medical research environment |
| 8 | Validated multimodal and specialty intelligence |
| 9 | Institutional readiness and clinical validation |
| 10 | Ecosystem integrations and specialty expansion |

Parallel simulation program: (1) anatomical atlas and imaging viewer; (2) patient-specific reconstruction; (3) reference physiology; (4) validated organ models; (5) PK/PD; (6) patient calibration; (7) procedural planning; (8) virtual cohorts; (9) multisystem twins; (10) AI-assisted computational discovery. Cardiovascular medicine is a proposed first specialty, subject to data, expertise, compute and validation feasibility. Phases are dependencies and priorities, not time estimates.

## 20. Architecture documentation register

| ID | Specification |
|---|---|
| MED-ARCH-001 | Master system architecture |
| MED-ARCH-002 | FacilityOS migration |
| MED-ARCH-003 | Clinical operating kernel |
| MED-ARCH-004 | Institutional and department architecture |
| MED-ARCH-005 | Patient state and clinical data model |
| MED-ARCH-006 | Clinical workflow engine |
| MED-ARCH-007 | MedMD integration |
| MED-ARCH-008 | Model and intelligence infrastructure |
| MED-ARCH-009 | Medical research |
| MED-ARCH-010 | Interoperability and terminology |
| MED-ARCH-011 | Clinical safety and governance |
| MED-ARCH-012 | Security and privacy |
| MED-ARCH-013 | Infrastructure and deployment |
| MED-ARCH-014 | UI/UX information architecture |
| MED-ARCH-015 | Design system |
| MED-ARCH-016 | Testing and clinical validation |
| MED-ARCH-017 | Engineering implementation specification |
| MED-ARCH-018 | Medical simulation |
| MED-ARCH-019 | Patient digital twins |
| MED-ARCH-020 | Scientific visualization |
| MED-ARCH-021 | Computational pharmacology |
| MED-ARCH-022 | Surgical and procedural simulation |
| MED-ARCH-023 | Scientific computing and HPC |
| MED-ARCH-024 | Simulation verification and validation |
| MED-ARCH-025 | Virtual clinical trials and experimentation |

Each specification should include requirements, boundaries, data models, interfaces, state machines, failure scenarios, architectural decisions and acceptance criteria.

## 21. Scientific foundations for further investigation

- [Virtual Physiological Human Institute](https://www.vph-institute.org/)
- [Physiome Project](https://physiomeproject.org/)
- [Open Systems Pharmacology](https://www.open-systems-pharmacology.org/)
- [OpenSim](https://opensim.stanford.edu/)
- [3D Slicer](https://www.slicer.org/)
- [Avicenna Alliance](https://avicenna-alliance.com/)
- [Living Heart Project](https://www.3ds.com/industries/life-sciences-healthcare/living-heart)

These are previously identified starting points, not a completed literature review or verified clinical integration list.

## 22. Next steps and open decisions

Run two parallel tracks: system architecture (repository assessment, domain boundaries, kernel, data and contracts) and product experience (design system, information architecture, application shell, patient/department/simulation workspaces and HTML prototypes). Do not treat this document as an approved implementation contract until existing FacilityOS code, schemas, APIs, clinical requirements and scientific feasibility have been assessed. Technology choices, colours, repository structure and first simulation specialty are provisional. Interactive chat mockups and external visual references are represented here by textual specifications and Mermaid diagrams rather than embedded executable prototypes.

**Core principle: Observe → Understand → Simulate → Intervene → Reassess.** Medryon provides the governed environment; clinicians retain clinical authority; scientific models must be validated for their intended use.
