---
name: implement-story
description: Implement a story or TD after /story-discovery returned READY and the worktree or branch exists. Verifies the workspace, implements per the story spec and the pattern and test plan locked in discovery, self-verifies, commits with the right trailer, pushes detached, then hands off to /pre-pr. Owns the middle of the autonomous chain (CLAUDE.md §9 Steps 1-2 and the commit and push of Steps 3-9).
metadata:
  short-description: Implement a READY story through commit and push, then hand off to /pre-pr
---

Implement one story or TD through to a pushed branch, then hand off to `/pre-pr`. `/story-discovery` precedes this skill; `/pre-pr`, `/pr-land` and `/mark-done` follow it.

> **AGENT RULE:** Starts once `/story-discovery` returned READY, the worktree or branch exists, **and the user confirmed proceeding to implementation** (CLAUDE.md §0). Choosing the worktree or branch is not that confirmation: if the user has not said to go ahead, ask and wait. From then on the READY verdict authorizes the whole chain (commit, push, `/pre-pr`, PR, CI-fix, bot-fix) with no per-step asks. Only the merge ask (CLAUDE.md §9 Step 10) and a stuck condition come back to the user.

> **STUCK RULE:** if the same failure survives a couple of genuine fix attempts, if the only fix is a workaround CLAUDE.md §7 forbids, or if a locked decision turns out to be wrong, stop and escalate (CLAUDE.md §9 stuck conditions). Never iterate to force a green check and never silently drop a requirement.

Argument: a story ID (`M09-S04`) or TD ID (`TD13`), the one `/story-discovery` ran for.

---

## Step 0 — Pre-flight

1. **READY and contract.** `/story-discovery <ID>` returned READY in this conversation, or its output was handed to you (`/run-batch` does that). Then read the contract itself: `grep -n "Resolved during story-discovery" <plan file>` must hit the story's block, which must also carry a `Files to create/modify` list and named technical acceptance criteria. That block, not the chat, is what you implement and what `/pre-pr`, `/pr-review` and `/mark-done` check. Missing means the READY verdict was not persisted: stop and say so; never rebuild a plan from memory.
2. **Branch.** `git branch --show-current` is this story's feature branch (`feat/<id-lowercase>-<desc>` from a worktree, `feat/M0X-SYY-<desc>` direct), never `main`. If none exists, `/story-discovery` Step 9 creates it.
3. **Workspace.** The project's `WorktreeCreate` hook (`.claude/worktree-create.sh`) normally unshallows the clone, copies the env files and installs dependencies. Verify instead of redoing:
   - `git rev-parse --is-shallow-repository` is `false` (else `git fetch --unshallow origin` before judging ahead/behind `main`); check it again before the first `pnpm architecture-check` and after any `git fetch`, because a worktree can turn shallow again mid-session: with no merge-base the `catalog-coverage` change check prints `SKIPPED` locally (it fails closed only in CI), so a green local run proves nothing about it until the clone is unshallowed;
   - `apps/backend/.env`, `apps/bff/.env` and `apps/web/.env.local` exist (copy from the main checkout if not; reading outside the worktree is fine, git-mutating commands stay inside it), and after any merge of `main` they still match each `.env.example` (a retired variable shows up as `app.module.spec.ts` failing with `Jest worker encountered N child process exceptions`; run that spec alone to read the real error);
   - `node_modules` exists (else `pnpm install --frozen-lockfile`);
   - a workspace package whose exports changed on `main` is rebuilt before trusting a local type-check (`docs/CI_TRAPS.md` § Stale local state).
4. **Command shape.** Know the directory before every `git add`/`commit`/`push` (`pwd`, then `cd` to the repo root as its own call). Claude Code refuses compound Bash calls in a worktree ("too complex to verify it stays inside the worktree"): run one plain command per call, or write a script with the Write tool and run `bash <script>`. Details: `docs/CI_TRAPS.md` (the two "too complex" rows).

---

## Step 1 — Implement

Write every file the story's `Files to create/modify` lists, following the pattern, decisions and test plan in its `Resolved during story-discovery` block. A file the work needs that the list omits is a deviation: add it and name it in the commit body and the PR (`/pre-pr` compares the diff with the list). Load the docs the story's "Docs to load" names and the `docs/` rows `.copilot/context.md` §10 routes the task to.

**Work in layers and check each one before building on it.** After a layer lands, run the scoped checks for it:

| Layer done | Run |
|---|---|
| domain | `tsc` for the app |
| application | `tsc`, `pnpm dep-cruise` |
| infrastructure, controllers, BFF mappers | `tsc`, `pnpm dep-cruise`, `pnpm architecture-check` (read its `file:line [detector]` lines) |
| tests | the specs you wrote, by path |

Write each layer's tests with its code. A layering mistake caught after the first file is one edit; caught after ten it is a rewrite.

**Every new integration, component or Playwright spec starts with its catalog header** (the tier and areas the story's test plan names); a spec the plan did not name is classified by `docs/TEST_CATALOG.md` § The rule for a new spec (`standard` unless all three questions hold).

- **Frontend story with a prototype:** open the prototype screen and its journey `.md` first. It says what the screen shows and which states exist; the components and classes come from the shipped `ui/` primitives and the built sibling, never from prototype markup (`docs/DESIGN_SYSTEM.md` § 13).
- **Frontend story that ships a prototyped screen:** look the route up in `journeys/**/*.manifest.json` and the journey `.md` files (a journey with no manifest is updated by hand), not only in the story's references. Replace an exported screen's `GAP` piece with the real component, run `pnpm design-system:screens`, set the manifest screen to `EXISTS` (the journey `built` once all are) and run `journey-manifest`. Nothing in CI catches a skipped update.
- **Frontend story, any screen:** before the first component, name the screen's type (list, detail, form with an action pane, confirmation, dialog), open its built sibling and `ls apps/web/shared/components/ui/`, and write down in a comment-free note which `ui/` components and which layout the screen reuses (`docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives). The prototype says what the screen shows; the built sibling says how it is drawn, and when they differ the code wins and the prototype is corrected (M26-S42 drew the Accounts and Prices lists from the prototype, with the filter chips above the card instead of inside it, and the user found it in the browser). A hand-written `divide-y` with no colour is a lint error (black line, Tailwind 4); name `divide-border` or use `ListCardRows`.
- **Every new `features/**/components/**/*.tsx`, `shells/**/components/**/*.tsx` or `shared/components/**/*.tsx` ships its `.spec.tsx` in the same commit** (`.copilot/context.md` §7 Testing).
- **Before adding an E2E `test(`,** grep `apps/web/e2e` for the route and the `data-testid`s it would assert. If an existing test walks that flow with the same login and seed, add a named `test.step` instead; a new test needs a one-line reason in the PR body. An assertion jsdom or an integration test can make goes there (`docs/TESTING_STRATEGY.md` § Layer 5).
- **Before a blind `Write` of a file you believe is new,** grep for its expected exported symbols (`docs/ENGINEERING_RULES_SHARED.md` § Before a blind `Write` on a file).
- **Editing a `.claude/commands/*.md` file:** run `bash scripts/codex-skill.sh` and stage the regenerated `.agents/skills/<name>/SKILL.md` mirrors in the same commit.
- **Backend: check where each new class lives and what exists before writing it.** A batch job belongs in `application/jobs/` and is the only layer that calls use cases; a TypeORM import is allowed only in the reviewed repository adapters (`docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/`); a deployment value such as `FRONTEND_URL` comes through `APPLICATION_CONFIG` (`src/shared/ports/`), never a new field on a feature's config. Grep `src/shared/ports/` and a sibling context before creating a port or token.
- **A story that touches Terraform, IAM, Pub/Sub or CI/CD** has a live-verification check that `/pr-land` runs before the merge review. Design it now.

---

## Step 2 — Self-verify locally

The per-layer checks above are the early signal; this is the final pass. Run the gates CI runs, each over the whole app, not only the folders you touched:

- type-check, lint (`pnpm --filter <app> run lint`; `max-lines`, `max-lines-per-function` and the persistence-import ban fire on neighbours too) and the tests of every app the change touches (apps/web: `pnpm test:related`, which picks the related specs or the whole suite itself; CI runs them all);
- `pnpm dep-cruise` when the diff adds a file or an import;
- `pnpm architecture-check` whenever the diff touches docs, `.claude/**` or `.copilot/context.md` (it enforces a size budget on that file), not only for a docs-only change. Judge it by exit status and read its `file:line [detector]` lines; a filtered tail once hid a violation that failed the push;
- `terraform fmt -recursive -check` when HCL changes, in a container if the binary is missing, never as root against the worktree (`infra/terraform/README.md` § Gotchas);
- a changed job selector or `ORDER BY`: order it like the index that serves it (`docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little);
- integration and component specs only through `pnpm local:int backend <path>` or `pnpm local:int bff <path>` (`scripts/local-int.sh`: it takes the shared lock, and a direct `jest` run is refused). Run the specs you wrote and the related ones; CI runs only the `critical` and related ones on a PR and everything on `main` (`docs/TEST_CATALOG.md`);
- a story that adds integration suites: read the **Budget** line in each `Backend Integration Shard` job summary of the last green run before assuming two more files fit (`docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit);
- a Dockerfile change: build and scan that image; an `infra/` change: the Terraform and Checkov checks.

**Look at the screen before committing a frontend story.** The unit tests never see layout. Open the new screen and its built sibling side by side at 1280 px and 390 px (Playwright through `pnpm local:e2e --exec <script>`, `docs/TESTING_STRATEGY.md` § Running Playwright locally; a `file://` page needs no stack for a prototype) and compare the filter row, the row shape, the avatar, the dividers, the action pane and the topbar badge. A difference is fixed or named in the PR body; "the tests pass" is not evidence for layout.

**Acceptance proof.** Before committing, list every `Acceptance criteria — technical` bullet and name the spec, test or command that proves it. A bullet that holds only by construction ("imports nothing from X", "exempt") needs a test that pins it (`/story-discovery` check 4q). A bullet with no proof is a gap to close now, not one for `/mark-done` to find after the merge.

**Stale references.** While the change is fresh, run the sweep in `docs/DEFINITION_OF_DONE.md` § Stale-reference sweep (wording like "planned", "gains", "has no X today" in `docs/*.md`, above all `API_CONTRACTS.md`, plus `journeys/**` and `plan/*_IMPLEMENTATION_DETAILS_*.md`). Also resolve forward references to this story: `git grep -n "<story-id>" -- docs journeys plan .claude/commands`, settling every hit that waits on this story's answer in the same commit.

**For a story sized L, get one independent read before committing.** Spawn a fresh `general-purpose` agent with the diff range, the story block and the docs it is judged against, but not your own conclusions. Ask for Critical/Important defects with a concrete failing scenario, gaps against the ACs and UC alternative flows, tests that would still pass with the production line removed, and comments that no longer match the code (read-only). Re-read each finding yourself before acting. Optional for S and M stories.

Setting up the local stack needs no ask (CLAUDE.md §0). Playwright runs only as `pnpm local:e2e <spec>`, which starts and removes its own stack; if a dev stack blocks it, `pnpm infra:down` first (the database is kept, files in the storage emulator are lost) and say so (`docs/TESTING_STRATEGY.md` § Running Playwright locally).

---

## Step 3 — Commit

Stage specific files only (never `git add -A`) and list them. No permission prompt: the READY verdict covers it.

```
feat(<context>): <description> (<story-id>)

Co-Authored-By: <your-name> <your-noreply-email>
```

`<story-id>` is the ID this skill was invoked with (`M0X-SYY` or `TDNN-SYY`). Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`. Claude Code adds its own trailer; **Codex** adds `Co-Authored-By: Codex <noreply@openai.com>` explicitly on every commit it authors.

---

## Step 4 — Push (detached)

`git push` runs `ci:fast` (lint, type-check, architecture-check, unit tests) and blocks on failure. Never `--no-verify`. A foreground push held open by a tool call gets SIGKILLed mid-hook, so push detached and wait on the real process:

```bash
git rev-parse HEAD                                                     # the commit being pushed
nohup git push --porcelain -u origin HEAD </dev/null >/tmp/push-<story-id>-<epoch>.log 2>&1 &   # literal epoch seconds in the name
pgrep -af '^git push'                                                  # if several lines, pick yours by `ls -l /proc/<pid>/cwd` (this worktree), never the lowest PID
while kill -0 <pid> 2>/dev/null; do sleep 10; done                     # its own foreground call, timeout 600000; rerun if it times out
git ls-remote origin refs/heads/<branch>                               # must equal the commit above
```

- Wait in the same turn, on the exact PID. Never end a turn to wait for the push (nothing wakes the session) and never wait with a `pgrep -f <pattern>` loop (it matches its own shell). Never `pkill -f`: list PIDs and kill those.
- **A push with no output for minutes may be queued, not hung:** its log shows `heavy-lock: no free slot, waiting`. Keep waiting on your PID, never kill the holder or your own push, never `--no-verify` → `docs/LOCAL_RUN_LOCK.md`.
- Done only when the remote head equals the noted commit and the log shows no rejected ref or hook failure. An exit status alone is not proof; an older commit already on the remote looks like success.
- Rejected means the hook failed: read the log (`grep -E '^\S+:[0-9]+ \[' <log>` lists `architecture-check` violations), fix, re-stage, `git commit --amend --no-edit` the unpushed commit, push again. Do not edit tracked files while the hook runs. Known traps: `docs/CI_TRAPS.md` (the `nohup git push` "exit code 0" row and the edited-meanwhile row).
- If the session detached mid-hook, the result is unknown: read the log and wait for the real exit status.

---

## Step 5 — Hand off to `/pre-pr`

Invoke `/pre-pr`. `gh pr create` is forbidden until it clears. It opens the PR, triggers the bot reviews and hands off to `/pr-land`, which stops before the merge ask; `/mark-done` closes the story after the merge.
