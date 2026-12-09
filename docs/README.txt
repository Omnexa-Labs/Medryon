MEDRYON DOCUMENTATION INDEX
Current navigation and authority: 9 December 2026

Start here
  ../README.md                         Current setup, stack and prototype entry
  IMPLEMENTATION_STATUS.txt             Current implementation versus prototype scope
  architecture/0008_MEDRYON_REPOSITORY_AND_STACK.txt
                                       Product naming, language and compatibility policy
  design/README.txt                     Complete hospital design reading order
  design/prototype/2026-12-06/README.txt  Run and review the connected prototype
  delivery/README.txt                   Delivery sequence and evidence

How to resolve conflicting documents
The owner's current direction is Medryon: Rust/Axum backend and operational tools,
React/TypeScript web/tablet, Python only for separately planned MedMD agents.
An old Python/FastAPI/Alembic installation guide does not override this direction.
The root README and current status describe the repository as implemented today.
New architecture decisions supersede the identified earlier decisions; dated
evidence reports what ran on its date, not what is automatically complete now.
The whole-hospital prototype is a design target, not proof that its features are
connected to the production API or clinically accepted.

Current implementation decisions (read with code and current status)
  architecture/0001_INDEPENDENT_PRODUCT.txt
    Extraction/ownership boundary; its original next steps are historical.
  architecture/0002_RUST_CORE.txt
    Rust port baseline; operational tooling exceptions superseded by 0006.
  architecture/0003_RUST_FIRST_CAPABILITIES.txt
    Rust-only new capabilities; Alembic-first schema policy superseded by 0006.
  architecture/0006_RUST_OPERATIONAL_TOOLING.txt
    Rust migration, synthetic seeding and contracts; default command and branding
    follow-up in 0008. Old revision totals are date-specific.
  architecture/0007_CARE_RESPONSIBILITY_TRANSFERS.txt
    Same-facility cross-service offer, acceptance/refusal and continuing work.
  architecture/0008_MEDRYON_REPOSITORY_AND_STACK.txt
    Current repository entry points, default commands and retained identifiers.
  Architecture numbers 0004/0005 were reserved by the delivery programme.

Whole-system design (current review material)
  design/MEDRYON_*.txt                 Research, blueprint, authority and workflows
  design/wireframes/2026-12-05/        Connected SVG/PNG review drawings
  design/prototype/2026-12-06/         React source, self-contained HTML and model tests
The detailed order and limitations are in design/README.txt. MedMD is excluded
from implementation; scientific prototype views contain planning metadata only.

Research and historical source (preserve names and bytes)
  Medryon_Architecture_Complete.zip
  medryon_architecture_unzipped/Medryon_Architecture/
  Medryon_Master_Architecture.md
  MED-ARCH-002_FacilityOS_Migration_Architecture.md
  MED-ARCH-003_Clinical_Operating_Kernel.md
  MED-ARCH-004_Institutional_and_Department_Architecture.md
    Original proposed Medryon research corpus, including duplicated archive files.
    It describes intended architecture, not implementation completeness. Later
    stack decisions govern development; source copies retain their provenance.
  MedMD_*.md
    Original agent research; retained for the later MedMD architecture discussion.
  advance_docs/, architecture/facilityos/, architecture/facilityos-separation/
  adr/, audits/, extraction/
    Original FacilityOS specifications, extraction plans, audits, protected hashes,
    diagrams and ledgers. Python and FacilityOS wording is historical. Do not
    rewrite it as though Rust or the new prototype existed at the time.
  delivery/00_CORPUS_INDEX.txt
    Dated reading record and detailed research-document map.
  delivery/evidence/
    Dated test output, observations, failures and cleanup records; never treat old
    pass counts as checks rerun in a later change.

Names retained deliberately
The active repository is Omnexa-Labs/Medryon. Historical filenames mentioning
FacilityOS remain resolvable; schema revision names, contracts and internal paths
also remain stable. README.txt at the root redirects to the GitHub-facing
README.md. Do not globally replace identifiers inside frozen evidence or API data.
New delivery notes are .txt. Never add private settings, credentials, patient
data, build caches or infrastructure state to documentation or Git.
