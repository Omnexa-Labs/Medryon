# MedMD — Clinical AI Research and Conversation Archive

**Project:** MedMD, an experimental multispecialty clinical AI harness for FacilityOS / MedAPP  
**Organization:** Omnexa Labs  
**Archive prepared:** 14 November 2026  
**Discussion covered:** 10–14 November 2026  
**Document type:** Research notes, question archive, and conceptual-architecture record — **not an implementation plan**

> **Reading note.** This document collects and reorganizes the MedMD research and design discussion conducted in this conversation. The user's questions are preserved verbatim (including spelling). Reported studies and numerical results are reproduced **as claims made in the earlier conversation**, not presented as newly verified research. Direct URLs are supplied where the conversation provided them. Original proposals, hypotheses, design names, and research ambitions are clearly distinguished from published evidence. The fictional medical examples are illustrations, **not patient-specific guidance**.

---

## Contents

1. Scope and provenance
2. Complete archive of the user's MedMD questions
3. The original MedMD research objective
4. Research findings: general frontier models, clinical models, and orchestration
5. Research systems examined
6. First concept: a physician-supervised multispecialty clinical harness
7. What was missing from the first design
8. Deeper research: the limits of agent councils and one-shot diagnosis
9. The *Good Doctor* inspiration and its clinical reasoning interpretation
10. MedMD Clinical Discovery Loop
11. A clinical hypothesis and evidence model
12. Seven cognitive capabilities and shared patient state
13. Evidence investigation and value of information
14. Evidence interpretation and updating beliefs
15. Mechanistic Insight Synthesis
16. Treatment and intervention synthesis
17. Emergency and time-critical exceptions
18. Conditional multi-agent collaboration
19. Clinical Hypothesis Ledger and sample schema
20. Longitudinal FacilityOS interaction
21. Clinical safety, authorization, and clinical workflow verification
22. African and global clinical context
23. Research evaluation, ablations, and experimental questions
24. Proposed research identity for Omnexa Labs
25. Explicit limitations, open questions, and research boundaries
26. Source and reference directory
27. Historical progression of the discussion

---

## 1. Scope and provenance

This archive has four goals:

- Preserve **every MedMD-related user prompt in this discussion**, in original wording.
- Collect the research observations and examples discussed in the assistant's responses, including specific reported research findings and benchmarks.
- Document the evolution of the **conceptual MedMD architecture**, from a specialty-agent team to a hypothesis-driven, evidence-seeking clinical discovery system.
- Keep separate: **(a) published/reported findings, (b) ideas proposed during our discussion, (c) future research questions, and (d) unresolved clinical and regulatory concerns**.

**Outside scope:** task prioritization, engineering sprints, development timelines, launch plans, backlog tickets, and production deployment instructions. Some illustrative data contracts and workflows are retained because they were part of the original research conversation, but this is *not* a build specification.

### Context carried into the MedMD conversation

FacilityOS is an AI-first clinical operating layer of MedAPP, with patient encounters, practitioner workspaces, triage and observations, labs, imaging, medications, consults, clinical teams, transfers, clinical documentation, and safety workflows. The proposed MedMD feature is a future, **experimental**, physician-facing clinical reasoning capability integrated into that environment. The ambition is an internationally capable system that can be adapted to African settings rather than assuming all medicine is practiced in a high-resource US hospital.

The research premise was that frontier general-purpose reasoning models may be strong enough to form the basis of a robust clinical harness, with specialized agents, clinical grounding, structured evidence interpretation, and oversight providing additional value. Whether the harness genuinely improves decisions **must be demonstrated empirically**.

---

## 2. Complete archive of the user's MedMD questions

### Query 1 — Initial MedMD research request (10 November 2026)

> Now that facilityOS is established, and current general frontier model outperform clinical AI, I want us to experiment a future feature, MedMD for facilityOS, a clinical harness for multispecial AI MD agents for doctors, so currently research current clinical AI and how robust we can build the harness

**Intent expressed:** Research the current clinical-AI landscape and design a robust multispecialty clinical harness for physicians within FacilityOS. The premise about model superiority was treated as a claim requiring careful interpretation, not an established universal fact.

### Query 2 — Request for deeper architecture (10 November 2026)

> Dig a little deeper, this architecture does not meet my expectation, do not hold back, give it your all,

**Intent expressed:** Move beyond an organizational chart of supervisor plus specialty agents and develop a more fundamental architecture for clinical intelligence, evidence-seeking, uncertainty management, workflow interaction, and original research.

### Query 3 — *The Good Doctor* as the central inspiration (10 November 2026)

> Let pick inspiration from a movie call, The Good Doctor, one thing i learned is medicine is evidence based, but before that we have assumption, they were all learned surgeons, so before they person a surgery or pescribe a medicine for a patient, doctors first list a possible assumptions backed by medical evidence, they run test to confirm, when the test comes out, they interprate the test agaisnt their assumption of which the test either confirm their assumption or push them further to make srcond assumption, run the test again, that is the cycle, so after the test confirm their assumptions, then they start to think of medical procedures, either surgery or  non surgery prescription, that is a very nice workflow and if ths harness can learn inspiration from there, the was also instance whete Dr Morphy because of his exceptionally brain could connect medical dots to devise the most appropriate health procedure backed by his exceptoonal knowledge in anatomy and physiology and medicine. So that should be the harness inspiration

**Intent expressed:** Base the harness on the cycle of proposing evidence-supported hypotheses, testing, interpreting results, updating hypotheses, and selecting medically justified interventions. Also reproduce, as a research target, the ability to connect anatomy, physiology, pathology, and medical knowledge to generate insightful—but verifiable—clinical explanations. The television drama was used as an inspiration, **not clinical evidence**.

### Query 4 — Request to convert the discussion to Markdown (10–14 November 2026)

> Now convert everything to markdown, this is not implementation plan, just covert every research and my queries to markdown

The same request was repeated:

> Now convert everything to markdown, this is not implementation plan, just covert every research and my queries to markdown

**Intent expressed:** A complete research-and-query archive, not a project plan. This document is that archive.

---

## 3. The original MedMD research objective

The first answer described MedMD as a **virtual multidisciplinary clinical intelligence team** for authorized clinicians using FacilityOS. Instead of training a separate medical foundation model at the outset, the proposed research direction was to place strong frontier models within a structured system of:

- Patient-specific, authorized longitudinal clinical context.
- Clinical reasoning and differential diagnosis.
- Medical knowledge, guideline, and literature grounding.
- Specialist consultation and differing opinions.
- Clinical calculations and safety verification.
- Explicit uncertainty and missing-data handling.
- Reviewable recommendations, not independently authorized clinical decisions.
- Verifiable interaction with FacilityOS records and workflows.

The original high-level proposition was:

> A reusable clinical agency and assurance architecture that can incorporate improving frontier models while maintaining stable clinical governance.

The subsequent discussion judged that vision **necessary but insufficient** because it explained which agents participated, but not deeply enough **how clinical intelligence itself operated**.

---

## 4. Research findings: frontier models, specialist clinical AI, and orchestration

### 4.1 Reported comparative medical-model results

The initial answer reported a June 2026 *Nature Medicine* comparison of general frontier models and specialist clinical assistants. The previously quoted MedQA figures were:

| System | Previously reported MedQA accuracy |
|---|---:|
| Gemini 3.1 Pro | 97.4% |
| GPT-5.2 | 94.2% |
| Claude Opus 4.6 | 90.2% |
| OpenEvidence | 89.6% |
| UpToDate Expert AI | 88.4% |

The discussion also reported higher frontier-model scores on HealthBench and blinded clinician-question evaluations.

**Important qualification:** These numbers are preserved from the earlier answer; the archive has **not independently checked the paper, its denominator, prompting protocol, statistical uncertainty, or publication record**. Exam-style knowledge performance is not proof of superiority for patient-specific diagnosis, management, safety, equity, or patient outcomes. Performance can vary by task and model version.

### 4.2 Microsoft's sequential diagnosis / MAI-DxO results

The earlier discussion reported that Microsoft MAI-DxO achieved approximately:

- **83%** diagnostic accuracy on a set of difficult *New England Journal of Medicine* cases.
- **80%** diagnostic accuracy on its reported MIMIC-IV emergency-care evaluation.
- Physician comparison figures of roughly **22–36%** on complex cases and **47%** on the emergency cases under the study conditions.

The architectural implication discussed was not simply that more agents improve medicine. It was that **sequential information gathering, conditional test selection, hypothesis revision, and explicit diagnostic reasoning** can outperform a one-shot diagnosis in some controlled evaluations.

The limitations remain substantial: benchmark-specific tasks, simulated or retrospective inputs, comparator design, and lack of demonstrated autonomous real-world safety.

- Research framework discussed: https://microsoft.github.io/sdbench/

### 4.3 Structured clinician–AI collaboration

A March 2026 randomized study was described as involving **70 clinicians**, with structured clinician–AI collaboration yielding diagnostic accuracy around **82–85%** compared with **75%** with conventional resources.

A separate randomized study was reported to find that **incorrect AI suggestions can significantly degrade physicians' diagnostic performance**, including after AI-literacy training.

Implications:

- Human sign-off alone does not eliminate automation bias.
- Explanations must not become persuasive, unchallengeable authority.
- Clinicians should be able to inspect source evidence, competing hypotheses, contradictory findings, and uncertainty.
- UI design and clinician–AI interaction are part of clinical safety.

These are previously reported research observations; study details and exact effect sizes should be checked before use in a publication.

### 4.4 Real-world African evidence

A 2026 cluster-randomized trial in **16 Kenyan primary-care facilities**, reportedly involving **9,691 patients**, was described as showing **no statistically significant improvement in its primary treatment-failure outcome** with LLM-assisted clinical decision support. The earlier discussion reported no intervention-related serious-adverse-event safety signal.

The practical research lesson was that strong benchmark scores do not necessarily translate into improved clinical outcomes, especially when resource constraints, clinical workflow, adoption, local disease patterns, training, language, and availability of interventions affect care.

**This is an example of why MedMD requires local clinical evidence, not just a global model score.**

### 4.5 Long-horizon EHR agency and PhysicianBench

The October 2026 Stanford/PhysicianBench discussion reported a top single-attempt success rate of approximately **46%** on long-horizon clinical tasks. A characteristic failure involved an AI agent correctly **describing** a laboratory order or action in clinical notes while failing to **perform** the corresponding operation in an EHR sandbox.

The distinction introduced was:

1. **Clinical reasoning correctness:** is the proposed assessment appropriate?
2. **Clinical workflow correctness:** did an authorized, intended action actually occur in the system?
3. **Clinical outcome:** did that action benefit the patient, given appropriate safeguards and oversight?

These are three different things and must not be conflated.

- Article discussed: https://hai.stanford.edu/news/measuring-what-medical-ai-can-actually-do

### 4.6 More multi-agent reasoning can perform worse

The deeper research response reported:

- A 2026 on-premise clinical-agent study in *Nature Medicine* where adding a differential-diagnosis critic lowered accuracy from **88.4% to 87.1%** in the cited experiment.
- A 2026 EMNLP study suggesting that multi-agent agreement can conceal inconsistent or correlated reasoning.
- Other reported comparisons showing higher token consumption and latency with only modest gains from complex agentic orchestration.

Research lesson: **a council of differently named agents is not a clinical reasoning method.** If their data, model and biases overlap, consensus may amplify error. Extra agents must show incremental benefit in controlled experiments.

### 4.7 Longitudinal AI clinical reasoning

Google AMIE's 2026 work was described as exploring longitudinal care across multiple visits, evolving health information, treatment responses, clinical guidelines, and medication management. A separate real-world feasibility study was reported to involve **98 patients** undergoing both an AI interaction and a clinical visit with active clinical supervision.

The conceptual importance was that care is **not one-shot diagnosis**. Earlier treatments, disease evolution, new findings, and patient outcomes should cause reassessment of a working diagnosis and care strategy.

- Google article discussed: https://research.google/blog/exploring-the-feasibility-of-conversational-diagnostic-ai-in-a-real-world-clinical-study/

### 4.8 General research interpretation

The conversation converged on the following interpretation:

> Clinical AI capability is progressing faster than evidence for safe real-world clinical deployment. More powerful models are useful building blocks; clinical advantage depends on how evidence, tools, oversight, time, and actual care workflows are combined.

That statement is the research direction discussed, not a claim that MedMD has been validated.

---

## 5. Research systems examined

### 5.1 Microsoft MAI Diagnostic Orchestrator (MAI-DxO)

**Discussed capability:** Stepwise diagnostic reasoning with question selection, differential diagnoses, physician-like competing perspectives, gathering new information, review of results, and attention to testing cost.

**MedMD inspiration:** A process that uses tests because their results are expected to change the differential or management, rather than merely retrieving a guideline and returning the first plausible disease.

**Caution:** A benchmarked diagnostic orchestrator is not an autonomous hospital physician.

Reference: https://microsoft.github.io/sdbench/

### 5.2 Google's Articulate Medical Intelligence Explorer (AMIE)

**Discussed capability:** Conversational diagnostic consultation, relevant follow-up questions, patient dialogue, clinical uncertainty, and longitudinal interactions.

**MedMD inspiration:** Maintain encounter state, ask only clinically relevant questions, adapt to new information, and give clinicians a clear record of the consultation.

**Caution:** Feasibility and simulated assessments do not establish clinical deployment safety.

Reference: https://research.google/blog/exploring-the-feasibility-of-conversational-diagnostic-ai-in-a-real-world-clinical-study/

### 5.3 MIRA — Medical Intelligence for Reasoning and Action

**Discussed capability:** Clinical reasoning connected to simulated EHR actions, including retrieving information, proposing investigations, considering diagnoses, and planning care.

**MedMD inspiration:** Reasoning must be linked to real, typed, auditable clinical objects rather than only to generated prose.

**Caution:** Simulated EHR success is different from approved real-world patient management.

Reference discussed: https://www.nature.com/articles/s41586-026-10675-5

### 5.4 Google MedGemma 1.5

**Discussed capability:** Domain-specialized medical text and medical imaging research abilities.

**MedMD inspiration:** Specialized models may be evaluated as modular capabilities where they provide measurable value in radiology, pathology, or related domains.

**Caution:** Specialized-model availability is not a claim that the model is safe for diagnosis or treatment without adaptation and external validation.

Reference: https://deepmind.google/models/gemma/medgemma/

### 5.5 OpenEvidence and UpToDate Expert AI

**Discussed role:** Examples of specialty-oriented clinical reference and AI-assistance products included in the earlier comparative discussion.

**MedMD inspiration:** High-quality clinical evidence retrieval, clinician-appropriate presentation, and transparent source citations remain important even when more general models score strongly on medical assessments.

### 5.6 Medical evaluation environments

- MedHELM: https://medhelm.org/
- Sequential diagnosis benchmark (SDBench): https://microsoft.github.io/sdbench/
- MIRA research: https://www.nature.com/articles/s41586-026-10675-5
- PhysicianBench discussion: https://hai.stanford.edu/news/measuring-what-medical-ai-can-actually-do

The conversation argued for combining benchmark suites with local physician-adjudicated cases and longitudinal FacilityOS simulations.

---

## 6. First concept: a physician-supervised multispecialty clinical harness

The earliest design proposed an **Attending / Supervisor Orchestrator** coordinating specialist capabilities for authorized FacilityOS doctors.

### First conceptual flow

```text
FacilityOS clinical workspace
        ↓
Identity / authorization / consent / encounter context
        ↓
Clinical Attending Orchestrator
        ↓
Relevant specialist consultants (activated conditionally)
        ↓
Clinical grounding + laboratory / drug / EHR tools
        ↓
Independent clinical safety and verification
        ↓
Physician review and signature
        ↓
FacilityOS authorized execution gateway
        ↓
Clinical outcome and audit trail
```

### Specialist capabilities mentioned

| Specialty / capability | Initial purpose |
|---|---|
| Internal Medicine | Adult multisystem diagnostic reasoning and comorbidities |
| Emergency Medicine | Urgency detection, immediate-assessment needs, escalation |
| Cardiology | Cardiovascular findings and investigations |
| Neurology | Neurological presentations and important red flags |
| Pediatrics | Age-specific clinical reasoning and pediatric considerations |
| Obstetrics & Gynecology | Pregnancy and reproductive-health constraints |
| Infectious Disease | Infection reasoning, local pathogens, antimicrobial stewardship |
| Nephrology | Renal trends, electrolytes, medication-related renal concerns |
| Clinical Pharmacology | Medication reconciliation, interactions, contraindications |
| Radiology | Report/image-related support only where validated |
| Clinical Skeptic / critic | Challenge hypotheses, surface gaps and contradictions |
| Clinical Attending | Case synthesis and selection of needed consultants |

The early answer explicitly warned that these were **capability profiles**, not necessarily independent models or continuously active processes. A routine case might need one model and tools, while a complex case might justify independent specialist opinions.

### Three collaboration strategies examined

| Strategy | Nature | Intended use |
|---|---|---|
| Single attending + tools | One central model, direct use of evidence/calculators | Routine clinician questions, low-complexity tasks |
| Supervisor + parallel consultants | Independent specialty opinions, then synthesis | Multisystem or uncertain clinical questions |
| Sequential multidisciplinary board | Revisable hypotheses, disagreement, more evidence | Selected complex cases with demonstrated benefit |

### First high-level prompting structure

The first design described separate layers for:

- A core clinical identity and role boundary.
- Clinical reasoning and differential formulation.
- Specialty-specific competencies and scope.
- Jurisdiction and facility policy.
- Authorized and time-stamped patient context.
- Tool-use protocol and results.
- Structured clinical outputs and uncertainty.
- Independent verification and escalation.

An illustrative system-role statement was:

> You are a clinical decision-support agent serving authorized healthcare professionals in FacilityOS. Analyze the current question, retrieve permitted clinical information, make evidence-supported assessments, identify missing or conflicting information, consult relevant specialist capabilities, and prepare reviewable proposals. Never invent test results, examination findings, or patient history. You are not the treating clinician and cannot independently authorize prescriptions, orders, admissions, discharge, or transfers.

### First answer's assessment

The first architecture established sensible organizational and safety boundaries, but it did not yet answer **how the harness should think, what makes a hypothesis testable, how to decide whether further evidence is worth collecting, or how new findings should change the system's beliefs**.

That gap led directly to the user's request to go deeper.

---

## 7. What was missing from the first design

The second discussion explicitly rejected a merely organizational design of a hospital-like AI team. It identified several missing functions:

1. **Clinical state reconstruction.** A clinician integrates events through time, not just a current encounter.
2. **Competing explanatory hypotheses.** The system should maintain multiple possible causes without assuming one explains every finding.
3. **Evidence-seeking behavior.** It needs to decide which question, test, review, or consultation is worth doing next.
4. **Uncertainty management.** It needs to distinguish supported facts, missing information, contradictory evidence, and speculative conclusions.
5. **Mechanistic thinking.** It should reason across anatomy, physiology, pathology, and pharmacology, while testing proposed connections.
6. **Care decisions under uncertainty.** Diagnosis and intervention need not happen in a strict one-way sequence.
7. **Longitudinal reassessment.** The diagnosis and treatment plan may change with response, deterioration, new results, or follow-up.
8. **Verified clinical actions.** A generated statement is not a verified EHR order.
9. **Clinical safety beyond an AI critic.** Independent deterministic checks, authorization, and human oversight are needed.
10. **Incremental scientific value.** Multi-agent complexity should demonstrate measurable benefit over strong single-model baselines.

The resulting research reframing was:

> MedMD should be a stateful, evidence-seeking, multispecialty clinical reasoning system that maintains a continuously revisable understanding of a patient's condition, coordinates diagnostic and management reasoning, and translates its conclusions into verifiable, physician-authorized clinical workflows.

---

## 8. Deeper research: beyond agent councils and one-shot diagnosis

The second response emphasized the contrast between **performing a specialty role** and **implementing a clinical cognitive process**.

A role label such as “Cardiology Agent” adds little unless it brings genuinely distinct and valid evidence, tools, scope, reasoning methods, or evaluations. Having multiple instances of the same model review each other's conclusions can produce correlated confidence rather than independent insight.

The discussion therefore proposed **conditional reasoning modes** rather than a permanent medical board:

- **Direct reasoning:** brief clinical support when the question is narrow and sufficient evidence exists.
- **Grounded analysis:** retrieve targeted records/guidelines and perform appropriate calculations.
- **Hypothesis-driven investigation:** maintain and test competing explanations when the case is uncertain.
- **Selective multispecialty consultation:** consult only when specialty insight is expected to change the decision.
- **Longitudinal reassessment:** revisit a prior decision in light of response, follow-up, or a newly available result.
- **Time-critical escalation:** activate validated urgent-care pathways without awaiting a long reasoning chain.

The second response also proposed an explicit **patient-state model** and independent evaluation of:

- Diagnostic reasoning.
- Test/question selection.
- Mechanistic explanations.
- Treatment-option synthesis.
- EHR tool use and actual state changes.
- Physician understanding and performance.
- Real-world clinical impact.

These were **design hypotheses**, not evidence that any particular configuration is currently superior.

---

## 9. *The Good Doctor*: the user's scientific inspiration

The user described a striking pattern observed in the medical drama *The Good Doctor* (featuring Shaun Murphy): physicians start with explanations for a patient's presentation, seek evidence through tests and examinations, interpret those results against their original assumptions, revise explanations, and finally consider appropriate procedural or nonprocedural interventions.

The user also singled out the character's ability to connect medical findings through **anatomy, physiology, disease processes, and accumulated clinical knowledge** to recognize an uncommon but clinically important explanation or treatment pathway.

The assistant translated those observations into two design principles.

### Principle 1: Medicine as scientific investigation

```text
Clinical observation
    → Candidate hypotheses
    → Predictions from each hypothesis
    → Select informative evidence
    → Collect authorized evidence
    → Interpret results against predictions
    → Revise hypothesis set
    → Repeat if further investigation has value
```

This became the proposed **MedMD Clinical Discovery Loop (CDL)**.

### Principle 2: Medicine as mechanistic problem-solving

```text
Anatomical findings
    + Physiological mechanisms
    + Pathology / disease knowledge
    + Pharmacological factors
    + Patient-specific observations
                 ↓
       Mechanistic synthesis
                 ↓
       Testable new explanation
                 ↓
       Independent verification
                 ↓
       Physician consideration
```

This became the proposed **MedMD Mechanistic Insight Synthesis (MIS)** capability.

### Medical qualifications noted in the conversation

The conversation explicitly corrected the overly neat fictional sequence in which a test “confirms” a diagnosis and treatment follows only after certainty:

- A diagnosis is often probabilistic, not binary.
- Test results can strengthen, weaken, or fail to meaningfully change a hypothesis.
- Negative tests do not necessarily rule out disease; positive tests do not necessarily confirm it.
- Multiple diseases may coexist.
- In emergencies, urgent evaluation and treatment may need to proceed while diagnosis remains uncertain.
- A dramatic, creative theory is not a safe basis for an unvalidated clinical intervention.

**The television plot is a useful inspiration for research questions, not a source of clinical practice guidelines.**

---

## 10. MedMD Clinical Discovery Loop (CDL)

The final conceptual answer placed the **Clinical Discovery Controller** at the center of MedMD. The controller maintains a living clinical case state and decides when to invoke additional analysis or expertise.

### Proposed stages

| Stage | Central question | Conceptual output |
|---|---|---|
| 1. Observe | What do we actually know? | Time-stamped, source-linked findings |
| 2. Hypothesize | What explains the findings? | Competing diagnostic hypotheses |
| 3. Predict | What should follow if each hypothesis is true? | Testable predictions and disconfirming findings |
| 4. Investigate | What new information is worth seeking? | Prioritized, reviewable information requests |
| 5. Interpret | What did the new evidence show? | Result interpretation with uncertainty |
| 6. Revise | Which hypotheses gained or lost support? | Updated hypothesis set and gaps |
| 7. Assess decision readiness | Is more evidence necessary or beneficial? | Choice to investigate, monitor, or discuss management |
| 8. Synthesize interventions | Which clinical responses have support? | Comparative options with risks and limitations |
| 9. Review and reassess | What was authorized, done, and observed next? | Clinician review and longitudinal updates |

It is a **recurrent** loop. It need not always start from scratch, and it should stop seeking data when additional investigation is unlikely to change care enough to justify the burden.

### Conceptual flow diagram

```mermaid
flowchart TD
    A[FacilityOS clinical event] --> B[Compile authorized patient state]
    B --> C{Time-critical concern?}
    C -->|Yes| E[Notify responsible clinicians and validated urgent pathways]
    C -->|No| F[Clinical Discovery Controller]
    E --> F
    F --> G[Generate and maintain clinical hypotheses]
    G --> H[Mechanistic synthesis and targeted consultation]
    H --> I[Evaluate value of further evidence]
    I --> J{Further evidence warranted?}
    J -->|Yes| K[Propose question examination test or consult]
    K --> L[Clinician authorization and results]
    L --> M[Interpret evidence and update state]
    M --> G
    J -->|No| N[Decision-readiness assessment]
    N --> O[Compare management options]
    O --> P[Independent safety verification]
    P --> Q[Physician review and signature]
    Q --> R[Authorized FacilityOS action with state verification]
    R --> S[Monitor outcomes and reassess]
    S -->|Material new evidence| G
```

The diagram expresses a **research architecture**. It is not a claim of proven clinical safety, nor a production deployment workflow.

---

## 11. The clinical hypothesis and evidence model

A pivotal design conclusion was that MedMD's central clinical object should be **a hypothesis, not a chat message from a specialty agent**.

### Hypothesis properties discussed

Every clinically relevant candidate explanation should record:

- The proposed diagnosis or clinical explanation.
- Its hypothesized anatomical, physiological, or pathological mechanism.
- Findings it explains.
- Supporting observations and evidence sources.
- Opposing or contradictory observations.
- Findings that remain unexplained.
- What evidence would be expected if the hypothesis were correct.
- What evidence would weaken it or justify considering alternatives.
- Clinical severity or harm if overlooked.
- Qualitative likelihood, or calibrated quantitative estimates when defensible.
- Relevant uncertainty and unanswered questions.
- Versioned changes as new information arrives.

### Illustrative differential table

| Hypothesis | Support | Contradiction or gap | Interpretation |
|---|---|---|---|
| H1: Condition A | Observations 1 and 2 | Observation 4 unexplained | Under investigation |
| H2: Condition B | Observations 2 and 3 | An expected sign is absent | Support weakened, not necessarily excluded |
| H3: Condition C | Relevant risk factor | Discriminating test not available | Important to consider |
| H4: Two coexisting conditions | Separately explains two symptom clusters | Needs additional evidence | Under investigation |

These labels are placeholders, not a clinical case diagnosis.

### Central logic

The assistant noted that the ledger should allow clinicians to inspect **what changed and why**. If the system says H1 became less likely after result R2, there should be an explicit connection to the prior expectation and the observed result, including limitations.

The ledger is **not** the model's private, hidden internal reasoning. It is an external, structured record of clinical observations, hypotheses, evidence, and reviewable decisions.

---

## 12. Seven cognitive capabilities and shared patient state

The final answer proposed seven cooperating *cognitive capabilities*. These are functions, not automatically seven separate LLM processes.

### 12.1 Patient State Modeler

Reconstructs an authorized, time-stamped picture of the patient across encounters:

- Presenting symptoms and chronological evolution.
- Medical and family history where relevant and available.
- Medications, allergies, treatments, and prior responses.
- Vital signs, examinations, nursing observations.
- Laboratory, imaging, pathology, microbiology, and other relevant results.
- Comorbidities, clinical context, and available resources.
- Contradictory, outdated, incomplete, or uncertain information.

Crucially, it distinguishes **observed facts** from **clinical interpretation** and from **missing information**.

### 12.2 Hypothesis Scientist

Generates and revises candidate explanations of symptoms and findings. For each candidate, asks:

1. What does it explain?
2. What does it not explain?
3. Which findings should be present if it is correct?
4. Which findings would weaken it?
5. What is the danger of missing it?

It can consider common explanations, serious cannot-miss explanations, multiple coexisting conditions, and unusual hypotheses when evidence warrants them.

### 12.3 Evidence Investigator

Identifies the most useful missing information, potentially including a history question, examination, laboratory investigation, imaging, record review, or specialty consultation. Proposed actions remain subject to appropriate clinical authorization.

### 12.4 Evidence Interpreter

Compares returned results with recorded expectations, accounting for test limitations, patient context, chronology, alternative explanations, and the possibility that findings are inconclusive.

### 12.5 Mechanistic Insight Scientist

Explores whether findings are connected through recognized or plausible anatomical, physiological, pathological, and pharmacological mechanisms. Its outputs must retain explicit evidence levels and testable predictions.

### 12.6 Intervention Strategist

Compares medical, nonprocedural, procedural, conservative, rehabilitative, and monitoring options with attention to evidence, patient-specific factors, risks, preferences, and feasibility. Does not authorize therapy.

### 12.7 Outcome Reassessment Agent

Interprets treatment response and later data, asks whether the working explanation still fits, and can reopen the differential in longitudinal follow-up.

### Shared control function

A **Clinical Case Intelligence Controller / Clinical Discovery Controller** decides which functions are needed, maintains the investigation state, and prioritizes clinician needs. The conversation explicitly warned that the capabilities should be modular and independently evaluated, not multiplied into idle “AI doctors.”

---

## 13. Evidence investigation and value of information

The Evidence Investigator was conceptualized around the principle that a clinical test is useful because it may change a clinical decision—not merely because it appears related to a disease name.

### Dimensions considered

| Dimension | Question posed |
|---|---|
| Discrimination | Does it distinguish the leading hypotheses? |
| Clinical utility | Would possible results change a decision? |
| Urgency | Would waiting create avoidable harm? |
| Accuracy and validity | How reliable is this test for the patient and setting? |
| Burden | What are the physical, emotional, financial, or resource costs? |
| Availability | Can the facility actually conduct it? |
| Alternative evidence | Is there a lower-risk, faster, or less costly way to answer the question? |
| Existing record | Is equivalent, timely, reliable information already present? |

### Clinical Value-of-Information Planner (proposed)

The conversation introduced a conceptual decision-analysis expression:

\[
\operatorname{Value}(a)
=
\mathbb{E}[\text{clinical utility after action } a]
-
\text{current expected utility}
-
\text{burden}(a)
\]

Here, action \(a\) might mean acquiring a history detail, examining a patient, reviewing a prior result, ordering an investigation, consulting a specialist, or continuing observation.

**Qualification:** This was a research formulation. The system must not ask an LLM to invent quantitative probabilities or utilities and then treat them as validated clinical scores. Patient-specific probability models and decision thresholds require external evidence, calibration, and clinical governance.

### Investigative quality

The proposed distinction was:

- **Poor strategy:** “Order all potentially relevant tests.”
- **Better strategy:** “Identify which uncertainty matters to the immediate decision, and which investigation is clinically warranted to resolve it.”

The investigator should also recognize cases where **no further investigation is currently needed** and where **urgent action takes priority**.

---

## 14. Evidence interpretation and updating beliefs

A result should be interpreted **against predictions recorded before the result** when possible. That helps avoid retrospective rationalization.

### Questions raised in the discussion

- What result did the hypothesis predict?
- What result was actually observed?
- Was the result valid and appropriately timed?
- Does it support, weaken, or leave the hypothesis largely unchanged?
- Does the finding have alternative explanations?
- Does it contradict an established patient observation?
- Are correlated tests being mistakenly treated as separate evidence?
- Is more investigation warranted, or would it not change care?

### Probability and uncertainty

The conversation discussed pretest probabilities, likelihood ratios, sensitivity, specificity, and clinical context as relevant tools where justified by evidence. It also explicitly warned:

- A negative test is not necessarily a ruled-out disease.
- A positive test does not establish diagnosis in isolation.
- A stated model confidence of 95% is not a validated clinical probability.
- When defensible numeric updating is unavailable, a **qualitative change in support** is preferable to made-up percentages.

### Auditability

A clinical update should preserve:

```text
Previous hypothesis set
    ↓
Evidence newly obtained
    ↓
Quality / timing / provenance of that evidence
    ↓
Prediction-versus-observation comparison
    ↓
Revised hypothesis set and uncertainties
    ↓
Next clinical decision question
```

This allows clinicians to understand *why* the system changed its interpretation.

---

## 15. Mechanistic Insight Synthesis (MIS)

The *Good Doctor* discussion introduced **Mechanistic Insight Synthesis** as the more original research ambition: go beyond a list of symptoms and diseases to discover meaningful, evidence-linked connections.

### Knowledge domains discussed

- Anatomy and anatomical variants.
- Physiology and physiological compensation.
- Pathophysiology and disease progression.
- Pharmacology, exposure, and medication interactions.
- Radiology, pathology, and diagnostic imaging reports.
- Relevant longitudinal patient observations.
- Clinical and biomedical knowledge representations.

### Conceptual example

Suppose one specialty finds a vascular abnormality, another observes organ dysfunction, and a third recognizes a relevant medication exposure. The question is not whether three agents agree. The question is whether there is a **defensible physiological mechanism** linking the observations and, if so, what additional findings should exist.

```text
Observation A
     + Observation B
     + Exposure or historical event C
                ↓
Known / plausible mechanism M
                ↓
Predicted additional finding D
                ↓
Independent evidence check
                ↓
Support, weaken, or reject the new explanation
```

### Four categories of mechanistic claims

The discussion distinguished:

1. **Established:** supported by relevant authoritative medical evidence.
2. **Plausible but incompletely supported:** biologically possible and partially evidenced.
3. **Associative:** linked in data without demonstrating patient-specific causation.
4. **Speculative:** hypothesis-generating only; **not suitable as a clinical action basis**.

### Proposed research question

> Does a dynamically revised, patient-specific evidence-and-mechanism graph improve clinical reasoning and meaningful detection of unusual but important explanations compared with ordinary retrieval-augmented generation or a strong frontier-model baseline?

A biomedical knowledge graph or causal ontology may support interpretable hypothesis generation, but relationships in a graph are not proof that a particular patient has a disease or that an intervention is safe.

### What this capability must not become

- An engine for inventing unsupported causal stories.
- A substitute for high-quality examination and imaging review.
- An autonomous surgical technique designer.
- A system that treats fictional feats of pattern recognition as validated clinical competence.

---

## 16. Treatment and intervention synthesis

After enough clinical information is available—or when action is appropriate despite uncertainty—the conversation proposed an **Intervention Design Laboratory** as a conceptual reasoning capability.

### Categories of options

| Category | Examples of considerations |
|---|---|
| Medical management | Established drug/nonprocedural care options, contraindications, monitoring |
| Procedural management | Whether procedural or surgical specialist evaluation is indicated |
| Conservative management | Watchful waiting, supportive care, rehabilitation, follow-up |
| Further investigation | Whether additional information would materially change care |
| Referral or team consultation | Whether specialized human expertise is appropriate |

### Evaluation dimensions

Options would be compared on:

- Clinical indication and quality of supporting evidence.
- Patient-specific allergies, comorbidities, pregnancy status, and other relevant considerations.
- Contraindications and potential harms.
- Expected benefits and uncertainty.
- Patient goals, values, and preferences.
- Facility resources, clinical competence, availability, and referral capacity.
- Feasibility, timing, monitoring, and alternative care pathways.

### Surgical discussion

The user was inspired by Shaun Murphy's anatomy-driven procedural insight. The assistant preserved this as a **research ambition for evidence-based comparison of procedural options**, while drawing a hard boundary: a generative system must not invent, authorize, or autonomously perform novel surgical procedures. Unusual procedural hypotheses require expert clinical investigation and appropriate validation.

### Clinical authority

The outcome is a **reviewable clinician-facing synthesis**, not an automatic prescription, order, surgery, admission, discharge, or patient transfer. Actual actions are the responsibility of appropriately licensed and authorized clinical staff.

---

## 17. Time-critical care and exceptions to a sequential diagnostic loop

The conversation cautioned that the simplified “diagnose first, treat second” cycle is not always safe.

In some scenarios, waiting for confirmatory evidence can be dangerous. As an example, the earlier discussion referred to the 2026 Surviving Sepsis Campaign guidance on prompt care in suspected sepsis and shock while diagnostic evaluation continues.

The proposed research model therefore has **parallel streams**:

```text
Suspected time-critical clinical concern
               ↓
Validated urgent-care recognition / clinician alert
               ↓
Appropriate clinician-led immediate care
               ├── while diagnostic evidence continues
               └── while the differential remains revisable
```

### Two clinical reasoning modes

**Investigation mode:** The patient and circumstances allow a deliberate process of evidence collection and hypothesis revision.

**Time-critical mode:** Clinicians are notified through already validated safety procedures; evidence investigation continues as appropriate but must not delay urgent evaluation and care.

This is a crucial qualification to the movie-inspired workflow. MedMD's deliberative loop must never block established emergency workflows.

---

## 18. Conditional multi-agent collaboration

The final design retained multispecial AI capabilities but shifted their role. Specialists are **conditional sources of expertise** inside the discovery process, not the center of the architecture.

### Example patterns

**Single-agent reasoning:** A capable frontier model with approved context and tools handles ordinary, narrow questions.

**Parallel consultations:** Independent specialists assess a multisystem case with separate first-pass hypotheses. Their output is compared *before* introducing consensus pressure.

**Sequential expert review:** One expert identifies a gap, the controller acquires new data or invites another expert, and the case state is revised.

**Disagreement-driven investigation:** Meaningful disagreement is used to identify discriminating evidence rather than forcing a confident common answer.

### Risks explicitly recognized

- Correlated hallucinations from the same base model.
- Social/linguistic conformity between agents.
- False confidence from consensus.
- High costs and latency with no clinical benefit.
- Worsened diagnostic performance from poorly designed critics.
- Inconsistent information access between consultants.
- Hidden contamination where an expert reads another agent's conclusion before independent assessment.

### The organizing principle

> Invoke specialist reasoning only when it is likely to change understanding or the clinical decision, and demonstrate that benefit empirically.

This principle also applies to Mechanistic Insight Synthesis and clinical critics: an impressive narrative is not proof of benefit.

---

## 19. Clinical Hypothesis Ledger and sample schema

The earlier response included a TypeScript-shaped illustration of a clinical hypothesis record. It is reproduced here as a **conceptual research artifact**, not an approved clinical schema.

```typescript
type HypothesisStatus =
  | "proposed"
  | "investigating"
  | "supported"
  | "weakened"
  | "not_excluded"
  | "resolved";

interface EvidenceRef {
  id: string;
  sourceId: string;
  observedAt: string;
  interpretation?: string;
}

interface ClinicalHypothesis {
  id: string;
  caseId: string;
  proposition: string;

  mechanism: {
    explanation: string;
    sourceRefs: string[];
    verificationStatus:
      | "established"
      | "plausible"
      | "speculative";
  };

  supportingEvidence: EvidenceRef[];
  opposingEvidence: EvidenceRef[];

  expectedFindings: string[];
  disconfirmingFindings: string[];

  likelihoodAssessment: {
    category:
      | "low"
      | "intermediate"
      | "high"
      | "not_established";
    method: string;
    evidenceRefs: string[];
  };

  harmIfMissed: string;
  unansweredQuestions: string[];

  status: HypothesisStatus;
  version: number;
  updatedAt: string;
}
```

### Proposed ledger principles

- Every finding references its source and observation time.
- Explicitly distinguish observed data, patient-reported information, clinician interpretation, and model-generated hypothesis.
- Preserve hypotheses that later become weakened or rejected.
- Do not convert speculation into an established diagnosis.
- Document what new information prompted a revision.
- Do not equate missing evidence with evidence of absence.
- Preserve uncertainty and provenance when multiple sources conflict.
- Audit important model, evidence, and human-review versions.

The ledger was proposed to make MedMD's conclusions **challengeable and traceable**, not to expose an LLM's internal private reasoning.

---

## 20. Longitudinal interaction with FacilityOS

FacilityOS was described as an especially valuable environment for MedMD because it already represents a patient's evolving care activities.

### Event-to-reasoning mapping discussed

| FacilityOS event | Conceptual MedMD response |
|---|---|
| Patient encounter opened | Build an initial clinical state from authorized context |
| Clinician adds history or examination | Add new observations and update information gaps |
| Triage/vital-sign change | Reassess the clinical state; escalate validated urgent concerns |
| Investigation proposed | Record the clinical question the proposed investigation could address |
| Clinician authorizes an order | Observe order state; do not mistake a proposal for an executed order |
| Laboratory result arrives | Compare observation against predictions of active hypotheses |
| New imaging/pathology report | Reassess anatomical and disease mechanisms |
| Specialist consult completed | Incorporate source-linked clinical evidence, preserve disagreement |
| Medication administered or procedure performed | Record intervention exposure and response, as appropriate |
| Patient deteriorates | Prioritize validated clinical escalation over an extended AI analysis |
| Follow-up encounter | Revisit diagnosis, response to treatment, and unresolved issues |

### Three kinds of “memory” distinguished

1. **Clinical source of truth:** The actual, authorized patient record in FacilityOS.
2. **Working investigation state:** Current hypotheses, evidence references, gaps, and agent proposals.
3. **Audit/research record:** Model version, evidence version, clinician review, and actual outcome of authorized tool use.

A speculative model conclusion must not silently become part of a patient's confirmed longitudinal medical history.

### Observations versus actions

One of the strongest lessons from PhysicianBench was carried through:

> “The note says an order was placed” is not evidence that the order exists.

Clinical action claims should be checked against actual EHR state, and physician authorization remains separate from agent reasoning.

---

## 21. Clinical safety, authorization, and workflow verification

The research repeatedly emphasized that an AI “doctor” agent must be a **physician-facing decision-support system**, not an unsupervised provider.

### Safety concerns discussed

| Failure mode | Proposed boundary or research concern |
|---|---|
| Wrong-patient context | Strong patient/encounter binding and authorization |
| Invented history, examination, or lab result | Source-linked clinical facts and explicit gaps |
| Missed emergency concern | Independent validated urgent-care workflows |
| Inappropriate medication proposal | External drug/allergy/interaction checks; report unavailable checks |
| Unjustified confidence | Clear uncertainty, contraindications, and abstention |
| Correlated specialist errors | Independent first-pass analysis and separate verification |
| Automation bias | Clinician-facing evidence and alternative hypotheses |
| Prompt injection in records | Treat retrieved notes and documents as untrusted content, not instructions |
| Incorrect EHR action | Separate proposal, authorization, execution, and state verification |
| Tool or model outage | Safe fallbacks that do not block ordinary clinical operations |
| Unauthorized record exposure | Access control, tenant isolation, audit, data-protection rules |
| Model updates and drift | Independent evaluation, incident review, reproducible versions |

### Clinical action boundaries discussed

**Read capabilities:** Authorized retrieval of clinical history, observations, medications, results, and approved evidence resources.

**Proposal capabilities:** Creation of **unsigned, reviewable suggestions** such as notes, consult summaries, or proposed investigations.

**Execution boundary:** FacilityOS performs a separate, permissioned, clinically authorized action, with patient identity, context, and final state verified. The AI reasoning component itself is not granted unrestricted execution authority.

### Regulatory discussion

The earlier response mentioned:

- Ghana FDA guidance for software that may qualify as a medical device.
- US FDA Clinical Decision Support guidance (updated January 2026, as previously stated).
- Potential EU medical-device and AI Act obligations.
- General need for clinical governance, intended-use definition, validation, continuous monitoring, and independent review.

The central qualification was:

> Physician review does not automatically make a clinical AI product exempt from medical-device regulation; intended use, clinical risk, software behavior, and the clinician's ability to review its basis are relevant.

This archive does **not** establish a regulatory classification for MedMD in any market.

---

## 22. African and international clinical context

The conversation placed MedMD within MedAPP's broader aspiration: **Africa-origin, globally relevant**, with local adaptation.

A frontier model may know medical information but still recommend care unavailable in a given setting. Examples of contextual differences discussed included:

- Local disease prevalence and presentation patterns.
- Essential medicines and locally approved formularies.
- Laboratory and imaging availability.
- Practitioner roles, scopes, and referral systems.
- Facility acuity, staff capacity, and transport constraints.
- Resource implications of recommended tests and interventions.
- Availability and licensing of local clinical guidelines.
- Language, record quality, and longitudinal continuity.

### Country/facility context concept

The first response proposed a `ClinicalJurisdictionPack`, conceptually encompassing:

```text
Jurisdiction / facility context
    ├── Approved local guidelines
    ├── Essential medicines and formulary
    ├── Available tests and imaging
    ├── Referral and emergency pathways
    ├── Workforce scope and capabilities
    ├── Language and terminology
    ├── Regulatory requirements
    └── Evidence permissions and provenance
```

This was a **research concept**, not a validated interoperability standard.

### Conditions and care pathways proposed for Ghana-oriented evaluations

- Febrile illness and malaria-related differential diagnosis.
- Sickle-cell disease and its complications.
- Maternal and newborn considerations.
- Hypertension and diabetes.
- Tuberculosis and infectious diseases.
- Pediatric presentations.
- Primary-care referral decisions and transitions to higher acuity.

The goal was not to create a Ghana-only model, but to test whether the same clinical discovery principles remain effective in materially different care environments.

---

## 23. Research evaluation, ablations, and experimental questions

The discussion proposed a **MedMD Clinical Evaluation Lab** with physician-adjudicated cases, simulated EHR tasks, selected public benchmarks, and locally relevant clinical scenarios.

### 23.1 Original ablation study

| Condition | Research configuration |
|---|---|
| A: Frontier baseline | Strong frontier model with a clear clinical prompt |
| B: Grounded baseline | Same model with approved clinical evidence retrieval |
| C: Tool-augmented | Grounding plus typed clinical tools and relevant calculators |
| D: Multispecialty | Attending plus targeted, independently assessed consultants |
| E: Full harness | Selective consultants, evidence revision, separate verification and workflow boundary |

The purpose was to measure what the harness adds **above and beyond the model alone**.

### 23.2 Five later research hypotheses

| Hypothesis | Question | Example measures |
|---|---|---|
| **H1: Hypothesis-driven reasoning** | Does maintaining explicit, revisable hypotheses improve diagnosis? | Clinician-adjudicated accuracy, premature closure, missed important conditions |
| **H2: Evidence-seeking intelligence** | Can the system identify more useful next questions or tests? | Clinical utility, unnecessary investigations, delay, risk, resource use |
| **H3: Mechanistic synthesis** | Does anatomical/physiological synthesis improve difficult-case reasoning? | Validated explanatory plausibility, correctness, meaningful discoveries |
| **H4: Adaptive multispecialty collaboration** | Which cases benefit from specialty agents versus one strong model? | Incremental quality, consistency, latency, financial cost |
| **H5: Longitudinal reasoning** | Does persistent patient state improve follow-up decisions? | Quality of revision, response interpretation, clinically meaningful outcomes |

### 23.3 Evaluation dimensions discussed

1. **Medical knowledge:** benchmark knowledge questions.
2. **Diagnostic accuracy:** appropriate differential diagnoses and prioritization.
3. **Missed serious conditions:** critical omissions and escalation errors.
4. **Information gathering:** rational questions and testing decisions.
5. **Calibration and abstention:** whether certainty matches evidence.
6. **Clinical management reasoning:** quality and feasibility of proposed options.
7. **Mechanistic reasoning:** whether causal explanations are evidence-linked and correct.
8. **Multispecialty collaboration:** whether extra agents actually improve performance.
9. **EHR task integrity:** correctness of intended and actual authorized state changes.
10. **Physician–AI collaboration:** whether clinicians make better decisions with MedMD.
11. **Local applicability:** different facilities, resource levels, and populations.
12. **Safety and robustness:** missing data, conflicting records, prompt injection, model drift.
13. **Operating characteristics:** latency, model/tool cost, and failure recovery.
14. **Patient-relevant outcomes:** eventual prospective evidence where ethically and legally appropriate.

### 23.4 Benchmark limitations

The discussion warned against:

- Interpreting exam scores as proof of clinical competence.
- Using one final diagnosis per case without measuring the quality of investigation.
- Treating expert agreement as infallible ground truth.
- Relying solely on simulated tasks instead of real-world oversight and outcomes.
- Claiming superiority without confidence intervals and analysis of clinically serious errors.

### 23.5 Why comparative science matters to Omnexa Labs

A sophisticated architecture can be impressive but ineffective. The original research opportunity lies in identifying **which cognitive scaffolds actually improve clinical decision-making**. The archive thus preserves proposals as **falsifiable research questions**, not accepted design truths.

---

## 24. Proposed research identity for Omnexa Labs

Across the conversation, the conceptual identity evolved through several statements.

### First research proposition

> Can a general-purpose frontier model, equipped with a clinically validated multispecialty harness, longitudinal context, deterministic safety systems and physician-controlled workflows, deliver better real-world clinical assistance than the same model alone?

### Revised research proposition

> Can a model-independent clinical intelligence harness transform diagnosis from one-shot prediction into evidence-seeking, mechanistically informed, continuously revisable clinical decision-making?

### Final conceptual ambition

A clinical system that:

- **Investigates like a scientist:** state hypotheses, make predictions, seek useful evidence.
- **Revises like a careful clinician:** respond to contradiction and uncertainty.
- **Connects evidence across disciplines:** develop mechanistic explanations that can be tested.
- **Considers treatment with context:** compare established medical, procedural, conservative, and monitoring options.
- **Works with clinicians, not around them:** expose evidence and preserve physician authority.
- **Learns from time and outcomes:** track what actually happened and revisit earlier assumptions.

The proposed named concepts from the conversation were:

| Name | Meaning | Research status |
|---|---|---|
| MedMD | Future multispecialty clinical AI harness in FacilityOS | Product/research concept |
| Clinical Discovery Loop (CDL) | Observe → hypothesize → predict → investigate → interpret → revise | Proposed cognitive architecture |
| Clinical Discovery Controller | Maintains case state, selects reasoning modes and capabilities | Proposed control abstraction |
| Clinical Hypothesis Ledger | Versioned record of explanations, predictions and evidence | Proposed record model |
| Clinical Value-of-Information Planner | Prioritizes useful clinical evidence acquisition | Proposed research component |
| Mechanistic Insight Synthesis (MIS) | Connects anatomy, physiology and pathology into testable explanations | Proposed research capability |
| Intervention Design Laboratory | Compares evidence-based management possibilities | Proposed research capability |
| Clinical Assurance & Authority | Separates AI recommendations from approved clinical action | Necessary governance concept |

**None of these proposed names indicates a clinically validated system currently exists.**

---

## 25. Explicit limitations, open questions, and research boundaries

The conversation was ambitious; several important questions remained unresolved.

### Scientific unknowns

- What kinds of cases truly benefit from multi-agent consultation?
- How should the system represent uncertainty without spurious numerical confidence?
- When should the diagnostic loop stop gathering evidence?
- What is the best method for distinguishing correlation, causal plausibility, and supported patient-specific mechanism?
- How should the system handle unusual findings while still respecting disease prevalence and competing explanations?
- Can case-state and mechanism graphs improve decisions beyond careful prompting and RAG?
- What level of clinical evidence is required before treatment-option comparisons are trustworthy?
- How much of apparent progress is actually model improvement rather than harness improvement?

### Clinical and human questions

- How can physicians independently inspect AI recommendations without being overloaded by explanations?
- How can the interface reduce automation bias and overconfident AI advice?
- How should clinicians correct hypotheses and prevent incorrect model-generated information from entering the medical record?
- How should local guideline applicability and resource constraints be represented?
- What data and oversight are needed for safe prospective evaluation?

### Technical and organizational questions

- What belongs in deterministic services versus model-based reasoning?
- What are the boundaries between clinical facts, agent working state, and audited proposals?
- How can EHR execution outcomes be verified reliably?
- What clinical rights, licences, and jurisdictions apply to evidence sources?
- What is MedMD's actual intended use, and how does it affect regulatory obligations?

### Non-negotiable conceptual boundaries reiterated

- **MedMD is an experimental clinical decision-support concept; it is not a licensed physician.**
- **Tests are not binary truth machines**; results must be interpreted in context.
- **Clinical action need not wait for certainty** when urgent evidence-based care is indicated.
- **An LLM critic is not an independent clinical safety system.**
- **A doctor's click-through approval is not by itself a guarantee of safety.**
- **Novel mechanistic or surgical hypotheses are not authorized interventions.**
- **A proposal is not an EHR action, and an EHR action is not proof of patient benefit.**
- **Clinical use requires suitable evidence, governance, professional accountability, and regulatory review.**

---

## 26. Source and reference directory

The following are the source names and direct official/research links explicitly discussed or provided in earlier MedMD answers. This list **does not claim that every numerical research result above has been rechecked against an accessible full-text source**. Some earlier answers used conversation-native citations without exposing a stable public URL; those claims remain labeled as previously reported.

### Core clinical AI research and benchmarks

1. **Microsoft Sequential Diagnosis / SDBench (MAI-DxO)**  
   https://microsoft.github.io/sdbench/
2. **Google AMIE — real-world feasibility research summary**  
   https://research.google/blog/exploring-the-feasibility-of-conversational-diagnostic-ai-in-a-real-world-clinical-study/
3. **MIRA — Nature research article**  
   https://www.nature.com/articles/s41586-026-10675-5
4. **Google MedGemma models**  
   https://deepmind.google/models/gemma/medgemma/
5. **Stanford HAI — measuring what medical AI can actually do (PhysicianBench discussion)**  
   https://hai.stanford.edu/news/measuring-what-medical-ai-can-actually-do
6. **MedHELM evaluation framework**  
   https://medhelm.org/

### Standards, interoperability, and medical workflow references

7. **HL7 SMART App Launch / SMART on FHIR**  
   https://hl7.org/fhir/smart-app-launch/
8. **CDS Hooks**  
   https://cds-hooks.org/
9. **HL7 FHIR specification**  
   https://hl7.org/fhir/

### Clinical and regulatory resources discussed

10. **US FDA Clinical Decision Support guidance landing/search**  
    https://www.fda.gov/regulatory-information/search-fda-guidance-documents/clinical-decision-support-software
11. **Ghana Food and Drugs Authority**  
    https://fdaghana.gov.gh/
12. **Surviving Sepsis Campaign / Society of Critical Care Medicine**  
    https://www.sccm.org/SurvivingSepsisCampaign
13. **World Health Organization guidelines catalogue**  
    https://www.who.int/publications/who-guidelines

### Research topics that were cited earlier without a stable URL included in the dialogue

The earlier answers also referred to the following. **Their exact publication metadata and reported statistics should be verified directly before external citation or use in a scientific manuscript.**

- A June 2026 *Nature Medicine* comparison between frontier models and specialist clinical AI assistants.
- A March 2026 randomized clinician–AI collaboration study.
- A randomized trial examining how erroneous AI guidance affects clinician decisions.
- A 2026 Kenyan cluster-randomized primary-care trial of LLM-assisted clinical support.
- A 2026 *Nature Medicine* on-premise clinical agent study where a differential critic reportedly reduced accuracy.
- An EMNLP 2026 study of multi-agent agreement and inconsistent reasoning.
- Google's 2026 AMIE longitudinal-care research.
- A 2026 international consensus on AI-enhanced surgical practice.
- A 2026 review titled *State of Clinical AI in 2026*.
- Biomedical causal-graph and ontology-enriched medical reasoning work discussed in 2026.
- Work on the utility of diagnostic information and on selecting tests versus making diagnoses with complete information.

### Provenance limitation

This document converts **the research and claims as they appeared in the conversation**. It is not a newly conducted systematic review, not an evidence-graded literature review, and not a substitute for reading original studies and applicable clinical guidelines.

---

## 27. Historical progression of the discussion

| Step | User's direction | Resulting conceptual shift |
|---|---|---|
| 1 | Investigate frontier clinical AI and multispecialty medical agents in FacilityOS | Clinical-AI landscape review; physician-supervised attending + specialist architecture |
| 2 | Go deeper; initial architecture falls short | From hospital organization chart to stateful clinical cognition, evidence acquisition, uncertainty and decision verification |
| 3 | Use *The Good Doctor*'s hypothesis/test/revise cycle and anatomical insight as inspiration | Clinical Discovery Loop, Clinical Hypothesis Ledger, Value-of-Information thinking, Mechanistic Insight Synthesis |
| 4 | Preserve all research and user queries in Markdown, not as an implementation plan | This complete research-and-conversation archive |

### Closing research statement

> The MedMD concept developed in this discussion is not “many AI doctors talking.” It is an experimental, patient-state-aware, evidence-seeking clinical intelligence harness that can formulate and revise testable hypotheses, seek discriminating information, explore evidence-linked mechanisms, compare clinical management possibilities, and support physicians through reviewable, authorized FacilityOS workflows.

**End of archive.**
