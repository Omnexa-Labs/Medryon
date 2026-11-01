# `@medapp/api-types` — TypeScript API types (generated)

Request/response types for every backend service and the agent runtime, generated from
[`packages/openapi/*.json`](../../openapi/README.md) by
[openapi-typescript](https://openapi-ts.dev). One module per service:

```ts
import type { paths, components } from "@medapp/api-types/user_service";

type Me = components["schemas"]["UserOut"];
type Login = paths["/v1/auth/login"]["post"]["requestBody"]["content"]["application/json"];
```

Regenerate after any API change (also re-exports the specs):

```bash
make gen-clients            # scripts/gen-clients.sh
bash scripts/gen-clients.sh --check   # CI mode: fail if src/ is stale
```

`src/` is generated output — do not edit it. `npm ci` here is part of
`make install`; `npm run typecheck` compiles every generated module.

## Adoption

The mobile app (`frontend/mobile/MedAPP`) and the Next.js portals (`admin_web`, `hms_web`,
`partner_web`, `pms_web`) still
use hand-written typed fetch wrappers. They can adopt these types
incrementally by adding `"@medapp/api-types": "file:../../packages/clients/typescript"`
(one more `../` from `frontend/mobile/MedAPP`) to `package.json` and replacing local interface declarations with
`components["schemas"][...]`. No runtime client is generated (deliberately:
the portals proxy server-side and the mobile client owns auth/refresh).

The former Dart placeholder was removed — the mobile app is React Native and
nothing in the repo consumes a Dart client.
