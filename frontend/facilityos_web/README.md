# FacilityOS staff workspace

One staff shell for the [manual outpatient core](../../backend/services/facilityos_service/README.md), with registration, nursing intake, scoped clinician documentation, exact-content signing review, follow-up work and accepted handoff. This is an engineering increment; full FacilityOS and real facility acceptance remain pending.

## Structure

- `src/app`: Next.js entry points and narrow BFF route handlers.
- `src/server`: server-only session/context adapters, MFA attempts, origin/cookie controls and exact proxy allowlist. Reuses `packages/portal-server` CAS, owner-bound leases, rotating platform credentials and HTTP helpers.
- `src/features/patients`: registry, patient selection and visit assignment.
- `src/features/clinical`: observations, drafts, frozen review, signing and linked amendments.
- `src/features/care`: owned tasks and handoff offer/acceptance.
- `src/features/workspace`: composition, scoped reads, sign-in and tab-memory command outcome tracking.
- `src/lib`: transport errors and typed application DTOs; no clinical business authority.

Tokens, MFA challenges and opaque clinical handles stay on the server. The client receives only public workspace identity and a tab scope. The browser cannot supply the upstream JWT or tenant handle. Production uses Redis and HTTPS cookies/origin; development can use in-memory sessions, while actual MFA requires Redis. The platform device ID is preserved through login, MFA, refresh and logout. A scope change rejects stale tabs. Backend authorization is rechecked for every clinical operation.

## Run

From this directory:

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open `http://127.0.0.1:3005`. Configure core API, platform identity and Redis on the server. Actual login uses the existing MedAPP platform, including authenticator/recovery verification; it is not a new identity system. A user still needs an approved FacilityOS control grant and clinical membership.

For the isolated training fixture, let the [backend seed CLI](../../backend/services/facilityos_service/README.md#isolated-synthetic-demonstration) create `.env.local` instead of copying the example. The demo never sends real patient records and is forbidden in production. Role switching closes the old synthetic session. The production Docker build excludes all private env files and keys.

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm audit --omit=dev --audit-level=high
```

Remove the private synthetic `.env.local` from the build environment before `npm run build`, then restore it for local development. Runtime configuration is validated at startup. Build-time module imports do not initialize Redis or session credentials.

The [visual reference and verification ledger](../../docs/architecture/facilityos/design/README.md) distinguish the generated concept from actual browser screenshots. Browser workflow/desktop/mobile visual verification is currently pending because a saved browser permission blocks the local origin. Component and server-session tests are separate evidence.

Unknown command outcomes retain the exact original request/key in tab memory and block another mutation until resolved. This is not the later enrolled-device/offline durable command journal; reloading/closing a tab loses the pending request. Draft editing is disabled during an unresolved operation. The UI clears old chart data when scope/eligibility refresh fails and after accepted handoff. Large chart/history pagination, richer practitioner names, advanced workspace roles, specialty flows and hosted identity acceptance remain future increments.
