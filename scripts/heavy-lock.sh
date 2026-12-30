#!/usr/bin/env bash
# scripts/heavy-lock.sh
# Run a heavy local job while holding one of the developer's lock slots, so parallel worktrees, clones
# and agent sessions never exhaust the host's memory together (TD72, TD82).
#
# Usage:
#   bash scripts/heavy-lock.sh <label> <command> [args...]
#   bash scripts/heavy-lock.sh --owns     exit 0 when this process runs under a held slot
#   bash scripts/heavy-lock.sh --status   print every slot
#
# Settings (environment):
#   IKARO_LOCK_DIR      lock directory (default ~/.cache/ikaro); specs use it to stay off the real locks
#   IKARO_LOCK_SLOTS    how many heavy jobs may run together (default 1); slots count jobs, not memory
#   IKARO_LOCK_TIMEOUT  seconds one locked command may run (default 1800)
#   IKARO_LOCK_NO_WAIT  1: exit 75 at once instead of waiting
#
# How:
#   - A slot is `<dir>/heavy-<n>.lock`, taken with flock(1) on descriptor 9. A run takes the first free one;
#     with none free it retries every second, so waiting is not first-come first-served.
#   - This shell stays alive as the holder and records itself in the slot file. The command runs in its own
#     process group. INT, TERM, HUP and the time limit end that group: TERM first, then KILL.
#   - The kernel releases the slot when its holders are gone, so there is no stale lock and no manual step.
#     Descriptor 9 does not reach everything the command starts (Node closes it in its children), so this
#     shell never releases a slot with processes left in the group: it ends them first.
#   - A nested call (the holder is an ancestor) runs its command directly: no second slot, no second limit.
#   - Because the command is not in the terminal's foreground group, it cannot read a terminal: its stdin
#     is /dev/null when the caller's stdin is one.
#
# What it cannot contain: a process that leaves the group (`setsid`). And when this shell is killed with
# SIGKILL, the time limit is lost and the slot stays held only while a process that still has descriptor 9
# lives: the command itself does, a Node child of it does not.
#
# Exit status: the command's own; 124 on the time limit, 130/143 when signalled, 75 with NO_WAIT and no
# free slot, 1 when it cannot lock (it never runs the command unlocked), 2 on a usage error.

set -u

lock_dir="${IKARO_LOCK_DIR:-${HOME:?}/.cache/ikaro}"
slots="${IKARO_LOCK_SLOTS:-1}"
limit="${IKARO_LOCK_TIMEOUT:-1800}"
kill_grace=5

fail() {
  echo "heavy-lock: $1" >&2
  exit "${2:-1}"
}

# Field <n> of /proc/<pid>/stat, counted after the command name (which may hold spaces): 2 is the parent
# PID, 20 the start time.
stat_field() {
  local line
  { read -r line <"/proc/$1/stat"; } 2>/dev/null || return 1
  line=${line##*) }
  # shellcheck disable=SC2086
  set -- "$2" $line
  local index=$1
  shift
  echo "${!index}"
}

# Reads a slot record into record_<key>. It uses no `$(...)`: bash 5.2 aborts when a trapped signal
# arrives inside one, so nothing that runs while a trap is set may use it.
read_record() {
  local key value
  record_pid="" record_start="" record_label="" record_worktree="" record_since=""
  while IFS='=' read -r key value; do
    case "$key" in
      pid | start | label | worktree | since) printf -v "record_$key" '%s' "$value" ;;
    esac
  done 2>/dev/null <"$1"
}

is_held() {
  { exec 8>>"$1"; } 2>/dev/null || return 1
  local status=1
  flock -n -E 75 8
  [ $? -eq 75 ] && status=0
  exec 8>&-
  return "$status"
}

is_ancestor() {
  local pid=$$
  while [ -n "$pid" ] && [ "$pid" -gt 1 ]; do
    [ "$pid" = "$1" ] && return 0
    pid=$(stat_field "$pid" 2) || return 1
  done
  return 1
}

# The holder is checked first, so a slot is only probed when this process could own it.
owns_slot() {
  local file
  for file in "$lock_dir"/heavy-*.lock; do
    [ -f "$file" ] || continue
    read_record "$file"
    [ -n "$record_pid" ] && is_ancestor "$record_pid" &&
      [ "$(stat_field "$record_pid" 20)" = "$record_start" ] && is_held "$file" && return 0
  done
  return 1
}

describe_slot() {
  local file="$lock_dir/heavy-$1.lock"
  if [ ! -f "$file" ] || ! is_held "$file"; then
    echo "  slot $1: free"
    return
  fi
  read_record "$file"
  echo "  slot $1: held by pid $record_pid, $record_label in $record_worktree, since $record_since"
}

describe_slots() {
  local n
  for ((n = 1; n <= slots; n++)); do
    describe_slot "$n"
  done
}

is_positive_integer() {
  [[ "$1" =~ ^[1-9][0-9]*$ ]]
}

is_positive_integer "$slots" || fail "IKARO_LOCK_SLOTS must be a positive integer, got '$slots'"
is_positive_integer "$limit" || fail "IKARO_LOCK_TIMEOUT must be a positive integer, got '$limit'"
command -v flock >/dev/null 2>&1 || fail "flock is required and not installed; nothing was run"

case "${1:-}" in
  --owns)
    owns_slot
    exit
    ;;
  --status)
    echo "heavy-lock: slots in $lock_dir"
    describe_slots
    exit 0
    ;;
esac

[ "$#" -ge 2 ] || fail "usage: heavy-lock.sh <label> <command> [args...]" 2
label=$1
shift

owns_slot && exec "$@"

mkdir -p "$lock_dir" 2>/dev/null || fail "cannot create the lock directory $lock_dir; nothing was run"

trap 'exit 130' INT
trap 'exit 143' TERM

slot_file=""
announced=false
while [ -z "$slot_file" ]; do
  for ((n = 1; n <= slots; n++)); do
    file="$lock_dir/heavy-$n.lock"
    { exec 9>>"$file"; } 2>/dev/null || fail "cannot open the lock $file; nothing was run"
    # 75 (EX_TEMPFAIL) marks contention, so it is told apart from any other flock failure.
    flock -n -E 75 9
    status=$?
    if [ "$status" -eq 0 ]; then
      slot_file=$file
      break
    fi
    exec 9>&-
    [ "$status" -eq 75 ] || fail "flock failed (exit $status) on $file; nothing was run"
  done
  [ -n "$slot_file" ] && break

  if [ "${IKARO_LOCK_NO_WAIT:-}" = "1" ]; then
    echo "heavy-lock: no free slot" >&2
    describe_slots >&2
    exit 75
  fi
  if [ "$announced" = false ]; then
    echo "heavy-lock: no free slot, waiting (Ctrl-C cancels)" >&2
    describe_slots >&2
    announced=true
  fi
  # In the background, so a signal ends the wait at once.
  sleep 1 &
  wait $!
done

# Nothing has started yet, so a signal may simply end this shell while the record is built.
trap - INT TERM
printf 'pid=%s\nstart=%s\nlabel=%s\nworktree=%s\nsince=%s\n' \
  "$$" "$(stat_field $$ 20)" "$label" "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" \
  "$(date '+%Y-%m-%d %H:%M:%S')" >"$slot_file" || fail "cannot write the lock $slot_file; nothing was run"

job=""
timer=""
group_alive() {
  kill -0 -- "-$job" 2>/dev/null
}

# Reaped here, so bash does not report the killed timer on the caller's stderr.
stop_timer() {
  [ -n "$timer" ] || return 0
  kill -KILL -- "-$timer" 2>/dev/null
  wait "$timer" 2>/dev/null
}

end_group() {
  trap '' INT TERM HUP
  stop_timer
  [ -n "$job" ] || return 0
  kill -TERM -- "-$job" 2>/dev/null
  kill -CONT -- "-$job" 2>/dev/null
  local deadline=$((SECONDS + kill_grace))
  while group_alive && [ "$SECONDS" -lt "$deadline" ]; do
    sleep 0.1
  done
  kill -KILL -- "-$job" 2>/dev/null
}

trap 'end_group; exit 130' INT
trap 'end_group; exit 143' TERM
trap 'end_group; exit 129' HUP

# Job control gives each background job its own process group.
set -m
if [ -t 0 ]; then
  "$@" </dev/null &
else
  "$@" &
fi
job=$!
# The timer holds no descriptor of the lock or of the caller's pipes.
sleep "$limit" 9>&- </dev/null >/dev/null 2>&1 &
timer=$!

finished=""
wait -n -p finished "$job" "$timer"
status=$?
if [ "$finished" = "$timer" ]; then
  echo "heavy-lock: '$label' passed the time limit of ${limit}s, ending it" >&2
  end_group
  exit 124
fi
stop_timer
if group_alive; then
  echo "heavy-lock: '$label' left processes behind, ending them" >&2
  end_group
fi
exit "$status"
