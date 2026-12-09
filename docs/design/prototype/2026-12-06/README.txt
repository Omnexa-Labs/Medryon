MEDRYON WHOLE-HOSPITAL INTERACTIVE PROTOTYPE
9 December 2026 — Connected workflow prototype — Synthetic data only

Open index.html in a browser. It is self-contained, works offline and needs no
backend. Local browser storage retains this prototype's synthetic decisions.
MedMD is excluded. No patient data, real credentials or clinical decisions belong here.

Rebuild from this checkout (uses existing React/Vite dependencies):
  node --max-old-space-size=512 docs/design/prototype/2026-12-06/build.mjs
Run model checks:
  node --test docs/design/prototype/2026-12-06/src/*.test.mjs
Optional preview (loopback only; expires after two hours):
  node --max-old-space-size=96 docs/design/prototype/2026-12-06/serve.mjs
  http://127.0.0.1:4176

START HERE
1. Open Journey guide in the review strip. Choose Prepare whole-hospital walkthrough.
   This explicitly adds labelled synthetic appointments, separate privilege reviews
   and an allocated synthetic patient. Existing cases and decisions are retained.
2. Use Institution setups to inspect comprehensive, compact, specialist, diagnostic
   and network examples. Each keeps separate institution, care and workflow state.
3. Use All 47 views or one of the grouped journeys to inspect the full application.
   Cross-role navigation asks to open a separate actor preview. This reviewer control
   is outside staff entry; it does not grant staff another department.
4. In Workforce, preview a person's staff entry. One approved appointment opens
   directly; several show only approved contexts; none shows no assignment. Clinical
   appointments, patient relationships and action-specific privileges stay separate.
5. In a work area, create a synthetic item, name its accountable participants and
   advance it through their separate previews. Each decision retains its evidence,
   author and prior version. No real service is called.

CONNECTED COVERAGE
Institution/service configuration and reviews; workforce appointments and privileges;
arrival and temporary identity; allocation, assessment, author-bound drafts and
supervision; consultation versus responsibility transfer; laboratory and imaging
requests, acceptance, receipt/acquisition, quality checks, reports and clinical review;
medicines confirmation, pharmacy return/revision, supply, administration and review;
procedures, theatre, beds, allied care, discharge and external referral; resources,
finance, governance, integrations; education, scientific planning, studies, experiments,
capability governance and supervision. Scientific work records purpose, permission,
provenance and review metadata only. There is no MedMD or scientific engine.

Returned medicines require a fresh prescriber confirmation. Refusal keeps care with
its current owner. Accepted care transfer moves linked outstanding responsibilities
only when the recipient has the required privileges. Corrected reports preserve earlier
versions and reopen review. Uncertain delivery blocks progression until reconciliation.
Discharge retains named owners for outstanding work. Unresolved duties block ending an
appointment. Revocation hides the workspace and prevents new decisions without erasing
records. Drafts remain tied to their original institution, episode/item and author.

DESKTOP AND TABLET
Verified browser layouts: desktop 1440x1000, tablet portrait 768x1024 and landscape
1024x768. Navigation becomes a drawer; the deep green left marker remains. Patient
context stays below the actual header while scrolling. Workflow tables preserve status,
owner and actions in narrow layouts. These are browser viewport checks, not physical
hardware or independent accessibility certification.

BOUNDARIES
This is a functional design prototype, not the full production rewrite. It uses local
React state and browser storage, not the Rust service. Synthetic permissions illustrate
policy, not backend security, professional approval or independent authentication.
Confirmations are visibly simulated, not signatures. Specialist stages use evidence
text and named responsibility; they are not complete specialty clinical forms, stock,
billing, PACS, lab instruments, scheduling optimizers or scientific computation.
Offline operation here is design review, not a validated offline clinical-write system.
Browser storage is not a clinical audit store or recovery guarantee.

The separately implemented Rust/Axum + React change is the bounded care-transfer slice.
See docs/architecture/0007_CARE_RESPONSIBILITY_TRANSFERS.txt and the latest delivery
report for its actual checks, remaining limits and migration compatibility.

Design sources: DESIGN_SPEC.txt; concepts/; src/inventory.mjs; MDR-DES-001 through 006.
Latest scope and evidence: ../../MEDRYON_CONNECTED_HOSPITAL_PROTOTYPE_2026-12-09.txt.
