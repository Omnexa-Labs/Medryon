# Medryon

This is the independent Medryon repository (formerly FacilityOS). Read README.md,
docs/IMPLEMENTATION_STATUS.txt and docs/README.txt before changing product boundaries.
docs/extraction/IMPLEMENTATION_STATUS.txt is historical extraction evidence.

- Use Rust/Axum for Medryon APIs, workers and operational tooling; React/TypeScript
  for web and tablet. Python is reserved for MedMD agents, whose architecture and
  implementation are deferred. The retained Python service is frozen reference only.
- Use Medryon in current product documentation and visible UI. Preserve legacy
  API, environment, package, database and migration identifiers for compatibility.
- Distinguish the connected whole-hospital prototype from production features.

- Resolve application code and build dependencies inside this checkout.
- Preserve tenant isolation, clinical authority, signatures, audit history,
  idempotency and unresolved-operation handling.
- MedAPP is an external integration. Its sibling checkout is not a dependency.
  Do not modify that project while working here unless the user requests it.
- The original MedAPP-backed identity adapter remains until the independent
  workforce identity phase is implemented. Do not claim a demo token establishes
  independent authentication or replace professional eligibility with an IdP role.
- Frozen source blueprints/specification hashes are historical evidence. Record
  changed architecture in new documents rather than rewriting historical claims.
- Keep new delivery notes in .txt. Never copy private environment files, patient
  data, signing keys, build caches or infrastructure state into Git.
- Run checks in the foreground, wait for results, and report actual failures.
  Inspect existing servers before starting another. Never use real accounts for
  synthetic tests. Phone availability does not block this web/tablet project.
