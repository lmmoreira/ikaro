# Tenant purge — per-context data map

**Status:** discovery draft (2026-12-14). Source: the `CREATE TABLE` statements in `apps/backend/src/**/migrations/` and the storage paths used in `apps/backend`/`apps/bff`. Tables created by other means are **not covered** (see main doc §8 item 2).
**Owner:** M27. M17-S51 (LGPD lifecycle runbooks) reuses this table instead of building its own inventory.

Legend: **Erase** = delete every row where `tenant_id = X`. **Keep** = retained after the purge. **Anonymise** = row kept, personal fields cleared. Delete children before parents; each participant works in bounded batches (N rows per short transaction), resumable and idempotent; completion is published only when a final count is zero.

## Participant map (the nine `tenant_purge_steps.participant` values)

| Participant | Erase (children first) | Keep / Anonymise | Notes |
|---|---|---|---|
| **BOOKING** | `bookings`, `booking_lines`, `booking_line_resource_assignments`, `booking_attendees` (minors' names), `booking_status_transitions`, `booking_quote_revisions`, `future_commitment_exceptions`, `recurring_booking_schedules` + `recurring_booking_schedule_exceptions` + `recurring_booking_schedule_resource_assignments`, `availability_alerts` + `availability_alert_notification_attempts`, `resource_occupancy`, `resources`, `services` + `service_legs`, `service_leg_resource_requirements`, `service_leg_resource_requirement_pool`, `service_resource_requirements`, `service_resource_requirement_pool`, `service_class_resource_pool`, `service_booking_intake_schema`, `schedule_openings`, `schedule_closures` | nothing | Largest tenant data. FK order matters (composite `(tenant_id, id)` FKs). The only participant that really needs the batch loop. |
| **CUSTOMER** | `customers` | nothing | One row per tenant (invariant 5): the same person at another tenant is untouched. |
| **STAFF** | `staff` | nothing | Per tenant (`UNIQUE(tenant_id, google_oauth_id)`). |
| **LOYALTY** | `balance_expiry_log` (via a join on `loyalty_entries`), `loyalty_redemptions`, `loyalty_entries`, `loyalty_balances` | `expiry_sweep_state` (global, no tenant) | **`balance_expiry_log` has no `tenant_id`** (keys on `entry_id`, FK to `loyalty_entries`): delete through the join before its parent. Existing breach of invariant 1; not fixed here. |
| **NOTIFICATION** | `notification_logs` (recipient e-mails), the `notification_templates` rows with `tenant_id = X` | platform-scoped templates (`tenant_id IS NULL`) | A `tenant_id = X` filter never matches the NULL rows, which is correct. |
| **PLATFORM** | `chatbot_messages`, `chatbot_sessions` (client IP), `lead_form_submission_question_refs`, `lead_form_answers`, `lead_form_submissions`, `lead_form_configs`, `hotsite_configs`, then the **`tenants` root and the slug last** | `chatbot_provider_balance` (global) | Root deletion waits for `TenantPurgeCompleted` (a new Billing event published after every other participant). Slug free immediately after (decision 7). Invalidate `CachingTenantRepository` after commit. |
| **BILLING** | `billing_accounts` personal fields (anonymise), `signup_registrations`, `provider_events`, `operator_audit` payloads (clear payload, keep the row id/action/time) | `subscriptions` (no personal data), `subscription_items`, every `charges`, `charge_lines`, `charge_tax_lines` row (that table arrives with M28, `docs/discovery/stripe-us/`; keep it once it exists), `tenant_purge_jobs/steps`; `tenant_id` stays as an opaque id | Fiscal retention years unknown (accountant). `feature_prices`, `feature_price_versions`, `provider_health` are global/untenanted. |
| **STORAGE** | every object under `tenants/<tenantId>/` in the **private and public** buckets (`bookings`, `hotsite`, `tmp`, `billing`, `access`) | nothing | **`IStorageService` has only a single-object `delete`, no list or prefix delete: a new port method (`deletePrefix`) is needed.** GCS soft-delete keeps objects 7 days. |
| **PROVIDER** | cancel open charges at the provider (Asaas / later Stripe) | the provider customer, paid payments, NFS-e; Ikaro keeps the opaque provider ids | Disclose in the S39 privacy text (the provider is a data processor). |

## Residual data after a purge (documented, not erased)

| Where | Why | How long |
|---|---|---|
| `shared.outbox` / `shared.inbox` | the purge's own events are in flight there | swept after 14 days |
| Database backups | operational | 7 days |
| GCS soft-delete | bucket default | 7 days |
| Cloud Logging, DLQ messages | operational logs carry `tenant_id`, no PII by rule | log retention; DLQ until drained |
| Billing fiscal rows (above) | tax law | accountant's retention years |

## Rules every participant follows

1. **Idempotent and resumable:** a second run finds nothing and republishes completion.
2. **No cross-service I/O inside a transaction** (CI-enforced `transactional-io`); the storage and provider steps never run inside `txManager.run()`.
3. **No cross-context SQL:** each context deletes only its own schema; Billing never reaches into another context.
4. **Lock-wait budget:** each transaction stays under the 2 s lock wait (retryable 503); the batch size is tuned on the largest staging tenant.
5. **Late events:** a consumer that writes tenant data must not recreate rows for a purged tenant (main doc §8 item 3).
6. **Logs carry `tenant_id` and `purge_job_id`, never PII** (counts only).

## Findings carried into promotion

- `loyalty.balance_expiry_log` lacks `tenant_id` (invariant 1 breach) — separate TD candidate.
- `IStorageService` needs `deletePrefix` — new port method, in-memory test adapter included.
- Custom hostnames (M17-S40) are a future 10th participant (expand-only CHECK change on `tenant_purge_steps.participant`).
