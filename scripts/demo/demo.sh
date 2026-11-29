#!/usr/bin/env bash
# FacilityOS synthetic demo stack: Rust core API/worker + staff workspace.
#   scripts/demo/demo.sh up      check ports, start infra, migrate, seed, start processes
#   scripts/demo/demo.sh status  show process, port and health state
#   scripts/demo/demo.sh down    stop processes, remove containers, volumes and generated secrets
#   scripts/demo/demo.sh reset   down + up (fresh synthetic databases; evidence is never deleted in place)
# Synthetic data only. Generated secrets live in .demo/ (git-ignored) and are removed by `down`.
# The demo token is a synthetic fixture: it is NOT independent workforce authentication.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE="$ROOT/.demo"
PROJECT="facilityos-demo"
COMPOSE=(docker compose --project-name "$PROJECT" --env-file "$STATE/compose.env"
  -f "$ROOT/infra/docker/compose.yml" -f "$ROOT/infra/docker/compose.demo.yml")
CORE="$ROOT/backend/services/facilityos_core"
SERVICE="$ROOT/backend/services/facilityos_service"
WEB="$ROOT/frontend/facilityos_web"
AUTHORITY="synthetic-demo-clinic"
PG_PORT="${DEMO_PG_PORT:-5545}"
AMQP_PORT="${DEMO_AMQP_PORT:-5673}"
API_PORT=8021   # fixed by the seed's web env file
WEB_PORT=3005   # fixed by the web dev script

log() { printf '[demo] %s\n' "$*"; }
die() { printf '[demo] ERROR: %s\n' "$*" >&2; exit 1; }

port_busy() { ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }

check_ports() {
  local busy=()
  for p in "$PG_PORT" "$AMQP_PORT" "$API_PORT" "$WEB_PORT"; do
    port_busy "$p" && busy+=("$p")
  done
  ((${#busy[@]} == 0)) || die "ports in use: ${busy[*]} (inspect with: ss -ltnp). Nothing was started."
  log "ports $PG_PORT $AMQP_PORT $API_PORT $WEB_PORT are free"
}

secret() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40; }

write_env() {
  mkdir -p "$STATE"; chmod 700 "$STATE"
  local db_pw broker_pw jwt
  db_pw="$(secret)"; broker_pw="$(secret)"; jwt="demo-only-$(secret)"
  local control="postgresql+asyncpg://facilityos:$db_pw@127.0.0.1:$PG_PORT/fos_demo_control"
  local tenant="postgresql+asyncpg://facilityos:$db_pw@127.0.0.1:$PG_PORT/fos_demo_tenant"
  umask 077
  cat >"$STATE/compose.env" <<EOF
FACILITYOS_DB_USER=facilityos
FACILITYOS_DB_PASSWORD=$db_pw
FACILITYOS_POSTGRES_PORT=$PG_PORT
FACILITYOS_BROKER_USER=facilityos
FACILITYOS_BROKER_PASSWORD=$broker_pw
FACILITYOS_JWT_SECRET=$jwt
DEMO_AMQP_PORT=$AMQP_PORT
EOF
  cat >"$STATE/core.env" <<EOF
ENV=development
FACILITYOS_ENV=development
FACILITYOS_DATABASE_URL=$control
FACILITYOS_TENANT_DATABASES='{"$AUTHORITY":"$tenant"}'
FACILITYOS_JWT_SECRET=$jwt
FACILITYOS_AMQP_URL=amqp://facilityos:$broker_pw@127.0.0.1:$AMQP_PORT/facilityos
FACILITYOS_BIND=127.0.0.1:$API_PORT
FACILITYOS_SIGNING_PRIVATE_KEY_FILE=$STATE/attestation.pem
FACILITYOS_SIGNING_KEY_ID=synthetic-demo-key
FACILITYOS_SIGNING_APPROVAL_REFERENCE=SYNTHETIC-TRAINING-ONLY-NO-CLINICAL-APPROVAL
EOF
}

load_core_env() { set -a; # shellcheck disable=SC1091
  . "$STATE/core.env"; set +a; }

wait_for() { # name, command...
  local name="$1"; shift
  for _ in $(seq 60); do "$@" >/dev/null 2>&1 && { log "$name ready"; return 0; }; sleep 1; done
  die "$name did not become ready"
}

start_bg() { # name, logfile, command...
  local name="$1" logf="$2"; shift 2
  nohup "$@" >"$logf" 2>&1 &
  echo $! >"$STATE/$name.pid"
  log "$name started (pid $(cat "$STATE/$name.pid"), log $logf)"
}

up() {
  [[ -e "$STATE/compose.env" ]] && die "a demo stack already exists; run: $0 down (or reset)"
  check_ports
  write_env
  log "building Rust core binaries (release)"
  (cd "$CORE" && cargo build --release --locked --bins -q)
  log "starting PostgreSQL and RabbitMQ (compose project $PROJECT)"
  "${COMPOSE[@]}" up -d --wait postgres rabbitmq
  for db in fos_demo_control fos_demo_tenant; do
    "${COMPOSE[@]}" exec -T postgres psql -q -U facilityos -d facilityos_control \
      -c "CREATE DATABASE $db" >/dev/null
  done
  load_core_env
  log "applying schema with the Rust migrator"
  "$CORE/target/release/facilityos-migrate" --store control
  "$CORE/target/release/facilityos-migrate" --store tenant --authority "$AUTHORITY"
  log "seeding synthetic records (Python operator CLI)"
  rm -f "$WEB/.env.local.demo-backup"
  [[ -e "$WEB/.env.local" ]] && mv "$WEB/.env.local" "$WEB/.env.local.demo-backup"
  (cd "$SERVICE" && "$ROOT/.venv/bin/python" -m app.cli.seed_demo \
      --key-file "$STATE/attestation.pem" --web-env "$WEB/.env.local")
  start_bg api "$STATE/api.log" "$CORE/target/release/facilityos-api"
  wait_for "API /readyz" curl -fsS "http://127.0.0.1:$API_PORT/readyz"
  start_bg worker "$STATE/worker.log" "$CORE/target/release/facilityos-worker"
  wait_for "worker heartbeat /workerz" curl -fsS "http://127.0.0.1:$API_PORT/workerz"
  if [[ ! -f "$ROOT/packages/portal-server/dist/security-headers.js" ]]; then
    log "building the local portal-server package (needed by next.config.mjs)"
    npm --prefix "$ROOT/packages/portal-server" run build --silent
  fi
  start_bg web "$STATE/web.log" env -u ENV npm --prefix "$WEB" run dev
  wait_for "web workspace" curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT/"
  log "open http://127.0.0.1:$WEB_PORT and choose a synthetic role"
}

descendants() { # all descendant pids of $1, deepest first
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do descendants "$child"; echo "$child"; done
}

stop_pid() {
  local f="$STATE/$1.pid"
  [[ -f "$f" ]] || return 0
  local pid; pid="$(cat "$f")"
  if kill -0 "$pid" 2>/dev/null; then
    local tree; tree="$(descendants "$pid") $pid"   # npm > sh > next-server: stop the whole tree
    kill -TERM $tree 2>/dev/null || true
    for _ in $(seq 20); do kill -0 $tree 2>/dev/null || break; sleep 0.5; done
    kill -KILL $tree 2>/dev/null || true
  fi
  rm -f "$f"; log "$1 stopped"
}

down() {
  for p in web worker api; do stop_pid "$p"; done
  if [[ -f "$STATE/compose.env" ]]; then
    "${COMPOSE[@]}" down --volumes --remove-orphans
  fi
  rm -f "$WEB/.env.local"
  [[ -e "$WEB/.env.local.demo-backup" ]] && mv "$WEB/.env.local.demo-backup" "$WEB/.env.local"
  rm -rf "$STATE"
  log "demo resources removed (containers, volumes, key, env files)"
  local busy=0
  for p in "$API_PORT" "$WEB_PORT"; do port_busy "$p" && { log "ERROR: port $p still in use after down (inspect: ss -ltnp)"; busy=1; }; done
  return "$busy"
}

status() {
  for p in api worker web; do
    if [[ -f "$STATE/$p.pid" ]] && kill -0 "$(cat "$STATE/$p.pid")" 2>/dev/null; then
      log "$p running (pid $(cat "$STATE/$p.pid"))"; else log "$p not running"; fi
  done
  curl -fsS "http://127.0.0.1:$API_PORT/readyz" >/dev/null 2>&1 && log "readyz ok" || log "readyz unavailable"
  curl -fsS "http://127.0.0.1:$API_PORT/workerz" >/dev/null 2>&1 && log "workerz ok" || log "workerz stale/unavailable"
  docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '[demo] container {{.Names}} {{.Status}}'
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  reset) down; up ;;
  status) status ;;
  *) echo "usage: $0 up|down|reset|status" >&2; exit 2 ;;
esac
