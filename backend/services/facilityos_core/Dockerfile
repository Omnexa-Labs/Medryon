# syntax=docker/dockerfile:1.7
# FacilityOS clinical core (Rust). Build from the repository root:
#   docker build -f backend/services/facilityos_core/Dockerfile -t facilityos/core-rs:local .
# The API, worker, migrate and bootstrap binaries share this image. No signing key or
# environment file is copied into it; mount the institutional key into the API only.
ARG RUST_IMAGE=rust:1-slim-bookworm
ARG RUNTIME_IMAGE=debian:bookworm-slim
FROM ${RUST_IMAGE} AS builder
WORKDIR /src
COPY backend/services/facilityos_core/Cargo.toml backend/services/facilityos_core/Cargo.lock ./
COPY backend/services/facilityos_core/src ./src
COPY backend/services/facilityos_core/schema ./schema
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked --bins && \
    mkdir -p /out && \
    cp target/release/facilityos-api target/release/facilityos-worker \
       target/release/facilityos-migrate target/release/facilityos-bootstrap /out/

FROM ${RUNTIME_IMAGE} AS runtime
RUN groupadd --system --gid 10001 facilityos && \
    useradd --system --uid 10001 --gid 10001 --home-dir /app --no-create-home facilityos
COPY --from=builder /out/ /usr/local/bin/
WORKDIR /app
USER 10001:10001
ENV FACILITYOS_BIND=0.0.0.0:8021
EXPOSE 8021
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
    CMD ["facilityos-api", "--healthcheck"]
CMD ["facilityos-api"]
