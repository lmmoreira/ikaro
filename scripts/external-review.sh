#!/usr/bin/env bash
# external-review.sh — dispatch an independent reviewer (Codex first, Claude as fallback) and classify how it ends.
#
# One place for what /pre-pr, /pr-land and /story-discovery used to restate separately: launching
# `codex exec` (or `claude -p`) detached, proving it started, telling a usage limit from a missing
# login from an outdated CLI, and cleaning up after a run that died. The skill that explains when
# to use it and what to do with each outcome is .claude/commands/external-review.md.
#
# Usage:
#   bash scripts/external-review.sh dispatch --kind pr-review --id 855 --round 1
#   bash scripts/external-review.sh dispatch --kind story-discovery-review --id M26-S05 \
#        --draft /tmp/x/draft.md --out /tmp/x/review.md --wait
#   bash scripts/external-review.sh dispatch --kind story-discovery-review --id M27 --draft-mode \
#        --draft /tmp/x/milestone.md --out /tmp/x/review.md --wait
#   bash scripts/external-review.sh classify /tmp/pr-855-codex-review-r2.log
#   bash scripts/external-review.sh cleanup --id 855
#
# Run it as a plain `bash scripts/external-review.sh ...` call: the worktree guard refuses compound
# inline bash (`nohup … &` + `pgrep` + `$!`) but accepts a checked-in script file, which is why the
# launch-and-verify logic lives here and not in the skills.
#
# Who reviews: Codex first, always (`--reviewer auto`, the default), for a PR review in every round and for a
# story discovery review. /pr-land and scripts/pr-round-status.sh are built around a Codex run and its
# comment marker. Claude reviews only as the fallback, when a caller asks for it with `--reviewer claude`
# after Codex returned LIMIT, UPDATE, AUTH, UNAVAILABLE, FAILED or TIMEOUT.
#
# The first stdout line is machine-readable:
#   EXTERNAL_REVIEW status=<STATUS> reviewer=<codex|claude> kind=<kind> id=<id> round=<n> pid=<pid> log=<path>
# followed by `note:` / `action:` lines for a human or an agent. With `--wait` a `status=STARTED` line is
# printed as soon as the launch is verified (the launch proof for a caller that polls a persistent session)
# and the *final* outcome line follows when the run ends: read the last `EXTERNAL_REVIEW` line. Exit codes:
#   0  STARTED (running, detached) or FINISHED (ended cleanly, `--wait` or a very fast run)
#   10 LIMIT        usage limit / rate limit. Known and transient: run the fallback review, not a stuck condition
#   11 UPDATE       the reviewer CLI says it must be updated. Fallback this round AND tell the user
#   12 AUTH         the reviewer CLI is not signed in or the login expired. Fallback AND tell the user
#   13 UNAVAILABLE  the reviewer binary is not installed. Fallback AND tell the user
#   14 FAILED       ended or never started for a reason not recognised; the log tail is printed. Fallback AND tell the user
#   15 TIMEOUT      `--wait` ran out of time; the run was stopped
#   16 NO_OUTPUT    `--wait` finished cleanly but `--out` is missing or empty
#   2  usage error
#
# Environment (all optional; the spec uses them to run against fake binaries):
#   EXTERNAL_REVIEW_REPO            owner/name written into the PR prompt (default lmmoreira/ikaro)
#   EXTERNAL_REVIEW_LOG_DIR         where logs go (default /tmp; /tmp is a size-limited tmpfs here)
#   EXTERNAL_REVIEW_WATCH_SECONDS   how long a launch is watched for an early death (default 12)
#   EXTERNAL_REVIEW_TIMEOUT         `--wait` ceiling in seconds (default 1500)
#   EXTERNAL_REVIEW_CODEX_BIN / EXTERNAL_REVIEW_CLAUDE_BIN   binaries to run (default codex / claude)
#   EXTERNAL_REVIEW_CODEX_EFFORT    reasoning effort passed to `codex exec` (default high: a review at the
#                                   low effort of a personal config stopped before finishing, PR #992)
#   EXTERNAL_REVIEW_CODEX_ARGS      extra `codex exec` arguments (after the effort, so a `-c` here wins)
#   EXTERNAL_REVIEW_CLAUDE_ARGS     replaces the default `claude -p` permission arguments
#   EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE   file holding a Claude OAuth token (`claude setup-token`) for the
#                                   headless reviewer. A shell alias that exports CLAUDE_CODE_OAUTH_TOKEN does
#                                   not exist inside a script, so `claude -p` would otherwise fall back to the
#                                   stored login, which may be expired. An already-exported
#                                   CLAUDE_CODE_OAUTH_TOKEN wins. The script puts the token in the Claude
#                                   reviewer's environment only: never on a command line, never in its own
#                                   output (a failure tail is redacted), and it is removed from Codex's
#                                   environment. It cannot stop the *child* from printing its own environment
#                                   into its log, so the review prompts never ask for one and every log is
#                                   created owner-only (mode 600) and never through a pre-existing path (a token
#                                   must never be committed: the repo is public).

set -uo pipefail

REPO="${EXTERNAL_REVIEW_REPO:-lmmoreira/ikaro}"
LOG_DIR="${EXTERNAL_REVIEW_LOG_DIR:-/tmp}"
WATCH_SECONDS="${EXTERNAL_REVIEW_WATCH_SECONDS:-12}"
WAIT_TIMEOUT="${EXTERNAL_REVIEW_TIMEOUT:-1500}"
CODEX_BIN="${EXTERNAL_REVIEW_CODEX_BIN:-codex}"
CODEX_EFFORT="${EXTERNAL_REVIEW_CODEX_EFFORT:-high}"
CLAUDE_BIN="${EXTERNAL_REVIEW_CLAUDE_BIN:-claude}"

die_usage() {
  echo "external-review.sh: $*" >&2
  echo "usage: external-review.sh dispatch|classify|cleanup ... (see the header of this file)" >&2
  exit 2
}

code_for() {
  case "$1" in
    STARTED | FINISHED) echo 0 ;;
    LIMIT) echo 10 ;;
    UPDATE) echo 11 ;;
    AUTH) echo 12 ;;
    UNAVAILABLE) echo 13 ;;
    FAILED) echo 14 ;;
    TIMEOUT) echo 15 ;;
    NO_OUTPUT) echo 16 ;;
    *) echo 14 ;;
  esac
}

# The error lines of a log, not the review body: a long review quotes test output, docs and
# prior errors, so the classifier reads only what the reviewer CLI itself reported.
#   codex: its own failures are `ERROR: ...` lines, and the last few are the ones that ended the run.
#   claude -p: a failure is a short plain-text message; a real review is long.
error_text() {
  local log="$1" reviewer="$2"
  [ -s "$log" ] || return 0
  if [ "$reviewer" = codex ]; then
    grep -E '^(ERROR|Error)[: ]' "$log" | tail -n 5
  elif [ "$(wc -c <"$log")" -lt 4096 ]; then
    cat "$log"
  fi
}

# stdin -> AUTH | UPDATE | LIMIT | OTHER | NONE. Order matters: an expired login says "time limit"
# and the usage-limit message says "Upgrade to Pro", so the narrower classes are tested first.
classify_text() {
  local text
  text="$(cat)"
  if [ -z "$text" ]; then
    echo NONE
  elif grep -qiE 'not logged in|log ?in again|codex login|claude auth login|setup-token|failed to authenticate|unauthori[sz]ed|invalid api key|authentication (failed|required)|\b401\b' <<<"$text"; then
    echo AUTH
  elif grep -qiE 'update (is )?(required|available and required)|please update|update (codex|the cli)|upgrade (codex|the cli)|newer version|older version|outdated|unsupported (client|version)|npm (install|i) -g @openai/codex|codex update|brew (upgrade|install).*codex' <<<"$text"; then
    echo UPDATE
  elif grep -qiE 'usage limit|hit your .*limit|rate.?limit|quota|too many requests|\b429\b|credits? (are|is) (too low|exhausted)|try again at' <<<"$text"; then
    echo LIMIT
  else
    echo OTHER
  fi
}

# A non-fatal "new version available" banner is worth one line, never a failure.
update_notice() {
  local log="$1"
  [ -s "$log" ] || return 0
  head -n 60 "$log" | grep -iE 'update available|new version .* available|a newer version' | head -n 1
}

# The Claude token this script may have handed to a child, so no line the script prints repeats it.
known_token() {
  if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
    printf '%s' "$CLAUDE_CODE_OAUTH_TOKEN"
  elif [ -n "${EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE:-}" ] && [ -r "$EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE" ]; then
    tr -d '\r\n' <"$EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE"
  fi
}

# stdin -> stdout with the known token replaced.
redact() {
  local tok line
  tok="$(known_token)"
  if [ -z "$tok" ]; then cat; return; fi
  while IFS= read -r line || [ -n "$line" ]; do
    printf '%s\n' "${line//"$tok"/[redacted]}"
  done
}

# report <status> <reviewer> <kind> <id> <round> <pid> <log> [detail]
report() {
  local status="$1" reviewer="$2" kind="$3" id="$4" round="$5" pid="$6" log="$7" detail="${8:-}"
  detail="$(printf '%s' "$detail" | redact)"
  echo "EXTERNAL_REVIEW status=${status} reviewer=${reviewer} kind=${kind} id=${id} round=${round} pid=${pid} log=${log}"
  local notice
  notice="$(update_notice "$log" | redact)"
  [ -n "$notice" ] && echo "note: the ${reviewer} CLI printed an update notice (not a failure): ${notice}"
  case "$status" in
    STARTED) echo "note: detached and running; the log is ${log}" ;;
    FINISHED) echo "note: ${reviewer} ended cleanly" ;;
    LIMIT)
      echo "note: ${reviewer} reports a usage or rate limit${detail:+: ${detail}}"
      echo "action: fallback — Claude reviews instead (see /external-review). Known and transient: not a stuck condition, no need to interrupt the user"
      ;;
    UPDATE)
      echo "note: ${reviewer} says it must be updated${detail:+: ${detail}}"
      echo "action: fallback for this round AND tell the user in the same turn that the ${reviewer} CLI needs updating; it will not fix itself"
      ;;
    AUTH)
      echo "note: ${reviewer} is not signed in or its login expired${detail:+: ${detail}}"
      if [ "$reviewer" = claude ]; then
        echo "note: a headless \`claude -p\` does not see a shell alias that injects CLAUDE_CODE_OAUTH_TOKEN; export that variable or set EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE to a file holding the token (\`claude setup-token\`)"
      fi
      echo "action: fallback for this round AND tell the user in the same turn to sign ${reviewer} in again (or point the script at a token); it will not fix itself"
      ;;
    UNAVAILABLE)
      echo "note: the ${reviewer} binary is not installed or not on PATH${detail:+: ${detail}}"
      echo "action: fallback for this round AND tell the user in the same turn"
      ;;
    FAILED)
      echo "note: ${reviewer} ended or never started for an unrecognised reason${detail:+: ${detail}}"
      echo "action: retry once (clean up, then re-dispatch the same round with the cause in --extra-file); if it ends FAILED again, fall back for this round AND tell the user in the same turn, quoting the log tail below"
      if [ -s "$log" ]; then
        echo "--- tail of ${log} ---"
        tail -n 12 "$log" | redact
        echo "--- end ---"
      fi
      ;;
    TIMEOUT)
      echo "note: ${reviewer} did not finish within ${WAIT_TIMEOUT}s and was stopped${detail:+: ${detail}}"
      echo "action: fallback for this round AND tell the user in the same turn"
      ;;
    NO_OUTPUT)
      echo "note: ${reviewer} ended cleanly but the expected output file is missing or empty${detail:+: ${detail}}"
      echo "action: treat as a failed review: fallback for this round AND tell the user in the same turn"
      ;;
  esac
  return "$(code_for "$status")"
}

main_checkout() {
  local common
  common="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" || { pwd; return; }
  dirname "$common"
}

# ---------------------------------------------------------------- classify <log> [--reviewer r]
cmd_classify() {
  local log="" reviewer=codex
  while [ $# -gt 0 ]; do
    case "$1" in
      --reviewer) reviewer="${2:-}"; shift 2 ;;
      -*) die_usage "classify: unknown option $1" ;;
      *) log="$1"; shift ;;
    esac
  done
  [ -n "$log" ] || die_usage "classify: a log path is required"
  [ "$reviewer" = codex ] || [ "$reviewer" = claude ] || die_usage "classify: --reviewer must be codex or claude"
  if [ ! -f "$log" ]; then
    report FAILED "$reviewer" log - - - "$log" "no such log"
    return $?
  fi
  local text class
  text="$(error_text "$log" "$reviewer")"
  class="$(classify_text <<<"$text")"
  case "$class" in
    AUTH | UPDATE | LIMIT) report "$class" "$reviewer" log - - - "$log" "$(head -n 1 <<<"$text")" ;;
    OTHER) report FAILED "$reviewer" log - - - "$log" "$(head -n 1 <<<"$text")" ;;
    NONE)
      # No exit status survives a detached run, so a log with no error line is only "clean" when it also
      # shows the run reached its end: a finished Codex run closes with a `tokens used` line. A log that
      # just stops (killed, crashed, full /tmp) is a failure, not a finished review.
      if [ ! -s "$log" ]; then
        report FAILED "$reviewer" log - - - "$log" "the log is empty"
      elif [ "$reviewer" = codex ] && ! grep -q '^tokens used' "$log"; then
        report FAILED "$reviewer" log - - - "$log" "the log has no completion marker (a finished Codex run ends with a 'tokens used' line): the run died or is still running"
      else
        report FINISHED "$reviewer" log - - - "$log"
      fi
      ;;
  esac
}

# ---------------------------------------------------------------- dispatch
cmd_dispatch() {
  local kind="" id="" round=1 reviewer="auto" cwd="" draft="" out="" extra_file="" wait=0 dry=0 draft_mode=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --kind) kind="${2:-}"; shift 2 ;;
      --id) id="${2:-}"; shift 2 ;;
      --round) round="${2:-}"; shift 2 ;;
      --reviewer) reviewer="${2:-}"; shift 2 ;;
      --cwd) cwd="${2:-}"; shift 2 ;;
      --draft) draft="${2:-}"; shift 2 ;;
      --out) out="${2:-}"; shift 2 ;;
      --extra-file) extra_file="${2:-}"; shift 2 ;;
      --draft-mode) draft_mode=1; shift ;;
      --wait) wait=1; shift ;;
      --dry-run) dry=1; shift ;;
      *) die_usage "dispatch: unknown option $1" ;;
    esac
  done

  if [ "$draft_mode" = 1 ] && [ "$kind" != story-discovery-review ]; then
    die_usage "dispatch: --draft-mode is only for story-discovery-review"
  fi
  case "$kind" in
    pr-review) [[ "$id" =~ ^[0-9]+$ ]] || die_usage "dispatch: --id must be a PR number for pr-review" ;;
    story-discovery-review)
      # A bare milestone id is the whole-milestone review of a milestone draft (draft mode only).
      [[ "$id" =~ ^(M[0-9]+-S[0-9]+[a-z]?|TD[0-9]+(-S[0-9]+[a-z]?)?)$ ]] || { [ "$draft_mode" = 1 ] && [[ "$id" =~ ^M[0-9]+$ ]]; } || die_usage "dispatch: --id must be a story or TD id (M26-S05, M26-S19b, TD13, TD51-S06, TD78-S06b) for story-discovery-review, or M<N> with --draft-mode"
      [ -n "$draft" ] && [ -n "$out" ] || die_usage "dispatch: story-discovery-review needs --draft and --out"
      ;;
    *) die_usage "dispatch: --kind must be pr-review or story-discovery-review" ;;
  esac
  [[ "$round" =~ ^[0-9]+[a-z]?$ ]] || die_usage "dispatch: --round must look like 1, 2 or 4b"

  # A PR review round is the autonomous loop's heartbeat: record that this *session* has an open
  # round on this PR, so the Stop hook (.claude/hooks/pr-round-open.sh) keeps that session, and no
  # other, working until the round is terminal. One file per session and PR in the shared git dir
  # (never committed), so it does not matter which checkout or worktree the session is in. Without a
  # session id there is no Stop hook to hold, so nothing is written.
  local session="${CLAUDE_CODE_SESSION_ID:-}"
  if [ "$kind" = pr-review ] && [ "$dry" != 1 ] && [[ "$session" =~ ^[A-Za-z0-9_-]+$ ]]; then
    local common marker_dir
    common="$(git rev-parse --git-common-dir 2>/dev/null || true)"
    marker_dir="${PR_ROUND_MARKER_DIR:-${common:+${common}/pr-rounds}}"
    if [ -n "$marker_dir" ]; then mkdir -p "${marker_dir}/${session}" && : > "${marker_dir}/${session}/${id}" && rm -f "${marker_dir}/${session}/${id}.blocks"; fi
  fi

  # Codex first, always. Claude is chosen explicitly by a caller that is running the fallback.
  [ "$reviewer" = auto ] && reviewer=codex
  [ "$reviewer" = codex ] || [ "$reviewer" = claude ] || die_usage "dispatch: --reviewer must be auto, codex or claude"
  [ -n "$cwd" ] || cwd="$(main_checkout)"

  local skill_path prefix
  if [ "$reviewer" = codex ]; then skill_path=".agents/skills/${kind}/SKILL.md"; else skill_path=".claude/commands/${kind}.md"; fi
  [ "$kind" = pr-review ] && prefix="pr" || prefix="story"
  local log="${LOG_DIR}/${prefix}-${id}-${reviewer}-review-r${round}.log"

  # The wording below is load-bearing: scripts/pr-round-status.sh finds a live run with
  # `pgrep -f "codex exec.*PR #<N>"`, so a PR prompt must keep "PR #<N>" after "codex exec".
  local prompt
  if [ "$kind" = pr-review ]; then
    prompt="Run the pr-review skill (${skill_path}) against GitHub PR #${id} on ${REPO}. Create any review worktree only under .claude/worktrees/review-pr-${id}, keep scratch files in one mktemp -d directory, and remove both before you exit, including when the review fails or you stop early. Write the report file with its own plain command and post it with one plain gh pr comment <N> --body-file <file> call: never build and post it in one compound command (mktemp, heredoc, gh and trap together), because the approval review rejects that and the finished review is never posted."
  else
    local subject="story"
    [[ "$id" =~ ^M[0-9]+$ ]] && subject="milestone"
    prompt="Run the story-discovery-review skill (${skill_path}) for ${subject} ${id}. The draft to review is ${draft}. Write your complete report to ${out} and edit no other file. Keep scratch files in one mktemp -d directory and remove it before you exit, including when the review fails or you stop early."
  fi
  if [ "$draft_mode" = 1 ]; then
    prompt="${prompt} This is draft mode: the draft is not written into the repository yet. Follow the skill's Draft mode section."
  fi
  if [ -n "$extra_file" ]; then
    [ -f "$extra_file" ] || die_usage "dispatch: --extra-file ${extra_file} does not exist"
    prompt="${prompt} $(cat "$extra_file")"
  fi

  local -a argv
  if [ "$reviewer" = codex ]; then
    # shellcheck disable=SC2206
    argv=("$CODEX_BIN" exec -C "$cwd" -c "model_reasoning_effort=${CODEX_EFFORT}" ${EXTERNAL_REVIEW_CODEX_ARGS:-} "$prompt")
  else
    local tools="Read,Grep,Glob,Write,Bash(git:*),Bash(ls:*),Bash(cat:*),Bash(grep:*),Bash(mktemp:*),Bash(rm:*)"
    [ "$kind" = pr-review ] && tools="${tools},Bash(gh:*)"
    local -a perm=(--permission-mode dontAsk --allowedTools "$tools")
    # `read -a` splits on spaces without pathname expansion, so a `*` in a tool pattern survives.
    [ -n "${EXTERNAL_REVIEW_CLAUDE_ARGS:-}" ] && read -r -a perm <<<"$EXTERNAL_REVIEW_CLAUDE_ARGS"
    argv=("$CLAUDE_BIN" -p "$prompt" "${perm[@]}" --add-dir "$cwd")
  fi

  if [ "$dry" = 1 ]; then
    echo "EXTERNAL_REVIEW status=DRY_RUN reviewer=${reviewer} kind=${kind} id=${id} round=${round} pid=- log=${log}"
    printf 'cwd: %s\nprompt: %s\ncommand:' "$cwd" "$prompt"
    printf ' %q' "${argv[@]}"
    printf '\n'
    return 0
  fi

  if ! command -v "${argv[0]}" >/dev/null 2>&1; then
    report UNAVAILABLE "$reviewer" "$kind" "$id" "$round" - "$log" "${argv[0]} not found on PATH"
    return $?
  fi
  mkdir -p "$LOG_DIR"
  [ -n "$out" ] && mkdir -p "$(dirname "$out")" && rm -f "$out"

  # The log may end up holding whatever the child prints, so create it owner-only and never through a
  # pre-existing path: remove a leftover (a symlink is removed itself, its target untouched), then create
  # with noclobber so a file planted between the two steps fails the dispatch instead of being followed.
  rm -f -- "$log"
  if ! (set -o noclobber; umask 077; : >"$log") 2>/dev/null; then
    report FAILED "$reviewer" "$kind" "$id" "$round" - "$log" "could not create the log safely (a file appeared at ${log})"
    return $?
  fi
  local detach=()
  command -v setsid >/dev/null 2>&1 && detach=(setsid)
  (
    [ "$reviewer" = codex ] && unset CLAUDE_CODE_OAUTH_TOKEN
    if [ "$reviewer" = claude ] && [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] && [ -n "${EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE:-}" ] && [ -r "$EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE" ]; then
      CLAUDE_CODE_OAUTH_TOKEN="$(tr -d '\r\n' <"$EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE")"
      export CLAUDE_CODE_OAUTH_TOKEN
    fi
    cd "$cwd" && exec "${detach[@]}" "${argv[@]}" </dev/null >"$log" 2>&1
  ) &
  local pid=$!

  # Watch the first seconds: a usage limit, a missing login or an outdated CLI ends the run here.
  local i=0 alive=1 exit_code=0
  while [ "$i" -lt "$WATCH_SECONDS" ]; do
    if ! kill -0 "$pid" 2>/dev/null; then alive=0; break; fi
    sleep 1
    i=$((i + 1))
  done
  if [ "$alive" = 1 ] && ! kill -0 "$pid" 2>/dev/null; then alive=0; fi

  if [ "$alive" = 0 ]; then
    wait "$pid" 2>/dev/null
    exit_code=$?
    finish_dead "$reviewer" "$kind" "$id" "$round" "$pid" "$log" "$exit_code" "$out" early
    return $?
  fi

  if [ "$wait" = 0 ]; then
    if [ "$reviewer" = codex ] && ! grep -q '^session id:' "$log"; then
      echo "note: no 'session id:' line in the log after ${WATCH_SECONDS}s although the process is alive; still starting up or stuck, check ${log}" >&2
    fi
    report STARTED "$reviewer" "$kind" "$id" "$round" "$pid" "$log"
    return $?
  fi

  # A caller that waits (a persistent Codex session, a discovery review) still needs the launch proof
  # now, not when the run ends; the final outcome is printed by the last report below.
  echo "EXTERNAL_REVIEW status=STARTED reviewer=${reviewer} kind=${kind} id=${id} round=${round} pid=${pid} log=${log}"
  local waited="$i"
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$WAIT_TIMEOUT" ]; then
      kill -TERM -- "-${pid}" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
      sleep 1
      kill -KILL -- "-${pid}" 2>/dev/null || kill -KILL "$pid" 2>/dev/null
      report TIMEOUT "$reviewer" "$kind" "$id" "$round" "$pid" "$log"
      return $?
    fi
    sleep 1
    waited=$((waited + 1))
  done
  wait "$pid" 2>/dev/null
  exit_code=$?
  finish_dead "$reviewer" "$kind" "$id" "$round" "$pid" "$log" "$exit_code" "$out" late
  return $?
}

# finish_dead <reviewer> <kind> <id> <round> <pid> <log> <exit> <out> <early|late>
# An early death (inside the watch window) can only be the CLI refusing to run, so its error lines
# decide the class. A late death after real work trusts a clean exit and only reads the log for a
# non-zero one.
finish_dead() {
  local reviewer="$1" kind="$2" id="$3" round="$4" pid="$5" log="$6" code="$7" out="$8" when="$9"
  local text class
  text="$(error_text "$log" "$reviewer")"
  class="$(classify_text <<<"$text")"
  if [ "$code" -ne 0 ] || [ "$when" = early ]; then
    case "$class" in
      AUTH | UPDATE | LIMIT)
        report "$class" "$reviewer" "$kind" "$id" "$round" "$pid" "$log" "$(head -n 1 <<<"$text")"
        return $?
        ;;
    esac
  fi
  if [ "$code" -ne 0 ]; then
    report FAILED "$reviewer" "$kind" "$id" "$round" "$pid" "$log" "exit status ${code}"
    return $?
  fi
  if [ -n "$out" ] && [ ! -s "$out" ]; then
    report NO_OUTPUT "$reviewer" "$kind" "$id" "$round" "$pid" "$log" "$out"
    return $?
  fi
  report FINISHED "$reviewer" "$kind" "$id" "$round" "$pid" "$log"
}

# ---------------------------------------------------------------- cleanup --id <PR> [--tmp DIR] [--repo DIR]
# The rule /pr-land used to carry: remove a PR's dispatch logs and review scratch, then prune and
# remove only the review worktrees of that PR. Skipped while a reviewer for the PR is still running.
cmd_cleanup() {
  local id="" tmp="${EXTERNAL_REVIEW_TMP:-/tmp}" repo=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --id) id="${2:-}"; shift 2 ;;
      --tmp) tmp="${2:-}"; shift 2 ;;
      --repo) repo="${2:-}"; shift 2 ;;
      *) die_usage "cleanup: unknown option $1" ;;
    esac
  done
  [[ "$id" =~ ^[0-9]+$ ]] || die_usage "cleanup: --id must be a PR number"
  [ -n "$repo" ] || repo="$(main_checkout)"

  # The optional path prefix covers a reviewer started by absolute path; the anchor keeps the shell
  # line that contains this very pgrep from matching.
  if pgrep -af "^([^ ]*/)?(codex exec|claude -p) .*PR #${id}([^0-9]|\$)" >/dev/null 2>&1; then
    echo "cleanup: a reviewer for PR #${id} is still running; skipped"
    return 0
  fi

  # The separator after the number is part of every pattern, so PR 65 never matches PR 654.
  shopt -s nullglob
  local f removed=0
  for f in \
    "${LOG_DIR}"/pr-"${id}"-codex-review-r*.log "${LOG_DIR}"/pr-"${id}"-claude-review-r*.log \
    "${tmp}"/pr-review-"${id}"[-.]* "${tmp}"/pr"${id}"[-_.]*; do
    rm -rf -- "$f" && removed=$((removed + 1))
  done
  shopt -u nullglob

  local wt_removed=0 path
  git -C "$repo" worktree prune 2>/dev/null
  while IFS= read -r path; do
    case "$path" in
      "${tmp}"/pr"${id}"[-_.]* | */.claude/worktrees/review-pr-"${id}")
        git -C "$repo" worktree remove --force "$path" 2>/dev/null && wt_removed=$((wt_removed + 1))
        ;;
    esac
  done < <(git -C "$repo" worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p')
  git -C "$repo" worktree prune 2>/dev/null
  echo "cleanup: PR #${id}: removed ${removed} file(s)/dir(s) and ${wt_removed} review worktree(s)"
}

case "${1:-}" in
  dispatch) shift; cmd_dispatch "$@" ;;
  classify) shift; cmd_classify "$@" ;;
  cleanup) shift; cmd_cleanup "$@" ;;
  -h | --help | help) sed -n '2,/^set -uo pipefail/p' "$0" | sed '$d' ;;
  *) die_usage "unknown or missing subcommand '${1:-}'" ;;
esac
