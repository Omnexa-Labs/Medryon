ACTUAL LOCAL VERIFICATION EVIDENCE — 9 December 2026
Synthetic-only whole-hospital prototype and bounded Rust/React handoff slice.

prototype-model-checks.txt: 75 passing Node tests, zero failed/skipped.
prototype-build.txt: self-contained React prototype build.
prototype-layout-evidence.txt: 141 browser observations (47 views x 3 viewports).
browser-prototype-evidence.txt: actual browser actions, visible results and context checks.
rust-care-checks.txt: 44 passing targeted Rust integration/contract/migration tests.
web-tests.txt: 90 passing tests across 16 files.
web-typecheck.txt: successful Next type generation and TypeScript checking.
web-lint.txt: no errors; one pre-existing observability test eslint-disable warning.
contract-check.txt: frozen baseline plus Rust extension, 99 routed operations, TS current.
rust-format.txt: empty successful cargo fmt --check output.

Not every workflow was exercised manually in the browser. All 18 new family lifecycles
have model checks; full manual browser loops cover laboratory, medicines and education preparation, plus
assessment/draft recovery, staff scope and responsive context. Production browser results
and final cleanup are recorded in browser-production-evidence.txt and cleanup.txt. Tests are not clinical,
legal-signature, independent-authentication, physical-device or certification evidence.

Screenshots are outside Git at:
/home/kcapocheers/.codex/visualizations/medryon-whole-hospital-20261209/
desktop-institution.jpg; care-1440.jpg; care-768.jpg; care-1024.jpg;
tablet-medicine-history.jpg; desktop-institution-final.jpg; education-review.jpg;
production-refusal-1440.jpg / -768.jpg / -1024.jpg;
production-history-1440.jpg / -768.jpg / -1024.jpg.

No private environment files, tokens or signing keys belong in this directory.

Additional final evidence
web-documentation-regressions.txt: 9 focused tests passed, two affected files.
web-test-fixture-failure.txt: earlier run, 89 pass / one incomplete test fixture; corrected.
web-tests-interrupted.txt: incomplete rerun ended with SIGTERM 143; not counted as a pass.
migration-handoff-backfill.txt: controlled legacy-shape probe, history/signature preservation.
web-browser-runtime.txt: actual successful development server request/compile timings.
prototype-artifact.txt: standalone HTML byte count and SHA256.
cleanup.txt: owned server/container/key cleanup, preserving unrelated resources.
