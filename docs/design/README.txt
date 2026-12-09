MEDRYON WHOLE-SYSTEM DESIGN
Updated: 9 December 2026

Purpose
Design from a comprehensive hospital reference down to configurable institution
structures and workflows. Keep the design broader than an individual specialty,
profession or care setting. This directory contains design notes, not implemented
feature claims or clinical protocols. Historical architecture files are preserved.

Reading order

1. MEDRYON_TOP_DOWN_HOSPITAL_REFERENCE_MODEL_2026-12-05.txt
   Research, external primary sources, capability catalogue and design direction.

2. MEDRYON_HOSPITAL_OPERATING_BLUEPRINT_2026-12-05.txt
   MDR-DES-001: whole-institution blueprint; four Mermaid diagrams for organisation,
   clinical service families, shared foundations and professional relationships.

3. MEDRYON_INTERDEPARTMENT_WORKFLOWS_2026-12-05.txt
   MDR-DES-002: first cross-department flow draft; four Mermaid diagrams, twelve
   workflow families, responsibility boundaries and interruption/recovery rules.

4. MEDRYON_PROFESSIONAL_WORKSPACES_AND_AUTHORITY_2026-12-05.txt
   MDR-DES-003: first professional workspace/authority draft; 31 workspace profiles,
   17 action-authority categories, 21 pending review scenarios and the wireframe
   handoff. Profiles describe work rather than universal job-title permissions.

5. MEDRYON_CONNECTED_WIREFRAMES_2026-12-05.txt
   MDR-DES-004: connected low-fidelity drawings: 43 core desktop views, four
   institution-configuration variants, four tablet layouts and thirteen overview
   boards. Editable SVGs and PNG previews are in wireframes/2026-12-05/.
   Begin with wireframes/2026-12-05/boards/00-connected-map.png.

6. MEDRYON_INTERACTIVE_PROTOTYPE_2026-12-06.txt
   MDR-DES-005: visual design and connected React review prototype across all 47
   views, with actual desktop/tablet checks and explicit interaction-depth limits.
   Open prototype/2026-12-06/index.html and use Journey guide to review the full
   hospital rather than a single profession. Source and rebuild instructions are
   alongside the self-contained HTML.

7. MEDRYON_INSTITUTION_AND_WORKFORCE_REVIEW_2026-12-06.txt
   MDR-DES-006: first structured institution/workforce walkthrough, defects and
   prototype corrections; five configurations, connected reviews and actual
   assigned-workspace entry. Clinical/policy acceptance remains pending.

8. MEDRYON_CONNECTED_HOSPITAL_PROTOTYPE_2026-12-09.txt
   MDR-DES-007: connected local workflows across the whole inventory, named ownership,
   evidence, recovery and separate bounded Rust/React care-transfer implementation.

Current design position
  Stage 1: first blueprint recorded from the reviewed conversation.
  Stage 2: workflow/responsibility draft prepared for review.
  Stage 3: professional workspace and authority draft prepared for review.
  Stage 4: connected static wireframes drawn across all five working areas, with
  institution configuration and tablet layout studies, ready for design review.
  Stage 5: visual design and connected interactive review candidate prepared for
  desktop and tablet; selected safety-sensitive transitions simulated locally.
  Stage 6: first institution/workforce engineering walkthrough completed and
  prototype corrected. Professional/policy decisions remain for stakeholder review.
  Stage 7: connected patient care and 18 whole-hospital workflow families implemented
  in the prototype, with scope/recovery tests and desktop/tablet browser evidence.
  A separate bounded production care-transfer slice is implemented.
  Next: stakeholder workflow acceptance and prioritised production vertical slices.

Review the full hospital and compact/specialist/diagnostic configurations before
claiming broad institution support. Design walkthroughs and clinical usability
review remain outstanding. See the latest delivery report for the separate authorised production slice.

Diagram format
Mermaid source is stored in fenced blocks inside the .txt documents, keeping new
delivery notes in the repository-required format. The same blocks can be displayed
in a Mermaid-capable review surface. Diagram syntax is not application code.

Product boundaries
Medryon clinical operations use Rust/Axum and React; Python is limited to MedMD.
MedAPP remains an external integration. Retained identity adapters, historical
records, tenant isolation, professional authority, signatures, audit history,
idempotency and unresolved operations must be preserved in later implementation.
