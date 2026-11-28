---
name: pr-land
description: Monitor an open PR through to merge-readiness. Waits for every in-scope reviewer of a round (CI/SonarCloud always, Codex always, CodeRabbit round 1 only) to finish before touching anything, batches every fix for that round into one commit/push, then re-dispatches Codex for the next round only when the round changed code — a round where every Critical/Important finding was cleanly declined (no code change) ends the loop rather than re-dispatching against an unchanged commit. Reads the review's trailing VERDICT line (a missing one means the round is incomplete, not clean); BLOCKED_NEEDS_DECISION escalates to the user immediately, and every decision and live-verification result is posted back as a `Re:` PR comment so the next review sees it. Also escalates after 5 consecutive rounds each still reporting a Critical/Important finding (fixed or declined doesn't reset the counter). Never merges — stops right before the merge ask (CLAUDE.md §9 Step 10).
metadata:
  short-description: Monitor a PR's CI + bot-review rounds until merge-ready
---

Monitor the PR opened by `/pre-pr` through to merge-readiness. `/pre-pr` already: opened the PR, posted `@coderabbitai review`, and dispatched Codex's round-1 `/pr-review`. This skill picks up from there.

> **AGENT RULE:** Runs automatically once `/pre-pr` hands off — this was already authorized when `/story-discovery` returned READY (CLAUDE.md §9's autonomous implementation chain). No permission prompt to start or to continue between rounds.

> **CORE RULE — batch, never react mid-round:** Never commit or push in response to a single actor's result. Wait for **every actor in scope for the current round** to reach a terminal state, pool every finding from all of them into one list, triage the whole list, then make **one commit and one push** covering every fix the round needs. Reacting to Codex the moment it lands while CI is still running (or vice versa) wastes a round and can produce two pushes that should have been one.

> **STUCK-CONDITION RULE:** "Fix it and re-run" has an implicit bound. A finding needing a business/design decision escalates immediately (see Step 3). Five *consecutive* rounds each still reporting a Critical/Important finding escalates too — fixed or declined doesn't reset that counter, only a genuinely clean round does (see Step 5). Never keep iterating past either point to force a green result.

Argument: `$ARGUMENTS` — PR number (optional; defaults to the open PR for the current branch, same resolution `/pre-pr` used).

---

## Worktree gotcha (read before Step 1)

If this session is running inside a worktree (via `EnterWorktree`), what actually gets blocked is **compound bash in a single Bash tool call** — `&&` chains, `if/then/else` blocks, or capturing `$!` for a later check, all combined with backgrounding — reported as "too complex to verify it stays inside the worktree." This is a structural check on the shape of the command, not on `codex exec` itself and not on whether the target path is inside or outside the worktree. Confirmed empirically (2026-08-23, probing with a disposable worktree): plain `codex exec`, backgrounded `codex exec &`, and `codex exec -C <path outside the worktree>` all ran with zero blocking once each was its own simple, single-statement Bash call. **Confirmed the same way, 2026-09-01 (M20-S16 session): `Monitor` with an inline shell `command` (a poll loop with `while`/`if`) is blocked identically to Bash — same "too complex to verify it stays inside the worktree" message.** The fix is the same shape as the Bash workaround above: don't inline the loop — write it to a script file (`Write` to a path *inside* the worktree, per the file-path guard) and run it as a single simple `bash <script>.sh` command via Bash (with `run_in_background: true`, or let the tool auto-background it after its own timeout). This was verified for Bash specifically; the identical script-file pattern should work for Monitor's `command` too by the same "single simple statement, not compound" logic, though that specific case (`Monitor` + `command: "bash <script>.sh"`) hasn't been separately tried — falling back to plain Bash for the poll loop is the confirmed-working path either way.

**Fix:** never combine backgrounding with `&&`/`if`/`$!`-capture in one call. Split into two separate, minimal Bash tool calls instead — no subagent needed:

For the Claude runtime, Call 1 — dispatch, its own tool call, nothing else in it:
```bash
nohup codex exec -C <main-repo-absolute-path> "<prompt>" </dev/null >/tmp/pr-<N>-codex-review-r<K>.log 2>&1 &
```
Name the log per round (`r<K>` is the round number) so the cleanup glob in Step 1 matches it. End every Codex dispatch prompt with: *"Create any review worktree only under `.claude/worktrees/review-pr-<N>`, keep scratch files in one `mktemp -d` directory, and remove both before you exit, including when the review fails or you stop early."*
Compute `<main-repo-absolute-path>` yourself (strip `/.claude/worktrees/<name>` off the current cwd) and inline it as a literal string — no `$(pwd)` or other substitution in this call.

For the Claude runtime, Call 2 — verify, its own separate tool call (no `sleep`/`if` combined with it):
```bash
pgrep -af "codex exec.*<distinguishing prompt text>"
```
A matching process line confirms it started. Bash tool shell state (including `$!`) does not persist between calls anyway, so `kill -0 "$review_pid"` from a prior call was never going to work as a follow-up step — `pgrep` is the state-independent replacement.

Do **not** call `ExitWorktree` to work around this — that tool is reserved for when the user explicitly asks to exit.

**Codex runtime dispatch:** do not use the detached `nohup ... &` flow above. Start `codex exec` as a persistent terminal session with the prompt as its argument, retain the returned session ID, and poll it with `write_stdin`. The returned session ID and initial `thread.started` event are the launch evidence. Do not claim the reviewer started if the session is not returned or exits before emitting `thread.started`.

This applies to every Codex dispatch below, whenever the session is in a worktree. `scripts/pr-round-status.sh` (Step 1) is unaffected — it's already a plain script-file invocation, not compound bash, so it always ran fine from a worktree.

---

## Round state

Track two numbers for the life of this PR:
- **round** — starts at 1 (the round `/pre-pr` already opened: CI from the initial push, CodeRabbit's round-1 trigger, Codex's round-1 dispatch).
- **consecutive rounds with Critical/Important still open** — used for the Step 5 escalation.

Also capture, right before dispatching Codex for the current round, an ISO8601 timestamp: `since=$(date -u +%Y-%m-%dT%H:%M:%SZ)`. This is what tells `scripts/pr-round-status.sh` which comment belongs to *this* round versus a stale one from an earlier round.

---

## Step 1 — Wait for every in-scope actor of the current round

In-scope actors:
- **CI** — always.
- **SonarCloud** — always, every round, via the script's own live issues-API check below — **not** via whether a Sonar check-run happens to appear in `gh pr checks` this round. This repo's Sonar analysis job is dependency-gated behind the other test jobs in the same workflow: if an unrelated job fails, Sonar gets *skipped* for that commit rather than re-run, so a real, still-open issue can sit unflagged in `gh pr checks` for round after round until some round happens to have every gating job green (M20-S08 PR #429 precedent, 2026-08-26 — two Sonar issues from the very first commit went unflagged for 3 rounds this way, caught only because the user asked directly). The script queries SonarCloud's issues API directly, keyed by PR number rather than by commit, so it stays accurate regardless of whether Sonar's own check-run executed this round.
- **Codex** — always, for the dispatch that started this round.
- **CodeRabbit** — **round 1 only**, from `/pre-pr`'s `@coderabbitai review` trigger. Never re-triggered in later rounds (per explicit instruction — Codex is re-dispatched every round, CodeRabbit is not).

Use `scripts/pr-round-status.sh` for this — it blocks until every actor you ask it to wait for reaches a terminal state (a CodeRabbit rate-limit notice or a finished CodeRabbit check run counts as terminal, same as an actual review), then prints one result per actor, including an unconditional SonarCloud open-issues line (no flag needed — it always runs):

```bash
# Round 1 (CI + Codex + CodeRabbit all in scope)
bash scripts/pr-round-status.sh <N> --wait-codex --wait-coderabbit --since "$since"

# Round 2+ (CodeRabbit never re-triggered)
bash scripts/pr-round-status.sh <N> --wait-codex --since "$since"
```

The path is relative, so run it from the repo (or worktree) root: a shell that drifted into a subfolder fails with `scripts/pr-round-status.sh: No such file or directory` (exit 127), which is not a CI result. In a background run, prefix it as `cd <root> && bash scripts/pr-round-status.sh ...`.

**"Clean" is not final until the aggregate gate exists.** Workflow jobs gated by `needs:` (the SonarCloud analysis, then `All Checks Passed`) are created lazily, so "no row is pending" can be true while jobs are still to come (M22-S04: 26 rows, none pending → reported clean; the list later grew to 36 and SonarCloud Analysis failed with a real S5906). `scripts/pr-round-status.sh` therefore waits for the `All Checks Passed` row to exist and be terminal (falling back, with a warning, to a check list that has stopped changing for 6 polls). If the script prints that fallback warning, re-run `gh pr checks <N>` and the script once more before declaring the round resolved.

**If the script does not return, diagnose before waiting longer.** Two causes have been seen, neither a CI problem. (1) Codex exited without posting: `pgrep -af "codex exec.*PR #<N>"` is empty and the tail of `/tmp/pr-<N>-codex-review*.log` shows why (a headless run can no longer be blocked by a missing story ID — `/pr-review` continues and lists it under Not verified — but a crash or a full `/tmp` still ends a run); re-dispatch with the cause stated. The script detects this itself: it exits **3** (not a CI result) and prints the dead run's log tail once no `codex exec ... PR #<N>` process has run for `CODEX_GONE_POLLS` polls (default 3; `CODEX_LIVENESS_CHECK=0` if Codex runs on another host). (2) A reviewdog `actionlint` check-run stays `in_progress` after its workflow run completed (`reviewdog: failed to post result` in that job's log, GitHub rejecting the closing PATCH): `gh run rerun <PR — Quality Gates run id> --failed`. `gh pr checks <N>` showing a single `pending` row for a long time is the tell, and the script detects it itself: when every pending row is a check-run whose workflow run already completed, it exits **4** after `STUCK_POLLS` polls (default 4) and prints the stuck rows and the re-run command. **Do not wait blind:** about 15 minutes after a round starts, if the script has not returned, run `gh pr checks <N>` once and read the pending rows (PR #712 waited 8 hours on a ghost `actionlint` row). After that re-run, read `mergeStateStatus`: `BLOCKED` with every check green means the re-run dropped the required checks that passed before, so re-run the whole workflow (`gh run rerun <run id>`, no `--failed`). See `docs/CI_TRAPS.md`.

**A Codex run that dies on `You've hit your usage limit` is not re-dispatched and is not a stuck condition: run `/pr-review <N>` yourself in the same turn** (Single-pass in round 1, Delta after, `.claude/commands/pr-review.md` Step 0b) and post it as the round's review comment. Then run `scripts/pr-round-status.sh` again **without `--wait-codex`** (with `--wait-coderabbit` in round 1, and a fresh `--since`) for CI, SonarCloud and CodeRabbit: its Codex marker never matches a Claude comment, so `--wait-codex` would exit 3 again. Step 2 then pools the Claude review's findings and its `VERDICT:` line in place of Codex's. Never run Codex's Full mode as seven Claude agents for this; ask the user only if Claude's own limit is also out (the user settled this on PR #855: "if we don't have Codex you dispatch Claude").

**A Codex run that dies with `max_output_tokens` is not a missing story ID.** The script's exit-3 hint names the story-ID cause first, but the log tail can say `ERROR: Incomplete response returned, reason: max_output_tokens` (a large PR with many agents). Clean up the leftovers, then re-dispatch with the cause stated in the prompt ("the previous run ended with max_output_tokens: keep every intermediate agent output short and post the review comment as soon as the findings are verified") and run the script again with a fresh `--since`.

**A red `No infra + app mix` on round 1 of a PR that already carries `infra-app-mix-ok` is the stale-label-payload trap, not a finding.** Don't diagnose it or ask the user. Round 1's fix commit (its `synchronize` event) clears it; if round 1 ends with no commit, close and reopen the PR (`gh pr close <N>` then `gh pr reopen <N>`) so a fresh event carries the label, then re-read `gh pr checks <N>`.

**Never wait on a process with a `pgrep -f '<pattern>'` loop, and never trust a wait that "returned" without checking what it waited for.** The loop's own command line contains the pattern, so `pgrep -f` matches the shell running it and the loop never ends (M23-S12, 2026-10-09: a push wait looked stuck for ten minutes while the push had finished). Run the long command itself with `run_in_background: true` (or from a script file) and wait for its completion notice, then read its log and confirm the outcome independently (`git log origin/<branch> -1`, `gh run view`), not by the exit status alone. For the "is Codex running" check, `pgrep -af "codex exec.*PR #<N>"` as a one-shot call is fine; the self-match only bites inside a loop.

This is a plain script-file invocation, not raw compound bash — it runs directly even inside a worktree, no subagent delegation needed (unlike the `codex exec` dispatch itself — see the gotcha above). Do not proceed to Step 2 until it exits. Never end a turn to wait for it, and keep the main session free while it runs: start the script in the background, then spawn a fresh background agent (a plain `general-purpose` agent with a self-contained prompt, not a `fork`: a fork carries the whole session, about 250k tokens for a task that needs none of it) whose only job is to wait on the script's exact PID, never a `pgrep -f` wait loop (it self-matches, see the paragraph above) (the lowest one `pgrep -af '^bash scripts/pr-round-status.sh <N>'` prints: its subshells share the command line; `while kill -0 <pid>; do sleep 10; done`, re-run if the call times out; `/implement-story` Step 4), read the real state (`gh pr checks`, the SonarCloud line, new comments and reviews) and report one pooled summary without committing, pushing or replying. The prompt names the PR, the PID, the output file to read and the `--since` timestamp, and says to report only (no commit, push, edit or PR reply). The agent's completion notice is the wake-up, so the main session can answer the user in the meantime and never blocks on a long foreground wait. Triage (Step 3) and the one commit (Step 4) stay in the main session. **The agent's report is a snapshot, not a verdict**: it can arrive while a check is still pending or contradict what you did meanwhile (PR #643: one reported a ghost check "resolved on its own" after it had been re-run), so re-read `gh pr checks` and `mergeStateStatus` yourself before acting on it. A turn that ends with nothing running to wake it stalls the loop until the user prods it. **If the script finds one or two checks instead of dozens, read `mergeStateStatus` first:** `DIRTY`/`CONFLICTING` means the PR conflicts with `main` and GitHub is running no CI. `git fetch origin && git merge origin/main` (never rebase; `git fetch --unshallow origin` first if it says "unrelated histories"), resolve, push, and start the round again.

**Clean up the round's leftovers once the script returns, and before re-dispatching a Codex run that died.** The dispatch logs are ours, and a Codex run that dies or is killed cannot clean up after itself. `/tmp` is a size-limited tmpfs here, and Codex runs for PR #654 died while it was full. Read the failure tail the script printed first, then, from the main checkout, run `rm -rf /tmp/pr-<N>-codex-review-r*.log /tmp/pr-review-<N>[-.]* /tmp/pr<N>[-_.]*` (the separator after `<N>` is part of the pattern, so PR 65 never matches PR 654's files), then `git worktree prune`, and `git worktree remove --force` any worktree that `git worktree list` shows at a path matching `/tmp/pr<N>[-_.]*` or `.claude/worktrees/review-pr-<N>`, and no other. Skip it while `pgrep -af "^codex exec.*PR #<N>"` still shows a live run (the `^` keeps the shell line that contains the pgrep itself from matching).

---

## Step 2 — Pool every finding from this round

Step 1's script prints a URL/pointer per actor (which CI checks failed, the Codex comment URL, the CodeRabbit comment URL, the SonarCloud open-issues list) — fetch each one's full content now (`gh api repos/lmmoreira/ikaro/pulls/<N>/comments`, the failing job's logs) before triaging; the script only tells you *that* something arrived, not the full detail behind a CI job failure or a comment body.

Collect, in one list, from every actor that responded in Step 1:
- Every failing CI check (diagnose via its job log; never from a stale log or a guess from the diff).
- **Every open SonarCloud issue from the script's live issues-API output — always pool this, unconditionally, every round, regardless of whether `gh pr checks` shows a Sonar row at all this round** (see Step 1's SonarCloud bullet for why the check-run status alone can't be trusted). Never rely on the `sonarqubecloud[bot]` PR comment's "Quality Gate Passed" headline either — a passing gate can still carry real new issues that block this repo's own separate "Fail on any new SonarCloud issue" CI step; the live issues list is the only source of truth (`docs/ANTI_PATTERNS.md`'s SonarCloud row).
- Every Codex finding (Critical/Important/Minor) from this round's review comment, **plus its trailing `VERDICT:` line, its ❓ Needs-a-decision section and its ⚠️ Not-verified section.** The verdict is the comment's last line: `VERDICT: <APPROVE|CHANGES_REQUESTED|BLOCKED_NEEDS_DECISION> · critical=N important=M minor=K · needs-decision=D · unverified=U`.
  - **No `VERDICT:` line → the round is incomplete, not clean** (Codex died mid-post, the comment was truncated, or it is an old-format review). Diagnose per Step 1 and re-dispatch the same round; never read a missing verdict as "0 findings".
  - `BLOCKED_NEEDS_DECISION` → go straight to Step 3 item 6: ask the user, pasting the ❓ section verbatim (question, options, consequences). Do not triage it yourself and do not guess an answer.
  - `critical`/`important` on the verdict line are what Step 4's counter uses; cross-check them against the findings actually listed in the comment (a mismatch means a truncated read).
  - Every ⚠️ Not-verified bullet joins the pooled list: verify it yourself when you can (a log, a grep, a `gh` call); otherwise carry it to the merge ask (Step 4).
- Read every review comment in full: never cut `gh api .../pulls/<N>/comments` or a review body with `head`, `tail` or a character limit. A CodeRabbit finding past the cut was missed in round 1 of PR #703 and only surfaced in round 2. Count the comments (`--jq 'length'`) and check each bot's count against its own summary.
- Round 1 only: every CodeRabbit finding (if it posted an actual review rather than a rate-limit notice).
- Read each review's **body** as well as its inline comments: CodeRabbit puts its "Failed pre-merge checks" (and any finding it cannot anchor to a line) only in the review body (`gh api repos/lmmoreira/ikaro/pulls/<N>/reviews/<id> --jq .body`). Pool them like any other finding (PR #771 round 1: three such findings were missed and surfaced only when Codex re-flagged them in round 2).
- Read CodeRabbit's **walkthrough issue comment** as well (`gh api repos/lmmoreira/ikaro/issues/<N>/comments`, the `coderabbit-ai-generated` one with the `Pre-merge checks` table): its "No Workarounds" check (a new `as unknown as` without a written rationale) appears only there, is a ⚠️ warning rather than an inline finding, and Codex rates it Critical when it stays open. Pool every ⚠️ row except the generic "Description" and "Docstring Coverage" ones (PR #847, M26-S18b: missed in round 1, cost a round).

---

**A failing CI check in an area your diff does not touch is not yours to fix by guessing.** Compare the failing set with the diff; if it is unrelated, baseline it against `main` (`docs/CI_TRAPS.md` § Two PRs that are each green can be red together on `main`), and if `main` fails the same way reproduce it locally (`docs/TESTING_STRATEGY.md` § Layer 5; local Playwright is allowed without asking under CLAUDE.md §0's Local verification gate) and fix it on this branch in its own commit. Likewise, a gate that fails while the SonarCloud issue count is 0 is a gate *condition* (duplication, coverage): read the `project_status` conditions the script prints, not the issue count (`docs/CI_TRAPS.md` § SonarCloud Quality Gate failures).

---

## Step 3 — Triage the pooled list (bot-finding discipline, CLAUDE.md §9)

For every finding in the pooled list:
1. Read it.
2. Check it against actual codebase practice — grep for the real precedent it claims to violate.
3. Check it against the real business scenario/UC — a flagged "inconsistency" may be deliberate.
4. If it survives both checks, it's real — but "real" doesn't always mean "fix in this PR." If it's fixable within this PR's own scope, fix it now. If it's real but genuinely out of this PR's scope (a larger redesign, a cross-cutting concern, a load characteristic this story's actual usage pattern doesn't hit), it still isn't a silent decline: open a follow-up TD via `/create-td` in the same triage reply and link it. **A bare "declined" reply is reserved for a finding that's factually wrong, or that names a scope boundary the story/TD's own documented Non-Goals already resolved with no residual defect** — never for something real that's just inconvenient to fix right now (PR #483, M22-S03 precedent: a real sequential-per-candidate-write scalability finding was declined for that PR but tracked forward as TD40, rather than dropped — that's the model to follow every time, not the exception).

**Before defaulting to "open a follow-up TD," check whether a TD is actually warranted — this is not automatic just because a finding is real.** Work through, in order: (a) is there a simpler in-scope fix that resolves the actual root concern, rather than the finding's own more elaborate suggested remediation — a bot's proposed fix can itself be mismatched to the real failure mode, so verify what specifically would break first; (b) given this platform's real usage pattern (not a theoretical worst case), is the risk credible, or orders of magnitude beyond anything a real tenant would hit; (c) does the story/TD's own documented design decision ("Chosen approach"/"Rejected") already cover this tradeoff deliberately — then a bare decline citing it is correct, not a new TD. Only open a TD when the finding is real, a fix is genuinely out of this PR's scope, **and** the risk is significant at this platform's actual scale. Discuss it explicitly with the user before creating the TD file; don't spin one up reflexively (TD47, PR #531: the bot's suggested cursor pagination did not fix the real risk, the shipped fix was sufficient, and the finding was declined instead of spawning a fourth TD in a chain).

**This cuts both ways, and neither direction is optional — this repo's standing rule is CLAUDE.md §7's "No workarounds — best long-term solution only," and it governs which fix to apply just as much as whether a TD is warranted.** Skipping a TD is never license to patch around a real problem, silence it, or leave a weaker fix in place because the proper one is more work — root-cause it in this PR when it's genuinely in scope. And the reverse holds too: don't reach for extra machinery (a redesign, a new tracking document, a defensive cap layered on a defensive cap) to guard against a risk this platform's real scale doesn't credibly face — that's the "mounting complexity is a signal to reconsider the approach" principle from the same section, applied here specifically to bot-finding response. The target in both directions is the same: the solid, mature fix the actual problem calls for — no less, and no more.

5. If it doesn't survive either check, reply on the thread explaining why — never silent-ignore.
6. **If a finding requires a business or design decision** (not a pure code-correctness question — e.g. a naming/scope choice, a UX tradeoff, a "should this even work this way", **or a fix that would change something the user decided at `/story-discovery`, such as a locked cap, a pattern or a business rule: ask first, never fix and disclose afterwards** (M26-S05: an approved 500-per-run cap was replaced by paging after a review round, and the user heard about it only in the summary), or any `needs-decision` item from the review's ❓ section) — stop here and ask the user, with the full pooled list as context, regardless of round number. This is not a Step 5 round-count escalation; it's immediate. **Once the user answers, post the decision as a PR comment `**Re: <question> (file:line)**` quoting the answer verbatim**, then apply any fix it implies in this round's batch. The next review's Step 3 looks for a prior human answer in the PR history; without this comment the same question is raised again every round and the loop never reaches `APPROVE`.
7. If relevance genuinely can't be determined either way (the existing stuck condition), also escalate immediately rather than guessing.

**Severity labels are not evidence on their own** — verify a `Critical` label against framework source (`node_modules/.pnpm/...`) when the claim is about third-party behavior. Check which commit range the review actually covers first (stated in the review body) — local commits since then may have already fixed some findings; cross-check each finding against the *current* file content, not the diff shown in the review. CodeRabbit's own pre-merge "Description check" and "Docstring Coverage" checks are calibrated to CodeRabbit's generic defaults, not this repo's conventions — expect both ⚠️ on every PR; not actionable, don't chase them.

**A decline that rests on a later story's code needs that code to exist at this head.** "S07 retries the flagged cancels" or "S20 cancels open charges when a tenant is exempted" is a statement about the plan, not about the PR under review: before writing it, grep the merged tree (`git grep` for the consumer, or the plan file's story status) and quote what exists now. If the consumer is not shipped, the finding is real at this head, and the fix is either to close the gap in this PR or to name the gap, who owns it and the window it leaves, and escalate it as a decision (M26-S05, PR #821: two Critical findings were declined on S20 and S07 and both were right to push back, each costing a round).

**A finding about a file or hunk: check it is in the PR first.** `gh pr view <N> --json files --jq '.files[].path'` lists what the PR changes. A reviewer that compares the head with the current `main` tip shows `main`'s own newer commits as if this PR had made or removed them when the branch is behind `main` (`gh api repos/lmmoreira/ikaro/compare/main...<branch> --jq '{ahead:.ahead_by,behind:.behind_by}'`); a finding on a path outside that list is declined with the file list and the `main` commit that touched it, never fixed on this branch (M25-S18a, PR #779 round 3: two Important findings on `scripts/pre-pr.sh` and `docs/USE_CASES.md`, both `main`'s own commits).

**Step 2's "check against actual codebase practice" applies with equal force when you're about to *decline* a finding by citing an existing AC/design decision.** A story's AC text is not automatically correct because it is written down — check whether the codebase's own practice supports its reasoning. Fastest check: does anything else in the codebase already do what the AC demands? If the AC's requirement is the *only* instance of a pattern that appears nowhere else, the AC's reasoning, not the bot's finding, needs re-examination (M20-S05: a "mock this test" finding was declined citing an AC that required a real network call — the only such test in the suite; reversed once checked, and should have been checked first).

**The same scrutiny applies across rounds — if a finding is re-flagged with *escalating* severity (Minor → Important → Critical), re-check the decline's own evidentiary basis before writing a third or fourth reply.** A decline resting on a verified fact (a grep hit, a doc line that says what's claimed, a hard technical boundary) carries real weight; one resting on an inferred convention ("this seems like how it should work") is weaker, and persistent escalating pushback is a fair signal to re-verify it (M20-S08, PR #429: a "promoted discovery docs stay frozen" decline survived two rounds on plausibility alone, then `docs/DEFINITION_OF_DONE.md`'s stale-reference rule — which has no such carve-out — reversed it).

**A finding re-flagged at the *same* severity for 2+ consecutive rounds deserves the identical re-check**, especially when the decline paraphrases "the story already scoped this out" instead of quoting the plan file's own "Resolved during story-discovery" text. A paraphrase of what discovery decided is the "inferred convention" category in a confident disguise. Before a second decline on the same finding, paste the literal doc line, not your memory of it (M22-S02, PR #481: an `autoApproveEnabled` Critical was declined twice by paraphrase while the plan file said the opposite verbatim).

---

**A decline that asserts what a specific class/decorator/layer does must quote that method's body, not the class header or a comment** — `grep -n "async <method>" <file>` and read it. The same applies to any "this is deduped/cached/guarded elsewhere" claim (M22-S04, PR #491: a "double hydration" finding was declined because "`CachingServiceRepository` caches `findById`"; the method delegates straight to TypeORM and only the list read was cached — the reviewer was right).

**Before acting on a finding, in either direction, write its premise in one line and verify it against the code or the plan, quoting the lines.** The premise is the fact the finding rests on: "this runs concurrently", "delivery happens within seconds", "this is the only caller", "the doc says X". Check it first. Then decide whether the finding is relevant to this change and whether fixing it is proportionate. A fix built on a false premise adds code for nothing, and a decline built on an unverified premise drops a real defect. A premise about timing or ordering must name every path that can delay or repeat delivery (the outbox sweep, Pub/Sub redelivery and the dead-letter queue, replays). (M25-S21a, PR #778: the loyalty decline assumed a window of seconds while the outbox sweep retries later; a reviewer's "use a completion promise" suggestion was applied without checking that the surrounding tests use the same timer wait.)

**Post each reply as `**Re: <finding one-line summary> (`file:line`)**`** — PR-level replies are un-threaded comments from the same account as the bot reviews, so the reviewer's dedupe (`/pr-review` Step 3) can only match them by that leading `Re:` line and the file/symbol. A reply without it reads to the next review as "still unresolved". Before posting, check every story, TD, UC, gate or PR id the reply names against the plan file or the diff you are replying about, not against memory: the next reviewer reads a reply as a statement of fact, and a wrong id there needs a correction comment (PR #749 cited S06 where S04/S36 was meant).

## Step 4 — One batch, one commit, one push

**After every fix push, this order, in the same turn, with nothing before step 2** (it was skipped on three PRs because it read as the tail of a long paragraph): (1) confirm the remote head moved (`git ls-remote`); (2) dispatch Codex for the new commit; (3) `pgrep -af "^codex exec.*PR #<N>"` shows it; (4) post the `Re:` replies; (5) start `scripts/pr-round-status.sh` with a fresh `--since`. **Each push gets its own status-script run:** the completion notice of a script started for an earlier head describes that head, not the current one, so read the new run's output and `gh pr checks` before saying anything about CI.

If Step 3 produced any real fixes: apply all of them together, then **one commit** covering every fix from this round, **one push**. This triggers CI again automatically. Round += 1. Confirm the remote head moved, then **dispatch Codex (never CodeRabbit) for the new commit in that same turn, in parallel with CI**: never wait for CI, a live check or an evidence comment first (post that evidence when it exists and answer any matching finding next round). Never stop a running Codex review unasked; if the user asks to merge while one runs, say so and ask first. In a run that is not Codex's, that review is `/pr-review`'s Delta mode (it finds the previous `Head reviewed:` line itself), so a re-review after a fix costs a fraction of round 1. **Codex's own review is Full by the skill's mode table; a fix push that changes only docs, skill or command files may ask Codex for a Delta review of `<last reviewed head>..<new head>` plus a re-check of its earlier findings in the dispatch prompt, and the report must say it was Delta. Any push that changes code is Full.** Then return to Step 1.

**Before committing, grep the round's own staged diff for self-referential process language and strip it from source comments and `describe()`/`it()` titles:** `git diff --cached | grep -inE 'PR #[0-9]+|Codex (PR|round)|round-[0-9]+'`. `docs/CODE_STANDARDS.md` already forbids task/ticket references in source comments; apply it while writing each round's fix, not after a bot catches it (M21-S03, PR #460: such references were written at least 15 times over 9 rounds).

If Step 3 produced zero real fixes and Codex reported 0 Critical/Important this round (verdict `APPROVE`, never a missing or `BLOCKED_NEEDS_DECISION` one; CI green, SonarCloud 0 open issues — Minor findings replied-to-and-declined are fine, round 1's CodeRabbit findings all triaged) — the loop is done. Before reporting readiness, run both gates below, then hand back to CLAUDE.md §9 Step 10 (the merge ask). Do not merge from this skill.

**Infra-touching PRs — live-verification gate (CLAUDE.md §9).** If the story touches Terraform, IAM, Pub/Sub or CI/CD, run the concrete live check the change implies before presenting the PR as ready for the human merge review: confirm a Terraform module is referenced by a real `module` block, confirm an IAM grant actually resolves, run a real `terraform plan -refresh-only`, or the story's own "Live-verification check". "Tests pass, lint clean, bots clean" is not sufficient for this category (three M19 stories broke on live deploy despite clean bot review). A failed or un-runnable check is a stuck condition: stop and describe it. **Post the evidence as a PR comment** (`**Re: live verification (<what was checked>)**` with the command and its output): `/pr-review`'s infra lens raises an Important "live verification not evidenced" finding and withholds `APPROVE` until it can see that evidence, so an unposted check is re-flagged every round. When that finding appears, it is the cue to run this gate, not a finding to decline.

**Mergeability gate.** A green Codex/CI/SonarCloud-issues read is not sufficient proof a PR can merge. Run `gh pr view <PR-number> --repo lmmoreira/ikaro --json mergeStateStatus,mergeable` and report merge-ready only when `mergeStateStatus` is `CLEAN` (`docs/CI_TRAPS.md` § A green Codex/CI/SonarCloud-issues read is not sufficient proof a PR can merge). A `gh pr checks <PR-number> --watch --required` that exits 0 is not merge-ready either: it ignores the checks that are not required and may still be pending. Watch without `--required`, then count the states and read `mergeStateStatus`. **`BLOCKED` with `reviewDecision: REVIEW_REQUIRED`, every check green and only comment-type reviews on the PR (Claude and Codex post comments, which GitHub does not count as approval) is the expected end state of an agent-reviewed PR, not a failure:** report it as merge-ready, say that the branch policy wants an approving review, and in the merge ask offer the choices (approve it on GitHub, or an explicit `gh pr merge <N> --repo lmmoreira/ikaro --squash --delete-branch --admin`). Never pass `--admin` unless the user chose it for this PR (PR #856, TD62-S1: the plain merge was refused and the user chose `--admin`).

**A third outcome — zero real fixes, but Codex reported ≥1 Critical/Important that was legitimately declined this round (factually wrong, or a documented out-of-scope boundary with no residual defect — Step 3 items 2-3/5) — also ends the loop, same as a literal 0-count round.** Do not re-dispatch Codex against a commit that hasn't changed just because its pre-triage count was nonzero: a fresh, memoryless dispatch will either re-report the finding you just refuted or invent a new one (M22-S03, PR #483: a Critical about duplicate `LOCATION` rows, declined in round 4 as factually wrong, was re-derived and declined again in round 13). If Step 3 escalated anything this round (business/design decision, or undeterminable relevance), that escalation's resolution governs instead — this outcome only applies when every Critical/Important was cleanly declined and nothing awaits your decision.

**Update the "consecutive rounds with Critical/Important still open" counter (Round state, used by Step 5) before returning to Step 1 or ending the loop:** read `critical` and `important` from the round's `VERDICT:` line (cross-checked per Step 2); increment the counter by 1 when `critical + important ≥ 1` — whether it was fixed, declined, or escalated this round. Reset it to 0 only on a round whose verdict line shows zero of both. `BLOCKED_NEEDS_DECISION` with zero Critical/Important does not increment it (it is an immediate escalation, not a convergence failure), but it does not reset it either.

---

## Step 5 — Round-5 escalation

**Approval to continue buys exactly one round, and does not reset the counter.** If the user explicitly authorizes going past the threshold, run **one** further round; the counter keeps its value. Only a round with **zero** Critical/Important resets it — so if that extra round still reports one, escalate again and ask again (M22-S04, PR #491, 2026-09-19: the loop ran to 6 and 7 consecutive rounds on approvals, each finding distinct and narrower, without the counter ever being reset or re-asked).

If the "consecutive rounds with Critical/Important still open" counter (Round state, updated in Step 4) reaches **5**, stop iterating — regardless of whether each of those rounds individually got fixed or declined. Five straight rounds where Codex keeps finding *something* Critical/Important is itself the signal, even when every one was properly triaged (PR #483's 13 rounds never tripped this because each round's finding was resolved before the next dispatch and nobody tracked the counter). Describe to the user: what's recurring across rounds, what's been tried (fixed vs. declined and why), and why it hasn't converged to a clean round. This is a stuck condition — ask for a decision rather than attempting another round unprompted.

**What the counter does not cover.** It counts *real Critical/Important defects that keep coming back*. An Important item that only says evidence is missing ("live verification not evidenced", a trial still running) is closed by posting the evidence, not by a fix round, and one that is still open at round 5 because the author had not posted yet is not a convergence failure: post the evidence, then dispatch the next round and let it confirm. Dispatching the next round after any push that changes the PR never needs a question to the user (PR #730, TD59-S03: five rounds with the same evidence item open made me ask "want me to dispatch round 6?", and the user answered "why i had to ask you that was an autonomous flow"). Ask only when the same real defect has survived five rounds.

---

## Output format (each round)

```
## /pr-land — PR #<N> — round <K>

Waited for: CI ✅ / ❌ <check>, SonarCloud ✅ / ❌ <count> open, Codex ✅, CodeRabbit (round 1 only) ✅/skipped
Codex verdict: <APPROVE | CHANGES_REQUESTED | BLOCKED_NEEDS_DECISION | MISSING (round incomplete)> — critical=N important=M needs-decision=D unverified=U
Pooled findings: <count> (CI: X, SonarCloud: S, Codex: Y, CodeRabbit: Z, Not-verified items: V)
Applied: <count> fixes → one commit <sha>, pushed
Declined (with reason): <count>
Escalated: <count> (business/design, needs-decision, or undeterminable)
Consecutive rounds with C/I open: <counter>/5 (Step 5 threshold)

Next: round <K+1> — re-dispatching Codex
```

or, when clean:

```
## /pr-land — PR #<N> — resolved after <K> round(s)

CI: ✅ all green
SonarCloud: ✅ 0 open issues (live issues-API check)
Codex: ✅ VERDICT <APPROVE | CHANGES_REQUESTED with every Critical/Important cleanly declined> (N Minor noted, replied)
CodeRabbit: ✅ triaged in round 1
Still unverified (carry to the merge ask): <the Not-verified bullets neither verified nor declined, or "none">

Ready for CLAUDE.md §9 Step 10 — ask the user before merging, and name every "still unverified" item in that ask.
```

