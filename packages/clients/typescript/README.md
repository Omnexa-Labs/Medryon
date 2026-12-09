# Medryon API types

Generated TypeScript types for Medryon's Rust/Axum API. The package name
`@facilityos/api-types` and module name `facilityos_service` remain compatible with
existing consumers; they are not the current product name.

The contract combines the frozen baseline
[`facilityos_service.json`](../../openapi/facilityos_service.json) with additive
[Rust extensions](../../openapi/facilityos_core_extensions.json). This package
contains no MedAPP patient application or MedMD agent contract.

```ts
import type { paths, components } from "@facilityos/api-types/facilityos_service";
```

From the repository root:

```sh
make install-frontend
make contracts
make contracts-check
```

The Rust `facilityos-contract` tool checks routed operations, canonical documents
and generated output using the locked `openapi-typescript` tool. No database,
Python service, sign-in or running API is needed. Request/response schemas remain
explicitly maintained in the documents. Do not hand-edit `src/facilityos_service.ts`.

`npm run typecheck` checks the package. External consumers use a pinned contract
release or copy; they do not import this repository's backend or share tenant
or identity authority. See the [current project README](../../../README.md).
