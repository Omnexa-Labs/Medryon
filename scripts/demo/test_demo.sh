#!/usr/bin/env bash
# Exercise the demo launcher's destructive and failure paths with fake external commands:
# no Docker, no database, no real account. Run from anywhere: bash scripts/demo/test_demo.sh
set -uo pipefail

SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/demo.sh"
passed=0; failed=0; failures=()

tool() { # tool NAME BODY: a fake command on PATH
  printf '#!/bin/bash\nset -eu\n%s\n' "$2" >"$BIN/$1"; chmod 700 "$BIN/$1"
}

setup() {
  ROOT="$(mktemp -d "${TMPDIR:-/tmp}/facilityos-demo-test.XXXXXX")"
  SCRIPT="$ROOT/scripts/demo/demo.sh"; BIN="$ROOT/fake-bin"; PRIVATE="$ROOT/frontend/facilityos_web/.env.local"
  mkdir -p "$ROOT/scripts/demo" "$ROOT/frontend/facilityos_web" "$ROOT/backend/services/facilityos_core" "$BIN"
  cp "$SOURCE" "$SCRIPT"
  printf 'SENTINEL=preserve-this\n' >"$PRIVATE"
  unset DEMO_PG_PORT DEMO_AMQP_PORT DEMO_API_PORT DEMO_WEB_PORT DEMO_API_TIMEOUT DEMO_WEB_TIMEOUT \
        DEMO_BUILD_PROFILE CARGO_TARGET_DIR DEMO_TEST_DOWN_STATUS
  export DEMO_TEST_CAPTURE="$ROOT/selected-ports" DEMO_TEST_DOCKER_LOG="$ROOT/docker-calls"
  tool ss 'exit 0'
  tool cargo 'cp ../../../.demo/ports "$DEMO_TEST_CAPTURE"; exit 17'
  tool docker 'printf "%s\n" "$*" >>"$DEMO_TEST_DOCKER_LOG"
case " $* " in *" up "*) exit 42;; *" down "*) exit "${DEMO_TEST_DOWN_STATUS:-0}";; esac'
}

demo() { # demo ACTION: sets STATUS and OUTPUT
  OUTPUT="$(PATH="$BIN:$PATH" timeout 60 bash "$SCRIPT" "$1" 2>&1)"; STATUS=$?
}

check() { # check DESCRIPTION COMMAND...
  if "${@:2}"; then return 0; fi
  CASE_OK=0; printf '    not satisfied: %s\n' "$1"
}
status_is() { [[ "$STATUS" -eq "$1" ]]; }
status_not() { [[ "$STATUS" -ne "$1" ]]; }
private_env_preserved() { [[ "$(cat "$PRIVATE")" = "SENTINEL=preserve-this" ]]; }
absent() { [[ ! -e "$1" ]]; }
present() { [[ -e "$1" ]]; }
output_has() { [[ "$OUTPUT" == *"$1"* ]]; }
file_has() { grep -qF -- "$2" "$1"; }
own_state() { mkdir "$ROOT/.demo"; printf '%s\n' "$ROOT" >"$ROOT/.demo/owner"; }

# A stack whose infrastructure and operator tools succeed, to reach process start-up.
reachable_stack() {
  tool cargo 'exit 0'
  tool docker 'printf "%s\n" "$*" >>"$DEMO_TEST_DOCKER_LOG"; exit 0'
  tool curl 'exit 7'
  export CARGO_TARGET_DIR="$ROOT/fake-target"
  mkdir -p "$CARGO_TARGET_DIR/debug"
  local name
  for name in facilityos-migrate facilityos-seed-demo; do
    printf '#!/bin/bash\nexit 0\n' >"$CARGO_TARGET_DIR/debug/$name"; chmod 700 "$CARGO_TARGET_DIR/debug/$name"
  done
}
process() { printf '#!/bin/bash\n%s\n' "$2" >"$CARGO_TARGET_DIR/debug/$1"; chmod 700 "$CARGO_TARGET_DIR/debug/$1"; }

run_case() {
  local name="$1"
  CASE_OK=1
  setup
  "$name"
  rm -rf "$ROOT"
  if ((CASE_OK)); then passed=$((passed + 1)); printf 'ok      %s\n' "$name"
  else failed=$((failed + 1)); failures+=("$name"); printf 'FAILED  %s\n%s\n' "$name" "${OUTPUT:-}" | sed '2,$s/^/    | /'; fi
}

down_without_state_preserves_private_frontend_environment() {
  demo down
  check "exit 0" status_is 0
  check ".env.local untouched" private_env_preserved
  check "docker never called" absent "$ROOT/docker-calls"
}

down_refuses_state_owned_by_another_checkout() {
  own_state; printf '/another/checkout\n' >"$ROOT/.demo/owner"
  demo down
  check "refused" status_not 0
  check "foreign state left in place" present "$ROOT/.demo"
  check ".env.local untouched" private_env_preserved
}

build_failure_cleans_only_generated_state() {
  demo up
  check "build status propagated" status_is 17
  check "state removed" absent "$ROOT/.demo"
  check "docker never called" absent "$ROOT/docker-calls"
  check ".env.local untouched" private_env_preserved
}

busy_and_duplicate_ports_are_replaced() {
  tool ss 'case "$*" in *:5545|*:5673|*:8021|*:3005) echo "LISTEN";; esac'
  export DEMO_AMQP_PORT=5545
  demo up
  check "build status propagated" status_is 17
  check "next free ports chosen" [ "$(cat "$ROOT/selected-ports" 2>/dev/null)" = "PG_PORT=5546
AMQP_PORT=5547
API_PORT=8022
WEB_PORT=3006" ]
}

partial_compose_failure_is_cleaned_up() {
  tool cargo 'exit 0'
  demo up
  check "compose status propagated" status_is 42
  check "infrastructure was started" file_has "$ROOT/docker-calls" " up -d --wait postgres rabbitmq"
  check "infrastructure was removed" file_has "$ROOT/docker-calls" " down --volumes --remove-orphans"
  check "state removed" absent "$ROOT/.demo"
  check ".env.local untouched" private_env_preserved
}

failed_infrastructure_cleanup_preserves_state_for_retry() {
  tool cargo 'exit 0'
  export DEMO_TEST_DOWN_STATUS=43
  demo up
  check "compose status propagated" status_is 42
  check "credentials kept for another attempt" present "$ROOT/.demo/compose.env"
  export DEMO_TEST_DOWN_STATUS=0
  demo down
  check "retry succeeds" status_is 0
  check "state removed" absent "$ROOT/.demo"
  check ".env.local untouched" private_env_preserved
}

startup_diagnostics_survive_resource_cleanup() {
  tool cargo "printf 'synthetic diagnostic' >../../../.demo/api.log; exit 17"
  demo up
  check "build status propagated" status_is 17
  local logs=("$ROOT"/.cache/demo-failures/*/api.log)
  check "one retained log" [ "${#logs[@]}" -eq 1 ]
  check "log content retained" [ "$(cat "${logs[0]}" 2>/dev/null)" = "synthetic diagnostic" ]
  check "log is private" [ "$(stat -c %a "${logs[0]}" 2>/dev/null)" = "600" ]
  check "state removed" absent "$ROOT/.demo"
}

stale_pid_does_not_kill_an_unrelated_process() {
  sleep 30 & local unrelated=$!
  own_state
  # Correct PID, deliberately incorrect process start time.
  printf '%s impossible-start-time\n' "$unrelated" >"$ROOT/.demo/api.pid"
  demo down
  check "exit 0" status_is 0
  check "unrelated process still running" kill -0 "$unrelated"
  kill "$unrelated" 2>/dev/null; wait "$unrelated" 2>/dev/null
}

process_that_exits_fails_fast_and_is_cleaned_up() {
  reachable_stack
  process facilityos-api 'exit 3'
  export DEMO_API_TIMEOUT=45
  local started=$SECONDS
  demo up
  check "start-up failed" status_not 0
  check "exit is reported, not a timeout" output_has "the api process exited"
  check "did not wait for the whole limit" [ $((SECONDS - started)) -lt 30 ]
  check "infrastructure was removed" file_has "$ROOT/docker-calls" " down --volumes --remove-orphans"
  check "state removed" absent "$ROOT/.demo"
  check ".env.local untouched" private_env_preserved
}

slow_process_is_waited_for_up_to_the_configured_limit() {
  reachable_stack
  process facilityos-api 'exec sleep 60'
  export DEMO_API_TIMEOUT=3
  demo up
  check "start-up failed" status_not 0
  check "limit is reported" output_has "API /readyz not ready within 3s"
  check "the slow process was stopped" [ -z "$(pgrep -f "$CARGO_TARGET_DIR/debug/facilityos-api")" ]
  check "state removed" absent "$ROOT/.demo"
  export DEMO_API_TIMEOUT=soon
  demo up
  check "an invalid limit is refused" output_has "must be whole seconds"
  check "state removed" absent "$ROOT/.demo"
}

for name in \
  down_without_state_preserves_private_frontend_environment \
  down_refuses_state_owned_by_another_checkout \
  build_failure_cleans_only_generated_state \
  busy_and_duplicate_ports_are_replaced \
  partial_compose_failure_is_cleaned_up \
  failed_infrastructure_cleanup_preserves_state_for_retry \
  startup_diagnostics_survive_resource_cleanup \
  stale_pid_does_not_kill_an_unrelated_process \
  process_that_exits_fails_fast_and_is_cleaned_up \
  slow_process_is_waited_for_up_to_the_configured_limit; do
  run_case "$name"
done

printf '\n%d passed, %d failed\n' "$passed" "$failed"
((failed == 0)) || { printf 'failed: %s\n' "${failures[*]}"; exit 1; }
