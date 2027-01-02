---
name: story-discovery
description: Run a structured pre-implementation discovery session for ONE story or TD. Checks doc clarity, completeness, consistency, dependency artifacts and UX-prototype alignment; independently finds every related file and derives the test scenarios; has an independent reviewer check the draft (dispatched through `/external-review`) before the user sees it; asks the user only the decisions that need a human; then persists the locked pattern, decisions, file list and named test plan into the story itself, which the rest of the autonomous chain reads. Ends by asking how the user wants to set up the working environment (worktree vs direct branch).
metadata:
  short-description: Pre-implementation story discovery
---

**Scope: ONE story or TD.** For an idea or a `docs/discovery/` set use `/create-discovery`; to promote discovery docs into a milestone use `/discovery-to-milestone`; to draft a story or TD use `/create-story` / `/create-td`.

This session is the one deep, front-loaded decision point in the workflow (CLAUDE.md §9): once it returns READY, the entire rest of the implementation — commit, push, `/pre-pr`, PR, CI-fix, bot-fix — runs autonomously with no further per-step permission asks. That's only safe if every pattern choice, test-strategy decision, and business-rule ambiguity gets resolved here, not deferred to implementation time.

**What the rest of the chain reads from this session** (so it must be written down, not left in chat): `/implement-story` implements the **locked file list and pattern** and proves every technical acceptance criterion by a named test; `/pre-pr` re-reads the **decisions and locked file list** against the diff; `/pr-review` checks the PR against the story's **"Resolved during story-discovery"** block (decisions, pattern, test plan); `/mark-done` traces each **named test scenario** to a real test. Step 7 writes that block into the story and Step 8 refuses READY without it.

**Quality bar — evidence, not memory.** Every fact this session states (a symbol or file exists, a doc says X, a precedent does Y, a dependency is Done) carries its evidence (`path:line` or `docs/<file> § heading`) or is listed under **Not verified**. Never answer from memory, never invent a path, name or rule the repo does not contain, and never fill a gap with a plausible default: a gap is a question, a risk or a not-verified line. The repo's documented rules beat taste.

**Independent review.** Before the user sees anything, an independent reviewer, dispatched through `/external-review`, reviews the draft (Step 5b, `/story-discovery-review` through `/external-review`), and the author reworks it from that evidence. The user then sees only the decisions that genuinely need a human, plus what was settled by evidence and where the reviewer disagreed.

> **HARD RULE — NO CODE CHANGES:** This skill only reads code and updates documentation files (`.md` plan and doc files). It NEVER writes or modifies any `.ts`, `.js`, or any source/test/config file. If a gap requires a code change (e.g. enriching an event payload, adding a method to an aggregate), flag it as a recommendation in the readiness verdict and let the user decide when and how to handle it — do NOT make the change.

Argument: `$ARGUMENTS` — story ID (e.g. `M09-S04`) or TD ID (e.g. `TD13`).

---

## Step 0 — Workspace state check

Run these checks **before** reading the plan or any doc. None of them needs the plan file (the "already done" check is the first thing Step 1 does once the file is located).

**1. Be on an up-to-date `main`.** Discovery reads the docs from `main` and Step 7 commits and pushes its edits to `main`, so a stale checkout gives a wrong verdict and a rejected push:
```bash
git fetch origin
git branch --show-current
git status -sb
```
If the branch is not `main` → **RISK**: "Current branch is `<branch>`, not `main` — discovery's doc edits are pushed to `main`; switch first or confirm." If `main` is behind `origin/main` → fast-forward it (`git merge --ff-only origin/main`) before reading anything; if it is ahead or diverged → **RISK**, say so and ask. Never read the plan from a stale checkout.

**2. Detect existing work for this story** — branches, worktrees and PRs, matching the ID as a whole token (so `TD13` never matches `TD130`):
```bash
git branch -a | grep -iE "(^|[^0-9A-Za-z])<story-id>([^0-9A-Za-z]|$)"
git worktree list | grep -iE "(^|[^0-9A-Za-z])<story-id>([^0-9A-Za-z]|$)"
gh pr list --state all --search "<story-id> in:title,body" --json number,state,title,headRefName \
  --jq '.[] | select((.title + " " + .headRefName) | test("(^|[^0-9A-Za-z])<story-id>([^0-9A-Za-z]|$)"; "i")) | "#\(.number) \(.state) \(.headRefName)"'
```
(GitHub's search tokenizes loosely and returns unrelated PRs; the `--jq` filter keeps only the PRs whose title or branch names this exact ID.)
Any hit → **RISK**: "`<branch | worktree | PR #N (state)>` already exists for this story — are you resuming interrupted work? Confirm before creating a new branch." An open or merged PR that names the story is a stronger signal than a branch: say which.

**3. Detect a dirty working tree:**
```bash
git status --short
```
Non-empty → **RISK**: "Working tree has uncommitted changes — stash or commit them before starting a new story." (A change to this story's own plan or doc is the orphaned-edit trap described in Step 7's Worktree note.)

Surface any findings here immediately. **Existing work for this story (check 2) is asked right now**, as one short question before Step 1 ("resume `<branch | worktree | PR #N>`, or start fresh?"): the answer decides whether this is a discovery at all, so it cannot wait for Step 6. Stop if the user says stop or that the work is already underway elsewhere. The other RISKs (a branch that is not `main`, a dirty tree) are fixed or noted now and carried into the Step 6 questions only if they still matter.

---

## Step 1 — Locate the story

**Story ID format:**
- `M<N>-S<NN>` (e.g. `M09-S04`; a story split at discovery carries a letter suffix such as `M26-S19b`) → plan file: `plan/<milestone>-*.md` — exclude `*_IMPLEMENTATION_DETAILS_IA.md` and `*_IMPLEMENTATION_DETAILS_DEVELOPER.md`
- `TD<N>` (e.g. `TD13`) or `TD<N>-S<NN>` (a story inside a TD, e.g. `TD51-S06`) → plan file: `td/TD<N>-*.md`. A TD that was finished and archived lives under `archive/td/` and is **not** a discovery target: if `td/` has no match but `archive/td/TD<N>-*` does, say it was archived and stop.

**Exactly one match expected** — if zero or more than one file matches, STOP:
> Found <N> files matching `<pattern>`: <list>. Ambiguous — confirm with the user which file is canonical before proceeding.

Read the file and find `### <story-id> —` (full `M<milestone>-S<NN>` form, e.g. `M13-S01` — not a bare `S01`). For TDs, find the primary heading or section. If not found, stop:
> Story `<story-id>` not found in `<file>`. Check the ID and try again.

Extract the story block's fields per **the canonical schema, `docs/STORY_SCHEMA.md`** (load it now if not already loaded this session). In particular:
- **Files to create/modify** — if listed, verify each modified-file path actually exists (same definition-level discipline as the Step 3 symbol check); flag a missing declared path as a **RISK**, not silently. For each **new** file, also verify its parent folder exists and that a sibling of the same kind already lives there (`ls` the folder); a story that names `features/booking/utils/` when the slice keeps such helpers in `model/` is a RISK to correct in the story text, not a folder to invent (TD51-S04 precedent). **When the story's scope is "every route/file/call a detector or script lists"** (an annotation, migration or sweep story), run that detector against `main` now and use its own list as the scope: compare it with the story's Files list and flag a file the detector reports that the story does not name, and a listed file the detector already shows clean, which is verify-only (M25-S20: the detector's 41 warnings in 17 files included `listSuspendedTenantIds`, which the story text never named, and listed `billing.controller.ts` as "modify" although it already had zero). **A spec the story lists for a file under `packages/<name>/` needs that package to have a test runner:** check `packages/<name>/package.json` for a `test` script now. `packages/i18n` and `packages/config` have none, so a "(+ spec)" there can never be written; name the spec in the consuming app instead (for `CountrySpec`, the backend value-object spec that reads it, such as `country-code.vo.spec.ts`), or flag it as a **RISK** to correct in the story text (M26-S23: the Files list promised a spec for `country-defaults.ts`; it went into `country-code.vo.spec.ts`). **A listed "modify" of a shared schema, DTO or helper** (`packages/validation`, `packages/types`, an `application/helpers/` file) is checked for an existing one that already has the shape the story needs (grep the schema names): when one exists the story reuses it and drops the entry instead of shipping a duplicate (M26-S19b: the Files list asked for a save-body schema, the save reused `PlanPreviewSchema`, and the deviation surfaced only at `/mark-done`)
- **Prototype references** — every `journeys/...` or `prototypes/...` path listed under a "Prototype references:", "Prototype reference:", or milestone-level "Journey prototype:" line
- **Acceptance criteria — product / technical** — if the story predates the product/technical split (an older milestone or pre-standardization TD), treat its single flat AC list as-is rather than blocking on the missing split; note the gap as a RISK only if it makes verification ambiguous
- **Infra-specific fields** (IAM/permissions, Live-verification check, PR sequence) — for any `devops`-agent story, confirm these are present; a missing Live-verification check on an infra-touching story is a RISK per CLAUDE.md §9's infra live-verification gate, not silently assumed unnecessary. When the Live-verification check is "the PR's own CI run shows X", name the job that produces X and confirm the story's changed files trigger it (the `app` list in `.github/app-paths.yml` for the test suite, or the other workflows' `paths:`). A scripts- or docs-only diff skips the app jobs, so an unchanged filter makes the check impossible: add the path to the filter and to the story's Files list (TD62-S3: the filter had no `scripts/**`, the integration job was skipped on the PR, and a Critical finding cost a round). **A story that adds a consumer (`subscribe()`) or a topic cannot run its live check before the merge**, because the Foundation apply dispatches from `main` and nothing exists to check until then: rewrite its Live-verification line as post-merge, naming the evidence (the apply run's logs show a `Creation complete` line for each new IAM member in staging and prod, then the story's own `gcloud` or log check) and state it in the PR-sequence line, so review does not re-flag it every round (M26-S19b: six rounds). **A Live-verification item that needs the relay VM** (`scripts/relay-vm-up.sh` opens a Foundation PR that needs an apply, and `relay-vm-down.sh` does it again: two PRs and two applies, `docs/RUNBOOKS.md` § Staging) **or a wait of about two hours or more** (a 25 h alert window, a 3 h no-success window) cannot finish in the story's own cycle: assign it at discovery to a named later gate story (M26-S39 for billing) and list that dependency, instead of leaving it as "post-merge, items 1-9" on this story (M26-S36: six of its nine items were carried to M26-S39 at `/mark-done`). **The same goes for a check that needs a tenant provisioned after the story deploys** (M26-S37: its staging sandbox charge, `resolve()` and egress checks became a ⚠️ line at `/mark-done`). **A story that builds an adapter for an external provider** whose "Not verified" list holds provider behaviour (field names, rules, limits) runs a read-only probe of the sandbox during discovery, or as its first implementation step, and records the observed facts in the provider doc before the adapter is written: M26-S37's sandbox facts (A23–A27, G17, G18) were learned after the code existed and reshaped it across review rounds, and the next provider adapter (Stripe, M28) will face the same
- Any mention of: new DB migration/entity, new i18n keys, new env vars, new Pub/Sub topics, feature flags

**Check story status first:** if the heading ends `✅ Done` → **BLOCKER**: "Story `<story-id>` is already marked ✅ Done — should not be re-implemented. Confirm with user before proceeding." If it carries a terminal marker from `docs/STORY_SCHEMA.md` § Terminal / non-done status markers (`❌ Cut`, `❌ Merged into <ID>`, `❌ Dropped`, `➡️ Moved to <ID>`, `⏸ Deferred`) → **BLOCKER** too: it is not to be implemented as written; say which and where it went. If a BLOCKER is found here, stop and report it — do not continue without user confirmation.

**Immediately after extracting story content — derive the symbol list.** From the Dependencies list and the story description, list every artifact symbol the story expects (aggregate methods, use-case class names, event names, port names, component names, fetcher function names, page route paths, `@ikaro/types` and `packages/validation` exports — using the vocabulary rules in Step 3). Run the definition-level search in Step 3 yourself, in one Bash call; spawn an Explore agent only when the list is long (more than about 15 symbols) or a symbol needs a semantic search a grep cannot answer.

---

## Step 2 — Load referenced docs

For each entry in "Docs to load":
1. Verify the file path exists.
2. If a `§ Section` is specified, confirm that heading exists inside the file.
3. Read the relevant content.

Also load unconditionally:
- `docs/CODE_STANDARDS.md`
- `docs/AGENT_PATTERNS.md`
- `docs/ENGINEERING_RULES_SHARED.md` always, plus `docs/ENGINEERING_RULES_BACKEND.md`/`_INFRA.md`/`_FRONTEND.md`/`_TESTING.md` for whichever layer(s) this story touches — most "critical code invariants" (Transactions, Event Handlers, RequestContext, aggregate-events-outbox, Controller/Route boundaries) live in these files rather than inline in CLAUDE.md §7. A story can no longer be checked against them without loading the relevant file(s) explicitly.
- `docs/DEFINITION_OF_DONE.md` — know the full completion bar before writing the story, not just at `/pre-pr` time (see 4p below).
- **On demand only, an exception to this list:** the `plan/<milestone>_IMPLEMENTATION_DETAILS_IA.md` of a finished milestone this story extends or depends on (`ls plan/*_IMPLEMENTATION_DETAILS_IA.md`; it exists only once that milestone is done). Use it to see the patterns locked there and for 4j's check. Skip it for a story that touches none of that milestone's code; the code and the canonical docs answer "what exists" better than a milestone snapshot (`.copilot/context.md` §10).

For each entry in "Prototype references":
1. Verify the file path exists.
2. Also load that folder's `dev-notes.md` and `index.html` — even if not explicitly cited, they're the canonical implementation-handoff and screen-inventory files for the prototype. An exported journey (`prototypes/<actor>/<slug>/`) has `index.html` and, in `journeys/<actor>/`, its manifest and journey `.md` instead; one exported as new has no `dev-notes.md` (its screen notes are in the journey `.md`). Where the bullets below say `dev-notes.md`, read the journey `.md` for such a journey.
3. Load the parent journey `.md` spec (e.g. `journeys/staff/agenda.md` for a prototype under `staff/prototypes/agenda/`).

Flag any path that doesn't resolve as a **BLOCKER**.

---

## Step 3 — Dependency symbol check

Check each symbol by its **definition**, not by any mention: a symbol that only appears in a comment, an import or a test is not found. Search `apps/` **and** `packages/` (`@ikaro/types`, `packages/validation`, `packages/i18n` live there). For each symbol run:

```bash
# a class, interface, enum or function definition (an import or a mention never matches)
grep -rnE "^\s*(export +)?(declare +)?(default +)?(abstract +)?(class|interface|enum|function\*?) +<Symbol>\b" apps packages --include='*.ts' --include='*.tsx' --exclude-dir=node_modules --exclude-dir=dist
# a type alias or a const/let/var definition (`type X =` or `const X:`; `import { type X }` has neither)
grep -rnE "^\s*(export +)?(declare +)?(const|let|var|type) +<Symbol>\b *(<[^=]*>)? *[=:]" apps packages --include='*.ts' --include='*.tsx' --exclude-dir=node_modules --exclude-dir=dist
# a method or hook declared on a class or object
grep -rnE "^\s+(public +|private +|protected +|static +|async +|readonly +)*<symbol>\s*[(<:=]" apps packages --include='*.ts' --include='*.tsx' --exclude-dir=node_modules --exclude-dir=dist
# a route file or a locale key: ls the path / grep the key in packages/i18n/locales
```

More than one definition of the same name in different packages is itself a finding (an independent copy: see the closed-enum check below). Record `{symbol, found, definition path:line}`. For a method or exported function also read the signature and compare it with how the story says it will be called (an argument it does not take, a different return shape): a symbol that exists with the wrong shape is a **RISK**, not a confirmation.

The symbol vocabulary (what to look for, per kind of dependency):
- **`backend-ts`/`bff-ts` dependencies:** aggregate methods, use-case class names, event names, port interface names, repository method names.
- **`frontend-ts`/`web-ts` dependencies:** component names, page/route file paths, hook names, exported fetcher function names (e.g. `DashboardShell`, `fetchStaffBookings`, `apps/web/app/dashboard/bookings/page.tsx`) — these live under `apps/web/`, not `apps/backend/`/`apps/bff/`.
- **`devops` dependencies (live infra/cloud state):** when a dependency story is tagged `Agent: devops` and its own Acceptance Criteria describe *live* cloud state (an org policy, an IAM binding, an enabled API, a DNS record, a provisioned account) rather than committed code, a `✅ Done` marker is **not sufficient evidence** the AC is still true — plan-file status only proves the story was closed out, not that the described state exists today. Run one live, read-only check per such AC line — a real cloud-API read (`gcloud ... describe`/`list`, or equivalent) or a refresh-backed Terraform check (`terraform plan -refresh-only`) — before treating it as a **Confirmation**. **Never `terraform state show`**: it only reflects what the state *file* records, not the live provider, so it cannot catch the exact class of drift this rule exists to catch. If the check can't be run yet, or fails, it becomes a **BLOCKER** — same treatment as a missing code symbol below, never a softer RISK — with the exact command and its actual output (or the reason it couldn't run) noted, so the gap is visible before any code is written. (M17-S14 precedent, 2026-07-17: S07 was marked ✅ Done but its own "project-level org-policy exceptions" AC line had never actually been executed — caught only mid-implementation via a live check that should have run here instead.)
- **`devops` IAM/binding forward-references (target resource doesn't exist yet):** when a devops story's own IAM/permission table includes a binding whose *target resource* (a specific Cloud Run service, Pub/Sub topic, secret, bucket, etc.) is created by a story that comes *later* in the dependency chain — or isn't a dependency at all — that binding cannot literally be created by this story; Terraform can't reference a resource that doesn't exist yet. For every binding row in the story's own table, check whether the target resource's owning story appears in this story's own Dependencies list (or is this same story). If not, flag as **[ORDERING]** RISK and propose the binding be created by whichever story actually owns the target resource instead (which must then depend on this story for the principal to exist) — never attempt to grant IAM on a resource this story's Terraform has no way to reference. (M17-S15/S17 precedent, 2026-07-18: S15's registry module originally described granting reader access to "runtime SAs" that don't exist until S17; S17's own table listed `run.invoker`/`pubsub.publisher` bindings on Cloud Run services and Pub/Sub topics that don't exist until S18/S19 — both caught only during story-discovery, twice in the same session.)

- **A new `@ikaro/types` (or other workspace package) subpath export:** when the story's description or file list adds an `exports`/`typesVersions` entry for a subpath (for example shared test fixtures), the Files list must also name the `paths` entry in **every** consuming project's `tsconfig.json` (`apps/backend`, `apps/web`, `packages/validation`, ...): dependency-cruiser ignores `exports`, so an unmapped subpath fails `pnpm dep-cruise` with `not-to-unresolvable` (`docs/CI_TRAPS.md` § `moduleResolution: "Node"` doesn't see package.json `exports` subpaths). Treat a missing `paths` entry as a **RISK** and add it to the story's scope. (TD56-S01 precedent, 2026-10-23: the story planned `exports` and `typesVersions` only; the first PR run failed the dependency-graph gate in three projects.)
- **Shared closed-enum/union extension impact:** when a story's own description or acceptance criteria call for adding a new member to a shared closed enum, string union, or Zod `z.enum([...])` (e.g. `HotsiteModuleType`, an error-code union, a status/type discriminator) — check whether that same conceptual value set has more than one independent copy across the codebase before assuming a single-file edit is sufficient. Open the `closed-enum-registry` detector's registry (`packages/architecture-check/src/detectors/closed-enum-registry.ts`): a registered canonical/mirror pair must carry the same members in the same change, and CI fails if one side lags. Then grep the enum's own member names (not just its declared name) across `packages/types/src/`, `apps/backend/src/contexts/**/domain/`, `packages/validation/src/`, and any `apps/web/` exhaustive `Record<Type, ...>` map keyed by it, for a copy the registry does not know. List every copy found, add an explicit acceptance criterion to update all of them together, add the missing pair to the registry in the story's Files list, and flag whether any consumer (an exhaustive `Record`/`switch` in `apps/web/`, an ESLint exhaustiveness rule) would break on an addition to only one copy. Treat as a **RISK**, not a BLOCKER, unless the check can't be completed. (M20-S01 precedent, 2026-08-24: `'LEAD_FORM'` was added to the shared `HotsiteModuleType` union without checking the independent copies in `apps/backend/.../hotsite-config.types.ts` and `packages/validation/src/hotsite.ts`; the shared-package edit broke `apps/web`'s exhaustive `Record<HotsiteModuleType,...>` maps and had to be reverted mid-implementation. The detector now enforces the registered pairs; the hand check finds an unregistered one.)
- **A closed value set that is also a database CHECK:** grep the member names in `apps/backend/src/**/migrations/`. Adding a member is a new expand-only migration (`DROP` + `ADD … NOT VALID` + `VALIDATE`), never an edit of one that has already run (check `gh run list --workflow deploy-staging.yml`). Put the migration, its `integration-global-setup.ts` and `PERSISTENCE_BYPASS_IGNORES` registrations and the `docs/DATABASE_SCHEMA.md` row in the story's Files list. (M25-S06: `EIN` was added mid-implementation to a type the S03 CHECK had already shipped to staging.)
- **A field that accepts several formats:** ask whether the user declares the type or the value object infers it, whether two formats share a shape (a US SSN and EIN are both nine digits), and whether each type needs its own label and placeholder. Decide it in discovery, not in review. (M25-S06 settled these over four review rounds.)

Also check: do any dependency stories have status **Pending**? If a required upstream story is not done → **BLOCKER**: "Story `<dep-id>` is a dependency and is not yet marked Done."

If a symbol is not found by definition → **BLOCKER — dependency artifact not found in codebase**. The same applies to a failed or unconfirmed live infra-state check above.

---

## Step 4 — Discovery checklist

Run every check silently. Tag each finding as **BLOCKER**, **RISK**, or **CONFIRMATION**. Run the sections that apply to this story's layers (4s/4s2/4k are frontend, 4l is infra, 4n is database, 4r2 is locks, and so on); a section that does not apply is skipped, not padded.

**Evidence rule for every finding below.** A CONFIRMATION cites where it was verified (`path:line` or `docs/<file> § heading`); a RISK or BLOCKER cites what was searched and what was found (or not found). A claim that cannot be verified is not a confirmation: it goes to the draft's **Not verified** list and, when it matters, becomes a question. Never write "exists", "valid" or "matches" from memory. **An acceptance criterion or a test plan that has a spec in one app use a workspace package** ("parsed by `ResourceSelectionsQuerySchema` from `@ikaro/validation`, already imported by `apps/web`") is checked against that app's `package.json` dependencies and `scripts/dependency-cruiser.config.cjs` now, not assumed: a package the app does not depend on turns the line into a different pin (the same literal asserted in both packages' specs) or a move of the shared piece into `@ikaro/types` (TD72-S06: the line named a package `apps/web` never imported, and it cost a review round and a change to a locked line).

### 4a. Doc validity
- Every "Docs to load" path exists and resolves (`archive/` refs are always blockers — superseded content)
- Every referenced `§ Section` heading exists in its file

### 4b. Use case completeness
- The UC section in `docs/USE_CASES.md` covers all flows the story description mentions
- Acceptance criteria address the UC's main flow + primary alternative flows
- Every failure mode in acceptance criteria has a named HTTP status code
- Config-driven values name the exact `tenants.settings` key (cross-check against `docs/TENANTS_SETTINGS_SCHEMA.md`)

### 4c. State machine consistency
- Every state transition the story triggers is valid per CLAUDE.md §5
- `NO_SHOW` is a valid terminal state (M23-S09): reachable only from `APPROVED`, after the appointment's end time; only a manager correction to `COMPLETED` leaves it
- No reference to UC-014 or UC-015 (superseded by UC-021/UC-022)

### 4d. Event envelope completeness
- Every event the story emits is defined in `docs/DOMAIN_EVENTS.md`
- Each event carries: `eventId`, `tenantId`, `occurredAt`, `correlationId`, `eventName`, `eventVersion`, `data`
- Domain-specific payload fields (e.g. `isBusiness`, `cancelledBy`) are documented
- Every consumer the story adds is idempotent under at-least-once delivery (dedup by `eventId`, CLAUDE.md §2 invariant 9): name the dedup mechanism and the redelivery test. A new handler's class name is unique across the whole codebase (the Pub/Sub generator keys by bare class name), its `handle()` calls exactly one use case and passes `event.correlationId`, and its `subscribe()` carries a literal `{ skipWhenSuspended }`
- A change to an existing event's payload bumps `eventVersion` and keeps the old shape readable by consumers still on it

### 4e. Multi-tenancy invariants
- Every query implied by the story filters by `tenant_id`
- Cross-aggregate references use composite FKs `(tenant_id, id)`
- No implied `UNIQUE(google_oauth_id)` alone for customers
- Identity and observability invariants the story touches: the actor comes from `RequestContext` (`X-Actor-ID`/`X-Actor-Type`/`X-Actor-Role`, a guest carries none; invariants 10–11), and new logs, metrics and spans carry `tenant_id` (`tenant.id`, `user.id`, `correlation.id`; invariant 8) with no PII (name, phone, e-mail, documents) in a log line, span attribute, metric label or error message (LGPD)
- A new stored object path is prefixed `tenants/<tenant_id>/...` (invariant 7)

### 4f. Test coverage readability
- At least one tenant-isolation acceptance criterion (Tenant A data + Tenant B caller → 404/403)
- At least one integration test scenario is specified
- **Exception — a data-only migration** (the testing rules forbid a migration spec; see `docs/ENGINEERING_RULES_TESTING.md` § Migration specs): neither of the two bullets above applies. The story instead names the real-environment verification steps (legacy-shaped data, a re-run, bad data) and records their results; flag a story that lists an integration or tenant-isolation spec for a migration as a RISK (M25-S05: one was written, then removed after review)
- Acceptance criteria are concrete enough to derive test names from
- **For a frontend story creating multiple distinct `page.tsx` routes** (a list + create + edit + deactivate-or-similar shape), the E2E acceptance criteria must name at least one scenario touching *each* route, not just the ones with the most obvious business action — a route with zero E2E coverage is a full-stack-wiring gap invisible to unit tests, since jsdom/Testing Library never exercises real routing, the real BFF, or the real backend. Cross-check the story's own "Files to create" list's `page.tsx` entries against its E2E AC bullets one-for-one. (M21-S04 precedent, 2026-09-02: the story's own E2E AC named only a create→deactivate→reactivate round trip; the Edit route — its own `page.tsx` at `/dashboard/resources/[id]/`, editing every field including the LOCATION-hours lock — had zero E2E coverage from the original implementation through 12+ rounds of bot review, found only when the user asked directly whether every flow was covered.)
- **An acceptance criterion that names an observable side effect (a log line, a metric, a span, an event, a notification) or a claim about what an existing read or endpoint returns (a field, a list that includes or omits an item) is checked against the code now**: grep for the `logger.*`/publish call that would produce it on the *success* path. A criterion that assumes an output nothing emits is a **RISK** to correct in the story text, or a one-line addition to the story's scope, not something the live check discovers later (M25-S32: S25 required "one hotsite revalidation log line per event", but the use case only logs on failure, so the criterion could never pass and became TD51 Story 7). M26-S26: an AC said the public manifest omits a disabled module; `GET /hotsite` keeps it with `enabled: false` and the page filters, found by the first integration run, not at discovery.

### 4g. Cross-context data access
- Data from another context is accessed via events, BFF orchestration, or a named port — not direct repo injection
- Port interfaces referenced in the story are named explicitly
- **A story whose producer and consumer sit in different apps** (the backend builds a link or payload, the web parses it): the story names the shared builder/parser module in `@ikaro/types` and a round-trip test (`docs/ENGINEERING_RULES_SHARED.md` § A value one app produces and another parses). A builder placed in the consuming app alone leaves the contract duplicated.
- **Data owned by another context that this story carries, validates or forwards.** A leak with no import: `dep-cruise` and the context dependency matrix see nothing, because only data crosses. *Trigger:* the story adds a field, DTO property, event field, script flag or `*Hint` to a route, event or use case of context A, where the value's meaning or validity rule belongs to context B (a tax id, a plan or feature list, an exempt flag, a price, a status). Answer each question in the discovery notes:
  1. Who owns the rule that decides whether the value is valid and what it means?
  2. Does context A validate, apply, store, discard or merely forward it? Any of these is a leak.
  3. Do the story's own words say "validated here only", "never persisted or forwarded", "carried so B can read it", "B cannot read it, so we do not compare" or "a hint for B"? Each is a red flag.
  4. Is there a reference-only alternative: A takes only the id of a record B holds (B validated it when it created it) and the caller (the BFF or a script) calls B first, then A?
  5. Is a shared helper being moved into a shared package so both contexts apply the same rule? That is the same leak, unless the package owns a catalog fact.

  Any "yes" to 2, 3 or 5 is a **RISK**: raise it in Step 6 as a `[DESIGN]` question with the reference-only alternative as the recommended option. If justifying the design takes two or more stacked safeguards, it is also the 4o signal. (M25-S10, 2026-11-11: `POST /internal/tenants` took `taxId`, `exempt` and `features`, validated them and forwarded a `billingHint`, with each safeguard written into the story as a decision; it was reworked after review into a required `registrationId` of a Billing registration, which Platform never reads.)

### 4h. API contract
- BFF endpoint: method, path, auth requirement (role/JWT), and response body fields are all specified
- Shared endpoints (same path, different role) explicitly state how routing/branching works
- Every new backend route declares its tenant-access policy (what a suspended tenant or a missing Billing feature gets: `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement; `architecture-check` fails an undeclared route). The story names it; a BFF check for the same thing is a duplicate decision (CLAUDE.md §7, "a layer never re-implements a decision")
- The role matrix is explicit: which of CUSTOMER, STAFF, MANAGER and guest may call it, and the status each other role gets, named as the UC and the resource's section of `docs/API_CONTRACTS.md` state it (not assumed)
- A list endpoint states its pagination and ordering and a maximum page size; a request body field is validated at the boundary (Zod), in both the BFF and the backend schema if both exist
- A story that says a response type is shared by the backend result and the BFF is wrong (the backend owns its result types; `@ikaro/types` is the BFF -> web contract): a **RISK** to correct in the story text (M26-S14 said exactly that and the billing use cases followed)
- Every response or request field that holds an object-storage path states who resolves it to a URL (the backend, via the storage port — `docs/API_CONTRACTS.md` Base Standards § 5) and which side strips it back to a path on write; a spec silent on this is a **RISK** (TD56-S07: a service's image paths were returned raw and each web caller composed its own URL, wrong on every deployed environment)
- **A denial that applies to every role or policy** (a tenant state the access decision refuses regardless of role): list every consumer that reacts to it and write each one's behaviour into the story: BFF guards that call the backend with the tenant header (`ActiveStaffGuard`'s staff-status call is refused for that tenant), web fetchers on public routes (the manifest), and the access read itself. A consumer with no stated behaviour is a **RISK** raised in Step 6 (M27-S03: the public manifest and the staff-status call each surfaced as a Codex Critical in rounds 2 to 4, after "denied under every policy" had been locked without listing them)

### 4i. Configuration / settings
- Every configurable threshold names its exact `tenants.settings` path
- No hardcoded business values in use-case steps

### 4j. Conflicts with project standards
- Story doesn't contradict the relevant `docs/ENGINEERING_RULES_*.md` file(s), `docs/CODE_STANDARDS.md`, or `docs/ANTI_PATTERNS.md` — these are the primary sources now, not CLAUDE.md §7/§8's excerpts of them
- Story doesn't conflict with patterns locked in the prior milestones' `_IMPLEMENTATION_DETAILS_IA.md` loaded in Step 2
- Any file path the story specifies matches CLAUDE.md §11's domain-slice rules — in particular, an actor-scoped view of another domain's aggregate (e.g. a Customer reading their own Booking/Loyalty data) belongs in the *owning* domain's slice, never the actor's slice (TD31 Story 11 precedent — this exact mistake already happened once)
- **Every new file path the story names, checked against the dependency-cruiser boundary rules** in `scripts/dependency-cruiser.config.cjs` (for example `no-bff-shared-to-feature-import`: BFF `shared/` may not import a feature; `applicationRestrictedTargets`; the backend context matrix). A helper that imports a feature's schema or types cannot live in `shared/`; place it in the owning feature, as `customer` already imports `auth`. (M25-S26: the plan put the shared access reader in `apps/bff/src/shared/`, and the rule forbade it; found at implementation, not at discovery.)
- **For a new page/route nested under an existing shared layout** (e.g. anything under `app/[slug]/`): grep that layout file for components rendered unconditionally, outside the `{children}` slot — these apply to *every* route beneath it, including the new one, whether or not the story's author was aware of them. If the story's AC assumes uninterrupted access to the new page (e.g. "the customer fills in their phone directly on this form"), check whether any such component could intercept that flow first (a mandatory profile-completion gate, an auth redirect, a maintenance banner) and either fold the interaction into the AC or flag it as a **RISK** for the user to resolve before implementation. Don't assume a new page starts from a blank slate just because its own component tree looks self-contained (M20-S09 PR #433 precedent, 2026-08-26: `InformationCompletionPrompt`, rendered unconditionally by `app/[slug]/layout.tsx` for every route, silently blocked the lead-form's own "customer edits their phone inline" AC for any customer with an incomplete profile — found only via live manual testing, well after the story's AC had already been written and implemented)
- **For a new top-level dashboard section** (`app/dashboard/<name>/**`): grep `apps/web/shells/dashboard/` for every existing per-section registry a sibling section is already wired into — `Sidebar.tsx`'s nav list, `apps/web/proxy.ts`'s `MANAGER_ONLY_ROUTES` (if role-gated), `BottomNav.tsx`'s hide-on-drilldown route matcher, and `topbar-route.ts`'s `PAGE_TITLE_KEYS`/per-action title resolver — and confirm the story's file list wires the new section into *all* of them, not just whichever one a specific component happened to need built first. Building a route-matcher module to satisfy one consumer's need doesn't mean every other consumer picked it up automatically. **A new static route segment beside an existing dynamic one** (e.g. `recurring/new` next to `recurring/[id]`) needs the same check: grep the matchers in `apps/web/shells/dashboard/model/*-route.ts` for a `([^/]+)` capture that would read the new segment as an id, and put an exclusion plus a pinning unit test in the story (M23-S19 precedent, 2026-10-16: `matchRecurringScheduleRoute` would have read `new` as a schedule id). (M21-S04 precedent, 2026-09-02: `resource-route.ts` was built and correctly wired into `BottomNav.tsx`'s mobile hide-on-drilldown logic during the original implementation, but `topbar-route.ts`/`Topbar.tsx` were never updated — the dashboard topbar showed the generic "Dashboard" title on every Resources route instead of "Recursos," through 12+ rounds of automated bot review, found only via live manual testing)

- **For every new file the story puts under `shared/` or a context's `application/`:** read `scripts/dependency-cruiser.config.cjs` (`applicationRestrictedTargets`). Use cases and jobs may not import `shared/infrastructure/`, so code that a job or use case imports and that only talks to ports goes in `shared/application/` or `shared/utils/`, never `shared/infrastructure/`. (M25-S22: the plan said `shared/infrastructure/jobs/`; `pnpm dep-cruise` rejected it at `/pre-pr` and the runner moved to `shared/application/jobs/`.)

### 4k. Journey / prototype alignment (frontend stories — `Agent: frontend-ts`/`web-ts`, or any story citing a `journeys/` path)
- Frontend-facing story with **no** prototype reference at all → **RISK** — UI wasn't UX-validated via a prototype before this story was written
- **Built sibling and shared primitives, per screen.** For every screen the story builds or changes, name its type (list, detail, form with an action pane, confirmation, dialog), open the **built** component of that type (not only its prototype) and `ls apps/web/shared/components/ui/`, and put in the Step 5 design block: the sibling (`path`), the `ui/` primitives the screen will use (`ListCard`, `FilterChip`, `InitialsAvatar`, `Pagination`, `FeedbackMessage`, `ActionPane`, and so on, from `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives) and what differs from the prototype. A prototype that draws a layout the built sibling does not (the Accounts and Prices prototypes had the filter chips above the card, `ResourceListPage` has them inside it) is a **RISK**: the code wins, the prototype is corrected in the same story, and the user hears it in Step 6 before the plan is locked. A screen that needs a layout no primitive draws is a `[DESIGN]` question, never a silent new layout.
- Component/route names the story introduces match what `dev-notes.md`'s file map / per-screen sections call them — no invented names that drift from the prototype's documented components
- Exact pt-BR copy/error strings in the acceptance criteria match the prototype's validated copy verbatim — don't let a story re-invent wording the prototype already settled
- Every unhappy-path/variant screen present in the prototype folder (loading, fetch-error, validation-error, empty, success states) has a corresponding acceptance criterion — a screen that exists in the prototype but is silently dropped from the story's AC is a UX regression, not a scope simplification
- Every "Known limitations" bullet in the prototype's `dev-notes.md` is either addressed by this story's AC or explicitly carried into the story's own open questions
- `index.html`'s dry-run checklist questions are either answered by the story's AC or explicitly left open
- **Screens that ship.** Look each route the story builds up in `journeys/**/*.manifest.json` and the journey `.md` files, cited or not. When a journey with no manifest marks it, its status update is in the file list. When a manifest lists it, the story's file list and AC include the ship update (real component in place of the `GAP` piece, regenerated screens, manifest `EXISTS`), and a screen in a frame the exporter cannot draw depends on TD78 Story 18a (`docs/DESIGN_SYSTEM.md` § 13)
- **Precedent pattern, per action — not just by name.** If the story's design (or `dev-notes.md`) names a sibling feature as its structural precedent (e.g. "follows Team's list/create/deactivate/reactivate shape"), citing the precedent by folder/name is not enough — read the precedent's actual component code for *each* action the new story also implements (create, edit, deactivate, reactivate, etc.) and record which concrete UI mechanic it uses (confirmation screen vs. one-click inline row action, a shared component vs. a new one). A precedent cited only at the folder level is exactly how a reactivate flow ends up as a full confirmation screen when the cited precedent actually does it inline with no screen at all. (M21-S04 precedent, 2026-09-02: `dev-notes.md` correctly named `manager/equipe.md`'s "Ativar" as the precedent for reactivation during discovery, and even correctly described it as "same one-click-row-action pattern" — but the shipped implementation still built a full confirmation screen anyway. The written note was right; nothing checked the code against it before or during implementation. Caught only via live manual testing, after 9 rounds of automated bot review missed it too — user feedback: "I want [reactivate] to be really simple as we have in staff screen — we only do it on the grid.")
- **Domain-model field semantics, for every planned form field.** For a create/edit form's field list, cross-check each field against `docs/DOMAIN_MODEL.md`'s own documented semantics for that aggregate — specifically, whether a field described as "denormalized" or "independent of X" is planned as independently editable in the UI, not silently re-derived from whatever it's denormalized from. A field that looks safe to auto-populate from a linked entity may be explicitly documented as an independent, user-owned value. (M21-S04 precedent, 2026-09-02: `Resource.name` is documented as "denormalized display name, independent of `Staff.name`," but the STAFF picker never got an editable name field at all — every edit silently overwrote it with the linked staff member's current name.)
- **A new persisted, tenant/service-configurable field added to an entity that already has a dashboard-editable settings form covering sibling fields.** A backend-only story is free to add the field without building its UI — but check whether any planned story in this milestone actually surfaces it, and flag a **RISK** if none does: the field stays permanently unset with no way for a tenant to change it. Not a reason to fold UI work into the backend story — a reason to append a follow-up story (`/create-story`) before the gap gets forgotten. (M23-S04 precedent, 2026-09-28: `Service.bookingPolicy.recurringHorizonDays` was added backend/BFF-side with no story anywhere in M23 extending the dashboard's `ServiceBookingPolicyPanel` to expose it — found only when the user asked directly, after the PR was already merge-ready.)
- **Reachability from the shipped UI.** For every screen a frontend story builds, name the control a user clicks to get there using only screens that exist once this story merges. If that entry only appears when data exists that this story cannot create (a list row, a tab link shown once a record exists) and no already-merged story gives the user a way to create it, record a **RISK** in Step 5 and put the choice in Step 6: an always-visible entry point, an API/seed recipe in the PR body so the reviewer can see the screens, or reordering so the creating story ships first. A screen reachable only by typing its URL is not wrong, but the user must hear it before the merge, not after testing the build. (M23-S12, 2026-10-10: the recurring-reservations pages were reachable only through an Agendamentos row shown once a schedule exists, and nothing in the UI created one until S17, so the merged build looked unchanged; the alerts had the same gap the other way round, creation in S31 and the "Meus avisos" list in S43.)
- **"Same as X" acceptance criteria: compare what each surface renders, not where its data comes from.** For every AC (or story line) saying a screen, summary or message shows the same value as another (the same end time, total, label or date line), open the rendering code of **each** named surface and the validated prototype screen for it, and write down what each actually draws. A value that is computed correctly but not rendered (a summary that derives its end from durations yet prints only the start), or a prototype that draws something else than the AC says, is a **RISK** to put in Step 6 before the plan is locked: either the surface changes (and its prototype and copy with it) or the AC is reworded. Never answer "already satisfied" from the data source alone. (TD51-S01, 2026-10-28: discovery told the user the AC "summaries show the same appointment end as the picker" was already true because the summaries computed their end without the buffer; for flat services they rendered `às 10:00`, start only, exactly as the validated prototypes drew them, and the gap surfaced only as a Critical in round 1 of the PR review, costing a design escalation and a second push.)
- **A fixture or generated artifact that must carry state a page normally supplies.** When an AC or the test plan says a fixture, partial or story "gets its provider state" or "is rendered with X" (a topbar back target and title, a tenant, a role), name in the Files list the component that sets it and the values, and name the test that asserts the result in the output (a back link present, a title drawn). A line that holds only as a sentence ships without it: the team and loyalty detail shell fixtures were generated bare and the spec asserted their absence.

### 4l. Infrastructure / environment
- Does the story introduce a new **secret**, **Pub/Sub topic**, **Cloud Scheduler job**, or **env var** — or touch `infra/terraform/**` at all? → **Consult `infra/terraform/README.md`'s "New-resource PR-sequencing playbook" table now, before continuing.** Match the story's change against the table's rows and state the required PR count and sequence explicitly as a finding — not a bare "flag it." Carry the same statement into the Scope Summary's `Devops PR sequence` line (Step 5). This table exists specifically because this exact class of gap (foundation/envs split, `env-contract`'s all-or-nothing schema requirement, Cloud Run's `secret_env_vars` deploy hazard) was independently rediscovered from scratch across M19-S02, S07, and S08 — the whole point is to stop that from happening an S09th time.
- If the story adds a new **secret** and it's ambiguous whether the table's safe-3-PR row or the accept-deploy-risk-2-PR row applies → this is a **question for the user in Step 6**, never a silent default. State both options' tradeoff (deploy-risk window vs. an extra PR) the way the table does. **First check the playbook's rule 3: if this same story also creates a new Pub/Sub topic/subscription, the accept-deploy-risk row is unsafe and the safe-3-PR row is mandatory — not a choice to offer the user at all** (TD39 follow-up, M19-S08, 2026-08-14: a failed Cloud Run deploy from the risky row silently prevented a same-PR Pub/Sub subscription from ever being created, since its `push_endpoint` depends on that same service's URL — that subscription's own Foundation grant then 404'd for an unrelated-looking reason days apart from its actual cause).
- If the story adds a new **secret** whose consumer is wired into a real running service (`secret_env_vars`, any row) → the plan-file text must include, as its own explicit numbered step, "populate the secret's real value via `gcloud secrets versions add`" immediately after the accessor-grant PR — not folded into a general "populate out-of-band" mention. A zero-version secret fails the exact same way a missing accessor grant does, and skipping this step produces a failure that looks identical to the IAM grant not having worked.
- If the story adds a new **Pub/Sub topic** (any new `DomainEvent` — its line in its context's `<Context>AuditLogHandler` is what provisions the topic — or a cron trigger, or a new cron-published `Command` that its consumer subscribes to: the outbox publishes it through Pub/Sub, so it gets a catalog topic and subscription too — M23-S21 shipped believing a `Command` needed no Foundation apply) → the plan-file text must include, as its own explicit numbered step after the `envs/*` PR merges and applies, "**apply Foundation**: dispatch `foundation-deploy.yml` with `apply=true` from `main`, review the two plans, approve the `staging-foundation` and `production-foundation` Environments, then confirm `gcloud pubsub topics get-iam-policy` on the new topic shows the expected publisher binding in both projects." Foundation's IAM grants are derived from `pubsub-catalog.json`, which is already on `main`, so this step needs **no code and no PR** — and a merged Foundation PR applies nothing (its apply jobs run only on that manual dispatch). Nothing in CI fails if the step is skipped: `foundation-applied-check` only looks at the last commit touching `foundation/**`, blind to a catalog change. A topic with an empty IAM policy silently cannot be published to (M23-S04 precedent: its three event topics stayed ungranted in staging and prod until found by chance, well after the story was marked done).
- If the story adds a new `registerTrigger()` or `subscribe()` **consumer name on an existing topic** (a second cron handler on `cron-reminders`, a new `subscribe()` on an existing event) → that is a new subscription, even though no topic is added: it needs the regenerated `pubsub-catalog.json` line (so the PR needs `infra-app-mix-ok`, created with `gh pr create --label infra-app-mix-ok`) and the same post-merge "**apply Foundation**" step as a new topic, with the IAM check on the new *subscription* and its `-dlq` topic rather than on the topic. Without that step the handler registers in the app but nothing is delivered to it (TD51 shipped believing a new cron consumer needed no Foundation apply).
- Does the story require a new **env var**? → RISK: verify naming follows `SNAKE_UPPER_CASE`; flag it for `.env.example` update
- Does the story use a **feature flag**? → RISK: flag must follow `FEATURE_FLAG_XYZ=true` convention (CLAUDE.md §1); verify it's not wired to an external system
- Is a route segment or URL, a file or folder name, an exported name, an i18n key, a test id or a query value in the story, its spec or its prototypes written in Portuguese (or another language)? → RISK: the repository is English-only (`.copilot/context.md` §7; the `english-names` detector fails the push). Correct the name in the story text and the prototype now and lock the English one in the file list; never mirror it, and an older Portuguese name already in the repo is not precedent (M26-S33 shipped `/ikaro-trial/entrar`, `contaCriada` and `EntrarPage` from its spec).

### 4m. i18n keys
- Does the story description or acceptance criteria mention UI copy, labels, or error messages? → Check if the story lists the exact `packages/i18n/locales/en/web.json` + `pt-BR/web.json` keys to be added
- If UI copy is implied but no i18n keys are specified → **RISK**: "Story implies new UI copy but doesn't name i18n keys — both locale files must be updated in the same commit"
- A new error code in `@ikaro/types` needs an entry in **both** `packages/i18n/locales/pt-BR/errors.json` and `en/errors.json` (the exhaustiveness test fails CI otherwise) and a row in `docs/ERROR_CATALOG.md`; a story that adds one and names neither is a **RISK**

### 4n. Migration / entity registration
- Does the story add a new TypeORM entity or database migration? → **RISK**: "`integration-global-setup.ts` must be updated in the same commit — missing registration causes silent test failures"
- Check that the migration follows expand/contract (backward-compatible) — no destructive column drops in a single step
- New/modified migration → **RISK**: "`docs/DATABASE_SCHEMA.md`'s matching table must be updated in the same commit — same silent-drift risk as the `integration-global-setup.ts` registration above" (a full `/docs-audit` sweep, 2026-08-04, found 6 tables where this had already drifted)
- **A new migration's filename timestamp is the next free one across every context, not the next in its own folder.** Every context's `migrations/` folder shares one global timestamp sequence, so run `ls apps/backend/src/contexts/*/infrastructure/migrations apps/backend/src/shared/infrastructure/migrations | grep -o '^[0-9]*' | sort -n | tail -3` now and write the number that follows the highest into the story's Files list, the class name and every doc that cites it. (M26-S02: discovery wrote `…044` from Billing's own last migration `…043`; `…044` (notification) and `…045` (loyalty) were already taken, so the migration was renamed `…046` at implementation and the number corrected in the plan and two docs.)

### 4o. Engineering discipline — no workarounds, no improvisation, no accumulating machinery
Check the story's *proposed design*, not just its documentation completeness, against CLAUDE.md §7's 3 NON-NEGOTIABLE principles. This is a design-quality read, not a doc-gap check — findings here are RISKs for discussion with the user, never BLOCKERs:
- **No workarounds:** does any acceptance criterion describe patching a symptom (suppressing a warning, pinning a version, adding a one-off special case) where a root-cause fix looks available instead?
- **No improvisation:** if the story cites a specific reference (a library, an existing pattern, a named example), does the design actually use it — or does it describe a bespoke alternative presented as equivalent?
- **Mounting complexity:** does the story's own description already need multiple stacked safeguards/exceptions/special-cases to work — a sign a structurally simpler approach might need none of it? Before accepting the design as-is, check whether an existing port/adapter/pattern (grep `infrastructure/cross-context/`, `docs/AGENT_PATTERNS.md`'s numbered patterns, or a similar existing use case) already solves this without the extra machinery.

- **A story that removes or narrows a lint exemption** (an ESLint `no-restricted-syntax` list, a folder entry): run the lint over the tree with the exemption gone and list every selector that fires, by count, before the design is locked. An exemption often lifts more bans than the story names (TD51-S06: dropping the branded folders from the raw-control list would also have flagged 40 raw buttons and 16 `htmlFor` labels; found at implementation, not at discovery). Put the surviving allowances in the story's Files list.

### 4o2. Design quality — candidates, replaceability, reuse, maintainability, load
Discovery is the cheapest place to get the design right: a design that is wrong here costs a rework or a review round later (M25-S16: an in-memory cache, a concrete class and two copies of the same backend call each reached review before anyone asked for a port, a seam or a shared module). For every **new** component, class, module or cross-cutting behaviour the story adds, answer each question below and print the answers in Step 5's **Design review** block. This is a design read, not a doc-gap check: a weak answer is a RISK tagged `[DESIGN]`, raised in Step 6, never a silent choice.

0. **Right layer: does this component need to exist at all?** For any new gate, guard, check or cache in a layer, answer before anything else: which layer owns the rule; whether another layer already decides it from the same data; what independent safety this copy adds. "None" means the story is a `[DESIGN]` question whose recommended option is no new component (annotate or fix the owning layer and forward its answer). A cache that exists only to feed such a check goes with it. (M25-S16 added a BFF tenant-access guard and a BFF cache that duplicated the backend's decision, and four review rounds improved the cache without asking why it existed; M25-S33 removed both.)
1. **Candidates, not a single answer.** List at least two ways to build it, one of them "reuse or extend what already exists" (grep first). Recommend one and say why. When the candidates differ materially (a new abstraction versus an existing one, a shared package versus an app-local helper), put the choice to the user in Step 6 as a `[DESIGN]` question with the recommendation first; never lock a design the user has not seen the alternative to.
1a. **Does the use case write at all?** For a use case that re-raises or publishes an event, list "no write" as a candidate (`IDomainEventPublisher.publishPending(aggregate)`, `docs/ENGINEERING_RULES_BACKEND.md` § Aggregate domain events → outbox). For every `save()` and every lock in the draft, name what it guards. A lock whose only job is to protect a write the story does not need means the write goes, not that the lock stays. (M26-S25 locked a row lock to protect a `save()` that only carried an event; the user's review questions found the no-write candidate three review rounds later.)
2. **Replaceability (ports and adapters, dependency inversion).** For anything that touches I/O, state, time, a cache, a queue or an external service, name the **port** (the interface callers depend on), the **adapter** the story ships, and what the **second adapter** would be (an in-memory cache and a Redis one; a real client and a fake). Name the file that provides it (the DI provider or token). "No port" is allowed with a one-line reason.
3. **Composition root.** Concrete infrastructure comes from a DI provider or token, never `new` at module scope and never module-level mutable state (a global cache, a singleton variable). Callers are typed against the port, never against the adapter class.
4. **Reuse before create.** Grep for the same call shape, helper or decorator in sibling code **and in the other apps** (backend, BFF, web, `packages/*`). A precedent that is itself duplicated is not copied: either extract it in this story or state in one line why the copy is right. A helper or decorator both apps need belongs in a `packages/*` module both can import, not in one app's `shared/`.
5. **SOLID, cohesion and encapsulation.** One reason to change per class; the smallest public surface that serves the callers; nothing exported without a consumer; no adapter types in a caller's signature; callers depend on abstractions. Name any class that would end up with two reasons to change.
6. **Default off, explicit on.** A new cross-cutting behaviour (a cache, a gate, a retry) is opt-in at the call site, not implicit for every caller.
7. **Maintainability: the change-cost test.** Name the **two most likely next changes** (a new feature key, a new provider, a new cache backend, a new role) and, for each, how many files change and which ones. A design where a likely change touches the framework, the cache and several callers is not finished.
8. **Load: only for a hot path.** If the story touches a hot path (a guard or interceptor, the request pipeline, a cron's per-tenant loop, an event handler, a list endpoint), give **numbers, not adjectives**: the calls, network hops and DB queries it adds **per request**; anything **unbounded** (a map, cache or list) and its cap; whether state is **per instance or shared** and what that does to staleness; the **timeout and the failure behaviour** when the dependency is down (fail open or closed, and why); any **per-item loop that calls out** (an N+1 or fan-out). **A selection a job bounds with a limit** (a cron's `LIMIT n` over the rows it works on): say what happens to the rows the job skips. If a skipped row stays selected (a held identity, a deactivated tenant, a missing price keep a subscription due), a head-only limit returns the same rows every run and starves everything behind them, so the design pages by keyset until the selection is exhausted, or skipping changes state so the row leaves the selection; a flat cap needs that answer written down (M26-S05: a 500-per-run cap was approved at discovery and replaced by paging after review). A story off every hot path writes `n/a — not a hot path` and nothing more; do not pad it.
9. **Nearest sibling: read it, do not describe it from memory.** For each new use case, controller, BFF module, event handler, repository adapter, Nest module or web component, open the closest existing sibling of the same kind in the same context (`ls` the folder; for a precedent the story names, see 4q) and record, in the draft, what the new one must copy: how the module wires its providers (a `useClass` token for every adapter, never `useExisting`; `exports:` for anything another module injects, and for a `@Global()` module every token), the use-case input and result type names (`{ClassName}Input` / `{ClassName}Result`), where the file sits, how errors are mapped (a typed domain error plus its `mapXxxError` branch), and where the matching test builder and harness registration live. A story whose design departs from its sibling's shape on any of these is a `[PATTERN]` question for Step 6 with the sibling's shape as the recommendation.

### 4p. Stale-reference sweep anticipation (Definition of Done)
**A story that restores or reverts code to an older shape** names each file it restores and runs `git log <sha>..main -- <file>` for it, so a fix made since is not lost (`docs/ENGINEERING_RULES_SHARED.md` § Re-check a same-file documented invariant). **A claim about history in a story** ("predates", "introduced by", "already existed") is verified with `git log -S` or `git blame` before it is written; M25-S33's text said a cache predated the access gate, and git showed S16 added both.

If this story replaces or removes an existing flow/mechanism (an auth pattern, a data model assumption, a transport layer, a dead endpoint) — does the story's own scope explicitly include grepping `docs/*.md`, other milestones' `plan/*_IMPLEMENTATION_DETAILS_*.md`, `.claude/commands/**`, `.claude/skills/**`, and `scripts/**` for stale references to the old version? If the story is silent on this, flag it now — `docs/DEFINITION_OF_DONE.md` makes this mandatory, and catching the gap here is cheaper than at milestone close-out (M13 precedent: 18 such findings across 8 files, found only when the milestone closed).

**Inverse case — journey GAP-status drift:** if this story's own `Prototype references` point at a `journeys/<actor>/<slug>.md` that currently marks the relevant screen/flow `❓ GAP`, does the story's scope include flipping that status in the same commit? A full `/docs-audit` sweep (2026-08-04) found this exact pattern in *every actor's* journeys (28 findings) — `dev-notes.md` consistently got updated when a gap shipped, the parent journey `.md`'s mermaid/Prototype table consistently didn't. Flag as **RISK** if the story is silent on it.

### 4q. Pattern & test-strategy lock-in
- **Architectural pattern:** does the story's design name the concrete pattern it uses (strategy, factory, builder, decorator, ports and adapters, plain composition, etc.) **and the force it resolves** (the problem that pattern removes here) — or explicitly state that no named pattern applies? "No pattern" is a valid answer; a pattern with no force behind it is speculative abstraction (`docs/CODE_STANDARDS.md` § Comments and abstraction discipline). Cross-check the answer with §4o2. A story that's silent on this pushes an undocumented judgment call into implementation time; surface it as a question in Step 6 instead.
- **Test/e2e coverage plan:** build the scenario table with 4v, then check: does the story name concrete test scenarios — the specific unit cases, integration flows, and (for frontend stories) e2e/Playwright scenarios — rather than a vague "at least one integration test"? A vague coverage statement here becomes an implementation-time judgment call instead of a discovery-time decision. For every **new** E2E scenario the plan also names the existing E2E test of the same route or flow (grep `apps/web/e2e`) and says why the new one is not a `test.step` of it; an E2E test is the most expensive layer, and each assertion goes to the lowest layer that can prove it (`docs/TESTING_STRATEGY.md` § Layer 5, "Before adding an E2E test").
- **A named precedent is read, not just cited.** When the story's Pattern line or description names an existing class as its precedent (`CachingTenantRepository`, an adapter, a handler), open that class and compare *which layer it sits in* (a decorator on the repository, an adapter behind a port, a use case), *who triggers its side effects* (cache eviction inside `save()` versus a call made by each use case) and *what it stores*. If the story's design differs on any of these, raise it in Step 6 as a `[PATTERN]` question with the precedent's shape as the recommended option, instead of locking the story's wording. (M25-S13: the story cited `CachingTenantRepository` but described an answer cache plus an invalidator port; the repository-level decorator was chosen only after a PR-review question, which cost a redesign and a review round.)
- **Negative-guarantee criteria:** for every AC phrased as "exempt", "not blocked", "not trimmed" or "rejected on save", does the plan name a test that pins it? Such a line holds by construction and nothing else will catch a regression (`docs/STORY_SCHEMA.md`).
- **Business-rule ambiguity:** does anything in the story's description leave a business rule underspecified (a threshold, an edge case, a precedence between two rules)? Surface each as a question in Step 6 rather than letting the implementation step infer one.
- **Ripple effects:** does this story's change plausibly affect another existing flow, screen, or use case not explicitly listed in its scope? If so, name it as a RISK — either fold it into this story's scope or explicitly note it's out of scope and why. A concrete trigger: the story adds a persisted entry to a structure that some operation **rebuilds** from a template, an import or a reset (hotsite template apply replaces the whole layout). List each rebuilding operation and say what it does to the new entry (M26-S26: an apply on the owner's tenant deleted its `TRIAL_SIGNUP_CTA`, and with it the signup entry point and the "signup closed" switch; found only because the question was asked).

### 4r. Business-logic reference doc (`docs/BUSINESS_LOGIC_REFERENCE.md`)
Does this story introduce or change an algorithm, state machine, or formula that spans multiple use cases or aggregates within its bounded context — the kind of logic a future dev/agent would otherwise have to re-derive from scattered prose across `docs/DOMAIN_MODEL`/`docs/USE_CASES`/`docs/DATABASE_SCHEMA`? If so, flag as a RISK that the story's own scope should include adding or updating that context's section in `docs/BUSINESS_LOGIC_REFERENCE.md` (a permanent, mermaid-diagrammed reference, additive by bounded context — read its own header before writing). A context with no section yet is normal; a story that meaningfully *changes* an existing section's algorithm without touching the doc is the actual gap to catch here. Not every story needs this — only genuinely complex, cross-cutting logic, not a single new field or endpoint.

### 4r2. Locks and lock order (`docs/LOCK_CATALOG.md`)
Does this story take a new lock, take an existing one from a new path, or change what a transaction reads and writes under a lock (a new `FOR UPDATE`, a new `ITenantLockPort` call, a new write to a table another path locks)? If so, load `docs/LOCK_CATALOG.md`, place the new acquisition in the § 2 order, and add to the story's scope: the catalog update (§ 3, § 4, § 3.1) and a named concurrent integration test on its own tenant, mutation-checked. A path that would have to take a lock against the § 2 order is a **RISK** to raise in Step 6, not something to settle during implementation.

For a new lock also state its **level** in § 2 and prove there is no cycle, **including the queueing rule**: Postgres queues a new shared request behind a waiting exclusive one, so a lock with a shared mode must be the first lock of every transaction that takes it, and the worklist-style paths that take other locks first need that order changed (M26-S18b: the worklist reschedule took resource locks before the shared lock and would have closed a cycle with a waiting plan save). Name the single helper every path calls, say what happens when a future path forgets it (nothing fails: `docs/LOCK_CATALOG.md` H8), and plan a test whose shared holder saves a real row.

### 4s. UI reuse inventory (frontend stories only)
Place every new piece using the layer table in `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model (primitive, composed pattern, feature component, shell or page, and what each may import); a story that puts a domain-aware piece in `shared/components/ui/`, or promotes a pattern with fewer than 3 copies, is a **RISK** for Step 6.
For every interactive control the story's UI needs (a calendar, a date or time picker, a select, a popover, a dialog, a switch, a badge, a card, a button), name the existing primitive in `apps/web/shared/components/ui/` and one real usage to copy — `ls` the directory and grep, don't answer from memory (the starting inventory is in `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives). Record the mapping in the story spec at Step 7.
- A control with an existing primitive → note which one; the implementation composes it.
- A control with **no** primitive → **RISK**: the story must say so and plan to port the reference source into `shared/components/ui/` with a spec — never a one-off inside the feature.
- A story or prototype that describes a control as bespoke markup (a custom grid, a styled `<input type="date">`) where a primitive exists → **RISK**, raise it in Step 6's questions.
- A story that migrates many call sites onto one primitive: build the inventory from the construct (the element and any local style constants), not from one literal copy, and report how many distinct looks exist before the unification decision is locked.

### 4s2. Extracting or adding a web hook (frontend stories that move state out of a component)
- **Size limits come from the lint config, not from taste:** read `apps/web/eslint.config.js` for `max-lines-per-function` and `max-lines` before sizing a hook. A `.ts` function is capped at 40 lines (blank and comment lines skipped), a `.tsx` function at 200, a file at 300. A hook that would run past 40 lines is planned as sub-hooks plus module-level helpers from the start (precedent: `useBookingSubmitRunner`), never as an `eslint-disable` or a `.tsx` rename. A shared spec fixture also counts against its file's 300 lines.
- **Layering: a hook imports nothing from any `components/` directory, including `shells/*/components/`.** For every context, provider hook or helper the extracted code uses, grep where it lives. One that lives under a `components/` path is passed in by the component as a callback or value, or moved first as its own commit (TD58-S08: the topbar status context was missed at discovery and caught by the round-2 review). Pure helpers and types the hook needs that sit in `components/` move to `model/` or `types/` in the same story, listed in "Files to create/modify". ESLint (`no-restricted-imports`) now fails a violation in `features/*/hooks`, `features/*/model` and `shells/*/model` (`shared/components/ui/**` is exempt); plan the move at discovery rather than meeting the lint error at implementation.

### 4t. Mechanism feasibility and value reachability
- **For every locked decision that depends on a mechanism** (a template variable, a framework hook, a port method, a DB feature), grep the framework or catalog that must provide it and confirm it exists and fits *before* the decision is written as fact. A decision the platform cannot carry is a **RISK** raised in Step 6, not a surprise at implementation (M23-S28: "one template with an `{{endedByLine}}` variable" was locked at discovery; the localization catalog only holds whole templates, so it became two templates mid-implementation — `docs/ENGINEERING_RULES_BACKEND.md` § Adding a new notification type).
- **For every acceptance criterion that promises a threshold on a derived value** ("at least 3:1", "never below X"): brute-force the derivation over the extreme inputs (equal colours, near-equal colours, black and white) and confirm the threshold is reachable for each; a criterion the algorithm cannot meet for some input is a **RISK** to settle in Step 6, not a failing test at implementation (TD51-S06: the 3:1 field-border promise was unreachable on a page-to-text walk for white text on a cream page).
- **For every case the story designs around** (a locale tag, a status, a role, a null), find who can actually produce it: the provisioning input, the UI field (editable or read-only), the callers that really send it. A permissive schema or a doc line is not evidence; if nothing in the product writes the value, do not plan handling or a backfill for it (`docs/ENGINEERING_RULES_SHARED.md` § Before designing around a value or a case). When a doc and the code disagree, the code wins and the doc fix goes into the story's scope.

- **For every locked decision that swaps one value or constant for a different form** (a hex for a CSS variable, a string for an enum member, a literal for a token), grep every consumer of that constant before the replacement is written as fact: a value that also feeds a library or a typed API must stay in the form that consumer parses, so the decision may need to split the constant's two roles. (TD58-S07: discovery locked `FALLBACK_SWATCH = '#e5e7eb'` → `'var(--border)'`; the same constant was also passed to `HexColorPicker`, which parses `color` as hex, so a CSS variable would have broken the picker. Found only while implementing: the swatch now paints a token and the constant became `PICKER_START_COLOR`, a colour-model input.)

- **For every design that depends on a caching or rendering mode** ("the page is cached", "static", "ISR", "stays cacheable"), read `apps/web/app/layout.tsx` and the `next build` route table, not the page's `revalidate` export. Every `apps/web` route is `ƒ` (dynamic) today (`docs/ENGINEERING_RULES_FRONTEND.md` § Every `apps/web` route renders per request). A local build needs the user's yes. (M23-S44: discovery locked "the booking page stays cached" and an acceptance criterion on it; the build showed `ƒ` before and after.)
- **For a date or boundary that crosses a context boundary** (a Billing date that Booking compares, a Platform setting a Billing rule depends on): name the **timezone owner** and read its documented decision before designing (`grep -rn "immutable\|snapshot\|never reads" docs/DOMAIN_MODEL.md docs/discovery/`); carry an **instant** unless both sides read the same zone from the same source. A date derived in one context's zone and converted in another's is a silent drift (M26-S18b: the cap date was derived in the subscription's immutable timezone and compared at the tenant's current midnight; found only by a bot; the documented "timezone is set once" invariant was not enforced in Platform either, and TD61 first proposed reversing decision 47 before anyone read it).
- **For a runbook or operator SQL that changes a stored value** (a timezone, a currency, an id), list every column and row derived from that value by reading the owning code, not the story's own claim: an instant computed in the old value (`trial_ends_at` is the old zone's local midnight, and the trial's item rows start at it), a date that stays, a copy in another table (`booking.availability_alerts.timezone`). Plan one transaction that moves all of them, with a `STOP:` guard for every case it does not support, and plan to run it against the real schema (a provisioned tenant in the local E2E stack) before the PR, including each guard's refusal. A TD's "nothing else has to change" is a claim to verify (TD61-S1: the TD said nothing had to be re-anchored; changing only the two zone values left the trial end on the previous local day).

### 4u. Related files and blast radius (do not trust the story's own file list)

The story's "Files to create/modify" is a claim, not a fact. Derive the real set yourself and put the result in the draft as a **Related files** list (each entry: `path` · create | modify | verify-only · why · evidence), then compare it with the story's list:

1. **Callers and importers.** For every existing symbol the story modifies (a method signature, a port, a schema, an event payload, a component prop), `grep -rn` its importers and callers across `apps/` and `packages/`. Each caller is either updated, unaffected (say why) or a **RISK**.
2. **Siblings with the same construct.** When the story fixes or changes a behaviour, search for the construct that produces it (the call, the state pattern), not the component's name. Each other place is in scope, or out with the reason (a **RISK** for Step 6).
3. **Existing tests of the touched files.** `ls` the sibling `.spec.ts` / `.integration.spec.ts` / `.spec.tsx` and the E2E specs that walk the route (`grep -rn <route-or-testid> apps/web/e2e`). A modified file with a spec the story does not touch is either still correct (verify-only) or stale.
4. **Docs that describe the behaviour.** `grep` the symbol, route, field and error-code names in `docs/*.md` (above all `docs/API_CONTRACTS.md`, `docs/DOMAIN_MODEL.md`, `docs/DOMAIN_EVENTS.md`, `docs/DATABASE_SCHEMA.md`), `journeys/**` and the done milestones' `_IMPLEMENTATION_DETAILS_IA.md`. A doc that will go stale is in the story's scope (see 4p).
5. **The nearest shipped analog.** Find the most similar already-merged story (`git log --oneline -- <the sibling's folder>`, or the plan file's Done stories of the same shape), open its commit or PR file list, and diff it against the story's list. What it touched and this story omits is the usual set of forgotten items: i18n keys in both locales, test builders and `integration-global-setup.ts`, harness registration, `architecture-policy.json`, the `.env.example`, `docs/DATABASE_SCHEMA.md`, an error-code entry, an audit-log line, the dashboard route registries (4j).
6. **Generated or registered artifacts.** A new domain event regenerates `pubsub-catalog.json`; a new migration needs the next global timestamp (4n); a new route needs its tenant-access policy (4h); a new `@ikaro/types` export may need a `paths` entry (Step 3).

An entry the story needs and its list omits is a **RISK** with the corrected list as the proposed fix; a listed file that is already correct is marked verify-only, never silently dropped. Do not invent a file: every entry carries the evidence that it exists or that its folder has a sibling of that kind.

### 4v. Test scenario matrix (derive the scenarios; do not just check that some are named)

Build one table in the draft, one row per scenario, from the acceptance criteria and the UC's main and alternative flows (the UC's own section in `docs/USE_CASES.md`):

`AC / UC flow | scenario (a test name a developer can type) | layer | spec file | what breaks if the production line is removed`

Walk this list for every AC and keep only the categories that apply, with the reason for each; a category left out needs one line saying why it does not apply:

- the happy path and **each alternative flow** of the UC; **each failure mode with its named HTTP status** (4b)
- **each role** that may call it (CUSTOMER, STAFF, MANAGER) and the **forbidden** ones, **guest** included, plus the not-found case
- **tenant isolation**: tenant A's data, tenant B's caller → 404/403, on every new query and endpoint
- **event redelivery**: the same event twice → one effect (idempotent consumer); an event that arrives out of order or for a deleted row
- **concurrency**: two simultaneous callers on the same row or aggregate (the race-condition primitive from `docs/ENGINEERING_RULES_BACKEND.md`, and 4r2 for a lock)
- **boundaries**: empty, one, many and past-the-cap lists; zero, null and missing optional fields; a value at, just under and just over a threshold; a date at the tenant-timezone midnight and across a month or DST edge, in the tenant's zone (never the runner's)
- **data already in the table**: a migration over existing rows, a re-run, a row written by the old code
- **frontend**: loading, empty, fetch-error, validation-error and success states each (4k), keyboard and accessibility (an axe check where the repo already uses one), **both locales** rendering, and a route reached only through its real entry point (4k)
- **negative guarantees** ("exempt", "not blocked", "rejected on save"): a named test that pins each (4q)
- **observability**: a criterion that promises a log line, metric, span or notification names the test that asserts it (4f)

Assign each row to the **lowest layer that can prove it** (domain unit → use case with `InMemory` ports → controller/BFF → integration with the real database → E2E), and for every new E2E row name the existing E2E of the same route and say why the new one is not a `test.step` of it (4q). A row with no layer, no spec file or no failing-if-removed answer is incomplete. The table is the story's **test plan**: Step 7 turns it into the named `Acceptance criteria — technical` bullets.

For every **new** integration, component or Playwright spec the plan names, state its tier (and its areas for Playwright) as `docs/TEST_CATALOG.md` defines them, so the user sees the classification before any code. A `critical` one also names the harm it guards and why no existing `critical` spec covers it (`docs/TEST_CATALOG.md` § The rule for a new spec).

### 4w. Project-invariants walk (the rules CI or review would otherwise find later)

Walk `CLAUDE.md` §2 (multi-tenancy invariants 1–11), §5 (state machine) and §8 (anti-patterns) once against the story and list **only the items the story actually touches**, each with the one-line reason it applies and where the story handles it (or that it does not: a **RISK**). Close with one line naming the groups that do not apply, so a silent skip is distinguishable from a considered one. Items the earlier sections already raised are referenced, not repeated. Typical triggers: a new query or table (1, 2, 4), a new event or consumer (3, 9, 4d), an actor-scoped read (5, 6, 11), a new route (4h), a new error code (4m), a new `DomainEvent` (its `<Context>AuditLogHandler` line, 4l), a Billing-dependent surface (`docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement), a new `tenants.settings` key (4i), a feature flag (4l) and what the code does when it is off, a user-supplied `LIKE` term (`escapeLikePattern`), a hardcoded locale string.

---

## Step 5 — Build the draft

Compile everything Steps 0–4 found into one **draft**, written to a file in the session scratchpad (`<scratchpad>/story-discovery/<story-id>/draft.md`; `mktemp -d` when no scratchpad is named). **Do not print it to the user yet**: Step 5b sends it to the independent reviewer first, and Step 5d prints the version that survives. Before writing it, walk the rows of `docs/STORY_SCHEMA.md` § Draft readiness gate: the Claims row covers every recommendation, and the Existing data row covers already-open pages and old clients. The draft has these parts, in this order:

Start with a **Story scope summary** — a quick mental model for the agent before listing findings:

```
## Story Discovery — <story-id>: <title>

### Scope summary
- **Layers:** <backend | BFF | frontend | full-stack>
- **Core pattern:** <e.g. "new use case + BFF endpoint" / "new React component consuming existing BFF route">
- **Upstream deps:** <N> stories (<list with status>)
- **Migration required:** yes / no
- **i18n keys required:** yes / no
- **Feature flag:** yes (`FEATURE_FLAG_XYZ`) / no
- **Devops PR sequence:** N/A / <N> PRs (<one-line summary — e.g. "1: topic+scheduler job+app code (infra-app-mix-ok); 2: Foundation apply dispatch (no PR) + IAM-policy check">)
```

Then the **Design review** (§4o2), one block per new component the story adds (a story that adds none writes `Design review: n/a — no new component`):

```
### Design review
- **<component>** — candidates: (A) <reuse/extend existing> · (B) <new> · recommended: <A|B> because <reason>
  - Port / adapters: <port> → <adapter shipped> · second adapter would be <x> · provided by <file/token>
  - Reuse check: grepped <where>; <duplicate found → extracted / copy justified>
  - Likely next changes: (1) <change> → <N files: …> · (2) <change> → <N files: …>
  - Load: <n/a — not a hot path | per-request cost, caps, per-instance vs shared, timeout + fail-open/closed, fan-out>
```

Then list findings:


```
### Blockers (resolve before writing any code)
1. [DOC-PATH] `docs/DOMAIN_EVENTS.md §BookingRescheduled` — section not found
2. [SYMBOL] `booking.reschedule()` — no match in apps/ — M07-S03 may be incomplete
3. [DEP] Story `M09-S02` is a dependency and is not yet marked Done

### Risks (could cause rework mid-story)
1. [COVERAGE] No tenant-isolation acceptance criterion — CI gate will require one
2. [API] BFF routing for shared PATCH endpoint not described — ambiguous which use case is called
3. [JOURNEY] No prototype reference found for this frontend story — UX wasn't validated before the story was written
4. [I18N] Story implies new UI copy but doesn't name i18n keys
5. [MIGRATION] New entity detected — verify `integration-global-setup.ts` is updated in same commit
6. [WORKAROUND] AC #3 suppresses a lint warning instead of fixing the underlying type error — root-cause fix looks available
7a. [DESIGN] Story builds a concrete in-process cache; no port, so a Redis adapter would change every caller — put it behind a port and provide it by token
7. [PATTERN] Story proposes a new Port+Adapter for booking→loyalty reads; `infrastructure/cross-context/` already has one — extend it instead
8. [STALE-SWEEP] Story replaces the legacy invite-link format but doesn't mention checking `docs/*.md`/`.claude/commands/**` for references to the old one

### Confirmations (assumed settled — each cites its evidence)
1. APPROVED → CANCELLED transition is valid per state machine ✓ (CLAUDE.md §5)
2. `cancellation_window_hours` key exists ✓ (docs/TENANTS_SETTINGS_SCHEMA.md § Booking settings)
3. PATCH /v1/bookings/:id/cancel endpoint created in M09-S01 — this story reuses it ✓ (apps/backend/src/contexts/booking/infrastructure/booking.controller.ts:88)
4. "Tentar novamente" retry-button copy matches `01e-submit-error.html` exactly ✓ (journeys/customer/prototypes/…/01e-submit-error.html:42)
```

Then the parts the later steps depend on:

```
### Related files (4u)
| Path | create / modify / verify-only | Why | Evidence |

### Test plan (4v)
| AC / UC flow | Scenario | Layer | Spec file | Fails if the production line is removed because |

### Planned questions (only what a human must decide)
1. [DESIGN|PATTERN|BUSINESS|RISK] <question> — options: A <…> / B <…> — recommended: <A|B> because <evidence> — source searched: <where>

### Not verified
- <what could not be checked, and why>

### Proposed contract (Step 7 writes this into the story)
Pattern + force · decisions made so far · locked file list · named test plan · out of scope
```

A "Planned question" is only a question if the repo cannot answer it: a document, the code, a precedent or a decision already in the story settles most of them, and those go under Confirmations with their evidence, not to the user. A question names what was searched.

If the draft has zero blockers, risks and planned questions, it still goes to Step 5b: the reviewer may find a missing file or scenario, and Step 7 still persists the contract.

---

## Step 5b — Independent review (before the user sees anything)

Dispatch the independent review of the draft: `/story-discovery-review`, run through `/external-review` (`.claude/commands/external-review.md` decides who reviews and defines the call, every outcome and the fallback; this step does not restate any of that).

```bash
bash scripts/external-review.sh dispatch --kind story-discovery-review --id <story-id> \
     --cwd "$(git rev-parse --show-toplevel)" \
     --draft <scratchpad>/story-discovery/<story-id>/draft.md \
     --out <scratchpad>/story-discovery/<story-id>/review-r1.md --wait --round 1
```

It takes minutes: run it in the background and carry on with nothing else that depends on it (a notification arrives when it ends; never end the turn waiting without a background task armed). Then:

- **Exit 0 and the report ends with a `VERDICT:` line** → rework (Step 5c). With `--wait` the script prints two status lines (`STARTED` when the launch is verified, then the final outcome): read the **last** one; the exit code is the final status.
- **A report with no `VERDICT:` line** is incomplete (the reviewer could not do the job): treat like a failed review.
- **Any other outcome** (limit, update, sign-in, binary missing, failure, timeout) → follow `/external-review` (it defines the fallback and when the user must be told). Whatever report that produces goes through Step 5c like any other, and the contract records who reviewed and, for a fallback, why. If no review could be obtained at all, stop and tell the user: do not present an unreviewed draft as reviewed.
- The user may waive the review ("skip the review"). Record `independent review: skipped at the user's request`. Never skip it on your own, for a small story included.

## Step 5c — Rework from the review

A review is evidence to check, not an order. For **each** finding and each `DROP`/`ADD` question suggestion:

1. **Re-verify it yourself** against the code or doc it cites. Do not accept or reject a finding you have not opened.
2. **Accept** it: change the draft (the file list, the scenario table, the design, the question list) and note `reviewer-accepted` next to the change. **Reject** it only with evidence (a doc, a `file:line`, a precedent), written in one line. Never drop a finding silently.
3. A **DROP** moves the question to Confirmations with the evidence that answers it; an **ADD** becomes a planned question.
4. A design or business point on which author and reviewer still disagree **after both checked the evidence** is not settled by either: it goes to the user as `Reviewer disagrees`, both positions and the evidence for each, your recommendation first. The user has the last word on design and business; the review never overrides them and never silently loses.

Run a second review round (`--round 2`, same call, only the changed parts named in the prompt through `--extra-file`) **only** when round 1 returned `CHANGES_REQUESTED` and the rework changed a design, the pattern, the file list or the test plan in a way the reviewer has not seen. Two rounds is the ceiling **before the user sees anything**: what is still contested after round 2 goes to the user as `Reviewer disagrees`, as above. Do not loop to force an `APPROVE`. The one further review that Step 6 allows, after the user's answers changed a design or test decision, is separate from this ceiling, covers only what those answers changed, runs once, and is not repeated: the user's decision is final, so anything the reviewer still disputes there is recorded in the contract as `reviewer disagrees, user decided`.

## Step 5d — What the user sees

Print, in this order: the Scope summary; the Design review; **Blockers**, **Risks**; a compact **Settled by evidence** list (one line each: the question, the answer, where it came from, `author` or `reviewer-accepted`) so the user can audit what was decided without them; **Reviewer disagrees** (if any); and **Not verified**. The Related files and Test plan tables are printed in full. Then Step 6 asks only the planned questions that remain.

If a fallback reviewer was used, or the review was skipped or could not run, say so on the first line of this output.

---

## Step 6 — Questions to the user

Only what survived Steps 5b–5c: a business rule, a trade-off between candidates that both survived review, a scope choice, or a point where the reviewer disagrees. Anything the repo or the review settled is already under "Settled by evidence" and is not asked again. Collect the questions and post them all at once in a single numbered list, grouped by theme, blockers (must resolve before starting) apart from risks (can proceed with a stated default). Each question names the options, the **recommended** one first with its evidence, and what was searched.

For a closed choice among two to four options (`[DESIGN]`, `[PATTERN]`, a threshold), prefer the `AskUserQuestion` tool, recommendation first and marked `(Recommended)`; use a plain numbered list for open questions.

```
## Questions before we start

Please answer all at once — I'll wait for one reply before proposing any doc changes.

**Event payload**
1. [BLOCKER] `BookingRescheduled` isn't in `docs/DOMAIN_EVENTS.md`. Should `data` carry `previousScheduledAt` + `newScheduledAt` + `rescheduledBy`? Or a different shape? (Searched: docs/DOMAIN_EVENTS.md, the booking aggregate, the sibling `BookingCancelled` payload.)

**BFF routing**
2. [RISK] The story says one `PATCH /v1/bookings/:id/reschedule` endpoint but doesn't say how the BFF picks the backend use case. JWT role only, or also a body flag? (Default assumption: JWT role — confirm or override.)

**Defaults**
3. [CONFIRMATION] I'm reading "cancellation_window_hours absent → fall back to 48h" as the intent. Correct, or should a missing setting be a hard error?

**Reviewer disagrees**
4. [DESIGN] The reviewer prefers extending `CustomerLoyaltyReader` (apps/backend/.../cross-context/customer-loyalty.reader.ts:12) over a new port; I prefer a new port because <evidence>. Which one?
```

Wait for the user's reply. An answer often opens a follow-up: ask it **once**, in one more round, and only for a question that changes the design, the test plan or the file list. What is still unanswered after that round becomes a **BLOCKER** in the verdict (Step 8), never a silent default.

**If the answers changed a design, the pattern, the file list or the test plan**, send those changes back for a short delta review (`--round` next, `--extra-file` naming what changed) before Step 7 writes them down, the same way as Step 5b/5c. If they only confirmed the recommendations, no further review is needed.

---

## Step 7 — Persist the contract and propose doc updates

> **DOCS ONLY.** This step updates `.md` files only — plan files and docs in `docs/`. Never touch `.ts`, `.js`, migration files, or any source/test/config file.

Step 7 has two parts, and both are written to `main` in one commit. Part A is **not optional and not conditional on a gap**: it runs for every story, including one with no blockers and no questions. The one exception: if a BLOCKER or a planned question is **still open after Step 6**, do not persist a contract that has holes in it: write only the 7b doc fixes the user approved, then go to Step 8 and answer NOT READY.

### 7a. Write the contract into the story

Everything the rest of the chain reads (see the top of this file) is persisted into the story's own block in its plan file (`plan/M0X-*.md` or `td/TDNN-*.md`), not left in the chat:

1. **Rewrite the `Acceptance criteria — technical` list in place** (`docs/STORY_SCHEMA.md` § Acceptance criteria — technical) with the named scenarios of the Step 4v test plan, one bullet per scenario under Unit / Integration / Tenant isolation / E2E, each naming its spec file. Replace the vague bullets; do not add a second list. This is the list `/implement-story` proves one by one and `/mark-done` traces to real tests.
2. **Replace `Files to create/modify`** with the locked list from Step 4u (create / modify / verify-only), including every file the story had omitted.
3. **Add one `**Resolved during story-discovery (<YYYY-MM-DD>):**` block** directly under the acceptance criteria (the heading `/pr-review` and `/mark-done` look for; real examples: `plan/M22-MULTIVERTICAL-SERVICE-AVAILABILITY.md`):

```
**Resolved during story-discovery (2026-12-01):**
- **Pattern:** <named pattern, or "none: plain composition"> — force: <the problem it removes here>
- **Decisions:** 1. <question> → <answer> (decided by: user | evidence <source> | reviewer-accepted); 2. …
- **Design review:** <one line per new component: port → adapter shipped · second adapter would be · provided by · likely next changes>
- **Out of scope / Non-goals:** <what a reviewer must not expect in this PR, and why>
- **Independent review:** <the reviewer `/external-review` reported, and the reason when it was a fallback | skipped at the user's request | not performed: reason> · <N round(s)> · <final VERDICT> · disagreements and how each was settled
- **Not verified:** <what discovery could not check, so the implementer checks it first>
```

Keep every entry specific enough that someone who never saw this chat can implement and review from it. Do not paste the whole draft: the story carries decisions and plans, not the discovery narrative.

### 7b. Propose doc updates

For every blocker or risk that a doc gap caused (missing event payload field, ambiguous criterion, wrong reference, missing consumer), propose a concrete doc fix. Show the exact content to add/change.

If resolving the gap would also require a **code change** (e.g. enriching an event class interface or updating an aggregate method), do NOT make the code change. Instead, include it in the readiness verdict under a dedicated section:

```
### Code changes required before implementation
- `booking-cancelled.event.ts` — add `scheduledAt`, `lineSummary`, `totalPrice` fields to interface
- `booking.aggregate.ts` — update `cancel()` to populate the new fields at emit time
These changes are outside the scope of story-discovery. Implement them on the feature branch before writing story code, or address them in a separate preparatory commit on main.
```

### 7c. Ask once, write, check, commit, push

Apply the §0 doc gate with **one** ask, not one per file: list every path from 7a and 7b with a one-line summary of each change, and ask "May I now update these files, then commit and push them to `main` together?" (the user may answer per file; honour it). Write only after an explicit yes. If the user says no to a change, note it and proceed with the current docs; declining 7a leaves the story without its contract, so say plainly that Step 8 cannot return READY without it.

**Once the approved edits are written, run `pnpm architecture-check` (judge it by its exit status and read the `file:line [detector]` lines), then commit and push them to `main` together** — the push hook runs it on a docs-only push, and a `§ heading` pointer in the new plan or doc text that matches no real heading (`doc-link-integrity`) rejects the push: cite the heading's full text, or none (M25-S20: "§ Tenant access enforcement item 1" failed the first push). Stage the specific files, never `git add -A`. **Run the push detached, per CLAUDE.md §0** (`nohup git push </dev/null >/tmp/push.log 2>&1 &`, wait on its PID; never `--no-verify`; never `pkill -f`): a foreground push held open by a tool call has been SIGKILLed mid-hook, and an exit status alone is not proof, so confirm with `git log origin/main -1` that the remote head moved. If the push is rejected because `main` moved, `git pull --rebase origin main` is for this unpushed docs-only commit only, then push again. Do this before Step 9's worktree decision. This is the default specifically to prevent the orphaned-edit trap described in the Worktree note below: `EnterWorktree`'s default `fresh` base ref branches from `origin/main`, so committed-and-pushed Step-7 edits are already present in a freshly created worktree, with nothing to reapply. If the user declines the commit or the push, the edit stays uncommitted in the main checkout — follow the Worktree note's fallback guidance instead.

**Worktree note:** Step-7 edits are committed and pushed to `main` immediately (above) specifically so the trap below doesn't happen. But if a push was declined, or a doc edit lands in the main checkout some other way (see the M18-S02 case below), it's real: `EnterWorktree`'s new worktree branches fresh from `origin/main`, and does **not** carry forward uncommitted — or committed-but-unpushed — changes sitting in the main checkout. An edit left in that state is silently orphaned unless reapplied inside the worktree (confirmed in M17-S32, 2026-07-19 — before this commit-and-push default existed — `docs/BFF_ARCHITECTURE.md` had to be rewritten a second time after `EnterWorktree`). If the edit is committed but unpushed in the main checkout, don't retype the content — cherry-pick that exact commit into the worktree (`git log` to find the SHA, `git cherry-pick <sha>`), then remove the stray commit from the main checkout (`git reset --hard origin/main` — destructive, confirm with the user first per the git safety protocol) so a later routine push from there can never publish a duplicate or divergent version. If the edit is uncommitted, redo it inside the worktree and discard the orphaned uncommitted copy per the note below instead — or defer either case to Step 9 entirely and make the edit from inside the worktree in the first place. **This isn't limited to Step 7** — the same trap applies to any plan-file doc edit made in the main checkout at any point before `EnterWorktree` is called and pushed, including drafting the story itself (M18-S02, 2026-07-28: the *entire* initial story draft was written to the main checkout before story-discovery even started; it landed on `origin/main` only because the user separately committed and pushed it directly — the PR branch itself still forked before that push and missed a later refinement, caught only when a cross-tool PR review flagged what looked like a code/spec mismatch).

**Once the edit is reapplied inside the worktree, discard the orphaned uncommitted copy left in the main checkout** (`git checkout -- <path>` / `git restore <path>`) — don't just leave it sitting there. An orphaned uncommitted doc edit has no owner and no expiration; anyone who later runs a routine commit in the main checkout can sweep it up and push it to `main` by mistake, creating a merge conflict with the worktree branch's own (by then further-diverged) version of the same file when the branch is later merged back. (M18-S05 precedent, 2026-07-31: the initial story draft was correctly reapplied inside the worktree per this same note, but the leftover copy in the main checkout was never discarded; it was later committed directly to `main` as `[chore] doc s05`, conflicting with the worktree branch's substantially-rewritten version of the same section when merging `origin/main` before opening the PR.)

**If the fix is `git merge origin/main` into the worktree branch** (per the M17-S15/S17 guidance below, for an already-committed main-side edit): this can fail with `fatal: refusing to merge unrelated histories`, even though the histories are genuinely related. `EnterWorktree` creates a **shallow clone** — the shared ancestor exists on the remote but isn't present locally, so git can't see it. Run `git fetch --unshallow origin` first (safe, non-destructive — it only fetches additional history) and retry the merge.

**Gitignored files are a sharper version of the same trap — they don't get orphaned, they don't exist at all.** A worktree only ever contains git-tracked content, so a gitignored file that exists in the main checkout (e.g. `docs/BOOTSTRAP_LOG.md`, an operator-local bootstrap/runbook log) is simply absent from a freshly-created worktree — `ls` on its expected path returns nothing, and there's no "reapply inside the worktree" option the way there is for a tracked doc, because there's nothing to copy from and no commit will ever carry it. Any edit to a gitignored file must be made directly in the main checkout's copy, regardless of which worktree the rest of the story's work happens in (confirmed in M17-S24, 2026-07-21 — the agent initially reasoned about this file as if normal worktree rules applied, and needed the user to point out it's gitignored before locating it correctly). Before editing any doc referenced by a story, check `git check-ignore -v <path>` if it doesn't show up where expected — don't assume a missing file means it needs creating.

---

## Step 8 — Readiness verdict

After all questions are answered and Step 7 is done (or declined), emit a final verdict. **READY requires all of these**, each checked now, not assumed:

1. **The contract is on `main`:** the story's block in the plan file carries the rewritten `Acceptance criteria — technical` (named scenarios with spec files), the locked `Files to create/modify` and the `Resolved during story-discovery` block, and `git log origin/main -1 -- <plan file>` shows the commit (Step 7c). Without it `/implement-story`, `/pre-pr`, `/pr-review` and `/mark-done` have nothing to check against: NOT READY.
2. **The independent review is on record:** performed (by the reviewer `/external-review` reported, fallback named) with its final `VERDICT`, or skipped at the user's request, or not performed with the reason. A review that returned `CHANGES_REQUESTED` with an accepted Critical or Important finding that the draft does not reflect: NOT READY.
3. **No planned question is still open,** and no `Reviewer disagrees` point is unanswered.
4. **The Design review block (§4o2) is printed** and every `[DESIGN]` question was answered or explicitly declined by the user; a story that adds a component and has no such block is not ready.
5. **No BLOCKER remains,** and nothing is silently defaulted: an unanswered question is a blocker, never a default.

Verdict:

```
## Readiness verdict

✅ READY — all blockers resolved.

What was clarified:
- BookingRescheduled payload: previousScheduledAt + newScheduledAt + rescheduledBy
- BFF routing: JWT role determines use case (STAFF|MANAGER → admin; CUSTOMER → customer)
- Missing cancellation_window_hours → default 48h
- Tenant-isolation criterion added to plan file

Contract: written to `plan/M09-….md` (commit <sha>, on origin/main) — N named test scenarios, M files locked
Independent review: Codex, 2 rounds, final VERDICT: APPROVE (1 finding accepted, 1 rejected with evidence)
Not verified: <list, or "none">
```

or:

```
## Readiness verdict

❌ NOT READY — N blocker(s) unresolved.

Remaining blockers:
- [SYMBOL] booking.reschedule() not found in codebase — fix dependency before starting

Do not start implementation until all blockers are cleared.
```

If NOT READY, stop here. Do not proceed to Step 9.

A ✅ READY verdict is the single authorization for the rest of the implementation workflow (CLAUDE.md §9) — commit, push, `/pre-pr`, PR, CI-fix, and bot-fix all proceed autonomously from here with no further per-step asks; only the final merge review and any stuck condition come back to the user.

---

## Step 9 — Working environment setup

Only reached when Step 8 verdict is ✅ READY.

Ask the user:

```
## Working environment

How do you want to work on this story?

1. **Worktree** — isolated copy of the repo under `.claude/worktrees/`. Safe for parallel work; requires cleanup after PR merge.
2. **Direct branch** — feature branch in the main working directory. Simpler; no cleanup needed.

Reply with `1` / `worktree` or `2` / `direct`.
```

Wait for reply, then:

**If worktree:**
- Use the `EnterWorktree` tool with branch name `feat/<story-id-lowercase>-<short-description>` (e.g. `feat/m09-s04-booking-reschedule`).
- With the project's `WorktreeCreate` hook active, the branch is named exactly as the name you passed, with the env files, history and dependencies already in place (`.claude/worktree-create.sh`), so no rename is needed. Without the hook, `EnterWorktree` names the branch `worktree-<name>` (a `/` in the name becomes `+`), not the name you passed. Rename it right away with `git branch -m feat/<story-id-lowercase>-<short-description>` so the pushed branch and the PR carry the intended name.
- After `EnterWorktree` completes, confirm the worktree path and branch to the user, and confirm the contract is in it: `grep -c "Resolved during story-discovery" <plan file>` inside the worktree must find this story's block (it was pushed in Step 7c, so a fresh worktree has it). If it is missing, the worktree forked before the push: `git fetch origin && git merge origin/main` (after `git fetch --unshallow origin` if the clone is shallow) before any code.
- Cleanup is automatic, not a reminder to the user: CLAUDE.md §9 Step 11 (mark-done) removes the worktree immediately afterward, no permission needed —
  ```bash
  git worktree remove .claude/worktrees/<name> --force
  git branch -D <branch-name>
  git fetch --prune origin
  ```
  Then verify with `git worktree list` and `ls .claude/worktrees/` — don't trust a success message alone.

**If direct branch:**
- Output the branch creation command for the user to run (CLAUDE.md §9 Steps 1–2; `/implement-story` verifies it afterwards):
  ```bash
  git checkout -b feat/M<N>-S<NN>-<short-description>
  ```
- Wait for the user to confirm before any code is written.

Either way, end with:
```
Ready. Next: run `/implement-story <ID>` — it verifies the branch, implements all files
from the story spec (§9 Steps 1–2), self-verifies, commits, pushes, and hands off to /pre-pr.
Start it as soon as the user confirms proceeding to implementation (CLAUDE.md §0).
This READY verdict already authorizes the rest of the chain (§9 Steps 3–9) —
commit, push, /pre-pr, PR, CI-fix, and bot-fix all proceed autonomously from
here with no further per-step asks. I'll come back to you only for the merge
review (§9 Step 10) or a stuck condition.
```
