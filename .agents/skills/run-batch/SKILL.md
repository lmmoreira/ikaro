---
name: run-batch
description: Run a small batch (default 2, cap 5) of independent, non-file-overlapping stories from a milestone concurrently - batched discovery Q&A first, then parallel worktree-isolated implementation, then one batched merge review. A batch is stricter than a milestone "wave" (dependency-sequencing only, not a concurrency-safety guarantee).
metadata:
  short-description: Run a batch of independent stories concurrently
---

Run a small batch of mutually-independent stories from a milestone concurrently instead of one story at a time. Discovery for the whole batch runs first, sequentially, in this session, ending in one consolidated Q&A. Only once every story in the batch is READY does the expensive part — implementation — fan out across parallel worktrees. This exists to compress wall-clock time on an otherwise one-at-a-time process without diluting the discipline any single story gets: every story in a batch still goes through full discovery, full `/pre-pr`, full bot review, and a full human merge read — nothing here reduces scrutiny, it only lets 2 stories' worth of it happen concurrently.

Argument: `$ARGUMENTS` — either a milestone ID (e.g. `M20`) to auto-select the next eligible batch, or explicit story IDs (e.g. `M20-S05 M20-S06`) to use those specifically.

> **HARD RULE:** This skill orchestrates existing single-story mechanics — story-discovery's Steps 0–5 logic and CLAUDE.md §9's autonomous chain — it never bypasses either. No story in a batch reaches implementation without the same discovery rigor a solo `/story-discovery` run would apply.

> **AGENT RULE:** The eligibility check (Step 1) narrows candidates, but batch composition and size are still the user's call — confirm the proposed batch (Step 2) before running any discovery.

---

## Step 0 — Resolve candidate stories

**Check for an already-running batch first:** `git worktree list`. If worktrees from a previous batch are still active and unmerged, tell the user and ask whether to wait, or knowingly run this batch alongside it — don't stack batches silently.

If `$ARGUMENTS` is a milestone ID:
- Read `plan/<milestone>-*.md` (excluding `_IMPLEMENTATION_DETAILS_*` files).
- List stories not yet marked `✅ Done` whose `Dependencies` are all `✅ Done` — mirrors `story-discovery.md` Step 3's dependency check, applied across the whole milestone instead of one story.

If `$ARGUMENTS` names explicit IDs — story IDs (`M0X-SYY`), TD IDs (`TDNN`), or a mix of both:
- Use exactly those, but still verify each is not already Done and each declared dependency is Done. Any failure here is a **BLOCKER** — report it before continuing.
- **TDs have no milestone-level auto-select mode** — there's no `plan/M0X-*.md` wave graph to pull them from, so a TD is only usable named explicitly here, standalone or mixed with regular stories.
- **A TD may not have a `Files to create/modify` field the way a `/discovery-to-milestone`-drafted story does** — hand-written TDs vary in structure (some split into `Story N —` subsections at either heading level — `###` or `####`, per `mark-done.md`'s own note — some are single-scope with one `## Status` block). If that field is genuinely absent, don't skip the non-overlap check silently — derive an approximate touched-file set from the TD's own description and story-discovery's dependency-symbol check (its Step 3), and flag it as a RISK for the user's explicit judgment rather than an automatic pass.

If fewer than 2 stories/TDs are eligible, say so and suggest running `/story-discovery` solo instead — a batch of 1 has no concurrency benefit.

---

## Step 1 — Eligibility check: independence + non-overlapping scope

This is what makes a set of stories **batch-safe** — stricter than a milestone "wave." A wave (from `/discovery-to-milestone`) only guarantees a story isn't blocked by an *earlier* wave; it says nothing about two stories inside the *same* wave, which can still depend on each other (that skill's own worked example has S03 depending on S02 while both sit in Wave 1). Never assume same-wave membership is enough — check it here, live.

For every pair of candidate stories:
1. **No dependency edge either direction** — neither names the other in its `Dependencies` field.
2. **No overlapping files** — diff each story's `Files to create/modify` list (per `docs/STORY_SCHEMA.md`'s field, read directly from the plan file). Any shared path disqualifies that pair from running together.
3. **No overlapping shared resource by name, even without a literal shared file** — flag (as a RISK, not a hard disqualifier) two stories that both modify the same aggregate/entity/shared module, since a field or migration added in one can silently invalidate the other's assumptions.
4. **No two stories in the batch each adding a new DB migration.** This isn't caught by checks 1–2 — two migrations in separate parallel worktrees don't share a file or a declared dependency, but this repo's migration timestamps are global and sequential, so two worktrees generating one independently collide the moment either branch merges into the other's history. Disqualify the pair from running concurrently (not just flag as RISK) — serialize them, even inside an otherwise-eligible batch.

A pair failing check 1, 2, or 4 cannot be in the same batch — drop the lower-priority story and note why (it can run solo, or in a later batch once the conflicting one is merged). Check 3 findings go to the user as part of the Step 2 proposal, for a judgment call.

---

## Step 2 — Propose the batch

Default batch size: **2**. Cap at 5 regardless of how many candidates pass Step 1 — size is a ceiling set by review bandwidth and simultaneous-stall risk, never a target to fill. Beyond the cap, run additional stories as a second batch instead.

```
## Proposed batch — <milestone>

1. M0X-S05 — <title> (touches: <files>)
2. M0X-S06 — <title> (touches: <files>)

Independence check: ✅ no shared dependency edges, ✅ no overlapping files, ✅ no concurrent migrations
<any check-3 RISK notes>

Proceed with this batch, adjust it, or run these one at a time instead?
```

Wait for explicit confirmation before Step 3.

---

## Step 3 — Batched discovery (one consolidated Q&A)

For each story in the confirmed batch, in this session — **never as a detached subagent**, since Step 6 needs a live reply and a spawned agent can't pause mid-run to get one:
1. Run `story-discovery.md`'s Steps 0–5d exactly as written: workspace-state check, locate the story, load referenced docs, the dependency-symbol check, every Step 4 section that applies (4a–4w, including the related-files, test-scenario and invariants checks and the pattern/test-strategy/business-rule lock-in), the draft (Step 5) and its **independent review** (Steps 5b–5c). Dispatch each story's review in the background as soon as its draft is written (`/external-review`, one `--id` per story, a distinct log each) so the reviews of the batch run while the next story is being analysed; a story's rework starts when its own review returns.
2. Do **not** run that story's Step 6 individually. Instead, fold its remaining Blockers/Risks/Questions, its `Reviewer disagrees` points and its "Settled by evidence" lines into this skill's own running list, tagged with the story ID.

Once every story in the batch has been processed through Step 5d, present one consolidated ask:

```
## Batched discovery questions — <story IDs>

Please answer all at once — I'll wait for one reply before touching any doc.

**M0X-S05**
1. [BLOCKER] ...

**M0X-S06**
2. [RISK] ...
```

Wait for the user's single reply covering the whole batch.

---

## Step 4 — Doc updates, verdicts, commit

For each story, using only the answers relevant to it:
1. Apply `story-discovery.md`'s Step 7a and 7b: write that story's contract and doc updates into the working tree (no commit yet), and, if the answers changed a design or test decision, run its delta review (Step 6) first.
2. Decide whether the story is **ready to push**: every condition of `story-discovery.md`'s Step 8 holds except "the contract is on `main`" (that one can only become true after the push below). A story with an open blocker, an unanswered question or a rejected review is not.

Then one combined commit and push (Step 7c's single ask, `architecture-check`, detached push, `git log origin/main -1` to confirm) of the contracts of **every story that is ready to push**, usually in the same milestone plan file. A story left out keeps its unpushed edit out of that commit (stage specific files and hunks, never `git add -A`) and is reported NOT READY with its blocker.

Only after the push lands, emit each story's final Step 8 verdict: a ready-to-push story now has its contract on `main` and is READY; a story left out is NOT READY. Never emit READY for a story before its contract is on `main`, and never hold the push of the ready stories hostage to one that is not.

If any story comes back ❌ NOT READY, drop it from this batch — run it solo later once resolved — and continue with the remaining READY stories. A batch that shrinks to 1 story is fine; it just loses the concurrency benefit for this round.

---

## Step 5 — Parallel implementation

For each READY story, in one message, spawn one `Agent` call with `isolation: "worktree"`, instructing it to run `/implement-story` for that story (CLAUDE.md §9 Steps 1–2 plus the commit and push; the isolated worktree supplies the branch, so it only verifies it), then the rest of the autonomous chain (`/pre-pr` → PR → `/pr-land` CI-fix and bot-fix loops → infra live-verification if applicable) through to "PR ready for merge" or a defined stuck condition. Give each agent that story's full discovery output (decisions, doc updates already committed) so it isn't rediscovering anything already settled.

Parallel worktrees share the machine's heavy-run lock, so one agent's push or specs wait while another's run: that wait is expected. A holder far past its time limit is reported to the user (`docs/LOCAL_RUN_LOCK.md`).

Report once dispatched:
```
Batch running — 2 worktrees:
- M0X-S05 → .claude/worktrees/<name>
- M0X-S06 → .claude/worktrees/<name>

I'll flag either one as soon as it's ready for review or hits a stuck condition — no need to check in.
```

---

## Step 6 — Collect results as they land

Report each story's outcome — PR ready, or a stuck condition — **as it arrives**, never held until the whole batch finishes (same principle as CLAUDE.md §9's stuck-condition rule for a single story). A stuck condition on one story never blocks or cancels the other.

---

## Step 7 — Batched merge review

Once every story has either reached "PR ready" or been resolved as stuck-and-escalated, walk through each ready PR with the user back-to-back — the same substantive read as a single story's §9 Step 10, just done for the batch in one sitting:

```
Batch ready for review:
1. PR #N — M0X-S05 — all checks green, bots clean
2. PR #M — M0X-S06 — all checks green, bots clean

Happy to merge both, one, or want changes on either first?
```

Merge each per CLAUDE.md §9 Step 10's command (from a worktree, use the form in `.claude/commands/mark-done.md`), then `/mark-done` each individually.

---

## Step 8 — Worktree cleanup

After each merge, clean up that story's worktree:
```bash
git worktree remove .claude/worktrees/<name> --force
git branch -D <branch-name>
```
Then verify with `git worktree list` and `ls .claude/worktrees/` (see `/mark-done` step 8a: don't trust the removal command's own success message without checking).
