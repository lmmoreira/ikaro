# TD63 — DOCUMENTATION-AUDIT-DRIFT

## Status

- **Type**: Technical Debt / Documentation accuracy
- **Priority**: High (incorrect booking, authentication and operational guidance can lead to incorrect changes or investigations)
- **Context**: Booking, Billing, authentication, notifications, API, operations and journeys
- **Created**: 2026-11-28
- **Discovered**: General documentation audit, initially against `ce729ffc8`; the checkout advanced to `26db0aef7` during the audit.
- **State**: ✅ Done — implemented and merged via PR #859 (2026-11-29); follow-ups TD65 and TD66 track the two code gaps. Discovery decisions were locked 2026-11-29 (see "Locked discovery decisions"). Findings re-verified read-only at `397b7e458` on 2026-11-29 (see "Verification at 397b7e458"); the three product decisions are now locked (see above).
- **Related**: `docs/STORY_SCHEMA.md`, `docs/USE_CASES.md`, `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/API_CONTRACTS.md`; `td/TD08-AUDIT-REMEDIATION-BACKLOG.md` tracks related cancellation-boundary test coverage, but does not resolve the cutoff decision.

## Problem

Documentation disagrees with current implementation and, in some cases, with other canonical documents. An agent relying on one affected section could use the wrong request shape, make an incorrect business-rule change, or follow stale operating instructions. The general audit began on `ce729ffc8` and the checkout changed during review. The list below preserves both verified findings and leads requiring another check. It is not a claim that every document or every finding was revalidated on the later commit.

## Chosen approach

The user requested one documentation-remediation story. Recheck each item against the then-current code, tests, documented decisions and milestone status before editing. Update all affected canonical descriptions together. Preserve useful rationale and historical context. Where a product rule conflicts with implementation, establish the intended rule in story discovery and record the decision before changing the description. If the decision requires an implementation change, identify and track that work separately rather than silently describing the existing implementation as the intended behavior. Do not assume that all present code is authoritative for product behavior.

### TD63-S0 — Resolve the general documentation audit findings ✅ Done

**Agent:** fullstack-ts
**Complexity:** L
**Docs to load:** `docs/STORY_SCHEMA.md`; `docs/USE_CASES.md` affected UC sections; `docs/BUSINESS_LOGIC_REFERENCE.md` booking and signup sections; `docs/API_CONTRACTS.md` auth, booking and billing sections; `docs/TENANTS_SETTINGS_SCHEMA.md` booking settings; `docs/DOMAIN_MODEL.md` Booking; `docs/DOMAIN_EVENTS.md` BookingCompleted; `docs/DATABASE_SCHEMA.md` Booking; `docs/BFF_ARCHITECTURE.md`; `docs/CI_TRAPS.md`; `journeys/README.md` for any journey edit.
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies (documentation and request-example edits only)
**Verification plan:** `pnpm architecture-check` (doc-link-integrity) and `git diff --check`; every edited `.http` request validated against `WebOnlyGuard` (global `APP_GUARD`, requires `X-Web-Internal-Key` except `@BypassWebOnlyGuard()` health routes) and the BFF DTOs; prototype links re-scanned mechanically; one source-backed resolution per checklist item recorded in the PR body.
**Stale-sweep:** the story edits `journeys/customer/prototypes/reservar-aula/dev-notes.md`; also check `journeys/customer/reservar-aula.md` for `❓ GAP` status drift in the same commit.
**Discovered:** 2026-11-28, general docs audit

**Description:**

Resolve each item below against the current checkout, recording the evidence and resolution for every item in the PR. Line numbers identify the audited snapshot and may move. A finding can already have been fixed by intervening work; verify it and record the existing evidence instead of reintroducing stale wording. The audit was static and did not exercise production services.

**Locked discovery decisions (2026-11-29):**

- [ ] **One-off approval policy — intended rule: `AUTO_CONFIRM` in settings creates an `APPROVED` one-off booking.** Today `Booking.requestBooking` always creates `PENDING` and only the recurring path honors the approval mode. Docs (UC-055/056, M23 customer/guest booking use cases) describe the intended rule and state the current behavior as a known gap, citing the follow-up TD (TD65: investigate, then stories). No code change in this story.
- [ ] **Hold duration — 30 is a floor.** Document: hold = longest configured `manualHoldMinutes` among the booking's services, never below 30 (`resolveHoldExpiresAt`); check and state the recurring-schedule behavior from its own code. Validation accepting values below 30 is noted as a fact; tightening it is optional and out of scope.
- [ ] **Cancellation boundary — strict.** Customer cancellation is allowed while `now < scheduledAt − cancellationWindowHours`; the exact cutoff instant is not cancellable. Align UC-007 wording and examples to `Booking.isEligibleForCancellation` and `booking-sections.ts`. No code change.
- **Shape:** one story, one PR. Code gaps are recorded as separate follow-up TDs, not fixed here: TD65 (one-off `AUTO_CONFIRM`, created) and TD66 (created) for the unread `Service.bookingPolicy.cancellationWindowHoursOverride` (editable in `PolicyConfirmationAndWindowCards.tsx` and saved by `update-service-booking-policy.use-case.ts`, but the customer-cancel path takes only the tenant window from the controller; the reschedule path does read its own override).

**Documentation fixes and checks:**

- [ ] **Staff login and switch.** `.copilot/context.md` §2 invariant 6 describes a login-time selection token. `docs/TENANT_ISOLATION_STRATEGY.md` and `docs/USE_CASES.md` UC-022 describe tenant-specific OAuth and a post-login switch, corroborated by `apps/bff/src/features/auth/auth-staff-login.flow.ts` and `auth.controller.ts`. Update the context's sequence while retaining the multi-tenant uniqueness invariant. In `docs/API_CONTRACTS.md` Auth Flow, specify `POST /auth/switch-staff-tenant` takes `{ staffId: uuid }`; customer `switch-tenant` takes `{ targetTenantId: uuid }`, as verified in `apps/bff/src/features/auth/dtos/`. UC-022 also promises a `tenantSlug` on every error redirect, while missing/unknown-tenant paths can omit it. Qualify the guarantee against the current flow.
- [ ] **Cancellation settings.** (Verified: `0` does not disable cancellation; the window gates only `APPROVED` customer cancels and is read live from current settings; `cancellationWindowHoursOverride` is not read by the customer-cancel path, so describe it as not yet effective.) `docs/TENANTS_SETTINGS_SCHEMA.md` says `cancellationWindowHours = 0` disables customer cancellation and all settings changes affect future bookings only. Compare `Booking.cancellableUntil`/`canCancel` and `apps/backend/src/contexts/booking/infrastructure/controllers/booking-completion.controller.ts`, which passes current settings for an existing booking. Explain zero and the scope of current versus snapshotted settings precisely, checking other settings before making a general statement.
- [ ] **Booking amounts.** `docs/DOMAIN_MODEL.md` Booking, `docs/DOMAIN_EVENTS.md` BookingCompleted, `docs/DATABASE_SCHEMA.md` bookings and UC-009 step 9 state that `totalActualPrice` is the sum of line charges. `Booking` completion deducts `discountByPoints.amountDeducted` from that sum. Describe gross line sums and net cached/event total consistently, including zero-discount and pre-completion cases; retain the loyalty shortfall behavior documented by UC-009.
- [ ] **Expiry and cancellation statuses.** UC-003 A1b says the expiry job cancels both `PENDING` and `INFO_REQUESTED`; `ExpireBookingHoldsJob.isStillExpired` only expires `PENDING`, while UC-005 A4 explains that `INFO_REQUESTED` keeps its hold. Correct the job consequence without removing the approval refusal rule. UC-008's precondition includes `INFO_REQUESTED` but its cancellation transition omits it; compare `Booking.cancel` and align. UC-006's past-booking list omits `NO_SHOW`, which `apps/web/features/customer/booking-sections.ts` includes.
- [ ] **Availability description.** UC-011's pseudocode checks only approved bookings and says guests cannot choose a resource. Compare the current booking form, availability API and `typeorm-booking-availability.adapter.ts`, which reads `HOLD` and `COMMITTED` occupancy. Describe the tenant-wide and resource-scoped cases without erasing their distinct behavior.
- [ ] **Completion and reminder notifications.** UC-009 promises a completion summary email, including for guests. `docs/DOMAIN_EVENTS.md` BookingCompleted says there is no Notification consumer and guests receive no completion email. Check the live subscription catalog and handlers, then describe what actually happens and track any desired missing feature separately. UC-018 A2 says every active staff member receives a daily schedule; `SendAdminDailyScheduleReminderNotificationUseCase` obtains manager emails. UC-016b A3 says deduplication checks `notification_logs`; check `BaseNotificationUseCase` and describe the shared inbox claim using the correct event and consumer key.
- [ ] **Booking routes and public service detail.** The M23 customer/guest appointment use cases list `POST /bookings` for both actors. Verify `apps/bff/src/features/booking/bookings.controller.ts` and `apps/web/features/booking/api/public.ts`, then list both guest and authenticated routes with their scopes. UC-109 reverses the BFF `/v1` and backend path prefixes; reconcile it with `docs/API_CONTRACTS.md` and both service `.http` files.
- [ ] **BFF transport and examples.** `docs/API_CONTRACTS.md` base URLs name direct BFF hosts while its webhook section and `docs/BFF_ARCHITECTURE.md` describe the web same-origin `/v1` gateway. The BFF architecture's tenant-header banner says the browser does not send `X-Tenant-Slug`, but `apps/web/features/booking/api/public.ts` sends it and public service handling reads it. Clarify browser, gateway and internal direct-BFF paths. The audited REST Client collection contained 413 of 431 direct non-health `{{bffUrl}}` requests without `X-Web-Internal-Key`, across 25 files; recount and verify guard/exemptions before correcting executable examples. `apps/bff/http/auth/auth.http` also directs OAuth browser traffic to port 3002 while local gateway documentation uses port 3000. Check whether a `GET /auth/session` request example is appropriate and add it if absent. `.http` edits are a separately authorized deliverable of this story; avoid changing runtime guards merely to make examples pass.
- [ ] **Signup handoff and release.** UC-127 says the endpoint returns an account-created page; `apps/bff/src/features/platform/signup.public.controller.ts` returns HTTP 201 JSON with `tenantSlug` and `nextPath`, sets a resend credential, and the page has its own story. `docs/BUSINESS_LOGIC_REFERENCE.md` says a reservation is released after validation or reservation failure; `apps/bff/src/features/platform/signup.service.ts` validates and reserves before entering the provisioning catch and only releases a received registration ID on a definitive provisioning refusal. Reconcile the contract, error handling and current resend/page status without weakening the ambiguous-timeout rule.
- [ ] **Billing status inventories.** Recheck `docs/USE_CASES.md` Billing introduction and UC-117/UC-136 index rows, `docs/BOUNDED_CONTEXTS.md`, `docs/REPOSITORY_STRUCTURE.md`, `docs/BFF_ARCHITECTURE.md` route table and `docs/BUSINESS_LOGIC_REFERENCE.md` closing overview. They have described charge flows, manager reads or routes as planned after portions shipped. Derive the current set from billing controllers, use cases and M26 story statuses, including changes merged after `ce729ffc8`; distinguish shipped read/API slices, planned actions, and planned UI. `docs/RUNBOOKS.md` Billing banner says no jobs exist, although `cron-billing.controller.ts` has trigger routes and Terraform declares schedules. Identify shipped triggers and schedules separately from pending alerting, purge and deployment/live-state verification.
- [ ] **Delivery and operating instructions.** `docs/GITHUB_WORKFLOWS_GUIDELINES.md` says always rebase before pushing, conflicting with `.copilot/context.md` §9 and `docs/CI_TRAPS.md` for already-pushed/reviewed branches. Clarify by branch state. `docs/INFRASTRUCTURE_SETUP.md` says all browser verification requires approval, while the context permits the documented worktree Playwright workflow. `docs/RELEASE_LIFECYCLE_OPERATIONS.md` describes all runtime config as Secret Manager and describes the release flow without the pre-PR gate; verify Terraform environment variables and secret references and align the workflow with `.copilot/context.md`. Also verify its production smoke-check description and the workflow guide's statement that every merge deploys staging against workflow triggers and optional smoke inputs.
- [ ] **Journey and prototype handoffs.** `journeys/customer/prototypes/reservar-aula/dev-notes.md` names a class-session listing path that differs from the planned M24 contract and story. Verify the authoritative planned route before correcting it. `docs/discovery/multivertical-booking/prototype/customer-reservaraula-02b-dropin-lotada.html` links to missing `02-dropin-confirmar.html`; inspect the intended confirmation screen and query parameter. `docs/discovery/tenant-billing/prototype/index.html` links to missing `08e-plan-readonly-suspended.html`; verify the promoted recovery-plan screen and update the link and label only if it represents the same scenario. Preserve draft status and design decisions. Follow `journeys/README.md` and the context's journey workflow when applicable.
- [ ] **Historical handoffs and remaining audit leads.** Recheck `plan/M03-AUTHENTICATION_IMPLEMENTATION_DETAILS_IA.md` for stale staff login/token guidance and `plan/M01-CI-QUALITY-GATES_IMPLEMENTATION_DETAILS_IA.md` for workflow/Sonar references against current files. Identify historical facts as such rather than rewriting history. Check the documented booking-completion email, billing implementation status and customer information-completion prompt (phone and address) for status changes since the audit. (The `billing-seed.ts` lead was verified as a planned M26-S35 deliverable, not a missing file; no fix needed.) Confirm every proposed fix with source and check the owning milestone before declaring a feature absent.

**Backend use case steps:** none — documentation and request examples only; product/code discrepancies are decisions and separately tracked implementation follow-ups.
**Backend HTTP surface:** no new endpoint; document and verify existing routes.
**BFF endpoint spec:** no new endpoint; correct the existing contracts and examples listed above.
**Prototype references:** `journeys/customer/prototypes/reservar-aula/`, `docs/discovery/multivertical-booking/prototype/`, `docs/discovery/tenant-billing/prototype/`.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `.copilot/context.md` (write the real file, not its symlinks)
- `docs/USE_CASES.md`, `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/API_CONTRACTS.md`, `docs/TENANTS_SETTINGS_SCHEMA.md`, `docs/DOMAIN_MODEL.md`, `docs/DOMAIN_EVENTS.md`, `docs/DATABASE_SCHEMA.md`, `docs/BFF_ARCHITECTURE.md`, `docs/BOUNDED_CONTEXTS.md`, `docs/REPOSITORY_STRUCTURE.md`, `docs/RUNBOOKS.md`, `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/INFRASTRUCTURE_SETUP.md`, `docs/RELEASE_LIFECYCLE_OPERATIONS.md`
- `apps/bff/http/` existing affected request files, including `apps/bff/http/auth/auth.http`, only where verification establishes a correction is needed
- `journeys/customer/prototypes/reservar-aula/dev-notes.md`, `docs/discovery/multivertical-booking/prototype/customer-reservaraula-02b-dropin-lotada.html`, `docs/discovery/tenant-billing/prototype/index.html`, if the corresponding findings still hold
- `plan/M03-AUTHENTICATION_IMPLEMENTATION_DETAILS_IA.md`, `plan/M01-CI-QUALITY-GATES_IMPLEMENTATION_DETAILS_IA.md`, only where clarification of a current handoff is warranted
- Additional existing affected docs identified by the current-head recheck, recorded explicitly during discovery.

**Acceptance criteria — product:**
- [ ] Every checklist item has a source-backed resolution in the PR, including already-fixed items and any product decisions or separately tracked implementation defects.
- [ ] A reader can determine actual booking, authentication, notification and billing behavior, with future work clearly identified.
- [ ] Operational instructions reflect the configured workflow and identify checks that require live verification.

**Acceptance criteria — technical:**
- Unit: none for prose and request-example changes; if discovery authorizes code changes, create a separate implementation story with a concrete test plan.
- Integration: none for this documentation story.
- Tenant isolation: verify the staff login and tenant header descriptions against the actual guards and DTOs; no new tenant-data behavior.
- E2E: none; inspect prototype links and destinations mechanically.
- [ ] Re-run targeted source comparisons and document-link/orientation checks against the final checkout; validate each changed request example's URL, headers and authentication against the current guards.
- [ ] Run the repo's applicable documentation checks and `git diff --check`; record commands and results. Code coverage and TypeScript/lint gates apply if executable code changes are separately authorized.
- [ ] Recheck every changed claim and cross-reference, including both locale-independent product rules and pending milestone status. Preserve historical context and avoid unverified deletion.

## Self-dry-run findings

## Verification at 397b7e458

Read-only recheck on 2026-11-29 (static; no edits, no live services). This section is verification only; the decisions it left open were locked in story discovery (see "Locked discovery decisions"). Verdicts: REAL / PARTLY / ALREADY FIXED / FALSE.

**Product decisions (code confirmed, rule still undecided)**
- One-off approval: REAL. `requestBooking` yields `PENDING`; only recurring terms and reschedule create `APPROVED` directly.
- Hold duration: REAL. `resolveHoldExpiresAt` takes the max of `manualHoldMinutes ?? 30`; validation accepts any positive int, so 30 is a default, not enforced as a floor.
- Cancellation boundary: REAL. `isEligibleForCancellation` is `Date.now() < cutoff` (strict), UC-007 says `≥`.

**Documentation fixes**
- Staff login and switch: REAL. Context §2 invariant 6 still describes a selection token; `TENANT_ISOLATION_STRATEGY.md` says none exists. `API_CONTRACTS.md` ~137 should say `{ staffId }`. `tenantSlug` on error redirects: PARTLY (omitted for `tenant-not-found` and `no-tenant`).
- Cancellation settings: REAL, and wider than stated. `cancellationWindowHours = 0` does **not** disable self-cancellation (allowed until start); the window gates only `APPROVED` customer cancels; it is read live from current tenant settings, so changes affect existing bookings. Not yet audited: the other settings the "future bookings only" sentence covers, and the service-level `cancellationWindowHoursOverride`.
- Booking amounts: REAL. `totalActualPrice` is net of `discountByPoints` (`applyActualPrices`); DOMAIN_MODEL (3 places), DOMAIN_EVENTS:199, DATABASE_SCHEMA:321 and UC-009 say plain line sum.
- Expiry and cancellation statuses: REAL (all three: UC-003 A1b, UC-008 step 5, UC-006 Past list).
- Availability: REAL. Adapter reads `HOLD`/`COMMITTED` occupancy, so a `PENDING` hold blocks. "Guests cannot choose a resource" is unconfirmed.
- Notifications: REAL for UC-009 completion email (no Notification consumer; guests get nothing; DOMAIN_EVENTS already correct), UC-018 A2 (managers only) and UC-016b A3 (inbox claim on `(eventId, consumerName)`). PointsExpiringSoon consumer name not checked.
- Booking routes: REAL. Guest `POST /bookings`, customer `POST /bookings/authenticated`, plus `POST /bookings/staff`. UC-109 prefixes reversed: BFF `/v1/public/services/by-slug/...`, backend `/services/by-slug/...`.
- BFF transport: REAL. Base URLs and Bearer wording in `API_CONTRACTS.md` 18-26 describe internal direct hosts as public. Tenant-header banner overbroad: public/guest booking calls do send `X-Tenant-Slug`.
- `.http` examples: PARTLY. Counts drifted to 446 requests in 28 files (not 413/431); 25 files lack `X-Web-Internal-Key`, only 3 include it; `WebOnlyGuard` is global and exempts only health. `auth.http` uses port 3002 for browser OAuth (gateway is 3000). `GET /auth/session` example missing.
- Signup: REAL. Endpoint returns 201 JSON `{ tenantSlug, nextPath }`; account-created page not found under `apps/web` (M26 story not opened). Release only on a definitive 4xx provisioning refusal; validate/reserve failures have nothing to release.
- Billing inventories: PARTLY. REAL: UC-117/UC-136 index rows, BOUNDED_CONTEXTS:331, REPOSITORY_STRUCTURE 14/53/118, RUNBOOKS banner (six cron routes and six paused Terraform Scheduler jobs exist). ALREADY FIXED: USE_CASES Billing intro, BOUNDED_CONTEXTS 141/855, BFF route table. FALSE: REPOSITORY_STRUCTURE:169 (manager page still planned). PARTLY: BUSINESS_LOGIC_REFERENCE closing overview omits payment and identity.
- Delivery and operating docs: REAL for GITHUB_WORKFLOWS_GUIDELINES:22 (rebase), INFRASTRUCTURE_SETUP:68 (overbroad approval), RELEASE_LIFECYCLE_OPERATIONS Secret Manager claim and missing pre-PR gate. PARTLY: "every merge deploys staging" ignores the path filter and manual dispatch; production smoke omits two health checks and the runtime-env check.
- Journeys: REAL for the `reservar-aula/dev-notes.md` route (contract is `GET /class-sessions?serviceId=&from=`; `/class-types` and `/recurring-slots` need M24 S17/S19 check), the `02-dropin-confirmar.html` link (real file `customer-reservaraula-03-dropin-confirmar.html`) and the `08e-plan-readonly-suspended.html` link (promoted `08e-plan-suspended-choose.html`; label no longer "read-only"). No other broken links in the three prototype dirs.
- Historical handoffs: PARTLY. M03 UC-022 flow and JWT payload stale; M01 SonarCloud job moved to `pr-tests.yml`, `lcov.reportPaths` lists 1 of 7 paths. UC-021 A3 still phone-only (component ships phone + address); M13-S14 component path stale.

**Method caveat:** verdicts come from four read-only agent sweeps, not a manual line-by-line pass; story discovery should re-spot-check before editing.

The audit identified three product decisions, recorded above for story discovery. The earlier audit did not finish a complete current-HEAD sweep after the checkout advanced, so this story requires a fresh verification of each item and does not assert a clean baseline. No code, product behavior or live infrastructure change is authorized by this TD draft alone.
