---
name: create-td
description: Draft a new standalone TD (tech-debt) document, using the canonical story schema (docs/STORY_SCHEMA.md) that /story-discovery and /run-batch already parse for milestone stories, alongside the TD-specific narrative sections (Problem, Chosen approach, etc.) that don't apply to milestone stories. To append a new story to an already-existing TD or milestone, use /create-story instead. Never writes code.
metadata:
  short-description: Standardize a new TD
---

Draft a new standalone TD (`td/TDNN-<NAME>.md`), in a single standardized shape — so a TD-originated story is exactly as parseable by `/story-discovery` and exactly as batchable by `/run-batch` as a `/discovery-to-milestone`-drafted milestone story, while keeping the narrative sections (Problem, Chosen approach, Method, Confidence key) that are specific to tech-debt work and don't apply to milestone stories.

> To add a story to a TD that already exists (or to an already-existing milestone), use `/create-story` instead — this skill only creates brand-new TDs.

> **HARD RULE — NO CODE CHANGES:** This skill only reads code (to verify claims about "today's behavior") and writes `.md` files under `td/`. It never writes or modifies any `.ts`, `.js`, or source/test/config file, and it never runs `/story-discovery` itself — same boundary as `/discovery-to-milestone`.

Argument: `$ARGUMENTS` — a problem/evidence description for a **brand-new TD** (e.g. "the OTel batch processor silently drops spans under X condition, found in prod logs").

---

## Step 0 — Resolve TD number

- Determine the next available TD number: `ls td/TD*.md archive/td/TD*.md | grep -oE 'TD[0-9]+' | sort -t'D' -k2 -n -u | tail -1`, then increment. Skip any number already claimed by a combined file (in `archive/td/`, e.g. `TD-18-19-20-BAD-SMELL-VIOLAVIONS.md`, `TD-21-...`).
- Derive a descriptive `<NAME>` from the problem statement, matching the existing convention exactly: all-caps, kebab-case, matches the file's own title (e.g. `TD37-CI-ARCHITECTURE-VALIDATION-HARDENING.md`).

---

## Step 1 — Verify the premise before drafting anything

A TD reasoning from a stale claim about "what the code does today" produces a wrong remediation — same principle `/discovery-to-milestone`'s Step 0 applies to a discovery doc. Spawn an Explore agent to verify every factual claim in `$ARGUMENTS` (a specific bug, a specific file/behavior, a specific incident) against the actual current codebase. Report any drift found before continuing. A claim about what a **provider adapter** does (the Asaas adapter's headers, retries, lookups or retention) is checked against the "Built vs planned" line of `docs/ASAAS_PROVIDER.md` first: the real adapter may not exist yet, and a TD that states it as built carries a wrong premise (M26-S19b: TD64's first draft said the adapter already sent the idempotency header; the adapter is planned for M26-S37, and a review round caught it).

A claim that something is **unenforced, missing or absent** needs a grep of every place it could be enforced, not only the obvious one: `packages/architecture-check/`, the `eslint.config.js` files, `scripts/` (`pre-pr.sh`), `.claude/commands/` (the audit checks) and `.github/workflows/`. Two TD58 stories shipped a wrong premise this way: container widths that no page sets, and "no enforcement" for a rule that `pre-pr.sh` check 27 already enforced.

A remediation that **reverses current behaviour** must also be checked against the **documented decisions** that made it so, not only the code: grep `docs/discovery/**` (decision lists) and the aggregate's own section in `docs/DOMAIN_MODEL.md` for the field's invariants (`immutable`, `snapshot`, `never reads`, `by design`) before drafting. TD61's first draft proposed making Billing's timezone follow the tenant's, and decision 47 plus `docs/DOMAIN_MODEL.md` both documented that field as immutable on purpose, which made a much smaller option (carry an instant) the better fix; the user found the miss only after the TD was written. If a decision is in the way, the TD lists it, puts the alternatives side by side and leaves the choice to discovery.

Also check whether this problem is already tracked: grep `td/*.md` and `docs/ANTI_PATTERNS.md` for the same issue under a different name before creating a duplicate.

---

## Step 1b — Need check (before drafting anything)

The need check asks whether the problem is real and the proposed machinery is justified. It never asks whether a cheaper hack would do. When the need is real, the solution is the best long-term one, with the right ports, reuse and structure (CLAUDE.md §7). Answer in four short lines and show them to the user:

1. **Evidence:** the real occurrences today (file paths) and the incidents (a PR or a review round). For new process machinery (a detector, a rule, a new TD), zero or one occurrence means stop. A genuine defect or design flaw is fixed properly even if it occurs once.
2. **Cost:** what the chosen solution adds to maintain (an allowlist, false positives, a rule contributors must learn), weighed against its benefit. It is never a reason to pick a worse solution.
3. **Cheaper layer:** is the gap already covered by a skill check, a lint rule, a doc rule or a review lens?
4. **Existing solution:** does an existing mechanism (a port, a pattern, a check already in the repo) already solve the *root cause*, so that using it needs no new machinery? This is never permission for a workaround, a suppression or a design shortcut.

If the evidence is thin or a cheaper layer covers it, report that and ask "still want a TD?" Do not draft. "No TD" is a normal outcome.

---

## Step 2 — Decide single-scope vs. multi-story

Don't default to a multi-story shape for a TD that's really one fix, and don't cram a real dependency sequence into one oversized story. Use the same judgment `/discovery-to-milestone` Step 3 applies when splitting UCs into stories:
- **Single-scope** (TD80 shape): one coherent fix, one PR, no internal sequencing.
- **Multi-story** (TD37 shape, in `archive/td/`): the fix decomposes into a dependency-ordered sequence — foundation work before rules that build on it, or independent-but-related hardening items that can land as separate PRs over time.

If multi-story, sequence the stories and render a mermaid dependency graph, presented for sign-off **before** drafting any story body — identical mechanic to `/discovery-to-milestone` Step 3, applied at TD scope instead of milestone scope:

```
## Proposed TD — TD<N>-<NAME>

### Stories
- Story 0: <title> — foundation, no dependencies
- Story 1: <title> — depends on Story 0
- Story 2: <title> — depends on Story 0 (independent of Story 1)

​```mermaid
graph TD
  S0 --> S1
  S0 --> S2
​```

Proceed, or adjust the sequencing?
```

Wait for confirmation before Step 4.

---

## Step 3 — Standard `## Status` block

One canonical field set — resolves the drift between TD37's and TD27's (since removed, see git history) slightly different `## Status` shapes so future TDs don't have to guess which fields apply:

```
## Status
- **Type**: Technical Debt / <category — e.g. "CI Hardening", "Security", "Infrastructure">
- **Priority**: <High|Medium|Low> (<one-line reason — active exploit vs. auditability gap vs. nice-to-have>)
- **Context**: <bounded contexts / apps / packages this touches>
- **Created**: <date>
- **Discovered**: <how/where this was found, if not authored fresh — a security review, an incident, a docs-audit>
- **State** (single-scope) or **Decision status** (multi-story): current status; for multi-story, state readiness for discovery per story (e.g. "Ready for discovery and implementation in the dependency order below; individual stories still begin with /story-discovery")
- **Related**: <other TD/doc cross-references>
```

---

## Step 4 — `## Problem` (mandatory)

Prose describing the gap and its evidence — concrete incidents, PR numbers, or file:line, not a hypothetical. Include a "Why this matters" subsection if the risk isn't self-evident from the problem statement alone (TD27's shape) — skip it if the problem statement already makes the stakes clear (TD37's shape folds this into Problem directly).

If a chosen remediation approach is already decided (not left for `/story-discovery` to resolve), add `## Chosen approach (decided via story-discovery, <date>)` or, if decided in this session instead, state that explicitly — don't imply story-discovery already ran when it didn't.

---

## Step 5 — Draft each story using the canonical story schema

This is the actual standardization: every story below carries the exact field set `docs/STORY_SCHEMA.md` defines — the same one `/story-discovery` parses and `/discovery-to-milestone` drafts to — not prose-and-acceptance-criteria-only the way existing pre-standardization TD stories (e.g. TD37) do today. **Load `docs/STORY_SCHEMA.md` now and draft to its skeleton exactly** — don't restate the field list here.

TD-specific additions on top of the schema:
- Add `## Chosen approach` / `## Problem` framing from Steps 1–4 above into the story's `Description` field rather than leaving it as a separate narrative section, unless the TD is single-scope (in which case those sections stay at the TD level, not per-story).
- The optional confidence marker (🔴/🟡/⚪, see below) is a TD-only convention layered onto the schema's `[confidence marker]` header slot — not part of the schema itself.

New TDs standardize on three `#` for `Story N —` headings going forward (matching the majority existing convention — TD51, and TD-18-19-20, TD-21, TD37 in `archive/td/`).

**Confidence marker** (optional, adopt only if this TD's own scope benefits from it — TD37's own convention, not mandatory for every TD): 🔴 proven recurring failure / 🟡 documented-but-unenforced rule / ⚪ exploratory, ships non-blocking first.

**Bake in pre-decisions, don't leave them as open questions** — same rule `/discovery-to-milestone` Step 4 applies: anything already decided in Steps 1–4 above, or already dictated by CLAUDE.md's architecture rules, gets stated as fact here, not deferred to `/story-discovery` to re-derive.

---

## Step 6 — Draft readiness gate

Apply `docs/STORY_SCHEMA.md` § Draft readiness gate. Cover the whole TD: the evidence rows, the independent review, then one batch of questions. The review's `--id` is `TD<N>` and its draft is the full TD, written to the session scratchpad, not to `td/`.

Also check `/story-discovery`'s 4o (no workarounds, no mounting complexity) and 4q (pattern and test plan) for each story.

---

## Step 7 — Present and write

```
## TD draft — TD<N>-<NAME>

### Status block
<full block>

### Problem
<full prose>

### Stories (or single Acceptance Criteria block, if single-scope)
<full draft>

### Readiness gate
<the evidence rows; reviewer and verdict, or "waived"; what was fixed>

### Questions
<every product and scope choice, numbered, each with a recommended answer>
```

Apply the doc/config gate: summarise, put the questions above in the same message as the ask *"May I now create `td/TD<N>-<NAME>.md`?"*, write only after an explicit yes.

---

## Step 8 — Handoff

```
TD<N>-<NAME> is drafted — <1 story | N stories across the sequence above>.

Next: run `/story-discovery TD<N>` (single-scope) or `/story-discovery TD<N>-S00` for Story 0
first (multi-story), same as any other TD.
```
