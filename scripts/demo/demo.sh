#!/usr/bin/env bash
# Synthetic Rust API/worker + web workspace. See docs/delivery/04_MAIN_INTEGRATION.txt.
# Generated credentials and keys stay in .demo/; real frontend settings are never edited.
# Demo identities do not establish independent workforce authentication or eligibility.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE="$ROOT/.demo"
PROJECT="facilityos-demo-$(printf '%s' "$ROOT" | sha256sum | cut -c1-12)"
COMPOSE=(docker compose --project-name "$PROJECT" --env-file "$STATE/compose.env"
  -f "$ROOT/infra/docker/compose.yml" -f "$ROOT/infra/docker/compose.demo.yml")
CORE="$ROOT/backend/services/facilityos_core"
WEB="$ROOT/frontend/facilityos_web"
AUTHORITY="synthetic-demo-clinic"
PG_PORT="${DEMO_PG_PORT:-5545}"
AMQP_PORT="${DEMO_AMQP_PORT:-5673}"
API_PORT="${DEMO_API_PORT:-8021}"
WEB_PORT="${DEMO_WEB_PORT:-3005}"
BUILD_PROFILE="${DEMO_BUILD_PROFILE:-debug}"
# Seconds allowed for each process to become ready. The web workspace compiles its first
# page on demand in development mode; on a cold or busy machine that takes minutes.
API_TIMEOUT="${DEMO_API_TIMEOUT:-90}"
WEB_TIMEOUT="${DEMO_WEB_TIMEOUT:-420}"
TARGET="${CARGO_TARGET_DIR:-$CORE/target}"
[[ "$TARGET" = /* ]] || TARGET="$CORE/$TARGET"

log() { printf '[demo] %s\n' "$*"; }
die() { printf '[demo] ERROR: %s\n' "$*" >&2; return 1; }
port_busy() { [[ -n "$(ss -ltnH "sport = :$1")" ]]; }

check_ports() {
  local name p candidate reserved=" "
  for name in PG_PORT AMQP_PORT API_PORT WEB_PORT; do
    p="${!name}"
    [[ "$p" =~ ^[0-9]{1,5}$ ]] && ((10#$p >= 1024 && 10#$p <= 65435)) || {
      die "$name must be between 1024 and 65435"; return 1;
    }
    p=$((10#$p))
    for ((candidate=p; candidate<=p+100; candidate++)); do
      [[ "$reserved" != *" $candidate "* ]] && ! port_busy "$candidate" && break
    done
    ((candidate<=p+100)) || { die "no available port near $p"; return 1; }
    printf -v "$name" '%s' "$candidate"
    reserved+="$candidate "
  done
  log "selected ports: PostgreSQL $PG_PORT, RabbitMQ $AMQP_PORT, API $API_PORT, web $WEB_PORT"
}

owned_state() {
  [[ -d "$STATE" && ! -L "$STATE" && -f "$STATE/owner" && "$(cat "$STATE/owner")" = "$ROOT" ]] || {
    die "unrecognised demo state at $STATE; leaving it untouched"; return 1;
  }
}

load_ports() {
  # Read numeric values only; do not execute a saved state file.
  local name value
  while IFS='=' read -r name value; do
    case "$name" in PG_PORT|AMQP_PORT|API_PORT|WEB_PORT) ;; *) return 1 ;; esac
    [[ "$value" =~ ^[0-9]{4,5}$ ]] && ((value >= 1024 && value <= 65535)) || return 1
    printf -v "$name" '%s' "$value"
  done <"$STATE/ports"
}

secret() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }

write_env() {
  local db_pw broker_pw jwt
  db_pw="$(secret)"; broker_pw="$(secret)"; jwt="demo-only-$(secret)"
  local control="postgresql+asyncpg://facilityos:$db_pw@127.0.0.1:$PG_PORT/fos_demo_control"
  local tenant="postgresql+asyncpg://facilityos:$db_pw@127.0.0.1:$PG_PORT/fos_demo_tenant"
  printf 'PG_PORT=%s\nAMQP_PORT=%s\nAPI_PORT=%s\nWEB_PORT=%s\n' \
    "$PG_PORT" "$AMQP_PORT" "$API_PORT" "$WEB_PORT" >"$STATE/ports"
  cat >"$STATE/compose.env" <<ENVFILE
FACILITYOS_DB_USER=facilityos
FACILITYOS_DB_PASSWORD=$db_pw
FACILITYOS_POSTGRES_PORT=$PG_PORT
FACILITYOS_BROKER_USER=facilityos
FACILITYOS_BROKER_PASSWORD=$broker_pw
FACILITYOS_JWT_SECRET=$jwt
DEMO_AMQP_PORT=$AMQP_PORT
ENVFILE
  cat >"$STATE/core.env" <<ENVFILE
ENV=development
FACILITYOS_ENV=development
FACILITYOS_DATABASE_URL=$control
FACILITYOS_TENANT_DATABASES='{"$AUTHORITY":"$tenant"}'
FACILITYOS_JWT_SECRET=$jwt
FACILITYOS_AMQP_URL=amqp://facilityos:$broker_pw@127.0.0.1:$AMQP_PORT/facilityos
FACILITYOS_BIND=127.0.0.1:$API_PORT
FACILITYOS_SIGNING_KEY_ID=synthetic-demo-key
FACILITYOS_SIGNING_APPROVAL_REFERENCE=SYNTHETIC-TRAINING-ONLY-NO-CLINICAL-APPROVAL
ENVFILE
  printf 'FACILITYOS_SIGNING_PRIVATE_KEY_FILE=%q\n' "$STATE/attestation.pem" >>"$STATE/core.env"
}

load_core_env() { set -a; # shellcheck disable=SC1091
  . "$STATE/core.env"; set +a; }

# wait_for NAME SECONDS OWNER COMMAND...: poll until COMMAND succeeds. Fails early when the
# owning process (a name with a pid file in the state directory) has exited, and otherwise
# only after SECONDS, so a slow first compilation is not mistaken for a failed start.
wait_for() {
  local name="$1" limit="$2" owner="$3" started=$SECONDS waited; shift 3
  [[ "$limit" =~ ^[0-9]{1,4}$ ]] || { die "timeout for $name must be whole seconds"; return 1; }
  while :; do
    "$@" >/dev/null 2>&1 && { log "$name ready after $((SECONDS - started))s"; return 0; }
    waited=$((SECONDS - started))
    if [[ -n "$owner" ]] && ! owned_alive "$owner"; then
      die "$name: the $owner process exited after ${waited}s; see its log"; return 1
    fi
    ((waited < limit)) || { die "$name not ready within ${limit}s"; return 1; }
    ((waited == 0 || waited % 30)) || log "still waiting for $name (${waited}s of ${limit}s)"
    sleep 1
  done
}

# Linux /proc start time prevents a stale PID file from signalling a reused PID.
process_token() {
  local stat
  [[ "$1" =~ ^[0-9]+$ && -r "/proc/$1/stat" ]] || return 1
  stat="$(cat "/proc/$1/stat" 2>/dev/null)" || return 1
  stat="${stat##*) }"
  local fields; read -ra fields <<<"$stat"
  [[ "${fields[0]}" != Z ]] || return 1
  printf '%s\n' "${fields[19]}"
}

owned_alive() {
  local pid token current
  [[ -f "$STATE/$1.pid" ]] || return 1
  read -r pid token <"$STATE/$1.pid"
  current="$(process_token "$pid")" || return 1
  [[ -n "$token" && "$token" = "$current" ]]
}

start_bg() {
  local name="$1" logf="$2" pid token; shift 2
  nohup "$@" >"$logf" 2>&1 &
  pid=$!
  token="$(process_token "$pid")"
  printf '%s %s\n' "$pid" "$token" >"$STATE/$name.pid"
  log "$name started (pid $pid, log $logf)"
}

startup_failed() {
  local code="$1"
  trap - ERR INT TERM
  local logs=("$STATE"/*.log)
  if [[ -f "${logs[0]}" ]]; then
    local failure="$ROOT/.cache/demo-failures/$(date -u +%Y%m%dT%H%M%SZ)-$$"
    if mkdir -p -m 700 "$failure" && cp "${logs[@]}" "$failure/"; then
      log "startup diagnostics saved privately in $failure"
    else
      log "could not retain startup diagnostics; continuing resource cleanup"
    fi
  fi
  log "startup failed; removing this checkout's demo resources"
  down || log "cleanup incomplete; state retained in $STATE for another down attempt"
  exit "$code"
}

up() {
  [[ ! -e "$STATE" && ! -L "$STATE" ]] || { die "demo state already exists; inspect status, then down or reset"; return 1; }
  command -v ss >/dev/null
  check_ports
  case "$BUILD_PROFILE" in debug|release) ;; *) die "DEMO_BUILD_PROFILE must be debug or release"; return 1 ;; esac
  umask 077
  mkdir -m 700 "$STATE"
  printf '%s\n' "$ROOT" >"$STATE/owner"
  trap 'startup_failed $?' ERR
  trap 'startup_failed 130' INT
  trap 'startup_failed 143' TERM
  write_env
  log "building Rust core binaries ($BUILD_PROFILE)"
  local build=(cargo build --locked --bins)
  [[ "$BUILD_PROFILE" != release ]] || build+=(--release)
  (cd "$CORE" && "${build[@]}")
  log "starting PostgreSQL and RabbitMQ (compose project $PROJECT)"
  # Mark before attempting startup: partial Compose failures also need cleanup.
  touch "$STATE/infra-started"
  "${COMPOSE[@]}" up -d --wait postgres rabbitmq
  for db in fos_demo_control fos_demo_tenant; do
    "${COMPOSE[@]}" exec -T postgres psql -q -U facilityos -d facilityos_control \
      -c "CREATE DATABASE $db" >/dev/null
  done
  load_core_env
  log "applying schema with the Rust migrator"
  "$TARGET/$BUILD_PROFILE/facilityos-migrate" --store control
  "$TARGET/$BUILD_PROFILE/facilityos-migrate" --store tenant --authority "$AUTHORITY"
  log "seeding synthetic records (Rust operator CLI)"
  "$TARGET/$BUILD_PROFILE/facilityos-seed-demo" \
      --key-file "$STATE/attestation.pem" --web-env "$STATE/web.env"
  start_bg api "$STATE/api.log" "$TARGET/$BUILD_PROFILE/facilityos-api"
  wait_for "API /readyz" "$API_TIMEOUT" api curl --max-time 3 -fsS "http://127.0.0.1:$API_PORT/readyz"
  start_bg worker "$STATE/worker.log" "$TARGET/$BUILD_PROFILE/facilityos-worker"
  wait_for "worker heartbeat /workerz" "$API_TIMEOUT" worker curl --max-time 3 -fsS "http://127.0.0.1:$API_PORT/workerz"
  if [[ ! -f "$ROOT/packages/portal-server/dist/security-headers.js" ]]; then
    npm --prefix "$ROOT/packages/portal-server" run build --silent
  fi
  # Only the web process receives demo tokens; never load or move .env.local here.
  (
    set -a
    # shellcheck disable=SC1091
    . "$STATE/web.env"
    set +a
    export FACILITYOS_WEB_ORIGIN="http://127.0.0.1:$WEB_PORT"
    export FACILITYOS_WEB_API_URL="http://127.0.0.1:$API_PORT"
    export FACILITYOS_WEB_REDIS_URL="" FACILITYOS_WEB_PLATFORM_URL=""
    export ENV=development NODE_ENV=development
    unset FACILITYOS_SIGNING_PRIVATE_KEY_FILE FACILITYOS_JWT_SECRET
    unset FACILITYOS_DATABASE_URL FACILITYOS_TENANT_DATABASES FACILITYOS_AMQP_URL
    cd "$WEB"
    start_bg web "$STATE/web.log" node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port "$WEB_PORT"
  )
  # The first request starts the on-demand compilation; give each attempt time to finish.
  wait_for "web workspace" "$WEB_TIMEOUT" web curl --max-time 30 -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT/"
  trap - ERR INT TERM
  log "open http://127.0.0.1:$WEB_PORT and choose a synthetic role"
}

descendants() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do descendants "$child"; echo "$child"; done
  return 0
}

stop_pid() {
  local f="$STATE/$1.pid" pid token current child
  [[ -f "$f" ]] || return 0
  read -r pid token <"$f"
  current="$(process_token "$pid")" || current=""
  if [[ -n "$token" && "$token" = "$current" ]]; then
    local tree; tree="$(descendants "$pid") $pid"
    local -A tokens=()
    for child in $tree; do
      tokens[$child]="$(process_token "$child")" || true
      [[ -z "${tokens[$child]}" ]] || kill -TERM "$child" 2>/dev/null || true
    done
    for _ in {1..20}; do
      local alive=0
      for child in "${!tokens[@]}"; do
        current="$(process_token "$child")" || current=""
        [[ -z "$current" || "$current" != "${tokens[$child]}" ]] || alive=1
      done
      ((alive)) || break
      sleep 0.5
    done
    for child in "${!tokens[@]}"; do
      current="$(process_token "$child")" || current=""
      [[ -z "$current" || "$current" != "${tokens[$child]}" ]] || kill -KILL "$child" 2>/dev/null || true
    done
  fi
  rm -f "$f"
  log "$1 stopped (or no matching owned process remains)"
}

down() {
  [[ -e "$STATE" || -L "$STATE" ]] || { log "no demo state; nothing to stop"; return 0; }
  owned_state || return 1
  for p in web worker api; do stop_pid "$p" || return 1; done
  if [[ -f "$STATE/infra-started" ]]; then
    "${COMPOSE[@]}" down --volumes --remove-orphans || return 1
  fi
  rm -rf "$STATE" || return 1
  log "demo resources removed (owned containers, volumes, key and env files)"
}

status() {
  [[ -e "$STATE" || -L "$STATE" ]] || { log "no demo state"; return 0; }
  owned_state
  load_ports
  for p in api worker web; do
    local pid token current=""
    if [[ -f "$STATE/$p.pid" ]]; then
      read -r pid token <"$STATE/$p.pid"
      current="$(process_token "$pid")" || current=""
    fi
    if [[ -n "$current" && "$current" = "$token" ]]; then
      log "$p running (pid $pid)"; else log "$p not running"; fi
  done
  curl --max-time 3 -fsS "http://127.0.0.1:$API_PORT/readyz" >/dev/null 2>&1 && log "readyz ok" || log "readyz unavailable"
  curl --max-time 3 -fsS "http://127.0.0.1:$API_PORT/workerz" >/dev/null 2>&1 && log "workerz ok" || log "workerz stale/unavailable"
  log "workspace http://127.0.0.1:$WEB_PORT"
  docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '[demo] container {{.Names}} {{.Status}}'
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  reset) down; up ;;
  status) status ;;
  *) echo "usage: $0 up|down|reset|status" >&2; exit 2 ;;
esac
