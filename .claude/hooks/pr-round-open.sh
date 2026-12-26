#!/usr/bin/env bash
# Stop hook: keeps the autonomous PR loop (/pr-land) from ending a turn while a round is open.
#
# It does nothing (exit 0, no output) unless a round is open: the marker is
# `$(git rev-parse --git-dir)/pr-round` (never committed, one per worktree), holding the PR number.
# `scripts/external-review.sh dispatch --kind pr-review` writes it after each push; the agent deletes
# it when the round is terminal (the hook also drops it once the PR is merged or closed) (CI green, findings answered, mergeability read) or it is
# genuinely stuck and says so to the user.
#
# A reviewer dispatched by external-review.sh runs from the main checkout by default, whose git dir has
# no marker, so it is never held; keep `--cwd` away from a worktree that has one.
#
# While the marker exists it reuses scripts/pr-round-status.sh (CI, SonarCloud) and blocks the stop
# (exit 2, reason on stderr, fed back to the agent). Safety valves: no `gh`, no marker or no PR
# number allows the stop, and after MAX_BLOCKS consecutive blocks it allows it.
set -u
cd "${CLAUDE_PROJECT_DIR:-.}" 2>/dev/null || exit 0
GIT_DIR=$(git rev-parse --git-dir 2>/dev/null) || exit 0
MARKER="$GIT_DIR/pr-round"
COUNT_FILE="$GIT_DIR/pr-round.blocks"
[ -f "$MARKER" ] || { rm -f "$COUNT_FILE"; exit 0; }
PR=$(tr -dc '0-9' < "$MARKER")
[ -n "$PR" ] || exit 0
command -v gh >/dev/null 2>&1 || exit 0

# A merged or closed PR has no round: drop the marker so a later chat is never held.
STATE=$(gh pr view "$PR" --json state --jq .state 2>/dev/null || true)
if [ -n "$STATE" ] && [ "$STATE" != "OPEN" ]; then rm -f "$MARKER" "$COUNT_FILE"; exit 0; fi

MAX_BLOCKS="${MAX_BLOCKS:-40}"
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
