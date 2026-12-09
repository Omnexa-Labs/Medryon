MEDRYON WEB SESSION AND HTTP RUNTIME

This repository-owned TypeScript package supports the Medryon React/Next.js
workspace: server-held sessions, refresh/retry, Redis compare-and-swap and leases,
cookie/origin/scope checks, bounded requests and upstream HTTP helpers. The retained
package name @facilityos/portal-server is a compatibility identifier.

Clinical APIs and business authority belong to the Rust/Axum core. The original
MedAPP identity adapter remains an explicit external integration; sharing a token
or account role does not confer professional eligibility or patient scope.

From this directory: npm ci; npm run typecheck; npm test; npm run build.
From the repository root: make install-frontend check-frontend test-frontend.
Current product/setup documentation: ../../README.md
