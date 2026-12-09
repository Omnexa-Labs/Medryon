MEDRYON API CONTRACTS

facilityos_service.json is the frozen 98-operation baseline inherited from the
original service. facilityos_core_extensions.json contains additive Rust-owned
operations. The legacy filenames and API paths are compatibility identifiers.
Do not regenerate the baseline from Python or replace existing operations through
the extension document. New backend implementation belongs to Rust/Axum.

From the repository root:
  make contracts        validate routes and regenerate TypeScript types
  make contracts-check  detect route/document/type drift without changing artifacts

The Rust facilityos-contract tool merges baseline and extensions for generated
types in packages/clients/typescript/src/facilityos_service.ts. Request/response
schemas are maintained explicitly; they are not inferred from Rust structs.
See docs/architecture/0006_RUST_OPERATIONAL_TOOLING.txt and
docs/architecture/0007_CARE_RESPONSIBILITY_TRANSFERS.txt for the current boundary.
