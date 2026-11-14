# syntax=docker/dockerfile:1.7
# Build from the REPOSITORY ROOT (the portal depends on packages/portal-server
# through a file: link and on packages/clients/typescript for generated types):
#   docker build -f frontend/facilityos_web/Dockerfile -t facilityos/workspace .
# The image runs the Next.js standalone server as the unprivileged `node` user.
ARG NODE_IMAGE=node:22.23-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402

# ── deps: install the portal (npm ci also builds the linked shared package) ──
FROM ${NODE_IMAGE} AS deps
WORKDIR /repo
COPY packages/portal-server/package.json packages/portal-server/package-lock.json packages/portal-server/.npmrc packages/portal-server/tsconfig.json packages/portal-server/tsconfig.build.json packages/portal-server/
COPY packages/portal-server/scripts packages/portal-server/scripts
COPY packages/portal-server/src packages/portal-server/src
COPY frontend/facilityos_web/package.json frontend/facilityos_web/package-lock.json frontend/facilityos_web/
# Keep verified registry downloads across retries without copying host packages.
# Fewer concurrent transfers also make cold builds less fragile on slower links.
RUN --mount=type=cache,id=facilityos-npm,target=/root/.npm,sharing=locked \
    cd frontend/facilityos_web && npm_config_maxsockets=5 npm ci --no-audit --no-fund

# ── build ────────────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1
# Sentry / PostHog settings are NOT build inputs: the server reads SENTRY_DSN
# and PUBLIC_* at runtime and renders the browser settings per request.
# These build args are non-secret and only drive the optional source-map
# upload to our self-hosted Sentry (next.config): release, server and project.
ARG SENTRY_RELEASE=""
ARG SENTRY_URL=""
ARG SENTRY_ORG=""
ARG SENTRY_PROJECT=""
COPY --from=deps /repo/packages/portal-server packages/portal-server
COPY --from=deps /repo/frontend/facilityos_web/node_modules frontend/facilityos_web/node_modules
COPY packages/clients/typescript/src packages/clients/typescript/src
COPY frontend/facilityos_web frontend/facilityos_web
# The auth token is a BuildKit secret (--secret id=sentry_auth_token), read
# into this RUN's environment only: never an ARG/ENV, never in a layer. Without
# it (PR builds, local builds) nothing is uploaded and no Sentry request made.
RUN --mount=type=secret,id=sentry_auth_token,required=false \
    SENTRY_RELEASE="$SENTRY_RELEASE" SENTRY_URL="$SENTRY_URL" \
    SENTRY_ORG="$SENTRY_ORG" SENTRY_PROJECT="$SENTRY_PROJECT" \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" \
    sh -c 'cd frontend/facilityos_web && npm run build'

# ── runtime: standalone output only, non-root ────────────────────────────────
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
# Server-side Sentry reports the release the image was built from (a runtime
# SENTRY_RELEASE overrides it); the browser gets it through the settings meta.
ARG SENTRY_RELEASE=""
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    SENTRY_RELEASE=$SENTRY_RELEASE
# Turbopack's root is the repository, so the standalone tree keeps the
# frontend/facilityos_web prefix.
COPY --from=build --chown=node:node /repo/frontend/facilityos_web/.next/standalone ./
COPY --from=build --chown=node:node /repo/frontend/facilityos_web/.next/static ./frontend/facilityos_web/.next/static
USER node
EXPOSE 3000
CMD ["node", "frontend/facilityos_web/server.js"]
