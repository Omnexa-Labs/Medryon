# TypeScript client (generated)

Intended to be generated from `packages/openapi/*.yaml` for the mobile app and
the Next.js portals.

**Not yet implemented.** No client has been generated: `packages/openapi/`
holds no specs and `scripts/gen-clients.sh` is a TODO stub. The mobile app
(`frontend/mobile/MedAPP`) uses a hand-written TypeScript API client, and the
four web portals (`admin_web`, `hms_web`, `partner_web`, `pms_web`) proxy to the
gateway server-side with their own typed fetch wrappers.
