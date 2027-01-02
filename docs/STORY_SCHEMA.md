# Ikaro — Canonical Story Schema

> **When to load:** drafting a story (`/create-td`, `/create-story`, `/discovery-to-milestone`), consuming a story (`/story-discovery`, `/run-batch`), or writing/reviewing any `plan/M0X-*.md` or `td/TDNN-*.md` file.
> This is the single source of truth for "what fields does a story have." Producers (`/create-td`, `/create-story`, `/discovery-to-milestone`) draft to this shape; consumers (`/story-discovery`, `/run-batch`) parse this shape. Neither restates the field list itself — both reference this file.
> **Tags:** agent-process

---

## Why this file exists

`/create-td` and `/discovery-to-milestone` both draft stories, in two different document types (`td/TDNN-*.md` vs `plan/M0X-*.md`), and independently used to define the same field set in prose. That produced real drift: the field name itself disagreed (`Agent:` in every real file vs. `Agent target:` in one skill's template), fields grew over time without being backfilled (`Files to create/modify` doesn't exist in early-milestone stories like M12), and pre-standardization TDs (e.g. TD08 and TD25 today) have no structured fields at all — just prose and acceptance criteria. A new rule discovered mid-story (e.g. the `.http` file convention, or the PR-sequencing playbook) had to be manually copy-pasted into every place that drafts or consumes a story, with no guarantee it actually was.

This file is the fix: one schema, referenced everywhere. A new rule gets added once, here.

---

## Draft readiness gate (every producer, before a draft is written)

It governs the story text and every choice still open. A producer's early direction sign-off (need check, sequencing, milestone shape) stays where it is. It also applies to any later change of a story's scope, criteria, design or file list, by any path: redo the rows the change touches, and review again when scope, design or files changed.

Story text goes to the requester, and is then written, committed or pushed, only after these steps. The pull request review is not where a missing flow should first be looked for: it checks the text it is given, and each finding there costs a push and a CI run.

**1. Check the draft against the current code.** Report one line per row: what was read (`path:line`), what it showed, or `n/a` with the reason. A row without evidence is not done.

| Row | What to check |
|---|---|
| Flows | Every actor and entry point that reaches the behaviour, through every layer it crosses, including unhappy paths: going back, a second action while the first is pending, failure, retry, an already-open page |
| Siblings | Every other place with the same construct, found by searching for the construct and not for the component's name; each is in scope, or out with the reason |
| Files | The files the change needs, derived as `/story-discovery` Step 4u does (callers, existing tests, docs, the nearest shipped story, generated artifacts) and compared with each story's list |
| Claims | Every "already does X", "same as Y" and "not affected", in the draft **and in a recommendation put to the requester**, checked by reading the body of that code |
| Existing data | Defaults, migration and backfill, what existing tenants lose or gain on the day it ships, old clients and open pages |
| Sequencing | Each story can ship alone in the stated order; none depends on a later one |
| Tests | Each product criterion, negative guarantees included, has a named test |
| Docs | Canonical docs, journeys and prototypes that describe the changed behaviour, found by search |

**2. Get an independent review of the draft**, before the requester sees it: `/story-discovery-review` in its draft mode, dispatched through `/external-review`. The draft file, in the session scratchpad, holds the story text, the evidence rows and the questions with their recommendations. From a repository root:

```bash
bash scripts/external-review.sh dispatch --kind story-discovery-review --id <TD<N> | story id | M<N>> --draft-mode \
     --cwd "$(git rev-parse --show-toplevel)" --draft <draft.md> --out <review.md> --wait --round 1
```

Run it in the background; without `--cwd` it reads the main checkout, not your worktree. Re-verify each finding before accepting or rejecting it. The verdict decides what happens next:

- `APPROVE`: go to step 3.
- `CHANGES_REQUESTED`: before step 3, fix every confirmed Critical and Important finding in the draft, or reject it with evidence.
- `BLOCKED_NEEDS_DECISION`: its decisions join step 3, and the draft is not written until they are answered.
- No `VERDICT:` line, or a report saying the draft could not be reviewed: the review did not happen. Follow `/external-review`'s fallback; if none works, tell the requester and do not present the draft as reviewed.

The requester may waive the review; record that. A second round runs only when the rework changed scope, design or the file list.

**3. Ask once.** Put every product and scope choice, from the author and from the review, in one numbered message with a recommended answer each, together with the request to write. A scope or product choice is never settled by the author. After the answers, redo the rows they touch (a recommendation added after the review gets its Claims row before it is asked), then apply them all in one change. Ask again only about something an answer itself opened.

This gate grants no permission to commit or push: the doc gate and the branch-or-`main` choice for doc-only changes (`CLAUDE.md` §0) still apply. Where committing and pushing are authorized, make one commit and one push per batch of answers.

This lowers the number of late findings; it cannot promise that none will appear.

---

## Field reference

### Header

```
### <ID> — <Title> [confidence marker, optional] [status]
```

- `<ID>`: `M0X-SYY` (milestone story) or `TDNN` / `Story N` (TD — see `create-td.md` for heading-level conventions per file).
- `[confidence marker]`: optional, TD-only convention (🔴 proven recurring failure / 🟡 documented-but-unenforced rule / ⚪ exploratory, non-blocking) — adopt only if the TD's own scope benefits from it, never mandatory.
- `[status]`: `✅ Done`, or omitted while pending. A story marked `❌ Cut` is never built and is exempt from the core fields below (`M17-S28`, `M17-S29`); keep its heading and the reason it was cut.
- `**[GATE]**`: an optional label written in the heading and in the milestone's story table for a story that is a release gate, one whose completion gates a release step (e.g. `M26-S39` launch readiness; `M25-S01` is the earlier spike form). It is informational: no command parses it, so `/story-discovery` and `/run-batch` treat a gate story like any other.

### Terminal / non-done status markers (in use in real files)

Besides `✅ Done` and `❌ Cut`, real story headings carry these markers, and each means the story is **not to be implemented as written**:

| Marker | Meaning | Example |
|---|---|---|
| `❌ Cut` | Never built; the heading and the reason are kept | `M17-S28`, `M17-S29` |
| `❌ Merged into <ID>` | Folded into another story at discovery; never a separate story, dependents point at the target | `M25-S21b` → `M25-S21a` |
| `❌ Dropped — <reason>` | Never implemented; nothing to build (the rationale is in the story body) | `M25-S23` |
| `➡️ Moved to <ID>` | Re-homed in another milestone, where the full spec now lives | `M23-S10`, `M23-S15` → `M24-S21`, `M24-S22` |
| `⏸ Deferred (<date>)` | Deferred, not cancelled; the story body states when to reopen it | TD62 Story 2, deferred 2026-11-28 and later reopened |

`/story-discovery` raises a BLOCKER on each of these markers, but `/run-batch` only tests for `✅ Done`, so a story carrying one still reads as "not done" to it: never select one for discovery or a batch, and do not treat a dependency carrying one as satisfied without reading its body. A `⏸ Deferred` story is reopened only when the condition its body states is met, with the corrections its body lists applied. Like `❌ Cut`, these stories are exempt from the core fields below.

### Core fields (every story, no exceptions)

```
**Agent:** backend-ts | bff-ts | frontend-ts | web-ts | fullstack-ts | devops
**Complexity:** S | M | L
**Docs to load:** <doc path + § section, every one this story actually needs>
**Dependencies:** <story IDs, own file or cross-TD/milestone — "none" if foundational>
**Pattern:** <named architectural/GoF pattern, or "plain composition — no named pattern applies">
```

- `Agent:` takes one value from the list, or a compound `a + b` (e.g. `backend-ts + bff-ts`, `devops + backend-ts`) when a story spans both; real files use the compound form widely.
- Both `frontend-ts` and `web-ts` target the Next.js app (`apps/web`); in existing stories `frontend-ts` is by far the more common value.
- Field name is **`Agent:`**, not `Agent target:` — matches every real file (`M20-S15`, `M12-S04`, `M17-S17`); the latter was a drafting-template-only variant, now retired.
- `Pattern` is mandatory, not optional prose buried in the description. It's already required by `/story-discovery`'s Step 4q lock-in and `/create-td`'s own Step 6 self-dry-run — this just gives it a first-class line so it can't be silently skipped.

### Optional — bug-fix-shaped stories only

```
**Discovered:** <date, how found — user report, incident, docs-audit, bot review>
**Root cause:** <traced live in code, not hypothesized — cite file:line>
```

Use when the story originates from an observed defect rather than planned scope (`M20-S15` precedent). Omit for greenfield stories — there's no root cause to trace yet.

### Description (every story)

Full inline prose: mechanism, context, chosen approach. A reader must not need to open a discovery doc, a TD's own `## Problem` section, or another story to understand this one — inline everything relevant, don't point back (`/discovery-to-milestone` Step 4's existing rule).

### Conditional fields — include only when applicable, state "none" explicitly rather than omitting silently

```
**Backend use case steps:** <numbered list; one labeled sub-list per UC if the story bundles multiple UCs>
**Backend HTTP surface:** <new/extended controller+route, or "reuses <existing endpoint>">
**BFF endpoint spec:** <method, path, auth, request/response shape>
**Prototype references:** <journeys/<actor>/prototypes/<folder>/ path, or prototypes/<actor>/<slug>/ for an exported journey — frontend stories only>
**New migration / i18n keys / env vars / feature flags:** <explicit list, or "none">
```

A story may add a further labelled paragraph where its scope needs one; real stories carry `**Transaction and network I/O placement:**` (where a network call sits relative to `txManager.run()`) and `**Notes for other owners:**` (canonical-doc edits another story or milestone owns). Decisions locked at `/story-discovery` are written into the story's Description as `**Decided at <story ID> discovery (<date>).** …`, so the next reader sees what was decided and when.

`Backend HTTP surface` is always its own line when a backend story is involved — never left implied by the use-case steps or the BFF spec alone (the gap that hit two consecutive M19 stories, per `discovery-to-milestone.md` Step 4).

### Files to create/modify (every story drafted to this schema; a hand-written TD from before it may have none; `/run-batch` Step 0 then derives an approximate set and flags the risk)

- Real paths only. For a "modify" entry, **verify the path actually exists** (Explore agent) — never state one from memory.
- New files follow the domain-slice conventions in `CLAUDE.md` §11 / `docs/REPOSITORY_STRUCTURE.md` exactly — check a real sibling file in the same directory for the exact naming pattern, don't infer it from the entity name.
- **Every new REST endpoint gets its `.http` request-block file listed too** (`apps/backend/http/<context>/<resource>.http` / `apps/bff/http/<feature>/<resource>.http`, per `docs/CODE_STANDARDS.md`).
- For a multi-PR story (see **PR sequence** below), this list is the *union* across all PRs — the PR sequence field is what partitions it.
- `/run-batch`'s file-overlap safety check reads this field directly — a story with this field missing can't be safety-checked for concurrent execution at all.

### Acceptance criteria — product

```
**Acceptance criteria — product:**
- [ ] <business/user-observable behavior — what changes for an actor>
```

State every DEFERRABLE assumption the story's scope touches as an explicit criterion here (not a hidden default).

### Acceptance criteria — technical

```
**Acceptance criteria — technical:**
- Unit:
  - [ ] <named scenario/file>
- Integration:                              <omit for frontend-ts / web-ts stories — no .integration.spec.ts tier there>
  - [ ] <named scenario/file>
- Tenant isolation:                         <omit for pure infra / no-tenant-data stories>
  - [ ] <named cross-tenant scenario>
- E2E:
  - [ ] <named Playwright scenario, or "none — covered by unit/integration">
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
```

Named per tier, not "at least one test" — this is what `/story-discovery`'s 4q lock-in and `/discovery-to-milestone`'s 5a dry-run actually check for. Per `docs/TESTING_STRATEGY.md` rule #1: every UC needs a unit test, an integration test, and a tenant-isolation test (backend/BFF); web stories get unit (Vitest, jsdom/node) + E2E only. A story that is only a data migration is the exception (the testing rules forbid a migration spec; see `docs/ENGINEERING_RULES_TESTING.md` § Migration specs): replace the Integration and Tenant-isolation tiers with a "Real-environment verification" list of the checks run against real data and their results, recorded in the story.

**An AC phrased as a negative guarantee — "X is exempt", "X is not blocked", "X is not trimmed", "an invalid Y is rejected on save" — gets its own named test at the tier that proves it.** These hold by construction (a new check is simply never called from that path), so no positive test exercises them and nothing fails if a later change breaks them. M23-S33's mark-done audit found three such lines with no pinning test after green CI and four bot rounds: a worklist reschedule beyond the window, an availability read for a day beyond it, and a looser-than-tenant override rejected through the HTTP endpoint.

For **devops** stories, replace the Unit/Integration/Tenant-isolation/E2E sub-bullets with:

```
- [ ] Checkov / Tfsec clean
```

and add the Infra-specific fields below.

### Infra-specific fields — devops stories only, include when applicable

```
**IAM / permissions:** <table: principal → role → resource, or "none">
**Live-verification check:** <the concrete live check this story requires before merge review — real command + what "pass" looks like>
**PR sequence:** <N PRs — cite the exact row from infra/terraform/README.md's "New-resource PR-sequencing playbook", never re-derive sequencing from scratch>
- PR1: <scope — files, label if infra-app-mix-ok applies>
- PR2: <scope — files; any ordered manual step (e.g. "populate secret's real value") stated explicitly, not a footnote>
- PR3 (if applicable): <scope — files>
```

- **IAM / permissions table**: required whenever the story grants roles. Note explicitly which bindings target a resource this story's own Terraform can't yet reference (created by a later/dependency story) — Terraform can't grant IAM on something that doesn't exist (`M17-S17`/`S18`/`S19` precedent).
- **Live-verification check**: required for any story touching Terraform, IAM, Pub/Sub, or CI/CD — the "Infra-touching stories — live-verification gate" item in `CLAUDE.md`'s autonomous implementation chain is explicit that "tests pass, bots clean" is insufficient for this category (three separate incidents — M19-S02, S07, S08 — each merged clean and broke on real deploy). A failed or un-runnable check is its own stuck condition, not something the merge review is expected to catch by reading source. Say who runs each step: a step the agent cannot perform itself (closing its own session, an interactive login) is marked for the user and raised at the merge ask.
- **PR sequence**: required whenever `Files to create/modify` spans `foundation/**` + any other `infra/terraform/**` path (CI-enforced, no escape hatch — TD39), or `infra/terraform/**` + `apps/**`/`packages/**` (CI-enforced, `infra-app-mix-ok` label escape hatch for genuinely coupled cases — TD30). If the story's shape doesn't match an existing playbook row, that's a signal to add a new row to `infra/terraform/README.md` first (via the doc gate), not to freehand a sequence. `PR sequence`'s per-PR ordering is distinct from the story-level `Dependencies` field: `Dependencies` orders stories against each other; `PR sequence` orders PRs *within* this one story (e.g. PR2's Foundation grant can't apply until PR1's `envs/*` change is live).

---

## Full skeleton

```
### <ID> — <Title> [confidence marker] [status]

**Agent:** backend-ts | bff-ts | frontend-ts | web-ts | fullstack-ts | devops
**Complexity:** S | M | L
**Docs to load:** ...
**Dependencies:** ...
**Pattern:** ...

<Discovered / Root cause — bug-fix stories only>

**Description:**
...

<Backend use case steps / Backend HTTP surface / BFF endpoint spec / Prototype references /
New migration-i18n-env-flags — conditional, state "none" explicitly if not applicable>

**Files to create/modify:**
- ...

**Acceptance criteria — product:**
- [ ] ...

**Acceptance criteria — technical:**
- Unit: ...
- Integration: ...
- Tenant isolation: ...
- E2E: ...
- [ ] Coverage ≥80% on changed code
- [ ] tsc --noEmit clean, lint clean

<IAM / permissions, Live-verification check, PR sequence — devops stories only>
```
