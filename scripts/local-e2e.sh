#!/usr/bin/env bash
# scripts/local-e2e.sh — the local entry point for Playwright (TD82): infra, migrate, seed, apps, tests and
# teardown in one command. CI runs Playwright directly.
#
#   pnpm local:e2e <playwright args>   e.g. e2e/guest-booking.spec.ts -g "UC-001"
#   pnpm local:e2e --all               the whole suite (CI's job; it makes every other heavy run wait)
#   pnpm local:e2e --exec <command>    a script or visual comparison with the stack up
#
# Settings (environment):
#   IKARO_E2E_SUBNET               subnet of the e2e compose network (default 192.168.241.0/24)
#   IKARO_LOCK_TIMEOUT             seconds a run may take once it has a slot (default 3600; --ui, --debug: 900)
#   IKARO_E2E_LOCK_DIR             directory of e2e.lock (default ~/.cache/ikaro). Specs only: the stack
#                                  it protects is one per machine
#   IKARO_E2E_STARTUP_TIMEOUT      seconds the apps may take to listen (default 180)
#
# Processes. The command you run (`front`) only streams a log and returns the run's status. It starts one
# detached process (`holder`), which takes e2e.lock, removes leftovers, and then becomes the lock holder of
# scripts/heavy-lock.sh, which runs `job` under a slot and `cleanup` after it. Next to the holder a `watch`
# loop only stops processes, never tears anything down: it sends the holder TERM when the front is gone, and
# ends the job's and cleanup's processes when the holder is gone. Only a holder of e2e.lock removes
# containers, so two teardowns never run at once.
#
# Processes of a run are found by an environment marker whose value is the directory of e2e.lock:
# IKARO_E2E_RUN on the job and everything it starts, IKARO_E2E_CLEANUP on a cleanup.
set -u

self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/local-e2e.sh"
root="$(cd "$(dirname "$self")/.." && pwd)"
lock_script="$root/scripts/heavy-lock.sh"
lock_doc="$root/docs/LOCAL_RUN_LOCK.md"
compose_file="$root/docker/docker-compose.yml"
project=ikaro-e2e
e2e_dir="${IKARO_E2E_LOCK_DIR:-${HOME:?}/.cache/ikaro}"
startup_limit="${IKARO_E2E_STARTUP_TIMEOUT:-180}"
app_ports="3000 3001 3002"
apps="backend bff web"
ports="$app_ports 5432 8085 4443 1025 8025"
containers="ikaro-postgres ikaro-pubsub ikaro-gcs ikaro-mailhog"

export COMPOSE_PROJECT_NAME=$project

say() {
  echo "local:e2e: $*" >&2
}

fail() {
  say "$1"
  exit "${2:-1}"
}

usage() {
  echo "usage: pnpm local:e2e <playwright args...> | --all | --exec <command...>" >&2
  echo "  e.g. pnpm local:e2e e2e/guest-booking.spec.ts -g 'UC-001'" >&2
  exit 2
}

# --- processes and resources ---------------------------------------------------------------------------------

start_time() {
  local line
  { read -r line <"/proc/$1/stat"; } 2>/dev/null || return 1
  line=${line##*) }
  # shellcheck disable=SC2086
  set -- $line
  [ "$1" != Z ] || return 1
  echo "${20}"
}

# The same process, not another one that got its PID.
is_same_process() {
  [ "$(start_time "$1")" = "$2" ]
}

own_ancestors() {
  local pid=$$ line
  while [ "${pid:-0}" -gt 1 ]; do
    printf ' %s ' "$pid"
    { read -r line <"/proc/$pid/stat"; } 2>/dev/null || return 0
    line=${line##*) }
    # shellcheck disable=SC2086
    set -- $line
    pid=$2
  done
}

# PIDs marked with <variable>=<this e2e lock directory>, without this process and its ancestors. Only
# processes whose environment this user may read are listed; the port check covers the others.
marked() {
  local file pid skip
  skip=$(own_ancestors)
  while IFS= read -r file; do
    pid=${file#/proc/}
    pid=${pid%/environ}
    [[ "$skip" == *" $pid "* ]] || echo "$pid"
  done < <(grep -lzxF -- "$1=$e2e_dir" /proc/[0-9]*/environ 2>/dev/null)
}

# TERM, then KILL after 5 seconds. Fails when a marked process is still there.
stop_marked() {
  local pids signal=TERM tries=0
  while pids=$(marked "$1") && [ -n "$pids" ]; do
    [ "$tries" -lt 70 ] || return 1
    [ "$tries" -lt 50 ] || signal=KILL
    # shellcheck disable=SC2086
    kill -"$signal" $pids 2>/dev/null
    tries=$((tries + 1))
    sleep 0.1
  done
}

e2e_resources() {
  local filter="label=com.docker.compose.project=$project" kind out
  for kind in "ps -a" "volume ls" "network ls"; do
    # shellcheck disable=SC2086
    out=$(docker_call $kind -q --filter "$filter") || return 1
    [ -z "$out" ] || echo "${kind%% *}: $(echo "$out" | tr '\n' ' ')"
  done
}

# Every docker call is bounded, so a wedged daemon cannot keep e2e.lock forever, and a hung `down` still leaves
# time to list what is left before the lock script's own deadline for the whole cleanup. KILL, because the
# cleanup ignores TERM and not every `timeout` (uutils) restores it in the program it starts. --foreground keeps
# it in the cleanup's process group, which that deadline kills. Exit 124 on the limit, whatever `timeout` says.
docker_call() {
  local whole=${IKARO_LOCK_CLEANUP_TIMEOUT:-120} status=0
  [[ "$whole" =~ ^[1-9][0-9]*$ ]] || whole=120
  timeout --foreground -s KILL $(((whole * 3 + 3) / 4)) docker "$@" || status=$?
  [ "$status" -ne 137 ] || status=124
  return "$status"
}

# Ends the run's processes and removes its containers, network and volume, then checks nothing is left.
remove_stack() {
  local status=0 left down=0
  stop_marked IKARO_E2E_RUN || {
    say "these processes of an e2e run would not end: $(marked IKARO_E2E_RUN | tr '\n' ' ')"
    status=1
  }
  docker_call compose -f "$compose_file" down -v -t 10 --remove-orphans || down=$?
  if [ "$down" -ne 0 ]; then
    say "docker compose down failed or did not finish (exit $down)"
    status=$down
  fi
  if ! left=$(e2e_resources); then
    say "docker could not list what is left of the project $project"
    [ "$status" -ne 0 ] || status=1
  elif [ -n "$left" ]; then
    say "still there after teardown:"
    echo "$left" >&2
    [ "$status" -ne 0 ] || status=1
  fi
  return "$status"
}

# Whether the `ss -ltnH` listing in <sockets> has a listener on <port>.
listed() {
  awk '{print $4}' <<<"$1" | grep -qE ":$2\$"
}

listening() {
  listed "$(ss -ltnH 2>/dev/null)" "$1"
}

# Refuses when a dev stack, running or stopped, or anything else holds what the run needs.
check_free() {
  local all name owner
  all=$(docker_call ps -a --format '{{.Names}} {{.Label "com.docker.compose.project"}}') ||
    fail "docker is not answering; nothing was started"
  while read -r name owner; do
    [[ " $containers " != *" $name "* ]] || [ "$owner" = "$project" ] ||
      fail "the dev container $name exists. Stop the dev stack with \`pnpm infra:down\` (the database is kept, files in the storage emulator are lost); nothing was started"
  done <<<"$all"
  # shellcheck disable=SC2086
  check_ports "nothing was started" $ports
}

# check_ports <what that means> <port...>
check_ports() {
  local outcome=$1 port sockets
  shift
  # A probe that failed says nothing about the ports, so it must not read as "all free".
  sockets=$(ss -ltnH) || fail "cannot list the listening ports with ss; $outcome"
  for port in "$@"; do
    ! listed "$sockets" "$port" || fail "port $port is in use (a \`pnpm dev\` or another service); $outcome"
  done
}

# --- roles ---------------------------------------------------------------------------------------------------

front() {
  local run holder="" waited=0 status
  [ "$#" -gt 0 ] || usage
  if [ "$1" = "--exec" ]; then
    [ "$#" -gt 1 ] || usage
  else
    # The specs share one tenant and one stack, and the last --workers wins in Playwright.
    local arg
    for arg in "$@"; do
      case "$arg" in
        --workers | --workers=* | -j*) fail "local:e2e runs one worker, remove $arg; nothing was run" 2 ;;
        --retries | --retries=*) fail "local:e2e never retries, remove $arg; nothing was run" 2 ;;
      esac
    done
  fi
  command -v setsid >/dev/null 2>&1 || fail "setsid is required; nothing was run"
  command -v flock >/dev/null 2>&1 || fail "flock is required; nothing was run"
  # The detached holder has no ancestor in common with this shell, so it would wait for our own slot.
  ! bash "$lock_script" --owns || fail "this shell already holds a lock slot, run local:e2e on its own"

  mkdir -p "$e2e_dir" || fail "cannot create $e2e_dir; nothing was run"
  find "$e2e_dir" -maxdepth 1 -name 'e2e-run-*' -mtime +1 -exec rm -rf {} + 2>/dev/null
  run=$(mktemp -d "$e2e_dir/e2e-run-XXXXXX") || fail "cannot create a run directory in $e2e_dir"
  mkfifo "$run/front" || fail "cannot create the pipe in $run"
  # Only this shell may write to the pipe: its end of file tells the watcher that the caller is gone. The
  # read end is opened here too, so the watcher cannot block on it when the caller dies at once.
  exec 5<>"$run/front" 6<"$run/front"
  : >"$run/log"
  setsid -f bash "$self" --holder "$run" "$@" 5>&- </dev/null >>"$run/log" 2>&1 ||
    fail "cannot start the run"
  exec 6<&-

  while [ -z "$holder" ]; do
    { read -r holder <"$run/holder"; } 2>/dev/null
    [ -n "$holder" ] && break
    [ "$waited" -lt 100 ] || fail "the run did not start; see $run/log"
    waited=$((waited + 1))
    sleep 0.1 5>&-
  done
  tail -n +1 -f -s 0.2 --pid="$holder" "$run/log" 5>&-
  if ! { read -r status <"$run/status"; } 2>/dev/null; then
    fail "the run ended without a status; see $run/log"
  fi
  exit "$status"
}

holder_exit() {
  printf '%s\n' "$1" >"$run/status.tmp" && mv -f "$run/status.tmp" "$run/status"
  exit "$1"
}

holder() {
  run=$1
  shift
  local lock_fd started announced=false limit=3600 arg cleanup
  started=$(start_time $$)
  exec {lock_fd}>>"$e2e_dir/e2e.lock" || holder_exit 1
  # Before anything can block: the watcher shares the lock's open file, so it keeps e2e.lock while it
  # stops the processes of a holder that died.
  bash "$self" --watch "$$" "$started" "$run" &
  exec 6<&-
  printf '%s\n' "$$" >"$run/holder.tmp" && mv -f "$run/holder.tmp" "$run/holder"

  until flock -n "$lock_fd"; do
    if [ "${IKARO_LOCK_NO_WAIT:-}" = "1" ]; then
      say "another e2e run holds e2e.lock"
      bash "$lock_script" --status >&2
      say "what to do: read $lock_doc"
      holder_exit 75
    fi
    if [ "$announced" = false ]; then
      say "another e2e run holds e2e.lock, waiting (Ctrl-C cancels)"
      bash "$lock_script" --status >&2
      say "what to do: read $lock_doc"
      announced=true
    fi
    sleep 1 &
    wait $!
  done
  : >"$run/owner"
  printf 'pid=%s\nstart=%s\nlabel=local:e2e\nworktree=%s\nsince=%s\n' \
    "$$" "$started" "$root" "$(date '+%Y-%m-%d %H:%M:%S')" >"$e2e_dir/e2e.lock"

  # A cleanup whose holder and watcher both died is under no lock: end it, so two teardowns never overlap.
  stop_marked IKARO_E2E_CLEANUP || {
    say "these processes of an earlier cleanup would not end: $(marked IKARO_E2E_CLEANUP | tr '\n' ' ')"
    holder_exit 1
  }
  # Leftovers of a run whose holder died. A failure here refuses the run.
  (
    exec {lock_fd}>&-
    exec env IKARO_E2E_CLEANUP="$e2e_dir" bash "$self" --cleanup
  ) || {
    say "cannot remove what an earlier e2e run left behind (listed above); not starting"
    holder_exit 1
  }
  (check_free) || holder_exit 1

  for arg in "$@"; do
    case "$arg" in
      --ui | --ui=* | --ui-host* | --ui-port* | --debug | --debug=*) limit=900 ;;
    esac
  done
  export IKARO_LOCK_TIMEOUT="${IKARO_LOCK_TIMEOUT:-$limit}"
  export IKARO_LOCK_STATUS_FILE="$run/status" IKARO_LOCK_EXTRA_FD="$lock_fd"
  printf -v cleanup 'exec env IKARO_E2E_CLEANUP=%q bash %q --cleanup' "$e2e_dir" "$self"
  export IKARO_LOCK_CLEANUP="$cleanup"
  exec bash "$lock_script" local:e2e env "IKARO_E2E_RUN=$e2e_dir" bash "$self" --job "$run" "$@"
}

# Never removes anything: see the header.
watch() {
  local holder=$1 started=$2 run=$3 front_gone=false code
  trap '' HUP
  while is_same_process "$holder" "$started"; do
    if [ "$front_gone" = true ]; then
      sleep 1
      continue
    fi
    read -r -t 1 -u 6
    code=$?
    if [ "$code" -eq 1 ]; then
      front_gone=true
      ! is_same_process "$holder" "$started" || kill -TERM "$holder" 2>/dev/null
    fi
  done
  # A run that never got e2e.lock started nothing, and the marked processes are those of the run that did.
  [ -e "$run/owner" ] || return 0
  stop_marked IKARO_E2E_RUN
  stop_marked IKARO_E2E_CLEANUP
}

# One `pnpm` per app, not `pnpm dev`: its parallel run goes on when one app exits with status 0.
start_apps() {
  local run=$1 waited=0 port up app i exited=""
  local -a pids=()
  pnpm build:libs || {
    say "the shared packages did not build"
    return 1
  }
  # Each in its own process group, so that the lock script does not report it when the job ends; no slot file.
  set -m
  for app in $apps; do
    pnpm --filter "@ikaro/$app" run dev 9>&- </dev/null >"$run/app-$app.log" 2>&1 &
    pids+=($!)
  done
  set +m
  while :; do
    up=true
    for port in $app_ports; do
      listening "$port" || up=false
    done
    i=0
    for app in $apps; do
      kill -0 "${pids[i]}" 2>/dev/null || exited=$app
      i=$((i + 1))
    done
    if [ -n "$exited" ]; then
      say "the $exited app exited during startup:"
      tail -n 60 "$run/app-$exited.log" >&2
      return 1
    fi
    [ "$up" = false ] || return 0
    [ "$waited" -lt $((startup_limit * 2)) ] || break
    waited=$((waited + 1))
    sleep 0.5
  done
  say "the apps did not listen on $app_ports within ${startup_limit}s:"
  for app in $apps; do
    echo "--- $app" >&2
    tail -n 30 "$run/app-$app.log" >&2
  done
  return 1
}

job() {
  local run=$1 arg timeout=true
  shift
  export IKARO_COMPOSE_SUBNET="${IKARO_E2E_SUBNET:-192.168.241.0/24}"
  export PLAYWRIGHT_HTML_OPEN=never
  cd "$root" || exit 1
  # Again: a dev stack may have started while this run waited for its slot.
  check_free
  pnpm infra:up || fail "the infrastructure did not start"
  pnpm db:migrate || fail "the migrations failed"
  pnpm db:seed || fail "the seed failed"
  # Once more: a server that took an app port meanwhile would pass for the app and be tested.
  # shellcheck disable=SC2086
  check_ports "the apps were not started" $app_ports
  start_apps "$run" || exit 1

  if [ "$1" = "--exec" ]; then
    shift
    "$@"
    exit
  fi
  local -a args=()
  for arg in "$@"; do
    [ "$arg" != "--all" ] || continue
    case "$arg" in
      --timeout | --timeout=*) timeout=false ;;
    esac
    args+=("$arg")
  done
  # A cold `next dev` compiles each route on its first visit, which the default 30 s does not cover.
  [ "$timeout" = false ] || args=("--timeout=90000" "${args[@]}")
  # A local failure shows on the first try, also with CI=1, which turns the configuration's retries on.
  args=("--retries=0" "${args[@]}")
  cd apps/web || exit 1
  pnpm exec playwright test --workers=1 "${args[@]}"
}

cleanup() {
  cd "$root" || exit 1
  remove_stack
  exit
}

case "${1:-}" in
  --holder)
    shift
    holder "$@"
    ;;
  --watch)
    shift
    watch "$@"
    ;;
  --job)
    shift
    job "$@"
    ;;
  --cleanup)
    shift
    cleanup "$@"
    ;;
  --)
    shift
    front "$@"
    ;;
  *)
    front "$@"
    ;;
esac
