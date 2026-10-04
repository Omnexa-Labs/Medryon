# syntax=docker/dockerfile:1.7
# Build from the REPOSITORY ROOT (the portal depends on packages/portal-server
# through a file: link and on packages/clients/typescript for generated types):
#   docker build -f frontend/facilityos_web/Dockerfile -t medapp/facilityos_web .
# The image runs the Next.js standalone server as the unprivileged `node` user.
ARG NODE_IMAGE=node:22.23-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402

# ── deps: install the portal (npm ci also builds the linked shared package) ──
FROM ${NODE_IMAGE} AS deps
WORKDIR /repo
COPY packages/portal-server/package.json packages/portal-server/package-lock.json packages/portal-server/.npmrc packages/portal-server/tsconfig.json packages/portal-server/tsconfig.build.json packages/portal-server/
COPY packages/portal-server/scripts packages/portal-server/scripts
COPY packages/portal-server/src packages/portal-server/src
COPY frontend/facilityos_web/package.json frontend/facilityos_web/package-lock.json frontend/facilityos_web/
RUN cd frontend/facilityos_web && npm ci --no-audit --no-fund

# ── build ────────────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /repo/packages/portal-server packages/portal-server
COPY --from=deps /repo/frontend/facilityos_web/node_modules frontend/facilityos_web/node_modules
COPY packages/clients/typescript/src packages/clients/typescript/src
COPY frontend/facilityos_web frontend/facilityos_web
RUN cd frontend/facilityos_web && npm run build

# ── runtime: standalone output only, non-root ────────────────────────────────
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
# Turbopack's root is the repository, so the standalone tree keeps the
# frontend/facilityos_web prefix.
COPY --from=build --chown=node:node /repo/frontend/facilityos_web/.next/standalone ./
COPY --from=build --chown=node:node /repo/frontend/facilityos_web/.next/static ./frontend/facilityos_web/.next/static
USER node
EXPOSE 3000
CMD ["node", "frontend/facilityos_web/server.js"]
