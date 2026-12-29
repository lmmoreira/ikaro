#!/usr/bin/env bash
# Stop hook: keeps the autonomous PR loop (/pr-land) from ending a turn while a round is open.
#
# A session is held only by its own markers: `$(git rev-parse --git-common-dir)/pr-rounds/<session
# id>/<PR number>` (never committed; one empty file per open round). The session id comes from the
# hook's JSON input, so it does not matter which checkout or worktree the session started in or is
# in now, and another session's round is never seen.
# `scripts/external-review.sh dispatch --kind pr-review` writes the marker after each push; the agent
# deletes it when the round is terminal (CI green, findings answered, mergeability read) or it is
# genuinely stuck and says so to the user. The hook drops it itself once the PR is merged or closed.
#
# While a marker exists it reuses scripts/pr-round-status.sh (CI, SonarCloud) and blocks the stop
# (exit 2, reason on stderr, fed back to the agent). Safety valves: no `gh`, no session id or no
# marker allows the stop, and after MAX_BLOCKS consecutive blocks it allows it.
set -u
SESSION=$(tr -d '\n' | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-]*\)".*/\1/p')
[ -n "$SESSION" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" 2>/dev/null || exit 0
COMMON=$(git rev-parse --git-common-dir 2>/dev/null) || exit 0
DIR="$COMMON/pr-rounds/$SESSION"
[ -d "$DIR" ] || exit 0
command -v gh >/dev/null 2>&1 || exit 0

PR=""
MARKER=""
for file in "$DIR"/*; do
  number=${file##*/}
  [[ "$number" =~ ^[0-9]+$ ]] || continue
  # A merged or closed PR has no round: drop the marker so a later chat is never held.
  state=$(gh pr view "$number" --json state --jq .state 2>/dev/null || true)
  if [ -n "$state" ] && [ "$state" != "OPEN" ]; then rm -f "$file" "$file.blocks"; continue; fi
  PR=$number
  MARKER=$file
  break
done
if [ -z "$PR" ]; then rmdir "$DIR" 2>/dev/null; exit 0; fi

MAX_BLOCKS="${MAX_BLOCKS:-40}"
COUNT_FILE="$MARKER.blocks"
N=$(cat "$COUNT_FILE" 2>/dev/null || echo 0)
if [ "$N" -ge "$MAX_BLOCKS" ]; then rm -f "$COUNT_FILE"; exit 0; fi
echo $((N + 1)) > "$COUNT_FILE"

OUT=$(timeout 50 env POLL_INTERVAL=5 STABLE_POLLS=1 bash scripts/pr-round-status.sh "$PR" 2>&1)
RC=$?
TAIL=$(printf '%s\n' "$OUT" | tail -12 | cut -c1-220)
case "$RC" in
  124) WHY="CI of PR #$PR is still running." ;;
  0)   WHY="CI of PR #$PR is green. The round is not closed: read the review comments, answer every finding, read mergeStateStatus, then delete the marker." ;;
  1)   WHY="CI of PR #$PR has a failing check. Read the failing job log and fix it." ;;
  3)   WHY="The Codex run of PR #$PR died without posting. Use the Claude /pr-review fallback." ;;
  4)   WHY="PR #$PR has a ghost check that can never finish. Re-run it as /pr-land says." ;;
  5)   WHY="No CI ran on PR #$PR (conflict with main?). Merge origin/main and push." ;;
  *)   WHY="The status script of PR #$PR ended with code $RC." ;;
esac
{
  echo "PR round still open (marker $MARKER). $WHY"
  echo "Keep working the loop; do not end the turn. When the round is terminal or you are stuck, delete the marker (and tell the user if stuck)."
  echo "--- status ---"
  echo "$TAIL"
} >&2
exit 2
