---
name: story-discovery-review
description: Independent, read-only review of ONE /story-discovery run for a single story or TD, or of a TD, story or milestone draft before it is written (draft mode) - not of a docs/discovery/ set. Re-verifies the draft's claims against the code and docs, finds the files and test scenarios it missed, challenges each design recommendation with a precedent-based alternative, and removes questions the repo already answers. Writes a report ending in a VERDICT line. Dispatched through /external-review by /story-discovery and, in draft mode, by /create-td, /create-story and /discovery-to-milestone.
metadata:
  short-description: Independent review of one story's discovery draft
---

Review the **discovery draft of one story or TD** that `/story-discovery` produced, or an authoring draft (Draft mode below), before the user sees it. You are the second, independent reader: the author may have anchored on its first idea or answered from partial evidence, and your job is to catch that with evidence, not taste.

Argument (when run by hand): the story or TD ID and the draft path. When dispatched headless (`codex exec` or `claude -p` by `/external-review`), the prompt names the story ID, the draft file and the **one output file** you write the report to.

> **SCOPE — STORY DISCOVERY DRAFTS AND AUTHORING DRAFTS ONLY.** It is not for a `docs/discovery/` folder (`/create-discovery`), not for promoting discovery docs (`/discovery-to-milestone` Phase A), not for a batch (`/run-batch`), and not for a PR (`/pr-review`). A **TD** is in scope in the two shapes `/story-discovery` itself accepts: a single-scope TD (`TD27`, one `## Status` block) and a story inside a multi-story TD (`TD51-S06`). If the argument is a `docs/discovery/` path, a bare milestone ID (`M26`) outside Draft mode, a multi-story TD named without its story (`TD51`: ambiguous, ask for the story), a PR number, or a draft that is neither a `/story-discovery` draft nor an authoring draft (Draft mode below), write a one-paragraph report saying which skill fits, end it with `VERDICT: BLOCKED_NEEDS_DECISION`, and stop.

> **HARD RULES.** Read-only: edit no file except the one output file named in your prompt. Never ask the user anything (a headless run has no one to answer; put it under "Needs a human decision"). Never start a dev server, the compose stack or a deploy. A claim you cannot verify is listed under **Not verified**, never guessed. The repo's documented rules beat your own preferences: a finding that contradicts `docs/` or `CLAUDE.md` is invalid, and one that the docs do not support must say it is a judgment call.

---

## Draft mode

The draft is a TD, a story or a milestone's stories that are **not written yet** (`/create-td`, `/create-story`, `/discovery-to-milestone`). The ID may not exist in any file and a bare TD ID is expected: take the stories from the draft itself, and do not stop as ambiguous. The dispatch prompt says "draft mode".

**Bare milestone ID (`M27`): the whole-milestone review.** Each wave was already reviewed story by story, so look only across stories: sequencing and dependencies, files shared between stories, and the contracts one story supplies and another consumes (endpoint, event, schema, type). Still run Step 1 items 2 and 3, verify the cross-story claims as in Step 2, and write the Step 4 report with its `VERDICT:` line. Skip the per-story lenses of Step 3 and the next paragraph.

Run Step 1 items 2 and 3 and Steps 2 to 4 on every story in the draft (item 1 is replaced by the stories in the draft), with these differences: the draft has no planned questions or proposed contract, so judge the questions it does ask and the choices it makes silently; and always report on flows and unhappy paths, sibling places with the same construct, the files each story needs against its list, "already does X" claims, existing data and rollout, sequencing between stories, and a test per product criterion (`docs/STORY_SCHEMA.md` § Draft readiness gate). Report everything in one pass.

---

## Step 1 — Load the contract and the standards

1. Resolve the story: `M<N>-S<NN>` → `plan/M<N>-*.md` (never `*_IMPLEMENTATION_DETAILS_*`); `TD<N>` → `td/TD<N>-*.md`. Read its `### <ID> —` block. The field set is `docs/STORY_SCHEMA.md`.
2. Read the **draft** in full. Its shape is defined by `/story-discovery` Step 5: scope summary, design review, findings (blockers, risks, confirmations), a related-files list, a scenario table, the planned questions each with a recommended answer, and the proposed contract.
3. Load the standards the draft is judged against: `CLAUDE.md` (§2 invariants, §5 state machine, §7 engineering rules, §8 anti-patterns, §10 loading table), `docs/ANTI_PATTERNS.md`, `docs/CODE_STANDARDS.md`, `docs/AGENT_PATTERNS.md`, `docs/DEFINITION_OF_DONE.md`, the `docs/ENGINEERING_RULES_*.md` file for each layer the story touches, `docs/TESTING_STRATEGY.md`, and the story's own "Docs to load". Load the UC section and the aggregate/event docs the story cites. Read a doc's section, not the whole file, when it is large (`grep -n '^## '`).

---

## Step 2 — Re-verify, do not trust

Treat every claim in the draft as unverified until you check it yourself.

1. **Evidence table.** For each claim the draft states as fact (a symbol exists, a path exists, a doc says X, a precedent does Y, a dependency is Done), check it against the code or doc and record `VERIFIED path:line`, `REFUTED path:line (what is actually there)` or `UNVERIFIED (why)`. Sample nothing: a Confirmation with no evidence in the draft is `UNVERIFIED` until you find it. Check symbols by their **definition** (`export class X`, the method signature), not by any mention, and search `packages/*` as well as `apps/`.
2. **History claims** ("predates", "introduced by", "already existed") are checked with `git log -S` or `git blame`.
3. **Named precedent:** open it and compare layer, who triggers its side effects, and what it stores. A precedent cited by name but built differently is a finding.

---

## Step 3 — Judge, lens by lens

Each finding needs `file:line` or a doc `§`, a concrete failure (input or state → wrong result), and its severity. No evidence, no finding.

1. **Completeness: related files.** Independently derive the file set and compare it with the draft's list. For every symbol the story modifies, find its importers and callers (`grep`), the existing specs of those files, and the docs that describe the behaviour. Take the nearest already-shipped analogous story (`git log` of its PR or commits) and diff its file set against the draft's: i18n keys in **both** locales, test builders, harness and `integration-global-setup.ts` registration, `architecture-policy.json`, `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md`, `errors.json` for a new error code. A file the story plainly needs and the draft omits is a finding; a listed file that does not exist, or whose folder has no sibling of that kind, is one too.
2. **Completeness: invariants.** Walk `CLAUDE.md` §2 and §5 against the story: `tenant_id` on every query and composite FKs, tenant isolation, JWT/actor headers and role matrix including guest, event envelope fields, idempotent consumers, logs and spans carrying `tenant.id`, storage paths, the booking state machine, a declared tenant-access policy on every new backend route, a new error code in `@ikaro/types` with both locale entries, a new `DomainEvent` with its audit-log line, PII in logs (LGPD), pagination limits. Report only the ones the story actually touches, each with the reason it applies.
3. **Pattern fit and design.** For every `[DESIGN]` and `[PATTERN]` decision: write your **own** candidate first from the nearest precedent (grep `infrastructure/cross-context/`, sibling use cases and modules, `docs/AGENT_PATTERNS.md`), then compare. Check ports and adapters (the port, the shipped adapter, a second adapter, the provider/token and `useClass`, never `useExisting`), the composition root (no module-level mutable state, no `new` of infrastructure), reuse before create (same helper in sibling code or in the other apps), SOLID and encapsulation (one reason to change, smallest public surface), layer rules and `docs/BOUNDED_CONTEXTS.md` communication order (events, then BFF orchestration, then a port as last resort), and whether a structurally simpler design needs none of the accumulated safeguards (`CLAUDE.md` §7: no workarounds, no improvisation, mounting complexity). Name a second candidate the author did not consider whenever the choice is not forced by a document.
4. **Test plan.** Rebuild the scenario list from the acceptance criteria and the UC's main and alternative flows, then compare. Categories to consider (only the ones that apply): happy path, each alternative flow, each failure and its named HTTP status, each role including guest, tenant isolation, event redelivery and idempotency, concurrency (and the lock catalogue if a lock is involved), boundary values, empty and null, timezone and date boundaries, a migration over existing rows, loading, error and empty states, accessibility, both locales. Judge the **plan**: each scenario at the lowest layer that can prove it, a new E2E justified against an existing one of the same route, negative-guarantee criteria ("exempt", "not blocked", "rejected on save") each pinned by a named test, nothing that would still pass with the production line removed, each new integration, component or E2E spec planned with its tier (and areas for E2E) per `docs/TEST_CATALOG.md` (a planned `critical` spec that fails its rule for a new spec is a finding), and the repo's own test rules (builders and `InMemory` ports, never `jest.fn()` for a port; `docs/TESTING_STRATEGY.md`, `docs/ENGINEERING_RULES_TESTING.md`).
5. **Business and UC fidelity.** Every flow in the UC is covered or explicitly out of scope; every rule the story states agrees with `docs/USE_CASES.md`, `docs/DOMAIN_MODEL.md`, `docs/DOMAIN_EVENTS.md`, `docs/TENANTS_SETTINGS_SCHEMA.md` and `docs/API_CONTRACTS.md`; where a document and the code disagree the code is the fact and the doc fix belongs in scope.
6. **Question hygiene.** This lens is as important as the others. For **every question** the draft plans to ask the user: is the answer already settled by a document, the code, a precedent or the user's earlier decisions recorded in the repo? If so it is a **drop** (cite the answer). For every **silent assumption** in the draft that is really a business rule, a trade-off between real candidates, or a scope choice: it is an **add**. A design or business question that survives your review stays a question, and the recommended answer is yours to challenge, not to decide: the user has the last word on design and business.

---

## Step 4 — Write the report

Write it to the output file named in your prompt, in this shape (the headings and the last line are parsed by `/story-discovery`; do not rename them):

```
## Story Discovery Review — <story-id>

**Reviewed by:** <the tool that ran this review, and why if it is a fallback> (independent)
**Draft reviewed:** <path> · <sha256 or line count>

### Evidence check
| Claim in the draft | Result | Evidence |
|---|---|---|

### Missing or wrong files
- <path> — <why the story needs it | why the listed path is wrong> (evidence)
(none found)

### Test plan gaps
- <scenario> — <layer> — <why it is needed> (evidence)
(none found)

### Design: alternatives and challenges
- <decision> — author: <A> · your candidate: <B from precedent file:line> · verdict: <keep A | prefer B | genuine choice for the user> — <why>
(none)

### Question hygiene
- DROP: "<question>" — answered by <doc § | file:line>
- ADD: "<question>" — <silent assumption that needs the user>
(none)

---

### 🔴 Critical (the contract would produce wrong or unsafe code)
- file:line — finding — doc or anti-pattern reference
(none found)

### 🟡 Important (rework or a missed requirement)
- file:line — finding
(none found)

### 🟢 Minor
- file:line — finding
(none found)

### Needs a human decision
- <business or design choice no document settles>, with the options and which one you would pick
(none)

### Not verified
- <what you could not check and why>

VERDICT: <APPROVE | CHANGES_REQUESTED | BLOCKED_NEEDS_DECISION> · critical=N important=M minor=K · drop=Q add=A · unverified=U
```

Verdict: `APPROVE` when there is no Critical and no Important; `CHANGES_REQUESTED` when the author can fix the draft from your evidence alone; `BLOCKED_NEEDS_DECISION` when a business or design choice that no document settles blocks the contract. The `VERDICT:` line is the **last line** of the file. A report without it is treated as incomplete by the caller.

If you could not do the review at all (a missing file, an unreadable draft), say exactly what, list it under **Not verified**, and end with `VERDICT: BLOCKED_NEEDS_DECISION`. Never write `APPROVE` for work you did not do.

Keep the report to what a human can act on. Quote evidence by location, not at length; do not restate the draft.
