# TD85 — LOYALTY-EXPIRY-WARNING-SETTINGS

## Status
- **Type**: Technical Debt / Unwired tenant settings (Loyalty)
- **Priority**: Medium (a manager can change two settings that do nothing, and the warning e-mail can promise points the customer no longer has)
- **Context**: Loyalty context (job, port, adapter, new table), settings copy in `packages/i18n`
- **Created**: 2027-01-01
- **Discovered**: docs audit after TD78-S15b
- **State**: Pending
- **Related**: plan/M11-NOTIFICATIONS-CRON.md M11-S06 (required `expiryWarningDays` on the port; never done), UC-016b, TD60 (same job)

## Problem
`settings.loyalty.expiryWarningDays` and `enableNotifications` are editable in Configurações > Fidelidade (`SettingsLoyaltySection.tsx:84-101`) and saved, but nothing reads them. `notify-expiring-points.job.ts:24` uses a fixed 7 days; `ILoyaltyPlatformPort` does not expose either setting. Found in the same job while tracing:
- The warning sums `LoyaltyEntry.points` only (`findExpiringSoon`). A redemption decrements the balance, never the entry, so a customer is warned about points already spent, even with a zero balance. `ExpirePointsJob` caps at the balance; the warning does not.
- The job checks neither the `LOYALTY` entitlement nor suspension (only purge). The handler drops a suspended tenant's e-mail.

Reading the setting alone is not enough: with a weekly run and a window `[now, now+N]`, N<7 never warns some points and N>7 warns the same points again (the dedup key holds the run date).

Need check: real defect with file evidence; cost is one table and one job change; no lint or doc layer can cover it; the existing balance cap and `balance_expiry_log` pattern are reused.

## Chosen approach (decided by the owner, 2027-01-01, at TD drafting; not yet run through story-discovery)
Keep the weekly cron. The window becomes `[now, now + N + 7 days]` and each warned entry is marked, so no entry is warned twice. In regular weekly runs a warning goes out N to N+7 days ahead. It is a best effort, not a guarantee: the lead is shorter for entries that appear late or after N is raised, and an entry that expires during a missed run, a switched-off period or a suspension is never warned. The mark means "warning queued", not "e-mail delivered": a missing customer or template, or a suspension after the run, drops it for good.

Rejected: daily cron with window `[now, now+N]` and the same mark: exact lead time, but a customer who books often gets an e-mail on many consecutive days, and it needs a Terraform change and a deploy ordering (daily cron on the old code would send daily). Rejected: wiring N into today's window: misses and repeats, as above.

## Stories

### Story 0 — The expiry warning honours the tenant's settings

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-016b; `docs/ENGINEERING_RULES_BACKEND.md` § Adding a cron-published event, § Transactions, § Migration backfills; `docs/DATABASE_SCHEMA.md` § Schema: loyalty; `docs/TENANTS_SETTINGS_SCHEMA.md` (loyalty keys)
**Dependencies:** none
**Pattern:** plain composition; a processed-marker table like `balance_expiry_log`.

**Description:** `ILoyaltyPlatformPort.getLoyaltySettings` also returns `expiryWarningDays` and `enableNotifications`. The job reads unmarked entries expiring within the largest horizon (90+7 days) and applies each tenant's `now + expiryWarningDays + 7`. Then, per customer, in one transaction (the `ExpirePointsJob` precedent, `expire-points.job.ts:132-150`, LOCK_CATALOG H7): lock the balance row with `findByCustomerForUpdate`, re-read which entries are still unmarked, compute `amount = min(their sum, max(0, balance - points of marked entries not yet expired))` (expiry takes the earliest points first, so what was already warned is not counted again), and if `amount` is at least `notificationMinPoints` and above zero, insert the marks and publish one `PointsExpiringSoon`. Otherwise nothing is marked. The command's dedup key changes from the run date to the smallest marked entry id (`PointsExpiringSoon:{tenant}:{customer}:{entryId}`): an entry is marked once, so the key cannot collide, whereas the date key would silently drop a second same-day warning while its marks committed (`typeorm-outbox.repository.ts` `ON CONFLICT DO NOTHING`). The balance is true at the time of queueing; a redemption afterwards is not reflected. A tenant with the switch off, suspended, without `LOYALTY` or purging is skipped without marks; a failed access read fails the run. This job stays outside `TenantJobRunner`. The switch affects only this warning. New table `loyalty.expiry_warning_log (tenant_id, entry_id, warned_at)`, primary key `(tenant_id, entry_id)`, foreign key `(tenant_id, entry_id)` to `loyalty_entries (tenant_id, id)`, which needs a new unique index on that pair. It is a plain `CREATE UNIQUE INDEX` in the normal migration run (`CONCURRENTLY` cannot run in it): writes to `loyalty_entries` wait while it builds, accepted because there is no production database yet and staging is small, as in `1748400000013`. A warning run that started before a tenant purge can insert a mark while the purge runs, so the purge's restart-on-conflict check (`isLateExpiryLogConflict`, `purge-loyalty-tenant-data.use-case.ts`) also covers the new foreign key. The table is purged before `loyalty_entries`. No backfill: a customer warned the Monday before deploy, or by an old instance during the rolling deploy, may be warned once more. The switch, suspension and entitlement are checked when the warning is queued; a warning already queued is still sent, except that the consumer already drops it for a suspended tenant. The e-mail text comes from the locale files at send time (`localizeTemplates`), so no stored template needs migrating.

**Backend use case steps:** as above (job).
**Backend HTTP surface:** reuses `POST /cron/loyalty-expiry-warning`.
**BFF endpoint spec:** none.
**Prototype references:** `journeys/manager/prototypes/configuracoes/01-settings-form.html` (factual copy sync: labels and `min`).
**New migration / i18n keys / env vars / feature flags:** migrations for the unique `(tenant_id, id)` index and the new table (next free timestamps, checked at implementation), applied before the code as the deploy pipeline already does; two hint values change in both locales (`expiryWarningHint`: "about N to N+7 days before, checked weekly"; `notificationMinPointsHint`: the points about to expire, limited to what is still unspent); the `points-expiring-soon` template says the points start expiring on the date, since entries can expire on different days (both locales); no new keys, env vars or flags.

**Files to create/modify:**
- `apps/backend/src/contexts/loyalty/application/jobs/notify-expiring-points.job.ts` (+ `.spec.ts`, `.integration.spec.ts`)
- `apps/backend/src/contexts/loyalty/application/ports/loyalty-platform.port.ts`, `infrastructure/cross-context/loyalty-platform.adapter.ts`, `apps/backend/src/test/infrastructure/in-memory-loyalty-platform.port.ts`
- `apps/backend/src/contexts/loyalty/application/ports/expiry-warning-log-repository.port.ts` (new), `infrastructure/repositories/typeorm-expiry-warning-log.repository.ts` (new, + specs), `infrastructure/entities/expiry-warning-log.entity.ts` (new), `infrastructure/migrations/1748500000064-AddLoyaltyExpiryWarningLog.ts` (new), `loyalty.module.ts`
- `apps/backend/src/contexts/loyalty/application/ports/loyalty-entry-repository.port.ts`, `infrastructure/repositories/typeorm-loyalty-entry.repository.ts` (unmarked-expiring read), `apps/backend/src/test/repositories/loyalty/in-memory-loyalty-entry.repository.ts`
- `apps/backend/src/contexts/loyalty/domain/loyalty-purge-tables.ts`, `infrastructure/repositories/typeorm-loyalty-tenant-eraser.repository.ts` (+ specs)
- `apps/backend/src/contexts/loyalty/application/use-cases/purge-loyalty-tenant-data.use-case.ts` (+ `.spec.ts`)
- `infrastructure/repositories/typeorm-loyalty-entry.repository.{spec,integration.spec}.ts`, `typeorm-loyalty-tenant-eraser.repository.integration.spec.ts`, `contexts/notification/application/use-cases/send-points-expiring-soon-notification/send-points-expiring-soon-notification.use-case.spec.ts`
- `apps/backend/src/test/`: in-memory log repository and entity builder (new), `builders/loyalty/index.ts`, `integration-global-setup.ts`, `test-datasource.ts`, `utils/loyalty-integration-app.ts`, `utils/purge-world.ts`, `utils/seed-loyalty-tenant.ts`
- `apps/backend/src/contexts/loyalty/domain/commands/points-expiring-soon.command.ts` and `apps/backend/src/test/builders/loyalty/points-expiring-soon-command.builder.ts`
- `infrastructure/cross-context/loyalty-platform.adapter.spec.ts`, `infrastructure/controllers/cron-loyalty.controller.integration.spec.ts`, `infrastructure/events/tenant-purge-loyalty.handler.integration.spec.ts`, `application/use-cases/purge-loyalty-tenant-data.use-case.integration.spec.ts` and the in-memory eraser
- `packages/i18n/locales/{pt-BR,en}/web.json` and `notifications.json`
- `journeys/manager/prototypes/configuracoes/01-settings-form.html`, `01b-validation-error.html`, `01c-saved-success.html`, `01d-chatbot-section.html` (through `/prototype`)
- `docs/LOCK_CATALOG.md`, `docs/ENGINEERING_RULES_BACKEND.md` § Adding a cron-published event (item 8) and `docs/ENGINEERING_RULES_SHARED.md` (both describe this job's access behaviour)
- `docs/USE_CASES.md` (UC-016b), `docs/TENANTS_SETTINGS_SCHEMA.md`, `docs/DOMAIN_EVENTS.md`, `docs/DOMAIN_MODEL.md`, `docs/DATABASE_SCHEMA.md`, `docs/BUSINESS_LOGIC_REFERENCE.md` (a new loyalty expiry section), `docs/BOUNDED_CONTEXTS.md` (port fields; the warning e-mail example shows a service it does not have)

**Acceptance criteria — product:**
- [ ] No entry is warned twice. In regular weekly runs, with N days configured, the warning goes out N to N+7 days before expiry; late entries are warned with less notice.
- [ ] With the switch off, no expiry warning is queued; the points-earned e-mail is unaffected.
- [ ] At the time of queueing the amount never exceeds the unspent balance not already warned; a zero amount gets no e-mail.
- [ ] A suspended tenant, or one without Loyalty, queues nothing, and its entries are not consumed as warned.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Job: per-tenant window (N=3, N=30); switch off; balance cap and zero balance; N=1 and 90; window endpoints; below threshold then qualifying; switch turned back on; leaves no mark; suspended, unentitled and purging skipped without marks; second run sends nothing; a failing tenant does not stop the others; a failed access read publishes nothing
- Integration:
  - [ ] Two consecutive weekly runs send one warning; a rolled-back publish leaves no mark; overlapping runs with partly different entries send no duplicate and mark nothing without its command; two warnings on the same day both reach the outbox; a concurrent redemption is serialized by the balance lock
  - [ ] The points-earned e-mail is still sent with the switch off
  - [ ] Switch off, and no `LOYALTY` entitlement: no command and no mark reach the database
  - [ ] Balance smaller than the expiring sum, zero balance, below threshold, and a later entry after an earlier warned one: the queued amount and marks match
  - [ ] A mark written during a tenant purge restarts the purge pass and it completes
  - [ ] The e-mail renders the new wording in both locales
  - [ ] A marker pointing at another tenant's entry is rejected by the database
  - [ ] Purge erases the new table; `EXPLAIN` of the unmarked-expiring read uses the `expires_at` index
- Tenant isolation:
  - [ ] Tenant A's settings, marks and balances never affect tenant B
- E2E:
  - [ ] none — backend job, covered by integration
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

Owner decisions (2027-01-01): weekly run with N to N+7 days of notice; "warned" means queued, with no delivery tracking; the minimum-points threshold applies to the unspent amount; suspended tenants and tenants without `LOYALTY` are skipped without marks. A later warning subtracts points already warned about and not yet expired; a warning already queued is not cancelled when the switch or the entitlement changes.
