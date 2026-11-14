FACILITYOS API TYPES

This package owns generated types for packages/openapi/facilityos_service.json.
It contains no patient app, MedAI or unrelated service contracts.

Run make contracts from the repository root to export the core API schema and
generate types with this package's locked openapi-typescript tool. Run
make contracts-check in CI to detect drift. Generation imports the FacilityOS
app offline with a synthetic export-only environment; it does not contact a
database, sign in, use a real account or start a server.

Consumers can import types from @facilityos/api-types/facilityos_service. A
different product consumes a pinned release/copy of this contract; it does not
import this repository's backend or assume shared database/identity authority.
