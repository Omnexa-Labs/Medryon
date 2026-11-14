# FacilityOS

This is the independent FacilityOS repository. Read README.txt and
docs/extraction/IMPLEMENTATION_STATUS.txt before changing product boundaries.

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
