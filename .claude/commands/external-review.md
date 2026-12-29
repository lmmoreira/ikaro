---
name: external-review
description: The single place that explains how to dispatch an independent reviewer (Codex first, always; Claude only as the fallback), prove it started, read how it ended and fall back. Used by /pre-pr and /pr-land for PR reviews, and by /story-discovery and the story drafting commands for story-discovery-review. Wraps scripts/external-review.sh.
metadata:
  short-description: Dispatch an independent reviewer and handle every way it can fail
---

Dispatch an independent reviewer, prove it started, read how it ended, and fall back when it could not run. `/pre-pr`, `/pr-land`, `/story-discovery` and the story drafting commands call this instead of each carrying their own copy of the launch, verification, error and cleanup rules. The mechanics live in `scripts/external-review.sh`; this file says when to call it and what each outcome means. Its tests are `scripts/external-review.spec.cjs`.

**Scope:** it dispatches a reviewer and reports how that reviewer ended. It does not decide what a review means (`/pr-review` and `/story-discovery-review` do) and never merges or edits code.

## Who reviews

**Codex first, always.** A PR review in round 1, in every later round, and a story discovery review are all dispatched to Codex. **Claude reviews only when Codex cannot run**: a usage limit, an outdated or signed-out CLI, a missing binary, a failure or a timeout (the outcomes table below). The script has no "other tool" rule: `--reviewer auto` is Codex; `--reviewer claude` is how a caller asks for the headless Claude fallback explicitly. `/pr-land` and `scripts/pr-round-status.sh` are built around a Codex run and its comment marker. A reviewer that cannot run is replaced by the fallback (below), never skipped.

## Calling it

Always a plain, single script call. A worktree session refuses compound inline bash (`nohup … &`, `pgrep`, `$!`, `&&` chains) but accepts a checked-in script, which is why the launch-and-verify logic is in the script and not in these skills.

```bash
# a PR review, fire and poll: returns after a short watch window with the launch evidence
bash scripts/external-review.sh dispatch --kind pr-review --id <PR> --round <K> [--extra-file <file>]

# a story discovery review, wait for the report
bash scripts/external-review.sh dispatch --kind story-discovery-review --id <M26-S05|TD13> \
     --draft <draft.md> --out <review.md> --wait

# a TD, story or milestone draft that is not written yet (--id M<N> = the whole-milestone review)
bash scripts/external-review.sh dispatch --kind story-discovery-review --id <TD<N>|M<N>-S<NN>|M<N>> --draft-mode \
     --draft <draft.md> --out <review.md> --wait

bash scripts/external-review.sh classify <log>      # why did a run that already started die?
bash scripts/external-review.sh cleanup --id <PR>   # a PR's logs, scratch and review worktrees
bash scripts/external-review.sh dispatch ... --dry-run   # print the prompt and command, run nothing
```

- The first output line is `EXTERNAL_REVIEW status=<S> reviewer=<r> ... pid=<pid> log=<path>`; `note:` and `action:` lines follow. The exit code is the final status (table below). Read the line, not just the code. **With `--wait` there are two status lines:** `STARTED` as soon as the launch is verified (the launch proof for a caller polling a persistent session), then the final outcome when the run ends; read the **last** `EXTERNAL_REVIEW` line.
- **Do not reword the prompt.** `scripts/pr-round-status.sh` finds a live Codex run with `pgrep -f "codex exec.*PR #<N>"`, so the PR prompt must keep `PR #<N>` after `codex exec`. A PR with no story or TD ID says so through `--extra-file` (a one-line file: *"This PR is intentionally story-less (its body says so under '## Story'). Do not stop to ask for an ID; skip acceptance-criteria and UC-flow verification, review correctness, security, performance, architecture and test quality, and post the review comment as usual."*), as `/pre-pr` Step 5b already requires.
- Logs are `<LOG_DIR>/pr-<N>-<reviewer>-review-r<K>.log` (`story-<ID>-...` for a story review); name the round so `cleanup` and `pr-round-status.sh` find them.
- **A `--kind pr-review` dispatch also records the open round** for the calling Claude session: an empty file `pr-rounds/<session id>/<N>` in the shared git dir (not on `--dry-run`, never for a story review, nothing without `CLAUDE_CODE_SESSION_ID`). `.claude/hooks/pr-round-open.sh` (a `Stop` hook) then blocks that session, and no other, from ending while that PR is open and the round is unfinished. `/pr-land` Step 4 says when the marker is deleted; to release a session that must stop (stuck, or the user took over), `rm "$(git rev-parse --git-common-dir)/pr-rounds/$CLAUDE_CODE_SESSION_ID/<N>"`. The hook drops it by itself on a merged or closed PR and gives up after 40 blocks.
- **In a Codex session**, do not rely on a detached background process: run the same call with `--wait` as the persistent terminal session and poll it with `write_stdin`; the `status=STARTED` line is the launch evidence and the last status line is the outcome. (Not exercised from a Codex session yet.)

## Outcomes

| Exit | Status | Meaning | What to do |
|---|---|---|---|
| 0 | `STARTED` | Running, detached; the log is growing. Only a PR review is polled (`/pr-land` Step 1); a story review uses `--wait` | Carry on in the same turn. Never end a turn to wait |
| 0 | `FINISHED` | Ended cleanly (`--wait`, or a run that finished inside the watch window) | For a story review read the report. **For a PR review, in any round, a `FINISHED` is as good as `STARTED` only if the review is already posted:** look for it (`gh pr view <N> --repo lmmoreira/ikaro --json comments`, a comment from the reviewer ending in a `VERDICT:` line); if it is there carry on, if not the review did not happen, so take the `FAILED` route. A clean exit is **not** proof of a review: Codex with a missing skill wrote "unable to perform review" and exited 0. Require the report's own `VERDICT:` line; without one the review is incomplete, same rule as `/pr-land` |
| 10 | `LIMIT` | Usage or rate limit (`You've hit your usage limit`). Known and transient | **Fallback now, do not re-dispatch, do not interrupt the user.** Not a stuck condition |
| 11 | `UPDATE` | The reviewer CLI says it must be updated | Fallback this round **and tell the user in the same turn** that the CLI needs updating (update it the way it was installed). It will not fix itself |
| 12 | `AUTH` | Not signed in, or the login expired | Fallback this round **and tell the user in the same turn** to sign the CLI in again (`codex login`, `claude auth login`), or, for a headless `claude -p`, to give the script a token (see Known limits) |
| 13 | `UNAVAILABLE` | Binary not installed or not on `PATH` | Fallback and tell the user |
| 14 | `FAILED` | Ended or never started (a crash, a full `/tmp`, `max_output_tokens`, a log that just stops, a cause not recognised) | **Retry once, then fall back.** Clean up (`cleanup`), re-dispatch the same round once with the cause stated in an `--extra-file`; if that also ends `FAILED`, fall back and tell the user, quoting the log tail the script printed. Never guess a cause. This is the one place the retry rule lives; callers do not restate it |
| 15 | `TIMEOUT` | `--wait` exceeded its ceiling; the run was stopped | Fallback and tell the user |
| 16 | `NO_OUTPUT` | Ended cleanly, but `--out` is missing or empty | Treat as a failed review: fallback and tell the user |
| 2 | usage error | Bad arguments; nothing was launched | Fix the call |

"Tell the user" is a plain message in the same turn alongside the fallback's own work. It is never a stop: the fallback keeps the chain moving, and the user fixes the cause when convenient. If the **fallback is also unavailable** (Claude's own limit is out, or no subagent can run), stop and ask the user. That is the only case where a reviewer failure blocks anything.

A reviewer that **started and died later** (`pr-round-status.sh` exits 3, or a log stops growing) is read with `classify <log>`, then handled with the same table. The classifier reads only the reviewer CLI's own error lines, never the review body, so a review that quotes a usage-limit message does not misfire. A detached run leaves no exit status, so a log with no error line counts as `FINISHED` only if it also shows the run reached its end (a finished Codex run closes with a `tokens used` line); a log that just stops is `FAILED`. That marker is a heuristic: the authoritative proof that a PR review happened is the posted comment ending in a `VERDICT:` line, and `/pr-land` still requires it.

An update notice on a healthy run (`Update available!`) is printed as a `note:` and is not a failure.

## The fallback, per kind

- **`pr-review`:** in a **Claude session**, run `/pr-review <N>` yourself in the same turn (Single-pass in round 1, Delta after, `.claude/commands/pr-review.md` Step 0b) and post it as the round's review comment. In a **Codex session** never review your own PR as the fallback: dispatch the headless Claude reviewer (`--reviewer claude`, it needs a token, see Known limits) and verify its posted comment the same way as above; if Claude cannot run either, ask the user. Either way, then run `scripts/pr-round-status.sh` **without `--wait-codex`** (its Codex marker never matches a Claude comment). Never run Codex's Full mode as seven Claude agents for this. The user settled this on PR #855: "if we don't have Codex you dispatch Claude". Full details stay in `/pr-land`.
- **`story-discovery-review`:** in a Claude session, a **fresh subagent** (`Agent`, `general-purpose`), never your own session: the author reviewing its own draft in its own context rubber-stamps it. Give it the story or milestone ID, whether this is draft mode, the draft path, the `out` path and the instruction to run `.claude/commands/story-discovery-review.md`, and nothing about your conclusions beyond the draft. In a Codex session, dispatch the headless Claude reviewer instead (`--reviewer claude`; it needs a token, see Known limits). Either way, record in the contract that the review was a **Claude fallback** and why (the status line).

## Cleanup

`bash scripts/external-review.sh cleanup --id <PR>` replaces the hand-written `rm -rf` and `git worktree` rule: it removes the PR's dispatch logs and scratch (`pr-review-<N>[-.]*`, `pr<N>[-_.]*`) and only that PR's review worktrees (`/tmp/pr<N>[-_.]*`, `.claude/worktrees/review-pr-<N>`), with the separator in every pattern so PR 65 never matches PR 654, and it skips itself while a reviewer for that PR is still running. Run it once the round's script returns and before re-dispatching a run that died: `/tmp` is a size-limited tmpfs and a killed Codex cannot clean up after itself.

## Known limits

- The script's patterns for `UPDATE`, `AUTH` and `LIMIT` come from the messages seen so far (the Codex usage-limit text and the Claude expired-login text are real; the update wording is representative). A new wording falls through to `FAILED` with the raw log tail, which is safe: it is shown to the user, never swallowed. When one appears, add its phrase to `classify_text` in the script and a case to the spec.
- **A headless `claude -p` does not see a shell alias.** If an interactive `claude` works only because an alias injects `CLAUDE_CODE_OAUTH_TOKEN` (the common setup for several accounts), the script's `claude -p` has no token and falls back to the stored login, which can be expired: that shows up as `AUTH`. Fix it on the machine, not in the repo: export `CLAUDE_CODE_OAUTH_TOKEN`, or set `EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE` to a file that holds the token (`claude setup-token`). The script puts it in the Claude reviewer's environment only, never on a command line, never repeats it in its own output (a failure tail is redacted) and removes it from Codex's environment. It cannot stop the Claude child from printing its own environment into its log, so a review prompt must never ask for one, and every log is created owner-only (mode 600) and never through a pre-existing path (so a planted file or symlink cannot redirect it). **Never put a token, or a path to one, in a file in this repository: it is public** (Gitleaks gates it).
- The reviewer's permissions are the CLI's own configuration for Codex (`approval: never`, as before) and an explicit allow-list for `claude -p` (read tools, `git`/`gh`/`ls`/`cat`/`grep`, `mktemp`, `rm`, `Write`, under `dontAsk`), never `bypassPermissions`.
