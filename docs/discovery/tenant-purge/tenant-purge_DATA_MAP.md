# Tenant purge — per-context data map

**Status:** promoted baseline plus the records M27 added (shipped), reviewed 2026-12-14. Source: the `CREATE TABLE` statements in `apps/backend/src/**/migrations/` (every table is below or in the kept/residual lists) and the storage paths used in `apps/backend` / `apps/bff`. Tables created by other means are **not covered** (main doc §8 item 2).
**Owner:** M27. M17-S51 (LGPD lifecycle runbooks) reuses this table instead of building its own inventory.

Legend: **Erase** = delete every row where `tenant_id = X`. **Keep** = retained after the purge. **Anonymise** = row kept, personal fields cleared. Delete children before parents; each participant works in bounded batches (N rows per short transaction), resumable and idempotent; completion is published only when a final count is zero.

## Participant map (the nine `tenant_purge_steps.participant` values)

| Participant | Erase (children first) | Keep / Anonymise | Notes |
|---|---|---|---|
| **BOOKING** | `resource_occupancy`, `booking_line_resource_assignments`, `availability_alert_notification_attempts`, `availability_alerts`, `booking_status_transitions`, `booking_quote_revisions`, `booking_attendees` (minors' names), `booking_lines`, `bookings`, `recurring_booking_schedule_resource_assignments`, `recurring_booking_schedules`, `future_commitment_exceptions`, `schedule_closures`, `schedule_openings`, `service_leg_resource_requirement_pool`, `service_leg_resource_requirements`, `service_legs`, `service_resource_requirement_pool`, `service_resource_requirements`, `service_class_resource_pool`, `service_booking_intake_schema`, `services`, `resources` | nothing | Children before parents per S06. Migration `1748500000021` dropped `recurring_booking_schedule_exceptions`. |
| **CUSTOMER** | `customers` | nothing | One row per tenant (invariant 5): the same person at another tenant is untouched. |
| **STAFF** | `staff` | nothing | Per tenant (`UNIQUE(tenant_id, google_oauth_id)`); the staff's other-tenant rows are untouched. After the purge a staff session fails closed: the access decision is denied under every policy, so the backend answers `403 TENANT_SUSPENDED` before the staff lookup (the `ActiveStaffGuard` `404` → `401` branch is for a stale JWT). |
| **LOYALTY** | `balance_expiry_log` (via a join on `loyalty_entries`), `loyalty_redemptions`, `loyalty_entries`, `loyalty_balances` | `expiry_sweep_state` (global, no tenant) | **`balance_expiry_log` has no `tenant_id`** (keys on `entry_id`, FK to `loyalty_entries`): delete through the join before its parent. Existing breach of invariant 1; not fixed here (a separate TD). |
| **NOTIFICATION** | `notification_logs` (recipient e-mails), the `notification_templates` rows with `tenant_id = X` | platform-scoped templates (`tenant_id IS NULL`) | A `tenant_id = X` filter never matches the NULL rows, which is correct. The purge warnings' own log rows are erased with the rest. |
| **PLATFORM** | **Phase 1 (on `TenantPurgeRequested`)** is not a step: nothing is deleted before the other eight finish. **Phase 2 (on `TenantPurgeRootRequested`)**, one step: `chatbot_messages`, `chatbot_sessions` (client IP), `lead_form_submission_question_refs`, `lead_form_answers`, `lead_form_submissions`, `lead_form_configs`, `hotsite_configs`, then the **`tenants` root and the slug last** | `chatbot_provider_balance` (global) | The ninth completion, which completes the job. Slug free immediately. Invalidate `CachingTenantRepository` after the commit and revalidate the hotsite. |
| **BILLING** | `signup_registrations` (always, so trial eligibility is freed), `billing_accounts` personal fields (name, e-mail, tax id and its type, address, `terms_accepted_by` (the signing admin's e-mail) and `auto_billing_label`; anonymise in place), charge payment URL, expiry and receipt URL (also prevent late repopulation), `operator_audit.payload` set to `{}` except `DELETE_TENANT` | `provider_events` (kept: no personal data, an opaque-id evidence table tied to the kept charges, and its dedupe protects against a late webhook retry; it already has a 30-day retention job, UC-114 A6), `subscriptions` (already marked `purge_requested_at` at job creation; no personal data), `subscription_items`, every `charges`, `charge_lines` row (and `charge_tax_lines` once M28 creates it), `tenant_purge_jobs/steps`, the `operator_audit` rows themselves (id, tenant id, actor, action, time), and the `DELETE_TENANT` row **with** a fixed reason code; `tenant_id` stays as an opaque id | Fiscal retention years unknown (accountant). `feature_prices`, `feature_price_versions`, `provider_health` are global (no tenant). The access lookup treats a `purge_requested_at` subscription as terminal, not as a "missing subscription" incident (main doc decisions 13 and 20). The column is set when the job is created, before any step runs, so it means "a purge started or finished", not "erasure finished" (that is job `COMPLETED`). |
| **STORAGE** | every object under `tenants/<tenantId>/` in the **private and public** buckets (confirmed writers: `bookings`, `hotsite`) **plus the bucket-root `tmp/<tenantId>/` prefix, which exists in the private bucket only** (uploads land there, 2-day lifecycle) | nothing | **`IStorageService` has only a single-object `delete`, no list or prefix delete: a new port method (`deletePrefix`) and an in-memory test adapter are needed.** Fence signing, invalidate nonzero placeholder generations, drain writes and verify all prefixes again. Data-bucket IAM already sufficient (backend is `roles/storage.objectAdmin` on both buckets). GCS soft-delete keeps objects 7 days. |
| **PROVIDER** | resolve ambiguous creations and pending cancellations, cancel open charges at the provider (Asaas; later Stripe) | the provider customer, paid payments, NFS-e; Ikaro keeps the opaque provider ids | Disclose in the S39 privacy text (the provider is a data processor). Failure retries and does not block local erasure (UC-132 A3); after N failed attempts the step completes with `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'` and an alert (main doc decision 18). |

## Residual data after a purge (documented, not erased)

| Where | Why | How long |
|---|---|---|
| `shared.outbox` / `shared.inbox` | the purge's own events are in flight there | swept after 14 days (`OUTBOX_RETENTION_DAYS`, `INBOX_RETENTION_DAYS`, default 14) |
| Database backups | operational | 7 retained (`infra/terraform/modules/database`); PITR optional (`enable_pitr`). A restore resurrects erased rows: UC-150 reconciles independent evidence including unfinished work |
| GCS soft-delete | bucket default | 7 days |
| CDN caches of public hotsite images | edge cache | the CDN's TTL |
| Cloud Logging, DLQ messages | operational logs carry `tenant_id`, no PII by rule; the `tenant_purge_completed` ledger line is kept on purpose | log retention; DLQ until drained |
| Billing fiscal rows (above) | tax law | the accountant's retention years |
| `billing.tenant_purge_jobs`, `billing.tenant_purge_steps`, `shared.tenant_purge_work` | the purge's own ledger: the job, each recorded step and each participant's verified result; no personal data | kept with the job (the spanning integration spec checks every table with a `tenant_id` against this map) |
| Planned M27 work and evidence | Remove settled external-operation rows, transient cursor and captured slug. Keep verified job results, unresolved IDs and independent protected authorization/completion objects. | Through restore horizon and open cases, final evidence retention pending owner decision |

## Rules every participant follows

1. **Idempotent and resumable.** Checkpoint batches under the tenant/job/participant key. Only replay confirmed outcomes. Atomically finalize counts and metadata with the completion outbox intent. A delivery claim alone cannot prove completion.
2. **No cross-service I/O inside a transaction.** Storage and provider calls are outside transactions. Persist checkpoints and outbox records in short transactions.
3. **No cross-context SQL:** each context deletes only its own schema; Billing never reaches into another context.
4. **Lock-wait budget:** each transaction stays under the 2 s lock wait (retryable 503); the batch size is tuned on the largest staging tenant.
5. **Deny, then wait.** The tenant is denied from the request commit. The operator delete and the automatic purge only start for a tenant suspended for at least 24 hours, and a discard waits 24 hours (the manager discard suspends with `SELF_DISCARD`, so the same 24-hour rule applies), so no write lock is used (2026-12-15). Late events are skipped or re-checked per handler (UC-132 A6). Confirm external authorization before any erasure.
6. **Diagnostics.** Log tenant/job IDs, safe codes and counts only. After a database restore the `tenant_purge_completed` log is how an operator finds the purged tenants (the ordinary delete runs again; no external evidence is kept).

## Findings carried into promotion

- `loyalty.balance_expiry_log` lacks `tenant_id` (invariant 1 breach) — separate TD candidate.
- `IStorageService` needs `deletePrefix` — new port method, in-memory test adapter included.
- `subscriptions.purge_requested_at` — new nullable column (expand-only migration), set under B-R1 with the job insert; replaces the earlier `purged_at`.
- Custom hostnames (M17-S40) are a future 10th participant (expand-only CHECK change on `tenant_purge_steps.participant`).
