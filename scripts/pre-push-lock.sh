#!/usr/bin/env bash
# scripts/pre-push-lock.sh
# Run a command while holding the repository's pre-push lock, so two pushes (from two worktrees or two
# agent sessions) never run the heavy hook checks at the same time (TD72).
#
# Usage:
#   bash scripts/pre-push-lock.sh <command> [args...]
#
# Why: `ci:fast` runs the backend unit suite with one Jest worker (about 3.2 GB at peak; two workers peaked
# near 6 GB and were killed once in three runs, docs/ENGINEERING_RULES_TESTING.md § The pre-push unit run uses
# one worker), and `architecture-check` peaks at about 2.6 GB, on a 7.9 GB host. Two hooks at once exceed it and `earlyoom`
# SIGTERMs a Jest worker: a failed push with every test green (docs/CI_TRAPS.md § Pre-push hook failures
# (`ci:fast`)).
#
# How:
#   - The lock is `<git common dir>/ikaro-pre-push.lock`, taken with flock(1) on file descriptor 9. The common
#     directory is shared by the main checkout and every linked worktree, so they all contend on one lock. It
#     is resolved with `--path-format=absolute`: plain `--git-common-dir` prints `.git` at the repo root and
#     `../../.git` in a subfolder.
#   - The command is `exec`ed, so it is the process that holds descriptor 9 and the lock lives exactly as long as
#     the command and any child that inherited the descriptor. The kernel releases it when the last holder
#     dies, so a killed push never leaves a stale lock, and a child that outlives its parent keeps the lock
#     while it still uses the memory. (`flock <file> <command>` is not used: it leaves its child running when
#     it is itself signalled, and its conflict exit code can collide with the command's own.)
#   - A second caller prints one line and waits with no time limit; Ctrl-C or SIGTERM ends the wait and the
#     command never starts. A push on a free machine prints nothing extra.
#
# When it cannot lock:
#   - `flock` is not installed (stock macOS, probably Git Bash): warn and run the command unlocked.
#   - `flock` is installed but the lock cannot be opened, the git directory cannot be resolved, or flock fails
#     for a reason other than contention: print a diagnostic and exit 1 without running the command. Running
#     unlocked there would silently lose the protection on a host that has it.
#
# The exit status is the command's own (exec). 1 is also this script's own failure status.

set -u

if [ "$#" -eq 0 ]; then
  echo "usage: pre-push-lock.sh <command> [args...]" >&2
  exit 2
fi

if ! command -v flock >/dev/null 2>&1; then
  echo "pre-push: flock is not installed, running without the push lock (two pushes at once can exhaust memory)" >&2
  exec "$@"
fi

if ! common_dir=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null); then
  echo "pre-push: cannot resolve the git common directory, so the push lock is unavailable; push rejected" >&2
  exit 1
fi

lock="$common_dir/ikaro-pre-push.lock"

if ! { exec 9>>"$lock"; } 2>/dev/null; then
  echo "pre-push: cannot open the push lock $lock; push rejected" >&2
  exit 1
fi

# 75 (EX_TEMPFAIL) marks contention, so it is told apart from any other flock failure.
flock -n -E 75 9
status=$?

if [ "$status" -eq 75 ]; then
  echo "pre-push: another push's checks are running; waiting for them to finish (Ctrl-C cancels this push)..." >&2
  # The wait runs in the background so a signal reaches this shell at once and the waiter is killed with it:
  # a blocked flock left behind would later take the lock for nothing. A background child ignores SIGINT, which
  # is why the trap kills it explicitly. The lock belongs to the open file description this shell shares with
  # the waiter, so it is held once the waiter returns.
  flock 9 &
  waiter=$!
  trap 'kill "$waiter" 2>/dev/null; exit 143' TERM
  trap 'kill "$waiter" 2>/dev/null; exit 130' INT
  wait "$waiter"
  status=$?
  trap - TERM INT
fi

if [ "$status" -ne 0 ]; then
  echo "pre-push: flock failed (exit $status) on $lock; push rejected" >&2
  exit 1
fi

exec "$@"
