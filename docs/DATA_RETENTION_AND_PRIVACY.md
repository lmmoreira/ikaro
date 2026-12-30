# Data Retention & Privacy — Reference

> **When to load:** answering how long personal data is kept (booking photos, public marketing assets, booking-context personal data, and Billing data: provider events, signup registrations, billing account PII, fiscal retention, and the automated tenant erasure) or changing storage lifecycle and LGPD behavior; it is a stub, so read what it does not yet cover; the storage layout is in `docs/DATABASE_SCHEMA.md`.
> **Tags:** backend, database

**Audience:** Platform operators and tenants. This is the source-of-truth reference for how long customer data is kept — tenants can draw from it to tell their own customers how long photos are kept, since the app has no live product-facing terms/privacy page yet.

**Status:** Stub, created by M17-S45. M17-S51 (LGPD data lifecycle: subject rights) extends this with the backup/deletion interplay statement and links to the individual export and deletion runbooks. Tenant offboarding is no longer part of M17-S51: M27 built it (§ Automated tenant erasure).

---

## Booking photos (vehicle photos)

Customer vehicle photos uploaded during booking (`beforeServicePhotoUrls`) or after service completion (`afterServicePhotoUrls`) are personal data under LGPD. They follow this lifecycle in the private uploads bucket:

| Age | Behavior |
|---|---|
| 0–60 days | Standard storage, instant access |
| 60 days | Transitions to Nearline storage class (still instant-access, just cheaper storage / pricier reads) |
| **365 days** | Deleted and made permanently inaccessible from the app |
| 365–372 days | Recoverable only via GCS's bucket-wide soft-delete safety net (see below) |
| **372 days** | Irreversibly purged |

The 365-day value is `var.booking_photo_retention_days` (`infra/terraform/modules/storage`), confirmed at `/story-discovery` for M17-S45 (2026-08-14) — chosen to exceed any reasonable tenant dispute/warranty window, not as a cost-only decision.

**Pending uploads:** objects still under `tmp/<tenantId>/` are deleted after 2 days by their own lifecycle rule (`infra/terraform/modules/storage/main.tf`).

**Soft-delete window:** the uploads bucket keeps GCS's default soft-delete policy (7-day retention, not overridden — see `infra/terraform/modules/storage/main.tf`'s header comment), which applies to every deletion on the bucket, including this lifecycle rule's. A deleted photo is inaccessible to the app immediately at day 365, but the underlying object isn't irrecoverably gone until day 372 — a deliberate operational safety net against an accidental or malicious delete, not an exception carved out for booking photos specifically.

After deletion, the booking record's photo-URL fields still contain the (now-dead) path — there is no cleanup job scrubbing the database, since the storage layer is the sole source of truth for whether a photo still exists. The dashboard and customer-facing booking views show a localized "Foto expirada" / "Photo expired" placeholder in place of a photo that fails to load, rather than a broken image.

## Hotsite / public marketing assets

Images placed on a tenant's public hotsite (branding, hero/CTA backgrounds, gallery, about-page photos) — including a booking photo an admin has explicitly *featured* in the gallery — are **permanent**. They live in a separate public bucket with no age-based deletion rule.

This is deliberate: a featured gallery image is a *copy* of the original booking photo, made at the moment an admin features it, and does not depend on the source booking's own private-bucket copy. Deleting the private booking photo (via the retention rule above) never affects an image already featured on the hotsite.

## Booking-context personal data added by M21–M23 (database rows)

The multi-vertical scheduling work added tables that hold personal data. This table records **what the code enforces today**; where it says "no rule", no retention or deletion rule exists in code and the policy is an open product/legal decision (owner: the M17-S51 LGPD lifecycle work) — do not read the absence of a rule as a decision to keep the data forever or to delete it.

| Data (table) | What it holds | Retention enforced in code today |
|---|---|---|
| `bookings` | Contact name, e-mail and phone, contact and pickup addresses, free-text `notes` and `admin_notes`, for every booking | No rule; removed by the tenant purge (§ Automated tenant erasure below) |
| `booking_attendees` | Names of the people attending a booking, an `is_minor` flag, optional link to a customer — **can contain a minor's name** | No rule. Highest sensitivity of the set |
| Booking intake answers (`bookings.intake_answers`, jsonb; the versioned questions in `service_booking_intake_schema`) | Free-form answers to tenant-defined questions (may include health, vehicle or other personal details), consent version and timestamp | No rule |
| `recurring_booking_schedules` (+ resource assignments) | A customer's standing weekly pattern, term, preferences | No rule (`ENDED`/`CANCELLED` rows are kept) |
| `availability_alerts`, `availability_alert_notification_attempts` | A customer's wanted dates/windows and email-delivery outcome (redacted last error) | Finished alerts are deleted once their `expiresAt` is more than **90 days** in the past (`AVAILABILITY_ALERT_RETENTION_DAYS`, `expire-availability-alerts.job.ts`) |
| `booking_status_transitions` | Who (staff id) changed a booking's status and a free-text reason (e.g. the staff-entered no-show reason) | No rule |
| `booking_quote_revisions` | Price snapshots of a booking's quote over reschedules | No rule |
| `future_commitment_exceptions` | A manager's worklist entry about an affected booking and its resolution reason | No rule |
| `resource_occupancy` | Which resource was occupied when, per booking | Purged **90 days after `ends_at`** (`resource-occupancy-retention-purge.job.ts`) |
| `bookings.created_by_staff_id` / guest contact fields on staff-created bookings (UC-108) | The staff member who created a booking for a guest, plus the guest's name, phone and email | Follows the booking row — no rule |
| `shared.outbox` / `shared.inbox` | Event envelopes (may carry contact details, e.g. `BookingNoShow`) | Published outbox rows are swept after `OUTBOX_RETENTION_DAYS` and inbox rows after `INBOX_RETENTION_DAYS` (default 14); an outbox row that was never published stays |

Other tables that hold personal data, and what the code enforces today:

| Data (table) | What it holds | Retention enforced in code today |
|---|---|---|
| `chatbot_messages`, `chatbot_sessions` | Visitor chat messages; the session carries `client_ip` (also the per-IP rate-limit key) | Messages older than **180 days** are deleted, then sessions started before that cutoff that no longer have messages (`CHATBOT_RETENTION_DAYS`, a code constant and not a `tenants.settings` key, `chatbot-retention-purge.job.ts`) |
| `lead_form_submissions` | Submitter name, email, phone, answers and `ip_address` (abuse trail and rate-limit key) | Deleted once `expires_at` passes (`LeadFormRetentionPurgeJob`) |
| `notification_logs` | `recipient_email` of every notification sent | No rule |
| `customers`, `staff` | Name, email, phone and default address (customers), Google `sub` | No rule; no individual deletion or anonymisation path is built (the automated tenant erasure below, M27, removes these rows with the tenant) |

Chatbot, lead-form and loyalty retention are enforced by their own jobs (`ChatbotRetentionPurgeJob`, `LeadFormRetentionPurgeJob`, the loyalty expiry cron) and are described with those features; they are not repeated here. The lead-form retention window is the per-tenant setting `leadForm.retentionMonths` (default 6, bounds 1–24 — see `docs/TENANTS_SETTINGS_SCHEMA.md`).

---

## What this stub does not yet cover

The following are explicitly deferred to M17-S51:
- What happens to this data (and everything else, including the rows listed above) when a customer requests export or deletion
- How the 7-day database backup window (M17-S13) interacts with a deletion that already happened

What happens to a tenant's data when they leave the platform is covered since M27: see § Automated tenant erasure below.

---

## Billing data retention (Billing release; partly built)

> **Data stored today; retention partly built.** Built (M25): `billing.billing_accounts`, `billing.signup_registrations` and `billing.operator_audit` exist with entities and repositories (`apps/backend/src/contexts/billing/infrastructure/entities`), so those rows are stored today. Built (M26): the one-hour `RESERVED` registration release, run by the hourly self-heal job (M26-S08), and the `billing.provider_events` purge, the daily `cron-billing-provider-events-purge` job (M26-S10: batches of 1,000 rows, at most 20 batches a run, then the next run continues). The purge runs in staging; in production the job is created paused until launch readiness (M26-S39), so the 30-day rule is enforced there only once it is enabled. Built (M27): the purge's `BILLING` step. Not built: any time-based retention or erasure for `billing.charges` and its lines (the fiscal years are still open). Tables: `docs/DATABASE_SCHEMA.md` § Schema: `billing`.

| Data | Where | Retention |
|---|---|---|
| Webhook idempotency inbox | `billing.provider_events` | **30 days** *(built, M26-S10; enforced in production once the paused job is enabled at launch)*, deleted daily by the `cron-billing-provider-events-purge` job (UC-114); no personal data beyond the opaque tenant and provider ids |
| Signup registration (Google `sub`, tax id, terms acceptance, and for an operator registration the `exempt` flag) | `billing.signup_registrations` | The tax id is **cleared on completion** (copied to `billing_accounts`); a `RESERVED` row is deleted at once by `POST /internal/billing/registrations/{id}/release` after a definitive refusal of the signup (M26-S24) and otherwise released after one hour by the sweep; a `COMPLETED` row (Google `sub`, terms version and time) is kept while the tenant lives because the trial-eligibility rule needs it, and is deleted by the purge's `BILLING` step for **every** purge reason (the 90/180-day clean-up, the never-paid self-service discard and the operator delete), which frees the trial eligibility |
| Billing account PII (tax id, legal name, billing email, address, terms acceptance) | `billing.billing_accounts` | Kept while the tenant lives (the normalised tax id (a US `OTHER` value may be an SSN or ITIN: personal data, same handling, never in an event or a log line) is also the key of the trial-farming rule, UC-127 A3, through a standalone index); the personal fields (name, e-mail, tax id and its type, address, `terms_accepted_by`, `auto_billing_label`) are anonymised in place by the purge's `BILLING` step, which also clears the stored tax id so the same person can start a new trial |
| Charges and their lines/tax lines | `billing.charges`, `charge_lines`, `charge_tax_lines` | **Kept (anonymized, `tenant_id` an opaque id) after a tenant purge for fiscal reasons.** The retention period in years is **not decided** (open until the accountant answers; M26-S39 requires it recorded here before the first real charge) |
| Purge jobs and their steps | `billing.tenant_purge_jobs`, `billing.tenant_purge_steps` | *(built, M27-S02; written by the coordinator, M27-S13)* **Kept after `COMPLETED` as erasure evidence; no job deletes them.** The retention period is **not decided** (an owner decision, not guessed). A step stores per-table row counts and a free-form metadata object, never personal data. |
| Operator audit payloads | `billing.operator_audit` | Keep actor, tenant, action and time. Persist only a fixed deletion reason code for `DELETE_TENANT`. Retry payloads are empty at insertion. Scrub other payloads during BILLING. |

Card data never touches Ikaro (the provider-hosted pages hold it), and `has_ever_paid` is never cleared.

---

## Automated tenant erasure (Billing, M27, slice G)

> **Built (M27).** The daily sweep's scheduler job runs in staging; in production it is paused until M26-S39. It does not replace the M17-S51 deliverables, which reuse this map.

- **What happens.** A tenant's data is erased by a durable, cross-context purge: at the clean-up deadline of `docs/USE_CASES.md` UC-132 (90 days suspended never-paid, 180 days if ever paid, one warning seven days before, and at least seven full days between that warning and the purge), when a manager discards a never-paid tenant (UC-141: a suspension that the daily sweep erases 24 hours later) or when the platform operator deletes a tenant suspended for at least 24 hours (UC-147, reason `OPERATOR_REQUEST`). Nine participants (BOOKING, CUSTOMER, STAFF, LOYALTY, NOTIFICATION, BILLING, STORAGE, PROVIDER, and PLATFORM last, which removes the tenant root and frees the slug) erase table by table in bounded batches. The coordinator, its events and tables are in `docs/DOMAIN_MODEL.md` § Context 7: Billing Context, `docs/DOMAIN_EVENTS.md` § Billing Context Events and `docs/DATABASE_SCHEMA.md` § Schema: `billing`.
- **The data map.** The per-context deletion rules (every table each participant erases, what it keeps, the storage prefixes `tenants/<tenantId>/` in both buckets and `tmp/<tenantId>/` in private storage) are the participant map in `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`; M17-S51 uses it as its data inventory.
- **No export.** Warn with the effective date and the available recovery path. Direct OPERATOR suspensions to support.
- **Kept after a purge.** `subscriptions` (marked `purge_requested_at`, no personal data), `provider_events` (no personal data; its own 30-day retention job still applies), every `charges` / `charge_lines` row (and `charge_tax_lines` if the deferred US tax work ever creates it; M28 is taxless) for fiscal reasons with `tenant_id` as an opaque id, `subscription_items`, the purge jobs and steps and `shared.tenant_purge_work` (erasure evidence), the `operator_audit` rows and the `DELETE_TENANT` reason code. At the provider (an Asaas data processor, disclosed in the privacy text of M26-S39; Stripe is a second processor of a US tenant's name, billing email, address and EIN once M28 is live, and its disclosure belongs to the production-activation story) the customer record, paid payments and NFS-e are kept; Ikaro preserves reconciliation IDs while clearing `payment_url`, `payment_url_expires_at` and `receipt_url`, including on late payment. Operator identifiers and deletion reasons remain restricted audit data. Never include customer details in free text. The retention years of the fiscal rows are open (the accountant, M26-S39 item 2).
- **Residual copies, not erased.** `shared.outbox` / `shared.inbox` rows (the purge's own events; published outbox rows and inbox rows are swept after 14 days, `OUTBOX_RETENTION_DAYS` / `INBOX_RETENTION_DAYS`, and an unpublished outbox row stays), database backups (7 retained; point-in-time recovery optional through `enable_pitr`), object-storage soft-delete (7 days), CDN caches of public hotsite images, Cloud Logging and dead-letter messages (logs carry `tenant_id` and no personal data by rule; the `tenant_purge_completed` ledger line is kept on purpose).
- **Restore.** There is no external evidence of a purge. After a database restore the operator finds the tenants that had been purged in the `tenant_purge_completed` log (Cloud Logging, outside the database) and runs the ordinary delete again per `docs/RUNBOOKS.md` § Purge. The erased data may be present again until then; this is accepted (owner, 2026-12-19).
- **Slug and trial.** The slug is released immediately when the root deletion commits. Cache identity must prevent reuse of old content. The owner accepts the impersonation risk of no quarantine, and trial eligibility is always freed (the accepted farming window).
- **Still open.** The data-subject (LGPD) erasure response time the runbook promises, and the retention of the job rows as erasure evidence (owners in `docs/discovery/tenant-purge/tenant-purge.md` § 8).
- **Offboarding.** A whole tenant is erased by `docs/USE_CASES.md` UC-141, UC-147 or UC-132 (`docs/RUNBOOKS.md` § Billing). A data subject's (individual) export or erasure request is not a purge: it stays on the M17-S51 manual procedures (`plan/M17-CLOUD-DEPLOY.md` M17-S51; `docs/RUNBOOKS.md` § Billing, the individual export or erasure entry), which also remain the home of the backup interplay.
