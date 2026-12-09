MEDRYON REPOSITORY ALIGNMENT VERIFICATION
9 December 2026

Scope: current documentation/naming, Rust/React default commands, publication of
previously completed connected prototype and bounded care-transfer implementation.

checks-initial-clippy-failure.txt: actual initial -D warnings failure from an
  unnecessary clone in the care-transfer implementation; corrected with from_ref.
checks.txt: subsequent make check (Rust fmt/Clippy, portal/web/types TypeScript,
  ESLint and frozen baseline plus Rust extension contract consistency).
prototype-tests.txt: 75 model checks, zero failures/skips.
prototype-build.txt: self-contained HTML rebuilt; hash matches the earlier artifact.
default-commands.txt: make dry run for default installation/check/test/build/runtime.
compose-config.txt: four base/override/signing combinations select the Rust API and
  worker, preserve the existing project namespace and scope signing to the API.
workflow-validation.txt: actionlint on the updated GitHub Actions workflow.
repository-validation.txt: active links, frozen source preservation, unchanged
  dependencies/lockfiles and missing-authority refusal.
publication-scan.txt: staged-path and credential-pattern inspection. This is a
  limited local scan, not a certification that every possible secret is detectable.
rust-tests.txt: all 150 Rust tests passed, zero failures/ignored, on an owned
  disposable PostgreSQL container. The container was removed after completion.
rust-tests-interrupted.txt / rust-interruption.txt: the first attempt was terminated
  during compilation, exit 143; not counted as a pass. Cause is unconfirmed.
portal-tests.txt: 149 passing tests across six files, one worker.
web-tests.txt: 90 passing tests across 16 files, one worker.
demo-launcher-tests.txt: foreground synthetic launcher harness, using fake external
  commands; it does not start the actual demo or use a clinical database.
cleanup.txt: removed owned temporary database containers/data; preserved unrelated
  resources, existing caches and earlier browser sessions.

Earlier browser and workflow evidence remains in ../2026-12-09-whole-hospital/.
This update does not count those journeys as newly rerun browser checks.
No real accounts, clinical databases or private signing credentials were used.
