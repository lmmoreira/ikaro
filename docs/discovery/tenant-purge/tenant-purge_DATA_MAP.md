# Tenant purge — per-context data map

**Status:** discovery draft, reviewed 2026-12-14. Source: the 57 `CREATE TABLE` statements in `apps/backend/src/**/migrations/` (every table is below or in the kept/residual lists) and the storage paths used in `apps/backend` / `apps/bff`. Tables created by other means are **not covered** (main doc §8 item 2).
**Owner:** M27. M17-S51 (LGPD lifecycle runbooks) reuses this table instead of building its own inventory.

Legend: **Erase** = delete every row where `tenant_id = X`. **Keep** = retained after the purge. **Anonymise** = row kept, personal fields cleared. Delete children before parents; each participant works in bounded batches (N rows per short transaction), resumable and idempotent; completion is published only when a final count is zero.

## Participant map (the nine `tenant_purge_steps.participant` values)

| Participant | Erase (children first) | Keep / Anonymise | Notes |
|---|---|---|---|
| **BOOKING** | `bookings`, `booking_lines`, `booking_line_resource_assignments`, `booking_attendees` (minors' names), `booking_status_transitions`, `booking_quote_revisions`, `future_commitment_exceptions`, `recurring_booking_schedules` + `recurring_booking_schedule_exceptions` + `recurring_booking_schedule_resource_assignments`, `availability_alerts` + `availability_alert_notification_attempts`, `resource_occupancy`, `resources`, `services` + `service_legs`, `service_leg_resource_requirements`, `service_leg_resource_requirement_pool`, `service_resource_requirements`, `service_resource_requirement_pool`, `service_class_resource_pool`, `service_booking_intake_schema`, `schedule_openings`, `schedule_closures` | nothing | Largest tenant data. FK order matters (composite `(tenant_id, id)` FKs). The only participant that really needs the batch loop. |
| **CUSTOMER** | `customers` | nothing | One row per tenant (invariant 5): the same person at another tenant is untouched. |
| **STAFF** | `staff` | nothing | Per tenant (`UNIQUE(tenant_id, google_oauth_id)`); the staff's other-tenant rows are untouched. After the purge a staff session fails closed (`ActiveStaffGuard`: `404` → `401`). |
| **LOYALTY** | `balance_expiry_log` (via a join on `loyalty_entries`), `loyalty_redemptions`, `loyalty_entries`, `loyalty_balances` | `expiry_sweep_state` (global, no tenant) | **`balance_expiry_log` has no `tenant_id`** (keys on `entry_id`, FK to `loyalty_entries`): delete through the join before its parent. Existing breach of invariant 1; not fixed here (a separate TD). |
| **NOTIFICATION** | `notification_logs` (recipient e-mails), the `notification_templates` rows with `tenant_id = X` | platform-scoped templates (`tenant_id IS NULL`) | A `tenant_id = X` filter never matches the NULL rows, which is correct. The purge warnings' own log rows are erased with the rest. |
| **PLATFORM** | **Phase 1 (on `TenantPurgeRequested`)** is not a step: nothing is deleted before the other eight finish. **Phase 2 (on `TenantPurgeRootRequested`)**, one step: `chatbot_messages`, `chatbot_sessions` (client IP), `lead_form_submission_question_refs`, `lead_form_answers`, `lead_form_submissions`, `lead_form_configs`, `hotsite_configs`, then the **`tenants` root and the slug last** | `chatbot_provider_balance` (global) | The ninth completion, which completes the job. Slug free immediately. Invalidate `CachingTenantRepository` after the commit and revalidate the hotsite. |
| **BILLING** | `signup_registrations` (always, so trial eligibility is freed), `provider_events`, `billing_accounts` personal fields (name, e-mail, tax id and its type, address; anonymise in place), `operator_audit.payload` set to `{}` | `subscriptions` (marked `purged_at`; no personal data), `subscription_items`, every `charges`, `charge_lines` row (and `charge_tax_lines` once M28 creates it), `tenant_purge_jobs/steps`, the `operator_audit` rows themselves (id, tenant id, actor, action, time), and the `DELETE_TENANT` row **with** its reason; `tenant_id` stays as an opaque id | Fiscal retention years unknown (accountant). `feature_prices`, `feature_price_versions`, `provider_health` are global (no tenant). The access lookup treats a `purged_at` subscription as terminal, not as a "missing subscription" incident (main doc decision 20). The step runs early (the tenant is already denied), so `purged_at` means "billing-terminal", not "erasure finished". |
| **STORAGE** | every object under `tenants/<tenantId>/` in the **private and public** buckets (observed prefixes: `bookings`, `hotsite`, `access`, `billing`, `tmp`) | nothing | **`IStorageService` has only a single-object `delete`, no list or prefix delete: a new port method (`deletePrefix`) and an in-memory test adapter are needed.** IAM already sufficient (backend is `roles/storage.objectAdmin` on both buckets). GCS soft-delete keeps objects 7 days. |
| **PROVIDER** | cancel open charges at the provider (Asaas; later Stripe) | the provider customer, paid payments, NFS-e; Ikaro keeps the opaque provider ids | Disclose in the S39 privacy text (the provider is a data processor). Failure retries and does not block local erasure (UC-132 A3); after N failed attempts the step completes with `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'` and an alert (main doc decision 18). |

## Residual data after a purge (documented, not erased)

| Where | Why | How long |
|---|---|---|
| `shared.outbox` / `shared.inbox` | the purge's own events are in flight there | swept after 14 days (`OUTBOX_RETENTION_DAYS`, `INBOX_RETENTION_DAYS`, default 14) |
| Database backups | operational | 7 retained (`infra/terraform/modules/database`); PITR optional (`enable_pitr`). A restore resurrects erased rows: the runbook re-runs the purge for every tenant in the ledger newer than the restored point |
| GCS soft-delete | bucket default | 7 days |
| CDN caches of public hotsite images | edge cache | the CDN's TTL |
| Cloud Logging, DLQ messages | operational logs carry `tenant_id`, no PII by rule; the `tenant_purge_completed` ledger line is kept on purpose | log retention; DLQ until drained |
| Billing fiscal rows (above) | tax law | the accountant's retention years |

## Rules every participant follows

1. **Idempotent and resumable:** a second run finds nothing and republishes completion, carrying `counts` (per-table deleted rows, no PII) that Billing stores in `tenant_purge_steps.metadata`.
2. **No cross-service I/O inside a transaction** (CI-enforced `transactional-io`); the storage and provider steps never run inside `txManager.run()`.
3. **No cross-context SQL:** each context deletes only its own schema; Billing never reaches into another context.
4. **Lock-wait budget:** each transaction stays under the 2 s lock wait (retryable 503); the batch size is tuned on the largest staging tenant.
5. **The tenant is denied while a job is in flight** (decision 10), so handlers declared `skipWhenSuspended: true` skip it and cannot recreate rows; every purge `subscribe()` declares a literal `{ skipWhenSuspended: false }`, and any other handler declared `false` that writes tenant data is enumerated at story discovery and tested.
6. **Logs carry `tenant_id` and `purge_job_id`, never PII** (counts only); each completed purge writes one `tenant_purge_completed` ledger line.

## Findings carried into promotion

- `loyalty.balance_expiry_log` lacks `tenant_id` (invariant 1 breach) — separate TD candidate.
- `IStorageService` needs `deletePrefix` — new port method, in-memory test adapter included.
- `subscriptions.purged_at` — new nullable column (expand-only migration).
- Custom hostnames (M17-S40) are a future 10th participant (expand-only CHECK change on `tenant_purge_steps.participant`).
