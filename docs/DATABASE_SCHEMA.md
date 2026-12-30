# Database Schema - Ikaro

> **When to load:** writing a migration or an entity, or checking a table, column, index or constraint: the schema per context, global standards, the indexing strategy and migration rules; aggregate meaning is in `docs/DOMAIN_MODEL.md`, locking and race rules in `docs/LOCK_CATALOG.md`.
> **Tags:** database, backend

## Overview

Ikaro uses a **Single PostgreSQL instance, Schema-per-Context** pattern. Each bounded context owns its own PostgreSQL schema. This enforces physical data isolation between contexts and makes context boundaries visible at the database level.

```
Single PostgreSQL instance
├── platform   (Platform Context)
├── booking    (Booking Context)
├── customer   (Customer Context)
├── staff      (Staff Context)
├── loyalty    (Loyalty Context)
├── notification (Notification Context)
└── billing    (Billing Context — schema built (M25-S03); built in M25: the price list, `Subscription` / `BillingAccount` / `SignupRegistration` / operator audit, the access read and the operator, registration and dev-clock routes; the `Charge` / `ChargeLine` / `ProviderEvent` model and repositories are built (M26-S02); the six cron topics, trigger handlers and jobs are built (M26-S05 to S10), and the Asaas adapter are built (the adapter is served only when `ASAAS_API_KEY` is set, otherwise the fake provider); the tenant-purge tables, sweep and routes are built (M27); Billing is not launched in production (M26-S39))
```

Plus a `shared` schema (not a bounded context) holding the transactional outbox/inbox transport tables and the tenant-purge work table (see **Schema: `shared`** below).

**Multi-tenant isolation within each schema** is enforced by a `tenant_id` column on every table (exemptions: `shared.inbox`, which carries none; `platform.chatbot_provider_balance`, platform-operator data; `loyalty.balance_expiry_log`, keyed by `entry_id` alone; `loyalty.expiry_sweep_state`, the expiry sweep's single system-wide row; `platform.tenants`, which is the tenant itself; and the Billing platform-wide tables `billing.feature_prices`, `billing.feature_price_versions` and `billing.provider_health`, plus the primary key of `billing.provider_events`, and `billing.signup_registrations.tenant_id`, which is NULL until the registration completes — see `docs/TENANT_ISOLATION_STRATEGY.md`), composite indexes starting with `tenant_id`, and composite FK constraints within a context.

---

## Global Standards

### 1. Primary Keys
All IDs are **UUID v7** — time-ordered, globally unique, no schema coupling, safe for future extraction to microservices.

**Why v7 over v4:** UUID v7 embeds a millisecond-precision timestamp in the high bits. New rows are inserted in roughly chronological order, which means B-tree index pages are appended to rather than split at random positions. At MVP scale the difference is small; at 1 M+ rows it eliminates index fragmentation and reduces write amplification significantly.

**Library — always use this import:**
```typescript
import { v7 as uuidv7 } from 'uuid'; // npm install uuid  (v9+)

const id = uuidv7(); // correct — time-ordered
```

> **Never use `crypto.randomUUID()`** for entity IDs. Node.js's built-in `crypto.randomUUID()` generates UUID **v4** (random), which defeats the index-ordering benefit. Reserve it only for contexts where ordering genuinely does not matter (e.g. nonce values, CSRF tokens).

All domain entities, value objects, and test factories that generate IDs must use `uuidv7()`. The `uuid` package is already a standard dependency — no additional install needed beyond adding it to `package.json`.

### 2. Cross-Schema FK Rules
| Reference type | FK constraint? | Rule |
|---|---|---|
| `tenant_id` → `platform.tenants(id)` | ⚠️ Only for tables in the `platform` schema (`hotsite_configs`, `lead_form_configs`, `lead_form_submissions`, `chatbot_sessions`; the child tables `chatbot_messages`, `lead_form_answers` and `lead_form_submission_question_refs` carry only a composite `(tenant_id, …)` FK to their parent) | The `booking`, `customer`, `staff`, `loyalty`, `notification` and `billing` migrations store `tenant_id` as a plain NOT NULL UUID with **no** FK, the same as any other cross-schema reference. Tenant existence is guaranteed by the request context (the BFF rejects unknown tenants), not by the database. Adding the FKs would be a deliberate design change (cross-schema coupling vs. DB-level integrity), not a doc fix. |
| Intra-context (same schema) | ✅ Yes | Always enforce referential integrity within a context |
| Cross-context (different schemas) | ❌ No | Store UUID only. Integrity enforced at application level via events. One exception: `shared.tenant_purge_work` → `billing.tenant_purge_jobs` (`shared` is not a bounded context). |

This is a direct consequence of the Context Isolation Contract in `docs/BOUNDED_CONTEXTS.md` (Rule 3).

### 3. Audit Columns
Every mutable table includes:
- `tenant_id` UUID NOT NULL (+ FK → `platform.tenants(id)` only for the `platform` tables that have it, see §2)
- `created_at` TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
- `updated_at` TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now() (mutable rows only; some child and older tables with mutable rows have none, so each table's own column list is authoritative)

> The per-table rows below that write `DEFAULT now()` without `NOT NULL` are shorthand: every migration declares both audit columns `NOT NULL`.

Optional where relevant:
- No `deleted_at` soft-delete column exists on any table — records are retained and deactivated through status/active flags instead
- `created_by` / `updated_by` UUID — where the actor matters for audit

---

## Schema: `platform`

Owned by: **Platform Context** (`src/contexts/platform/`)

### `platform.tenants`
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| name | VARCHAR(255) | NOT NULL |
| slug | VARCHAR(100) | UNIQUE, NOT NULL — the `Slug` VO checks characters only; `SlugPolicy` (`contexts/platform/domain/slug-policy.ts`) enforces length 3–30, no leading/trailing hyphen and the reserved-word list (no schema change) |
| settings | JSONB | NOT NULL DEFAULT `'{}'` — full schema → `docs/TENANTS_SETTINGS_SCHEMA.md` |
| created_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| updated_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| **INDEX** (standalone) *(built, M26-S08 `AddTenantsCreatedAtIndex`, expand-only)* | (created_at, id) | `IDX_platform_tenants_created_at`: the keyset listing Billing self-heal walks through the tenant-info port (`created_at ASC, id ASC`); no `tenant_id`, so it is a cross-tenant-job index |

### `platform.hotsite_configs`
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, FK → `platform.tenants(id)`, UNIQUE |
| branding | JSONB | NOT NULL DEFAULT '{}'. `HotsiteBranding` shape — ~21 fields (colors, fonts, logo, borderRadius, buttonRadius, buttonStyle, spacing, shadowStyle, headingWeight, headingTransform, brand identity); see `docs/DOMAIN_MODEL.md`'s `HotsiteConfig` aggregate for the full field list, not just `primary_color`/`logo_url`/`font` |
| layout | JSONB | NOT NULL DEFAULT '[]'. Array of modules: `[{ type, data }]` |
| seo | JSONB | NOT NULL DEFAULT `'{"title": null, "description": null}'::jsonb` — `{ title, description }`, both nullable; tenant-configured SEO overrides |
| is_published | BOOLEAN | NOT NULL DEFAULT false |
| created_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| updated_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| version | INTEGER | NOT NULL DEFAULT 1 — optimistic-locking column |
| **UNIQUE** | (tenant_id) | `UQ_platform_hotsite_configs_tenant_id`; no separate index |

### `platform.chatbot_sessions`

One chat widget conversation. Cap enforcement (`docs/USE_CASES.md` UC-033) `COUNT`s rows here directly — no separate counter table.

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, FK → `platform.tenants(id)` |
| client_ip | VARCHAR(45) | NOT NULL — abuse/cost-control signal (IPv4/IPv6), distinct from `id`'s job of conversation continuity |
| started_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| last_message_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| conversation_date | DATE | NOT NULL — tenant-timezone date bucket, used by the per-day caps |
| message_count | SMALLINT | NOT NULL DEFAULT 0 |
| status | VARCHAR(10) | NOT NULL DEFAULT `'ACTIVE'` — `'ACTIVE'`, `'CLOSED'`, `'CAPPED'` |
| **UNIQUE** | (tenant_id, id) | Composite FK target for `chatbot_messages` |
| **INDEX** | (tenant_id, conversation_date) | Layer 1 cap: daily conversations per tenant |
| **INDEX** | (tenant_id, client_ip, conversation_date) | Layer 2 cap: daily conversations per tenant+IP |
| **INDEX** | (tenant_id, status, last_message_at) | Layer 3 cap: concurrent conversations (live-ness proxy) |
| **INDEX** | (started_at, last_message_at) | UC-035 retention purge (M19-S07): supports `ChatbotRetentionPurgeJob`'s daily, cross-tenant `WHERE started_at < :cutoff AND last_message_at < :cutoff` scan — without it, that query full-table-scans as the table grows, same rationale as `chatbot_messages`'s own `(created_at)` index below |

### `platform.chatbot_messages`

The actual chat log — visitor questions and bot answers, both sides, not just metadata. Needed because the LLM is stateless between calls (history must be resent) and as the per-message cost audit trail.

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| session_id | UUID | NOT NULL |
| tenant_id | UUID | NOT NULL — first column of the composite FK `(tenant_id, session_id)` below; no direct FK to `platform.tenants` |
| role | VARCHAR(9) | NOT NULL — `'USER'` \| `'ASSISTANT'` |
| content | TEXT | NOT NULL |
| input_tokens | INTEGER | NOT NULL DEFAULT 0, `CHECK (>= 0)` |
| output_tokens | INTEGER | NOT NULL DEFAULT 0, `CHECK (>= 0)` |
| model_id | VARCHAR(100) | NOT NULL — recorded per-message since a tenant can override its LLM provider/model |
| cost_usd | NUMERIC(12,8) | NOT NULL DEFAULT 0, `CHECK (cost_usd >= 0)` — added by a follow-up migration (`1748400000011`, after `1748400000010` had already shipped to staging). Computed and stored once, at send-time, by the adapter that produced the message: OpenRouter's adapter reads its provider-confirmed `usage.cost`; Anthropic's and OpenAI's adapters compute it from `input_tokens`/`output_tokens` against their own private pricing constant, since neither provider returns cost in its response. Stored directly rather than reconstructed later from tokens, so a mid-day pricing-constant change never retroactively re-prices messages already sent under the old rate. Scale 8 (not `chatbot_provider_balance.remaining_usd`'s 4) — a single message routinely costs a small fraction of a cent |
| created_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **FK (composite)** | (tenant_id, session_id) → `platform.chatbot_sessions(tenant_id, id)` | Tenant-safe — a message can never reference another tenant's session |
| **INDEX** | (tenant_id, session_id) | History reassembly for a given session |
| **INDEX** | (created_at) | Required for the platform-wide daily spend circuit breaker's `WHERE created_at >= CURRENT_DATE` aggregate — without it, that query full-table-scans on every session-start request, platform-wide, as the table grows |

### `platform.chatbot_provider_balance`

Single-row-per-provider, platform-wide, not tenant-scoped. Two independent write paths update different columns on the same row — never a full-row replace from either side (see "Write discipline" below):
- `remaining_usd`/`checked_at`: upserted by S08's periodic poll (UC-036) against the provider's own account API (OpenRouter's `GET /api/v1/credits`).
- `last_success_at`/`last_failure_at`: upserted by `SendChatMessageUseCase` (S05/S06) at send-time, reflecting whether the most recent real LLM call for that provider succeeded or failed — the passive signal UC-034's provider-health condition (c) reads.

| Column | Type | Constraints |
|--------|------|-------------|
| provider | VARCHAR(32) | PRIMARY KEY — e.g. `'openrouter'` |
| remaining_usd | NUMERIC(10,4) | NULL — absent until S08's first successful poll for this provider; also genuinely absent for Anthropic/OpenAI, which have no prepaid-balance concept (`docs/USE_CASES.md` UC-034) |
| checked_at | TIMESTAMP WITH TIME ZONE | NULL, no DEFAULT — set alongside `remaining_usd`. The original migration's `DEFAULT now()` is dropped along with `NOT NULL`, not just the latter — otherwise Postgres would silently substitute `now()` on an INSERT that deliberately omits this column (the health-only write path), producing a value that misleadingly implies a balance poll happened when it didn't |
| last_success_at | TIMESTAMP WITH TIME ZONE | NULL — most recent real `ILlmProvider.complete()` success for this provider, across any tenant |
| last_failure_at | TIMESTAMP WITH TIME ZONE | NULL — most recent real `ILlmProvider.complete()` failure for this provider, across any tenant. **Never set by a cap/volume rejection** (daily/IP/concurrency/message/length caps, global spend breaker, balance floor) — only by a genuine provider-call failure (timeout/upstream error/insufficient credits) |

**Write discipline (mandatory):** every writer must use a partial-column upsert (e.g. TypeORM `repository.upsert(entityLike, ['provider'])`, which generates `INSERT ... ON CONFLICT (provider) DO UPDATE SET <only the listed columns>`) — never `Repository.save()` on a fully-populated entity object, and never a raw full-row `UPDATE`. S08's balance write must only ever touch `remaining_usd`/`checked_at`; S05/S06's health write must only ever touch `last_success_at`/`last_failure_at`. Either writer touching the other's columns would silently clobber it — S08 polls every 15-30 minutes, so a naive full-row write from that path would wipe health data on every poll.

**Health-write ordering guard:** two concurrent `recordCallOutcome()` calls can reach Postgres out of chronological order (e.g. a slow FAILURE request's write landing after a newer SUCCESS write already committed). A plain `EXCLUDED`-based upsert would let the older write silently clobber the newer timestamp, corrupting the cooldown resolution below. `TypeOrmChatbotProviderBalanceRepository.recordCallOutcome()` guards each column independently via TypeORM's `orUpdate()` `overwriteCondition` (`... DO UPDATE SET last_success_at = EXCLUDED.last_success_at WHERE last_success_at IS NULL OR last_success_at < EXCLUDED.last_success_at`, and the equivalent for `last_failure_at`) — an incoming write only applies when the column has never been set or the incoming timestamp is strictly newer.

**Provider health resolution (UC-034 condition c):** the resolved provider is "failing a health check" only if `last_failure_at` is more recent than `last_success_at` **and** that failure happened within the last `CHATBOT_PROVIDER_HEALTH_COOLDOWN_MINUTES` (env var, default `5`) — a half-open/circuit-breaker cooldown, not a permanent trip. Without the cooldown, a single transient failure would take the widget dark forever: `available: false` means the widget never renders at all (UC-034 A1), so no visitor could ever attempt the message that would produce a new success to clear it. Once the cooldown elapses, the widget optimistically shows as available again, giving the next real visitor's attempt the chance to either confirm recovery (writes a fresh `last_success_at`) or restart the cooldown (writes a fresh `last_failure_at`). A cap/volume rejection (daily/IP/concurrency/message/length/spend/balance) must never be recorded here — only the actual `provider.complete()` call failing counts (see S05's `send-chat-message.use-case.ts` — the cap checks throw before that call is ever reached, so structurally can't land in its `catch` block).

### `platform.lead_form_configs`

One row per tenant — question catalog + audience gating for the `LEAD_FORM` hotsite module (`docs/USE_CASES.md` UC-037). The promoted domain rationale lives in `docs/DOMAIN_MODEL.md`.

| Column | Type | Constraints |
|--------|------|-------------|
| tenant_id | UUID | PRIMARY KEY, FK → `platform.tenants(id)` |
| audience_mode | VARCHAR(20) | NOT NULL DEFAULT `'GUEST_AND_CUSTOMER'` — `'GUEST_AND_CUSTOMER'` \| `'CUSTOMER_ONLY'` |
| questions | JSONB | NOT NULL DEFAULT `'[]'` — array, ≤20 entries, `{id, label, type, required, options?, order}` |
| updated_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| version | INTEGER | NOT NULL DEFAULT 1 — optimistic-locking column, added by `1748500000005-AddVersionToLeadFormConfigs.ts` (mirrors `hotsite_configs.version`; Codex review, M20-S08 PR #429, 2026-08-26 — this aggregate is written in the same transaction as `hotsite_configs` and had no concurrency guard at all) |

**Why JSONB, not a child table:** the question catalog is always read and written as one atomic unit by exactly one actor (the manager editing the form) — never queried or joined per-question, same justification `hotsite_configs.layout` already uses. Bounds are small and fixed (20 questions × 10 options, worst case a few KB) — safe to fetch on every `/[slug]/lead-form` page load with no pagination concerns.

### `platform.lead_form_submissions`

One row per visitor submission (`docs/USE_CASES.md` UC-039/UC-040).

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY (uuidv7) |
| tenant_id | UUID | NOT NULL, FK → `platform.tenants(id)` |
| customer_id | UUID | NULLABLE — UUID-only cross-context reference to Customer, no FK (`docs/ANTI_PATTERNS.md`'s "cross-schema DB FK between contexts" row). Set whenever the submitter was authenticated, in either audience mode |
| name | VARCHAR | NOT NULL |
| email | VARCHAR | NOT NULL — validated via the existing `Email` VO |
| phone | VARCHAR | NOT NULL — validated via the existing `PhoneNumber` VO |
| answers | JSONB | NOT NULL — array of `{questionId, questionLabel, questionType, answerValue}` (full snapshot — see `docs/DOMAIN_MODEL.md` § `LeadFormSubmission` for why) |
| submitted_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| expires_at | TIMESTAMP WITH TIME ZONE | NOT NULL — computed once at insert from the tenant's `retentionMonths` at that moment, never recomputed live |
| ip_address | VARCHAR(45) | NOT NULL — abuse-investigation trail, also the rate-limit key (same `VARCHAR(45)` sizing as `chatbot_sessions.client_ip` — IPv4/IPv6) |
| **UNIQUE** | (tenant_id, id) | Composite FK target for `lead_form_answers` (M20-S12) — same discipline as `chatbot_messages` → `chatbot_sessions` and `booking_lines` → `bookings`. **Required, not optional**: Postgres rejects a composite FK whose referenced columns have no unique constraint/index — this must land in the same migration that first creates the table (S02), not be added later, so `lead_form_answers`'s FK (S12) has something to reference |
| **INDEX** | (tenant_id, submitted_at DESC) | Paginated Leads Submissions list (UC-041), the tenant-daily-cap `COUNT` query (mirrors `chatbot_sessions`'s `(tenant_id, conversation_date)` layer-1 cap index), and UC-041's `submittedFrom`/`submittedTo` date-range filter (M20-S12, `docs/API_CONTRACTS.md`) — a plain range scan on `submitted_at` already served by this same index, no new index needed |
| **INDEX** | (tenant_id, ip_address, submitted_at) | Per-IP-daily-cap `COUNT` query (mirrors `chatbot_sessions`'s `(tenant_id, client_ip, conversation_date)` layer-2 cap index) |
| **INDEX** | (tenant_id, expires_at) | Per-tenant `expires_at` range queries — not the retention purge itself (see standalone index below); this composite serves any future tenant-scoped expiry lookup |
| **INDEX** | (expires_at) | Standalone, added M20-S04 (Codex review finding, PR #422): `LeadFormRetentionPurgeJob`'s daily purge (UC-043) is an unscoped cross-tenant `WHERE expires_at < now()` — matching `ExpirePointsJob`/`ChatbotRetentionPurgeJob`'s own precedent, no per-tenant loop — so it cannot seek the composite index above (led by `tenant_id`, which this query never filters on). Mirrors `chatbot_messages.IDX_platform_chatbot_messages_created_at` |

### `platform.lead_form_submission_question_refs`

One row per distinct question represented in a submission snapshot. This is a narrow, write-once
projection maintained by `TypeOrmLeadFormSubmissionRepository` in the same transaction as
`lead_form_submissions`; it lets UC-037 determine `hasSubmissions` through an indexed lookup
without expanding every retained JSONB answer array. It is not a replacement for M20-S12's richer
`lead_form_answers` search projection: it intentionally contains only the identity needed here.

| Column | Type | Constraints |
|--------|------|-------------|
| tenant_id | UUID | NOT NULL — first column of the composite PK/FK; tenant-safe reference boundary |
| submission_id | UUID | NOT NULL — composite FK `(tenant_id, submission_id)` → `platform.lead_form_submissions(tenant_id, id)`, `ON DELETE CASCADE` so retention purge cannot orphan projection rows |
| question_id | UUID | NOT NULL — snapshotted question ID, extracted from the JSONB `answers` array at write time (`submission.answers[].questionId`, always a real UUID — client-generated via `crypto.randomUUID()` on the admin panel, validated by `LeadFormQuestionSchema`'s `z.uuid()`). Matches every other ID column in this schema; not a foreign key to `lead_form_configs`' own question catalog, since a question can be edited/removed after submission |
| **PRIMARY KEY** | (tenant_id, submission_id, question_id) | One row per question per submission, deduplicated even if malformed historical JSON has duplicate entries |
| **INDEX** | (tenant_id, question_id) | UC-037's `hasSubmissions` lookup: `SELECT DISTINCT question_id ... WHERE tenant_id = ? AND question_id = ANY(?)` |

### `platform.lead_form_answers`

One row per **question** per submission (not one row per submission) — `MULTIPLE_CHOICE` flattens to one row per selected option (see below) — a denormalized search index derived from `lead_form_submissions.answers`, maintained by the same repository/transaction, never a domain aggregate of its own. Exists specifically to support UC-041's structured search (M20-S12/S13): filtering by *this specific question's* answer, and ANDing several such filters together ("estado civil = casado" AND "mora em São Paulo"), which a single flattened text blob cannot do correctly (it can't attribute a matched term to a specific question, so it can't AND two question-scoped conditions without false positives). The `lead_form_submissions.answers` JSONB column is unaffected and stays the sole source for the detail view (UC-041 main flow) — this table is write-once, read-only-for-search, never rendered directly.

**Retention purge (M20-S04, extended by M20-S12):** this table's FK to `lead_form_submissions` carries **`ON DELETE CASCADE`** — unlike `chatbot_messages`/`chatbot_sessions`' own no-cascade precedent, `lead_form_answers` rows have no lifecycle independent of their parent submission (no separate age-based retention of their own), so cascade is a genuine simplification rather than the functionally-inert no-op it would be for chatbot's own already-decoupled, message-age-driven retention. `LeadFormRetentionPurgeJob` (UC-043) only deletes the `lead_form_submissions` rows; Postgres removes the matching `lead_form_answers` rows automatically.

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY (uuidv7) |
| tenant_id | UUID | NOT NULL — first column of the composite FK `(tenant_id, submission_id)` below; no direct FK to `platform.tenants` |
| submission_id | UUID | NOT NULL — composite FK `(tenant_id, submission_id)` → `platform.lead_form_submissions(tenant_id, id)`, tenant-safe (blocks cross-tenant reference at the DB level, same discipline as `chatbot_messages` → `chatbot_sessions`), `ON DELETE CASCADE` so retention purge cannot orphan answer rows. Requires `lead_form_submissions`'s own `UNIQUE (tenant_id, id)` above to exist first |
| question_id | UUID | NOT NULL — the question's `id` at submission time (informational; matching is by `question_label`, not this, since a question can be edited/removed after submission — see below) |
| question_label | TEXT | NOT NULL — snapshotted, not looked up live (same reasoning as the JSONB snapshot) |
| answer_value | TEXT | NOT NULL — one row per **selected option** for `MULTIPLE_CHOICE` (2 selected options → 2 rows, same `question_id`/`question_label`), one row for `TEXT`/`SINGLE_CHOICE`. Always a scalar string — the array-flattening happens once, at write time, so every row here is trivially `ILIKE`-able |
| **INDEX** | (tenant_id, submission_id, question_label) | The advanced filter's per-question `EXISTS` lookup — `question_label` matched by **exact equality** (the manager picks it from a dropdown, never types it — see `docs/API_CONTRACTS.md`), so a plain B-tree is the right and faster tool here, not trigram |
| **INDEX** | (tenant_id, question_label) | The `filter-options` endpoint's `SELECT DISTINCT question_label ... ORDER BY question_label` — the `(tenant_id, submission_id, question_label)` index above doesn't serve this well (`submission_id` sits between `tenant_id` and `question_label`, so it isn't sorted by label within one tenant); this dedicated index is |
| **INDEX (GIN)** | `answer_value gin_trgm_ops` | Partial/substring match on the answer text — both the basic free-text search box and every advanced filter's value side. Requires `CREATE EXTENSION IF NOT EXISTS pg_trgm` (this repo already has a precedent for extension-creating migrations: `btree_gist`, `apps/backend/src/contexts/booking/infrastructure/migrations/1748000000014-CreateBookingBookings.ts`). **Verified against the PostgreSQL docs (`pgtrgm.html`), not assumed:** a GIN index with `gin_trgm_ops` genuinely accelerates `LIKE`/`ILIKE` with a leading wildcard ("the search string need not be left-anchored," documented since PG 9.1) — a plain B-tree cannot do this at all, since a leading `%` has no fixed prefix to seek on. One real limitation from the same docs: "a pattern with no extractable trigrams will degenerate to a full scan" — a search term under 3 characters yields no trigrams and falls back to a sequential scan. The API/UI originally enforced a 3-character minimum to avoid this (M20-S12); revised in M20-S13 to only require non-empty. The unindexed fallback isn't a flat scan of this whole table: `applySearch()`'s per-question match is an `EXISTS` correlated on `(tenant_id, submission_id)`, covered by the `(tenant_id, submission_id, question_label)` index above, so it only costs a short ILIKE over one submission's own ≤20 answer rows — the real cost bound is a tenant's own submission count (up to ~730,000 at this feature's absolute configured ceiling), not this table's much larger cross-submission row total (see `packages/validation/src/lead-form-submission.ts` for the full reasoning and `docs/API_CONTRACTS.md`) |
| **INDEX (GIN)** | `question_label gin_trgm_ops` | Same mechanism, for the **basic** free-text search box only (which also matches partially against question labels, unlike the advanced filter's exact-match dropdown) |

**Basic search** (the single search box), always `tenant_id`-scoped on both sides of the query, never left implicit via the FK alone (per `CLAUDE.md` §2 invariant 2 — "every query filters `tenant_id`, no exceptions"):
`name ILIKE '%term%' OR email ILIKE '%term%' OR EXISTS (SELECT 1 FROM lead_form_answers a WHERE a.tenant_id = s.tenant_id AND a.submission_id = s.id AND (a.question_label ILIKE '%term%' OR a.answer_value ILIKE '%term%'))`.

**Advanced search** (structured, ANDed filters — e.g. "estado civil contém casado" AND "mora contém São Paulo"), same explicit `tenant_id` scoping: one `EXISTS (SELECT 1 FROM lead_form_answers a WHERE a.tenant_id = s.tenant_id AND a.submission_id = s.id AND a.question_label = :label AND a.answer_value ILIKE '%' || :value || '%')` per filter row, ANDed in the outer `WHERE`.

**Tenant purge (M27-S14).** The PLATFORM step runs last, after the other eight participants, and erases `chatbot_messages`, `chatbot_sessions`, `lead_form_submission_question_refs`, `lead_form_answers`, `lead_form_submissions`, `lead_form_configs`, `hotsite_configs`, then the `tenants` row (which frees the slug), and then revalidates the frontend. `chatbot_provider_balance` is global and stays.

---

## Schema: `customer`

Owned by: **Customer Context** (`src/contexts/customer/`)

### `customer.customers`
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| google_oauth_id | VARCHAR(255) | NOT NULL |
| email | VARCHAR(255) | NOT NULL |
| name | VARCHAR(255) | NOT NULL |
| phone | VARCHAR(20) | NULLABLE |
| default_address | JSONB | NULLABLE — `{ street, number, complement, neighborhood, city, state, zipCode }`. Used only to pre-fill booking form. The booking stores its own copy. |
| created_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| updated_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| **UNIQUE** | (tenant_id, google_oauth_id) — `UQ_customer_customers_tenant_oauth` | One row per Google account per tenant; also serves the OAuth lookup |
| **INDEX** | (tenant_id) — `IDX_customer_customers_tenant_id` | Tenant base filter |
| **INDEX** | (tenant_id, google_oauth_id) — `IDX_customer_customers_tenant_oauth` | Plain index on the same columns as the unique above (created by the first migration, before the unique existed) |

> No UNIQUE on `google_oauth_id` alone — same person can be a customer in multiple tenants as separate rows.

Tenant purge (UC-132, M27-S07): the schema's tables are erased in the order of `CUSTOMER_PURGE_TABLES` (`src/contexts/customer/domain/customer-purge-tables.ts`). It lists every table of this schema (no foreign key leaves or enters the schema), and `typeorm-customer-tenant-eraser.repository.integration.spec.ts` fails if a table or a foreign-key order is missing from it. A new `customer` table is added to the list in the same change. Deleting `WHERE tenant_id = $1` leaves the same Google account's rows at other tenants untouched.

---

## Schema: `staff`

Owned by: **Staff Context** (`src/contexts/staff/`)

### `staff.staff`
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| google_oauth_id | VARCHAR(255) | NULLABLE — set on first login (UC-025) |
| email | VARCHAR(255) | NOT NULL |
| name | VARCHAR(255) | NULLABLE — single field, not split first/last |
| role | VARCHAR(20) | NOT NULL, CHECK IN ('MANAGER','STAFF') |
| is_active | BOOLEAN | NOT NULL DEFAULT true — staff rows are provisioned active from creation; `google_oauth_id IS NULL` signals "pending invite", not `is_active` (`CLAUDE.md` §2 invariant 6) |
| invited_by | UUID | NULLABLE — the inviting MANAGER's staff id, or `SYSTEM_ACTOR_ID` for the first MANAGER created at tenant provisioning (migration `1748000000001`) |
| deactivated_by | UUID | NULLABLE — the deactivating MANAGER's staff id; cleared on reactivation (migration `1748000000001`) |
| created_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| updated_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| **UNIQUE** | (tenant_id, google_oauth_id) WHERE google_oauth_id IS NOT NULL — `UQ_staff_tenant_google_oauth_id` | Partial, because a pending invite has no `google_oauth_id` yet. Per-tenant unique — this is what *allows* the same person to have separate active rows at multiple tenants, not what prevents it (staff are multi-tenant, same shape as customers) |
| **UNIQUE** | (tenant_id, email) | Required for invite flow (UC-025, UC-028) |
| **INDEX** | (tenant_id) — `IDX_staff_staff_tenant_id` | Tenant base filter |
| **INDEX** | (tenant_id, email) — `IDX_staff_staff_tenant_email` | Plain index beside the `UQ_staff_tenant_email` unique (created unquoted, so the database name is lower-case, `uq_staff_tenant_email`) (created by the first migration) |
| **INDEX** | (tenant_id, google_oauth_id) — `IDX_staff_staff_tenant_oauth` | Plain (non-partial) OAuth lookup beside the partial unique above |

Tenant purge (UC-132, M27-S08): the schema's tables are erased in the order of `STAFF_PURGE_TABLES` (`src/contexts/staff/domain/staff-purge-tables.ts`). It lists every table of this schema (no foreign key leaves or enters the schema; Booking's `created_by_staff_id`, `ref_id` and `owner_staff_id` are plain UUID columns erased by the BOOKING step), and `typeorm-staff-tenant-eraser.repository.integration.spec.ts` fails if a table or a foreign-key order is missing from it. A new `staff` table is added to the list in the same change. Deleting `WHERE tenant_id = $1` leaves the same Google account's rows at other tenants untouched. No `StaffDeactivated` event is published, so Booking's staff-deactivation cascade never runs against a tenant being erased. The Google link (`google_oauth_id`, `name`) is written by an update-only statement, so a row erased meanwhile is never re-created.

---

## Schema: `booking`

Owned by: **Booking Context** (`src/contexts/booking/`)

Tenant purge (UC-132, M27-S06): the context's tables are erased children-first in the order of `BOOKING_PURGE_TABLES` (`src/contexts/booking/domain/booking-purge-tables.ts`). It lists every table of this schema (no foreign key leaves or enters the schema), and `typeorm-booking-tenant-eraser.repository.integration.spec.ts` fails if a table, a foreign-key order or a foreign-key index is missing from it. A new `booking` table is added to the list in the same change.

### `booking.services`
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| name | VARCHAR(255) | NOT NULL |
| description | TEXT | |
| price_amount | NUMERIC(10,2) | NOT NULL |
| duration_minutes | INTEGER | NOT NULL CHECK > 0. For a service with legs it is always the legs' span (sum of leg durations + every transition gap except the last leg's) — written by `Service.setLegs()`, recomputed by `Service.update()`, backfilled by migration `1748500000024` (M23-S11b); existing `booking_lines.duration_mins_at_booking` snapshots are unchanged |
| loyalty_points_value | INTEGER | NOT NULL DEFAULT 0 CHECK >= 0 |
| requires_pickup_address | BOOLEAN | NOT NULL DEFAULT false |
| is_active | BOOLEAN | NOT NULL DEFAULT true |
| created_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| updated_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| **INDEX** | (tenant_id) — `IDX_booking_services_tenant_id` | Tenant base filter |
| **INDEX** | (tenant_id, is_active) — `IDX_booking_services_tenant_active` | Fast active service list |
| **UNIQUE** | (tenant_id, id) — `UQ_booking_services_tenant_id` | Composite FK target for `booking_lines` and the other intra-context references (migration `1748000000014`) |

### `booking.bookings`
A booking is the parent of one or more `booking_lines`. All service-level details live on the lines.

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| status | VARCHAR(30) | NOT NULL DEFAULT 'PENDING' — PENDING, INFO_REQUESTED, APPROVED, REJECTED, COMPLETED, CANCELLED, NO_SHOW |
| type | VARCHAR(20) | NOT NULL CHECK IN ('GUEST','CUSTOMER') |
| customer_id | UUID | NULLABLE — no FK (cross-context ref to `customer.customers`) |
| contact_email | VARCHAR(255) | NOT NULL |
| contact_name | VARCHAR(255) | NOT NULL |
| contact_phone | VARCHAR(30) | NOT NULL |
| contact_address | JSONB | NULLABLE — `{ street, number, complement?, neighborhood, city, state, zipCode }` — optional general address |
| pickup_address | JSONB | NULLABLE — same shape as `contact_address` — non-null when any line has `requires_pickup_address_at_booking = true` |
| notes | TEXT | NULLABLE |
| scheduled_at | TIMESTAMPTZ | NOT NULL |
| scheduled_end_at | TIMESTAMPTZ | NOT NULL — `scheduled_at + total_duration_mins`; the range end that the feature-removal blockers query reads |
| total_duration_mins | INTEGER | NOT NULL — denormalised SUM of `booking_lines.duration_mins_at_booking` |
| total_price_amount | NUMERIC(10,2) | NOT NULL — denormalised SUM of `booking_lines.price_at_booking_amount` |
| total_actual_price_amount | NUMERIC(10,2) | NULLABLE — null until COMPLETED; net total = SUM of `booking_lines.actual_price_charged_amount` (gross) minus `discount_amount` (equals the gross sum when `discount_amount` is null) |
| discount_points_used | INTEGER | NULLABLE — loyalty points redeemed as a discount on this booking's completion (UC-009 A6); null = no discount applied |
| discount_amount | NUMERIC(10,2) | NULLABLE — currency amount deducted from `total_actual_price_amount` via `discount_points_used`; null = no discount applied |
| before_service_photo_urls | TEXT[] | NOT NULL DEFAULT '{}' — before-service photos |
| after_service_photo_urls | TEXT[] | NOT NULL DEFAULT '{}' — after-service photos (UC-009) |
| admin_notes | TEXT | NULLABLE |
| info_request_message | TEXT | NULLABLE — admin's prompt to customer (UC-005) |
| info_requested_at | TIMESTAMPTZ | NULLABLE |
| info_requested_by | UUID | NULLABLE — no FK (cross-context ref to `staff.staff`) |
| info_response_message | TEXT | NULLABLE — customer's reply notes (UC-005) |
| info_submitted_at | TIMESTAMPTZ | NULLABLE |
| approved_at | TIMESTAMPTZ | NULLABLE |
| approved_by | UUID | NULLABLE — no FK (cross-context ref to `staff.staff`) |
| completed_at | TIMESTAMPTZ | NULLABLE |
| completed_by | UUID | NULLABLE — no FK (cross-context ref to `staff.staff`) |
| cancelled_at | TIMESTAMPTZ | NULLABLE |
| cancelled_by | UUID | NULLABLE — no FK (staff or customer UUID) |
| cancellation_reason | TEXT | NULLABLE |
| rejected_at | TIMESTAMPTZ | NULLABLE |
| rejected_by | UUID | NULLABLE — no FK (cross-context ref to `staff.staff`) |
| rejection_reason | TEXT | NULLABLE |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| version | INTEGER | NOT NULL DEFAULT 1 — optimistic-locking column (`@VersionColumn`) |
| **UNIQUE** | (tenant_id, id) | Composite FK target for `booking_lines` |
| **CHECK** | `CHK_booking_bookings_discount_consistency` | `discount_points_used`/`discount_amount` must be both `NULL` or both `> 0` |
| **EXCLUDE** *(retired by M22-S03 — see below)* | `EX_booking_bookings_approved_slot` — `USING gist (tenant_id WITH =, tstzrange(scheduled_at, scheduled_end_at, '[)') WITH &&) WHERE (status = 'APPROVED')` | Dropped by migration `1748500000014-DropTenantWideExclusion` once `booking.resource_occupancy`'s own GIST exclusion constraint (`EX_booking_resource_occupancy_locked_window`) was live and backfilled — that constraint now enforces the same no-overlap invariant per-resource instead of per-tenant; `version` alone still cannot catch this (see `docs/ENGINEERING_RULES_BACKEND.md` § Transactions) |
| **INDEX** | (tenant_id) | Tenant-scoped base filter |
| **INDEX** | (tenant_id, status) | Main dashboard query |
| **INDEX** | (tenant_id, customer_id) | Customer booking history |
| **INDEX** | (tenant_id, scheduled_at) | Calendar availability |

**Rules:**
- `≥ 1 booking_line` required. Application-enforced by `Booking.requestBooking()`.
- `total_price_amount`, `total_duration_mins`, `total_actual_price_amount` are denormalised for fast list queries.
- `pickup_address` must be non-null if any `booking_lines.requires_pickup_address_at_booking = true`. Enforced by the aggregate.
- `discount_points_used`/`discount_amount` are set once at completion (UC-009 A6) when a loyalty discount was applied; both remain `NULL` otherwise.

### `booking.booking_lines`
One row per service unit. Snapshots from `booking.services` at request time — intra-context FKs apply.

| Column | Type | Constraints |
|--------|------|-------------|
| line_id | UUID | PRIMARY KEY |
| booking_id | UUID | NOT NULL |
| tenant_id | UUID | NOT NULL — denormalised for composite FK / tenant isolation |
| service_id | UUID | NOT NULL — intra-context ref to `booking.services` |
| service_name_at_booking | VARCHAR(255) | NOT NULL — snapshot of `services.name` at booking time |
| price_at_booking_amount | NUMERIC(10,2) | NOT NULL — non-negative is app-enforced (`Money`), no DB CHECK — snapshot of `services.price_amount` |
| duration_mins_at_booking | INTEGER | NOT NULL — positive is app-enforced, no DB CHECK — snapshot of `services.duration_minutes`, or of the customer's own submitted `durationMinutes` when the service's `duration_policy = 'CUSTOMER_SELECTED'` (M23-S02, locked at story-discovery — no separate column needed for the variable-duration case, this one is reused) |
| points_value_at_booking | INTEGER | NOT NULL DEFAULT 0 — non-negative is app-enforced, no DB CHECK — snapshot of `services.loyalty_points_value` |
| requires_pickup_address_at_booking | BOOLEAN | NOT NULL DEFAULT false — snapshot of `services.requires_pickup_address` |
| actual_price_charged_amount | NUMERIC(10,2) | NULLABLE — non-negative is app-enforced, no DB CHECK — null until COMPLETED; zero = waived |
| **FK (composite)** | (tenant_id, booking_id) → `booking.bookings(tenant_id, id)` | Tenant-safe |
| **FK (composite)** | (tenant_id, service_id) → `booking.services(tenant_id, id)` | Intra-context |
| **INDEX** | (tenant_id) | Tenant-scoped base filter |
| **INDEX** | (tenant_id, booking_id) | Load all lines for a booking |
| **INDEX** | (tenant_id, service_id) | All bookings for service X |

**Rules:**
- Lines are INSERT-only once booking is APPROVED. Application-enforced.
- All snapshot fields (`service_name_at_booking`, `price_at_booking_amount`, `duration_mins_at_booking`, `points_value_at_booking`, `requires_pickup_address_at_booking`) are immutable after insert.
- `actual_price_charged_amount` defaults to `price_at_booking_amount` if staff does not override at completion.

### `booking.schedule_closures`
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| resource_id | UUID | NULLABLE — FK (tenant_id, resource_id) → `booking.resources`. `NULL` = tenant-wide (today's behavior, unchanged default); set = scoped to one resource. Added M21 Cluster 1. |
| date | DATE | NOT NULL — calendar date (YYYY-MM-DD) in tenant timezone |
| start_time | TIME | NULLABLE — null = full-day closure |
| end_time | TIME | NULLABLE — null = full-day closure |
| reason | VARCHAR(50) | NOT NULL — CHECK IN ('STAFF_DAY_OFF', 'MAINTENANCE', 'HOLIDAY') |
| notes | TEXT | NULLABLE |
| created_by | UUID | NOT NULL — staffId who created this closure |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **INDEX** | (tenant_id) | Tenant-scoped queries |
| **INDEX** | (tenant_id, date) | Date lookup for availability |
| **INDEX** | (tenant_id, resource_id, date) | Resource-scoped date lookup (M21 Cluster 1) |

**Rules:**
- `start_time` and `end_time` are either both null (full-day) or both set (partial window) (DB CHECK `CHK_booking_schedule_closures_time_pair`)
- When both set: `end_time > start_time`
- No overlapping `(tenant_id, resource_id, date)` windows — enforced by the use case (not a DB unique constraint, since arbitrary time-range overlap cannot be expressed as a simple unique index). No constraint trap here: this rule was already app-enforced, not a DB unique, so it extends cleanly to resource scope (M21 Cluster 1). **Race closed via advisory lock (M21-S03, PR #460 round 4):** `CloseScheduleUseCase` acquires the same per-`(tenant_id, date)` `pg_advisory_xact_lock` (`ITenantLockPort`, shared with `schedule_openings`' checks below; booking creation does not take it, see `docs/LOCK_CATALOG.md` § Known hazards (H6)) before re-running the overlap check inside the write transaction — two concurrent closure creates for overlapping windows on the same date can no longer both pass the check before either commits.
- A tenant-wide closure (`resource_id IS NULL`) blocks every resource; a resource-scoped closure blocks only that resource, even when a tenant-wide opening exists for the same date.

---

### `booking.schedule_openings`
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| resource_id | UUID | NULLABLE — FK (tenant_id, resource_id) → `booking.resources`. `NULL` = tenant-wide; set = scoped to one resource. Added M21 Cluster 1. |
| date | DATE | NOT NULL — calendar date in tenant timezone |
| start_time | TIME | NOT NULL — opening window start (HH:MM) |
| end_time | TIME | NOT NULL — opening window end (HH:MM) |
| notes | TEXT | NULLABLE |
| created_by | UUID | NOT NULL — staffId |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **INDEX** | (tenant_id) | Tenant-scoped queries |
| **UNIQUE** | (tenant_id, date) WHERE resource_id IS NULL | Only one tenant-wide opening override per date per tenant |
| **UNIQUE** | (tenant_id, resource_id, date) WHERE resource_id IS NOT NULL | Only one resource-scoped opening override per date per resource |

**Constraint trap fixed here (M21 Cluster 1):** the original plain `UNIQUE(tenant_id, date)` would silently stop enforcing "one opening per date" the moment `resource_id` became nullable — Postgres treats `NULL ≠ NULL`, so two tenant-wide openings for the same date would no longer collide under a naive `UNIQUE(tenant_id, resource_id, date)`. The two partial unique indexes above are the fix; a tenant-wide opening and a resource-scoped opening for the same date never collide with each other either way.

**Rules:**
- `end_time > start_time` (DB CHECK `CHK_booking_schedule_openings_time`)
- The day-of-week for `date` must be closed in the *effective* hours source (enforced by use case, not DB): for a tenant-wide opening (`resource_id IS NULL`), that source is `businessHours`; for a resource-scoped opening, it's the resource's own `working_hours[day]` when the resource has a non-null `working_hours`, falling back to the tenant's `businessHours[day]` when the resource's `working_hours` is `null` (inherits — matches `Resource`'s own documented inheritance rule). A resource can never be open on a day the tenant is closed (`Resource.create()`'s subset-of-tenant-hours validation already forbids that), so only the narrowing direction (resource closed on a day the tenant is open) is reachable in practice. (Corrected M21-S03, PR #460 round 1 — the original text here only mentioned `businessHours` unconditionally, contradicting UC-010f's own precondition text; Codex's review caught the drift.)
- A `ScheduleOpening` takes priority over `ScheduleClosure` and `businessHours` in the availability algorithm
- **A resource-scoped opening's window must always fit inside something the tenant itself has open for that date** (enforced by use case, not DB) — it never extends beyond a tenant opening/window. What bounds it depends on whether the day is normally open for the tenant: if `businessHours[day]` is set, that window *is* the bound directly — no explicit tenant-wide `ScheduleOpening` row is required, since the day is inherently open already (this is what makes the narrowing-direction scenario above reachable: a resource closed on a day the tenant is open, e.g. one stylist's day off, needs no separate tenant-wide opening to bound against). If `businessHours[day]` is `null` (the tenant is normally closed that day), an explicit tenant-wide opening must already exist for that date before a resource-scoped opening can be created at all — the manager/staff must open the tenant level first (`BOOKING_TENANT_OPENING_REQUIRED`, `422`, if none exists yet). (Corrected M21-S03, PR #460 round 3 — the original text here described this bound as optional whenever no tenant-wide opening happened to exist yet, which let a resource-scoped opening on an otherwise-closed date go completely unbounded; Codex's review caught this too, across two further rounds.)
- **A tenant-wide opening (`resource_id IS NULL`) cannot be deleted while a resource-scoped opening still depends on it** (enforced by use case, not DB): if any resource-scoped opening exists for the same `(tenant_id, date)`, `DELETE /schedule/openings/:id` on the tenant-wide row is rejected with `BOOKING_TENANT_OPENING_HAS_RESOURCE_DEPENDENTS` (`409`) instead of deleting — since that resource-scoped opening's own window bound (the rule directly above) only exists because this tenant-wide opening satisfied `BOOKING_TENANT_OPENING_REQUIRED` at creation time; deleting it first would leave the dependent resource-scoped opening's window unbounded by anything the tenant has open. The resource-scoped openings for that date must be removed first. Deleting a resource-scoped opening directly is never blocked. (Added M21-S03, PR #460 round 4 — Codex's review caught that the original DELETE endpoint had no such guard.)
- **Race closed via advisory lock (M21-S03, PR #460 round 4):** the delete-vs-create race the rule above targets — `RemoveScheduleOpeningUseCase` reading "no dependents yet" concurrently with `OpenScheduleUseCase` reading "tenant-wide opening exists" — is closed by both use cases acquiring the same per-`(tenant_id, date)` `pg_advisory_xact_lock` (`ITenantLockPort`) before their respective check, inside the write transaction. Whichever side wins the lock fully determines what the other one sees once it proceeds: a concurrent delete either sees the not-yet-committed create (dependents check finds it, blocks) or the create sees the already-committed delete (`TenantOpeningRequiredError`) — never a stale read of both.
- **Race closed via a real Postgres row lock, not a custom advisory lock (M21-S03, PR #460 round 7):** the tenant-window bound could still be invalidated by a concurrent `PATCH /tenants/settings` narrowing `businessHours[day]` — `businessHours` was read once by the controller (from `RequestContext`, sourced from the `platform` context's `Tenant` aggregate) before `OpenScheduleUseCase` ever ran, so a settings change mid-request could leave the window-bound check validating against a stale value. A first attempt at closing this with a second, tenant-scoped advisory lock (`lockTenantSettings`) turned out not to work: `OpenScheduleUseCase`'s "fresh" re-read still went through `CachingTenantRepository`'s up-to-60s read cache regardless of lock ordering — acquiring the lock guaranteed nothing about what the subsequent cached read would return (Codex PR #460 round-7 review, catching that the fix didn't actually close the race it claimed to). Fixed instead by reusing `ITenantRepository.findByIdForUpdate` — a real `SELECT ... FOR UPDATE` row lock already used by `UpdateHotsiteContentUseCase` for the identical class of cross-aggregate invariant (Tenant settings vs. another aggregate), which bypasses the cache entirely. `UpdateTenantSettingsUseCase` now reads, merges, and saves entirely inside its write transaction via `findByIdForUpdate` (previously read via the cached `findById`, before opening the transaction). `OpenScheduleUseCase` reaches the same row-locked read cross-context through a new `IBookingPlatformPort.getBusinessHoursAndLocaleForUpdate` method (backed by a new, uncached `GetTenantBusinessHoursForUpdateUseCase` — the existing cached `getBusinessHoursAndLocale`/`GetTenantByIdUseCase` pair stays as-is for their many other, non-transactional callers) before its authoritative day-closed and window-bound checks — the original `businessHours` snapshot only powers a fast, non-authoritative pre-check now. The `lockTenantDay` advisory lock above (a different mechanism, for `schedule_openings`/`schedule_closures` rows that don't exist yet to lock) is unaffected; `ITenantLockPort` stays booking-only since platform no longer needs it.

---

### `booking.resources`

> Introduced by M21 — Multi-Vertical Scheduling, Cluster 1 (Foundation). See `docs/discovery/multivertical-booking/multivertical-booking_DATA_MODEL.md` §2 for the full worked-example rationale.

Generic bookable unit. Every existing tenant receives one active `LOCATION` resource during the M21 backfill migration (`1748500000008-BackfillLocationResources`).

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| type | VARCHAR(20) | NOT NULL — CHECK IN ('LOCATION', 'STAFF', 'ROOM', 'EQUIPMENT') |
| ref_id | UUID | NULLABLE — staffId when `type = 'STAFF'`; no FK (cross-context ref to `staff.staff`) |
| name | VARCHAR(255) | NOT NULL |
| working_hours | JSONB | NULLABLE — same per-weekday `{ open, close }` shape as `tenants.settings.businessHours`, without a `timezone` key (inherits the tenant's). `NULL` = inherits tenant hours. |
| turnover_minutes | INT | NOT NULL DEFAULT 0 CHECK >= 0 |
| max_capacity | INT | NULLABLE CHECK > 0 when set — physical ceiling for `LOCATION`/`ROOM` and genuinely capacity-bearing `EQUIPMENT`; null for `STAFF` |
| is_active | BOOLEAN | NOT NULL DEFAULT true |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **UNIQUE** | (tenant_id, id) | Composite FK target for `schedule_closures`/`schedule_openings` above, and for tables Cluster 2+ adds |
| **UNIQUE** | (tenant_id, id, type) | Lets a future child pool/assignment row (Cluster 2+) prove the persisted `resource_type` matches the referenced resource |
| **UNIQUE** | (tenant_id, ref_id) WHERE type='STAFF' AND ref_id IS NOT NULL | One `Resource` per `Staff` row, DB-enforced without a cross-schema FK |
| **UNIQUE** | (tenant_id) WHERE type='LOCATION' AND is_active | Exactly one active default location resource per tenant |
| **CHECK** | `(type = 'STAFF') = (ref_id IS NOT NULL)` | A staff wrapper must reference a Staff ID; every other resource type must not |
| **CHECK** | `type != 'STAFF' OR max_capacity IS NULL` | `max_capacity` is a physical ceiling for LOCATION/ROOM/EQUIPMENT only — never set for STAFF |
| **INDEX** | (tenant_id, type, is_active) | Resource pickers filtered by type |
| **INDEX** | (tenant_id) — `IDX_booking_resources_tenant_id` | |

**Rules:**
- Every `working_hours` window must be a subset of the tenant's recurring `businessHours` window — application-enforced (aggregate/use-case validation), not a DB constraint.
- Deactivating a resource (`is_active = false`) never retroactively affects an existing approved appointment or materialized session — it stops future scheduling only.
- `Staff` remains unaware of `Resource` — Booking validates a referenced `STAFF`-type resource (same-tenant, existing, active, schedulable) through a narrow lookup adapter, and consumes `StaffDeactivated` (published by Staff Context) to cascade-deactivate the wrapping resource.
- **Race closed via advisory lock (M21-S06):** the staff-wrap-vs-`StaffDeactivated` race — a `Resource` create/update/reactivate reading "staff is active" concurrently with `CascadeStaffDeactivationUseCase` reading "no wrapping resource yet" — is closed by all four use cases acquiring the same per-`(tenant_id, staff_id)` `pg_advisory_xact_lock` (`ITenantLockPort.lockTenantStaff`) before their respective check, inside the write transaction. Same mechanism as `schedule_openings`'/`schedule_closures`' own advisory-lock races above, keyed on `(tenant_id, staff_id)` instead of `(tenant_id, date)`.

---

### `booking.services` — modified (M22 Cluster 2)

> Introduced by M22 — Multi-Vertical Scheduling, Cluster 2 (Service extensions + availability/exclusivity engine). See `docs/DOMAIN_MODEL.md` § Booking Context (`Service` aggregate) for the domain rationale.

| New column | Type | Constraints |
|--------|------|-------------|
| booking_model | VARCHAR(20) | NOT NULL DEFAULT 'APPOINTMENT' — CHECK IN ('APPOINTMENT', 'SESSION') |
| buffer_after_minutes | INT | NULLABLE — null on legged or SESSION services |
| default_approval_mode | VARCHAR(20) | NULLABLE — CHECK IN ('AUTO_CONFIRM', 'MANUAL_APPROVAL'); null inherits tenant `autoApproveEnabled` |
| manual_hold_minutes | INT | NULLABLE — null inherits platform default (30) |
| cancellation_window_hours_override | INT | NULLABLE — null inherits tenant `cancellationWindowHours`; read live by the customer self-cancel check and `cancellableUntil` (a booking uses the largest `override ?? tenant` across its lines) |
| reschedule_window_hours_override | INT | NULLABLE — null inherits the tenant `cancellationWindowHours` (not `cancellation_window_hours_override`) |
| min_booking_advance_hours_override | INT | NULLABLE — null inherits tenant `minBookingAdvanceHours`; a value can only raise it (clamped on read, M23-S33) |
| max_booking_advance_days_override | INT | NULLABLE — null inherits tenant `maxBookingAdvanceDays`; a value can only lower it (clamped on read, M23-S33) |
| recurrence_eligible | BOOLEAN | NOT NULL DEFAULT false |
| recurring_horizon_days | INT | NULLABLE — null inherits platform default (90); the maximum term of a recurring schedule — `endsOn` may not be later than `startsOn` + this many days (added by M23-S04's migration) |
| availability_alert_eligible | BOOLEAN | NOT NULL DEFAULT false |
| duration_policy | VARCHAR(20) | NOT NULL DEFAULT 'FIXED' — CHECK IN ('FIXED', 'CUSTOMER_SELECTED') |
| duration_min_minutes | INT | NULLABLE CHECK > 0 — set iff `duration_policy = 'CUSTOMER_SELECTED'` |
| duration_max_minutes | INT | NULLABLE CHECK >= duration_min_minutes — set iff `duration_policy = 'CUSTOMER_SELECTED'` |
| duration_increment_minutes | INT | NULLABLE CHECK > 0 — set iff `duration_policy = 'CUSTOMER_SELECTED'` |
| pricing_policy | VARCHAR(20) | NOT NULL DEFAULT 'FIXED' — CHECK IN ('FIXED', 'PER_TIME_INCREMENT') |
| pricing_increment_minutes | INT | NULLABLE CHECK > 0 — set iff `pricing_policy = 'PER_TIME_INCREMENT'`; a genuinely separate granularity from `duration_increment_minutes` — booking selection and billing don't have to be the same number |
| price_per_increment_amount | NUMERIC(10,2) | NULLABLE — set iff `pricing_policy = 'PER_TIME_INCREMENT'` |
| minimum_charge_amount | NUMERIC(10,2) | NULLABLE — optional floor applied after the per-increment calculation, rounding a partial increment **up** |
| **RULE** | app-enforced, no DB CHECK: `CUSTOMER_SELECTED` requires a non-`FIXED` pricing policy; `PER_TIME_INCREMENT` requires `CUSTOMER_SELECTED` | A variable-duration service must declare a non-default pricing policy in the same save — UC-055 A2 |
| **INDEX** | (tenant_id, booking_model) | Filtering services by family |

`bookingModel`, `resourceRequirements`, `legs`, and `classResourceSlots` (the array-shaped fields) are normalized into the child tables below, not stored as JSONB columns on `services` itself — matching this schema's existing normalization discipline (not JSONB-for-everything).

### `booking.services` — public page (TD56-S03)

> A service's own public page (UC-013 A5 / UC-109). Migration `1748500000038-AddServicePublicPage`. See `docs/DOMAIN_MODEL.md` § Aggregate: Service.

| New column | Type | Constraints |
|--------|------|-------------|
| public_page_published | BOOLEAN | NOT NULL DEFAULT false — the publish switch |
| public_slug | VARCHAR(60) | NULLABLE — generated on the first publish and never changed; format enforced by the `ServicePublicSlug` value object (no CHECK) |
| public_profile | JSONB | NULLABLE — `{ coverImageUrl, galleryImageUrls[], longDescription, inclusions[], preparationNotes }`, bounds enforced by the `ServicePublicProfile` value object |
| **UNIQUE (partial)** | (tenant_id, public_slug) WHERE public_slug IS NOT NULL | `UQ_booking_services_tenant_public_slug` — many services without a slug coexist; the same slug may exist in two tenants. A unique violation (only reachable when two same-named services are first published at the same instant) surfaces as `409 BOOKING_SERVICE_PUBLIC_SLUG_TAKEN`. No standalone cross-tenant index: every read is per tenant |

The three column adds are metadata-only on a live table (nullable columns; a constant `DEFAULT false` needs no rewrite on PostgreSQL 11+). The unique index is a plain `CREATE UNIQUE INDEX` (migrations run transactionally).

### `booking.service_resource_requirements` / `booking.service_resource_requirement_pool`

Normalizes `Service.resourceRequirements[]`. Today's car wash is the degenerate case: one row, `resource_type='LOCATION'`, `selection_mode='NONE'`, empty pool (unrestricted).

| Table | Column | Type | Constraints |
|---|---|---|---|
| `service_resource_requirements` | id | UUID | PRIMARY KEY |
| | tenant_id | UUID | NOT NULL |
| | service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services` |
| | resource_type | VARCHAR(20) | NOT NULL |
| | selection_mode | VARCHAR(30) | NOT NULL — CHECK IN ('NONE', 'CUSTOMER_CHOICE', 'AUTO_ANY', 'AUTO_FUNGIBLE_POOL') |
| | required_quantity | INT | NOT NULL DEFAULT 1 CHECK > 0 |
| | label | VARCHAR(80) | NULLABLE — tenant-entered name; NULL shows the type alone (TD72) |
| | position | INT | NOT NULL DEFAULT 0 — persisted order; reads `ORDER BY position, id` (TD72) |
| | **UNIQUE** | (tenant_id, id) | Composite FK target for `service_resource_requirement_pool`. The former unique on `(tenant_id, service_id, resource_type)` was dropped by migration `1748500000056` (TD72): a requirement is identified by its `id`, and the aggregate (TD72 Story 4) limits the set: at most 4 requirements per type, a total `requiredQuantity` of at most 8, one `LOCATION`, a label on every requirement of a repeated type (unique per type, case-insensitive), and a combined demand the pools can fill |
| | **INDEX** | (tenant_id, service_id, position) — `IDX_service_resource_requirements_tenant_service_position` | |
| `service_resource_requirement_pool` | tenant_id | UUID | NOT NULL |
| | requirement_id | UUID | NOT NULL — FK (tenant_id, requirement_id) → `service_resource_requirements`, `ON DELETE CASCADE` |
| | resource_id | UUID | NOT NULL — FK (tenant_id, resource_id) → `resources` |
| | **PK** | (tenant_id, requirement_id, resource_id) | |

### `booking.service_legs` / `booking.service_leg_resource_requirements` / `booking.service_leg_resource_requirement_pool`

For `ServiceLeg[]`. A leg needs the same one-to-many resource-requirement shape as a flat service (a single leg can require more than one resource at once — e.g. a massage leg needing both a therapist and a room), nested one level under the leg.

| Table | Column | Type | Constraints |
|---|---|---|---|
| `service_legs` | id | UUID | PRIMARY KEY |
| | tenant_id | UUID | NOT NULL |
| | service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services` |
| | leg_index | INT | NOT NULL — order within the itinerary |
| | name | VARCHAR(255) | NOT NULL |
| | duration_minutes | INT | NOT NULL CHECK > 0 |
| | transition_gap_after_minutes | INT | NOT NULL DEFAULT 0 |
| | **UNIQUE** | (tenant_id, service_id, leg_index) | |
| | **UNIQUE** | (tenant_id, id) | Composite FK target for `service_leg_resource_requirements` |
| `service_leg_resource_requirements` | id | UUID | PRIMARY KEY |
| | tenant_id | UUID | NOT NULL |
| | leg_id | UUID | NOT NULL — FK (tenant_id, leg_id) → `service_legs`, `ON DELETE CASCADE` |
| | resource_type | VARCHAR(20) | NOT NULL |
| | selection_mode | VARCHAR(30) | NOT NULL — CHECK IN ('NONE','CUSTOMER_CHOICE','AUTO_ANY','AUTO_FUNGIBLE_POOL') |
| | required_quantity | INT | NOT NULL DEFAULT 1 CHECK > 0 |
| | label | VARCHAR(80) | NULLABLE — tenant-entered name; NULL shows the type alone (TD72) |
| | position | INT | NOT NULL DEFAULT 0 — persisted order within the leg (TD72) |
| | **UNIQUE** | (tenant_id, id) | Composite FK target for `service_leg_resource_requirement_pool`. The former unique on `(tenant_id, leg_id, resource_type)` was dropped by migration `1748500000056` (TD72), same as the flat table |
| | **INDEX** | (tenant_id, leg_id, position) — `IDX_service_leg_resource_requirements_tenant_leg_position` | |
| `service_leg_resource_requirement_pool` | tenant_id | UUID | NOT NULL |
| | requirement_id | UUID | NOT NULL — FK (tenant_id, requirement_id) → `service_leg_resource_requirements`, `ON DELETE CASCADE` |
| | resource_id | UUID | NOT NULL — FK (tenant_id, resource_id) → `resources` |
| | **PK** | (tenant_id, requirement_id, resource_id) | |

### `booking.service_class_resource_pool`

The eligible-resource pool for a SESSION-model service's slots (`Service.classResourceSlots`) — schema introduced here in Cluster 2 (populated by UC-056's SESSION branch), consumed by `ClassScheduleTemplate` once Cluster 4 ships. Declared **once per service**, shared by every template of that service — not scoped per-template, to avoid re-curating the same eligibility list separately for every template of one service.

| Column | Type | Constraints |
|---|---|---|
| tenant_id | UUID | NOT NULL |
| service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services`, `ON DELETE CASCADE` |
| resource_type | VARCHAR(20) | NOT NULL — denormalized from `resources.type`, kept directly so the row is self-describing without a join when rendering the picker; also the natural key (no `slot_index`) |
| resource_id | UUID | NOT NULL — FK (tenant_id, resource_id) → `resources` |
| **PK** | (tenant_id, service_id, resource_type, resource_id) | |
| **INDEX** | (tenant_id, service_id, resource_type) | Feeds the "who's eligible" picker |

### `booking.service_booking_intake_schema` / `booking.booking_attendees`

A versioned, service-owned definition of booking questions, consent text/version, and participant rules (UC-054). A new version supersedes, never edits, the previous one, so a past booking's snapshot always resolves against the exact form it was submitted under.

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services` |
| version | INT | NOT NULL — monotonically increasing per service |
| questions | JSONB | NOT NULL — ordered `[{ fieldKey, label, type, required }]`; `type` is `FREE_TEXT` \| `BOOLEAN` — generic input shapes only (M22-S04, 2026-09-19: removed the `NAMED_ATTENDEES`/`PICKUP_ADDRESS` typed markers, which duplicated `requires_named_attendees`/`participant_count_required` below and the pre-existing `services.requires_pickup_address` column) |
| consent_text | TEXT | NOT NULL |
| consent_version | INT | NOT NULL |
| requires_named_attendees | BOOLEAN | NOT NULL DEFAULT false |
| participant_count_required | BOOLEAN | NOT NULL DEFAULT false |
| is_active | BOOLEAN | NOT NULL DEFAULT true |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **UNIQUE** | (tenant_id, service_id, version) | |
| **UNIQUE** | (tenant_id, service_id) WHERE is_active | At most one active schema version per service |

`booking_attendees` — optional child, populated only when `requires_named_attendees = true`:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| booking_id | UUID | NOT NULL — FK (tenant_id, booking_id) → `bookings` |
| name | VARCHAR(255) | NOT NULL |
| customer_id | UUID | NULLABLE — set for a named attendee who is also a `Customer`; guests remain contact-only |
| is_minor | BOOLEAN | NOT NULL DEFAULT false — the booker/responsible customer is distinct from attendees, enabling a guardian to book for a minor without family-account management |
| **INDEX** | (tenant_id, booking_id) | |

**Rules for `bookings`, added M22 Cluster 2:**
- `+ intake_schema_version INT NULLABLE`, `+ intake_answers JSONB NULLABLE` — both null or both set together (`CHECK (intake_schema_version IS NULL) = (intake_answers IS NULL)`); immutable snapshot pair.
- `+ participant_count INT NULLABLE CHECK > 0 when set`, `+ consent_accepted_at TIMESTAMPTZ NULLABLE`, `+ consent_version INT NULLABLE`.

### `booking.booking_line_resource_assignments` and `booking.resource_occupancy`

> The single physical mechanism that makes cross-family resource exclusivity (UC-060) DB-enforceable. See `docs/DOMAIN_MODEL.md`'s UC-060 note for why this has to be one shared table, not one per family. In Cluster 2, only the `BOOKING_LINE` source type is reachable — `CLASS_SESSION` activates once Cluster 4 ships `class_sessions`.

`booking_line_resource_assignments` is the immutable business/audit record for an appointment's resolved resources:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| booking_line_id | UUID | NOT NULL — FK (tenant_id, booking_line_id) → `booking_lines` (requires `booking_lines`' new `UNIQUE(tenant_id, line_id)`, added below) |
| resource_id | UUID | NOT NULL — FK (tenant_id, resource_id, resource_type) → `resources` (tenant_id, id, type) |
| resource_type | VARCHAR(20) | NOT NULL — CHECK IN ('LOCATION', 'STAFF', 'ROOM', 'EQUIPMENT') |
| leg_index | INT | NULLABLE — null for flat (non-legged) services |
| requirement_id | UUID | NULLABLE — snapshot of the requirement this row filled (TD72). A plain column, no FK: a requirement can be edited away and the assignment must keep rendering. Written by every booking since TD72 Story 1 (NULL only for the degenerate LOCATION of a service with no requirement, and for a row whose requirement no longer existed when migration `1748500000056` backfilled it by service, leg and type) |
| quantity_position | INT | NULLABLE — set only for a fungible `requiredQuantity > 1` requirement, disambiguating which unit this row fills |
| resource_name_at_assignment | VARCHAR(255) | NOT NULL — immutable display snapshot, same discipline as `booking_lines.service_name_at_booking` |
| assigned_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **UNIQUE** | (tenant_id, id) — `UQ_booking_booking_line_resource_assignments_tenant_id` | Composite FK target for `resource_occupancy` |
| **UNIQUE** | (tenant_id, booking_line_id, resource_id, COALESCE(leg_index, -1), COALESCE(quantity_position, -1), COALESCE(requirement_id, nil uuid)) — `UQ_booking_bkg_line_res_assign_null_safe` | Null-safe uniqueness — Postgres treats `NULL ≠ NULL`. Includes the requirement (TD72 Story 1) so one resource may fill two requirements of a line. The write is one `INSERT … ON CONFLICT … DO UPDATE SET assigned_at`: re-placing the same tuple reuses the row and refreshes `assigned_at`, which therefore reads "last placed"; resource, name and requirement of a row are never rewritten |
| **INDEX** | (tenant_id, resource_id) | Resource utilization / professional-history BI queries |

`resource_occupancy` is the separate, short-lived locking mechanism — pure exclusivity lock, safely garbage-collectable after its window elapses (retention: 90 days past `ends_at`, trickle-deleted the same way `shared.outbox`/`shared.inbox` already are — see `docs/discovery/multivertical-booking/multivertical-booking_DATA_MODEL.md` §9 for the full retention rationale). It is not itself a business record.

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| resource_id | UUID | NOT NULL |
| resource_type | VARCHAR(20) | NOT NULL — CHECK IN ('LOCATION', 'STAFF', 'ROOM', 'EQUIPMENT'); denormalized from `resources.type`, feeds the composite FK below |
| **FK** | (tenant_id, resource_id, resource_type) → `resources` (tenant_id, id, type) | |
| source_type | VARCHAR(20) | NOT NULL — CHECK IN ('BOOKING_LINE', 'CLASS_SESSION') |
| booking_line_resource_assignment_id | UUID | NULLABLE — FK (tenant_id, booking_line_resource_assignment_id) → `booking_line_resource_assignments`; set iff `source_type = 'BOOKING_LINE'` |
| leg_index | INT | NULLABLE — null for flat services |
| class_session_id | UUID | NULLABLE — plain UUID, no FK yet (M24, not built, adds `class_sessions` and the FK (tenant_id, class_session_id)); set iff `source_type = 'CLASS_SESSION'`. Unreachable in Cluster 2/3. |
| resource_name_at_assignment | VARCHAR(255) | NOT NULL — immutable display snapshot for either family |
| starts_at / ends_at | TIMESTAMPTZ | NOT NULL — `ends_at` is the physical blocked end, including the effective service buffer / resource turnover (UC-059) |
| gap_minutes | INT | NULLABLE — M18-S10: the trailing part of `ends_at` past the booking line's own end (service buffer or resource turnover). NULL = no gap, or a row written before this column existed (no backfill: the origin of an already-folded gap cannot be reconstructed) |
| gap_source | VARCHAR(20) | NULLABLE — M18-S10: why the resource is held, `SERVICE_BUFFER` or `RESOURCE_TURNOVER` (closed list); a tie goes to the service buffer. Only the last line of a booking carries a service buffer; a legged line's gap is the resource's turnover only; `CLASS_SESSION` rows have none |
| lock_state | VARCHAR(20) | NOT NULL — `REQUESTED`, `HOLD`, or `COMMITTED`. `REQUESTED` belongs to a PENDING booking on a degenerate (LOCATION-fallback) service and is structurally excluded from the GIST exclusion constraint below, so it never blocks a concurrent PENDING request for the same popular slot (M22-S03 — preserves byte-identical pre-M22 car-wash behavior); `HOLD` belongs to a pending manual-approval booking on a resource-configured service; `COMMITTED` lasts through the physical end window |
| hold_expires_at | TIMESTAMPTZ | NULLABLE — required iff `lock_state = 'HOLD'`; NULL for both `REQUESTED` and `COMMITTED` |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **CHECK** | `(source_type='BOOKING_LINE' AND booking_line_resource_assignment_id IS NOT NULL AND class_session_id IS NULL) OR (source_type='CLASS_SESSION' AND class_session_id IS NOT NULL AND booking_line_resource_assignment_id IS NULL)` | |
| **CHECK** | `lock_state IN ('REQUESTED','HOLD','COMMITTED')` | |
| **CHECK** | `(lock_state = 'HOLD' AND hold_expires_at IS NOT NULL) OR (lock_state IN ('COMMITTED','REQUESTED') AND hold_expires_at IS NULL)` | Prevents a permanent hold or an expiring committed/requested allocation |
| **CHECK** | `ends_at > starts_at` | |
| **CHECK** | `CHK_booking_resource_occupancy_gap`: `(gap_source IS NULL AND gap_minutes IS NULL) OR (gap_source IS NOT NULL AND gap_minutes IS NOT NULL AND gap_source IN ('SERVICE_BUFFER','RESOURCE_TURNOVER') AND gap_minutes > 0)` | M18-S10, migration `1748500000025-AddGapToResourceOccupancy` — added `NOT VALID` then `VALIDATE`d separately (no `ACCESS EXCLUSIVE`); the explicit `IS NOT NULL`s matter because a CHECK passes on NULL |
| **UNIQUE** | (tenant_id, id) — `UQ_booking_resource_occupancy_tenant_id` | Composite-FK discipline (migration `1748500000012`) |
| **EXCLUDE USING gist** | (tenant_id WITH =, resource_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (lock_state IN ('HOLD','COMMITTED')) | The exclusivity guarantee itself — the one shared constraint every family's write path inserts into. `REQUESTED` rows are deliberately outside this WHERE clause — they exist for M22-S05's day-grid dependency, not for exclusivity (the day-grid's own query includes `REQUESTED` alongside `HOLD`/`COMMITTED`, unlike `findOccupancyByTenantAndResource`, which excludes it) |
| **INDEX** | (tenant_id, resource_id, starts_at) | |
| **INDEX** | (tenant_id, hold_expires_at) WHERE lock_state = 'HOLD' | TD51, migration `1748500000037-AddResourceOccupancyHoldExpiryIndex` (plain `CREATE INDEX`: nothing was in production) — serves `ExpireBookingHoldsJob`'s per-tenant sweep; partial because only a `HOLD` row has a deadline. Tenant-led, so no standalone variant is needed |
| **INDEX** | (ends_at) | Standalone, TD40 Story 2 — supports `ResourceOccupancyRetentionPurgeJob`'s cross-tenant `WHERE ends_at < cutoff` sweep, which drops the `tenant_id` predicate and can't seek the composite index above (`docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job) |

**Rules:**
- Every manual-approval appointment inserts `lock_state='HOLD'` with its snapshotted expiry (the longest `Service.bookingPolicy.manualHoldMinutes` among the booking's services, never below 30); approval atomically converts it to `COMMITTED`. **`ExpireBookingHoldsJob` enforces the expiry (TD51):** a `PENDING` booking whose `HOLD` row is past `hold_expires_at` is cancelled by the system (`bookings.cancellation_reason = 'APPROVAL_EXPIRED'`, `cancelled_by` NULL, a `booking_status_transitions` row with actor `SYSTEM`) and its rows are deleted; `INFO_REQUESTED` bookings are not expired, and a customer's answer restarts the deadline (`docs/BUSINESS_LOGIC_REFERENCE.md` § `resource_occupancy.lock_state` lifecycle). Recurring schedules expire separately, through `approval_hold_expires_at`. A staff-created booking inserts `COMMITTED` directly, and so does a one-off request whose services all resolve to `AUTO_CONFIRM` (born `APPROVED`: `approved_by` and `created_by_staff_id` NULL, no transition row). A PENDING booking on a degenerate (LOCATION-fallback) service inserts `REQUESTED` instead of `HOLD` — approval converts it to `COMMITTED`, same as `HOLD`.
- Appointment approval and the recurring-schedule request and approval (and, once M24 is built, class template create/edit/deactivate and session-resource overrides) acquire transaction-scoped advisory locks for its resources in canonical `resource_id` order — this serializes the read-check/write boundary for a not-yet-materialized future pattern (a `ClassScheduleTemplate` or `RecurringBookingSchedule` recurrence rule, Clusters 3–4), while the exclusion constraint above protects already-materialized occurrences. The mechanism shipped in Cluster 2 and is exercised from Cluster 3: a recurring-schedule request and its approval take the same locks (`FIXED_ASSIGNMENT` locks the chosen resources, `RESOLVE_PER_OCCURRENCE` locks the service), and the cap check runs under them.

**`booking.booking_lines` — modified (M22 Cluster 2):** `+ UNIQUE(tenant_id, line_id)` — today only `PRIMARY KEY (line_id)` exists; required so `resource_occupancy`/`booking_line_resource_assignments`' composite FKs to it are expressible.

**Migration ordering (expand/contract), M22 Cluster 2:** ✅ Executed by M22-S03 (PR #483, merged 2026-09-17) — `1748500000012-CreateResourceOccupancy.ts` (expand), `1748500000013-BackfillResourceOccupancy.ts` (backfill), dual-read/write shipped in the same PR's use-case changes, and `1748500000014-DropTenantWideExclusion.ts` (contract — its own SQL mechanically verifies every APPROVED booking line has a COMMITTED `resource_occupancy` row before dropping the old constraint, rather than relying only on the manual pre-deploy check step 5 originally called for). Kept below as the original planning record; steps 1–5 have all been executed and are not instructions.
1. **Expand:** create every table above, `UNIQUE(tenant_id, line_id)` on `booking_lines`, and every new `services` column, all with default values that leave every existing service as the flat/`NONE`/`LOCATION` degenerate case. Do not drop the current tenant-wide `EX_booking_bookings_approved_slot` exclusion yet.
2. **Backfill:** insert the default `{ resource_type: 'LOCATION', selection_mode: 'NONE' }` requirement row for every existing APPOINTMENT service, referencing the Cluster 1 backfilled `LOCATION` resource.
3. **Dual-read/write:** new booking writes populate `resource_occupancy`; availability reads it, plus tenant/resource schedules. The old whole-tenant exclusion constraint stays live through this window.
4. **Validate:** confirm every existing approved booking has a locked `LOCATION` occupancy row and no resource assignment is missing or cross-tenant.
5. **Contract:** drop `EX_booking_bookings_approved_slot` only after step 4 passes for every tenant, then enable multi-resource `Service.resourceRequirements` configuration for everyone at once — no per-tenant staged rollout (this platform is pre-production with no per-tenant feature-flag mechanism; **re-verify "no live tenants yet" immediately before executing this step**, not just at drafting time).

---

### `booking.recurring_booking_schedules` / assignments (M23 Cluster 3)

> Private appointment/reservation recurrence — distinct from `recurring_enrollments` (session family, Cluster 4). See `docs/DOMAIN_MODEL.md` § `RecurringBookingSchedule`.

`recurring_booking_schedules`:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| customer_id | UUID | NOT NULL — no FK, cross-context; guest bookings are never eligible |
| service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services` |
| recurrence | JSONB | NOT NULL |
| starts_on / ends_on | DATE | NOT NULL / NOT NULL — a schedule is a fixed term, never open-ended (`ends_on` made NOT NULL by M23-S18's migration `1748500000018`; the upper bound, `starts_on` + the service's maximum term, is enforced by the aggregate, not the database) |
| status | VARCHAR(20) | NOT NULL — CHECK IN ('PENDING_APPROVAL', 'ACTIVE', 'CANCELLED', 'ENDED') — `PAUSED` removed by migration `1748500000019` (M23-S20); existing `PAUSED` rows became `CANCELLED` / `CUSTOMER_CANCELLED`; `ENDED` (the term is over, set by the M23-S05 job) added by migration `1748500000022` |
| assignment_policy | VARCHAR(30) | NOT NULL — CHECK IN ('FIXED_ASSIGNMENT', 'RESOLVE_PER_OCCURRENCE') |
| approval_hold_expires_at | TIMESTAMPTZ | NULLABLE — required iff `status = 'PENDING_APPROVAL'`, so approve, reject and expire all clear it |
| approved_by_staff_id / approved_at | UUID / TIMESTAMPTZ | NULLABLE — no FK, cross-context |
| cancellation_reason | VARCHAR(30) | NULLABLE — CHECK IN ('CUSTOMER_CANCELLED', 'STAFF_CANCELLED', 'APPROVAL_REJECTED', 'APPROVAL_EXPIRED') when `status = 'CANCELLED'` — `STAFF_CANCELLED` added by migration `1748500000028` (M23-S28): a schedule ended by staff on the customer's behalf; earlier rows stay `CUSTOMER_CANCELLED` |
| created_by_staff_id | UUID | NULLABLE — no FK, cross-context; set when staff creates it for the customer |
| created_at / updated_at | TIMESTAMPTZ | DEFAULT now() |
| version | INTEGER | NOT NULL DEFAULT 1 — optimistic concurrency; every save() version-checks and increments it (mirrors `bookings.version`) |
| **UNIQUE** | (tenant_id, id) | Composite FK target for the assignment table below and `bookings.recurring_schedule_id` |
| **CHECK** | `(status = 'PENDING_APPROVAL') = (approval_hold_expires_at IS NOT NULL)` | |
| **INDEX** | (tenant_id) | `IDX_booking_rbs_tenant` — the plain tenant-scoping index |
| **INDEX** | (tenant_id, customer_id, status) | |
| **INDEX** | (tenant_id, service_id, status) | |
| **INDEX** | (tenant_id, status, approval_hold_expires_at) | Feeds the schedule-approval expiry worker |
| **INVARIANT** | at most `MAX_ACTIVE_SCHEDULES_PER_RESOURCE = 50` active `FIXED_ASSIGNMENT` schedules reference any one resource; at most `MAX_ACTIVE_RESOLVE_PER_OCCURRENCE_SCHEDULES_PER_SERVICE = 50` active `RESOLVE_PER_OCCURRENCE` schedules per service | App-enforced, not a DB constraint |

`recurring_booking_schedule_resource_assignments` — durable child assignment record, mandatory for `FIXED_ASSIGNMENT`:

| Column | Type | Constraints |
|---|---|---|
| tenant_id | UUID | NOT NULL |
| recurring_schedule_id | UUID | NOT NULL — FK (tenant_id, recurring_schedule_id) → `recurring_booking_schedules` |
| requirement_id | UUID | NULLABLE — FK (tenant_id, requirement_id) → `service_resource_requirements` `ON DELETE SET NULL (requirement_id)` (TD72-S03, migration `1748500000057`: removing a requirement leaves the pick with no requirement; the column list keeps `tenant_id` intact) |
| resource_id | UUID | NOT NULL — FK (tenant_id, resource_id, resource_type) → `resources` |
| resource_type | VARCHAR(20) | NOT NULL |
| required_quantity_position | INT | NULLABLE — reserved for a fungible `requiredQuantity > 1` requirement; always `null`, because eligibility requires `requiredQuantity = 1`. `requirement_id` is the requirement the pick fills (TD72-S03), written by `buildResourceAssignments()` and the only way an approval replays a pick: a `NULL` id (a row written before the migration whose service had no single `CUSTOMER_CHOICE` requirement of that type, or one whose requirement was removed) is never resolved by type, so the approval asks for a new pick |
| assigned_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **PK** | (tenant_id, recurring_schedule_id, resource_id) | |
| **UNIQUE** | (tenant_id, recurring_schedule_id, requirement_id) WHERE requirement_id IS NOT NULL | `UQ_booking_rbs_resource_assignments_requirement` — one pick per requirement of a schedule; NULL ids stay unconstrained |

> `recurring_booking_schedule_exceptions` (a per-occurrence skip/reschedule record) was **dropped by M23-S24** (M23-S08 stopped reading and writing it first, so the previous revision kept working through the deploy): an occurrence is its linked booking, so skipping is that booking's cancel and rescheduling is its reschedule — there is no second record to keep consistent.

Generated ordinary bookings link through nullable `recurring_schedule_id` on `bookings` — FK (tenant_id, recurring_schedule_id) → `recurring_booking_schedules`, unique `(tenant_id, recurring_schedule_id, scheduled_at)` where `recurring_schedule_id IS NOT NULL` (`UQ_booking_bookings_recurring_schedule_occurrence` — the occurrence's start is the booking's own `scheduled_at`; there is no separate `occurrence_start` column). Every occurrence of a schedule's term is inserted once, `APPROVED`, by M23-S05's materialization (at creation for `AUTO_CONFIRM`, at approval otherwise).

### `booking.availability_alerts` / `booking.availability_alert_notification_attempts` (M23 Cluster 3)

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services` |
| customer_id | UUID | NOT NULL — no FK, cross-context; authenticated required, no guest email identity column |
| preferred_resource_id | UUID | NULLABLE — FK (tenant_id, preferred_resource_id) → `resources` |
| criteria_type | VARCHAR(20) | NOT NULL — CHECK IN ('ONE_TIME_RANGE', 'WEEKLY_PREFERENCE') |
| timezone | VARCHAR(50) | NOT NULL |
| acceptable_start_at / acceptable_end_at | TIMESTAMPTZ | NULLABLE — set iff `criteria_type = 'ONE_TIME_RANGE'` |
| weekdays | JSONB | NULLABLE — set iff `criteria_type = 'WEEKLY_PREFERENCE'` |
| local_start_time / local_end_time | TIME | NULLABLE — set iff `criteria_type = 'WEEKLY_PREFERENCE'` |
| duration_minutes | INT | NULLABLE CHECK > 0 |
| participant_count | INT | NULLABLE CHECK > 0 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'ACTIVE' — CHECK IN ('ACTIVE', 'NOTIFIED', 'CANCELLED', 'EXPIRED') |
| expires_at | TIMESTAMPTZ | NOT NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| version | INTEGER | NOT NULL DEFAULT 1 — optimistic-concurrency token (a customer's edit/cancel racing the expiry job) |
| **UNIQUE** | (tenant_id, id) | Target of the attempts table's composite FK |
| **CHECK** | exactly one criteria representation populated (`CHK_booking_availability_alerts_one_criteria`): the range pair set with `acceptable_end_at > acceptable_start_at`, or weekdays + local times set with `local_end_time > local_start_time`, never both | |
| **INDEX** | (tenant_id, service_id, status) | Matched by the alert read of M23-S07 (the capacity-release handlers and the daily sweep) |
| **INDEX** | (tenant_id, customer_id, status) | "My alerts" and the per-customer active-alert cap (10) |
| **INDEX** | (tenant_id, status, expires_at) | The expiry job's per-tenant scan |

Created by migration `1748500000026-CreateAvailabilityAlerts` (M23-S06) together with the attempts table below; M23-S07 writes the attempts (one `EMAIL` row per matched alert, in the same transaction as the alert's `NOTIFIED` status; the `UNIQUE` key makes a replay a no-op); M23-S38 adds `attempt_count` and `last_error` and updates the row's outcome. An alert's `expires_at` defaults to 30 days after creation and may be at most 365 days after it. **Retention:** the alert-expiry job (`cron-reminders`) hard-deletes every non-`ACTIVE` alert whose `expires_at` is more than 90 days in the past, together with its attempts rows (M23-S06). `timezone` is always the tenant's timezone, never client-supplied.

`availability_alert_notification_attempts`:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| alert_id | UUID | NOT NULL — FK (tenant_id, alert_id) → `availability_alerts` |
| matching_window | TSTZRANGE | NOT NULL |
| channel | VARCHAR(20) | NOT NULL — CHECK IN ('EMAIL', 'IN_APP') |
| attempted_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| outcome | VARCHAR(20) | NOT NULL — `PENDING` when M23-S07 records a match (handed off, nothing tried); the Notification consumer (M23-S38) sets `SENT` or `FAILED` (the last try failed; a later success turns it into `SENT`). No CHECK, so adding values needs no migration |
| attempt_count | INT | NOT NULL DEFAULT 0 — how many times the email was tried (M23-S38). `FAILED` with a small count is still being retried by Pub/Sub; `FAILED` at the subscription's `max_delivery_attempts` (5) is exhausted and dead-lettered |
| last_error | VARCHAR(500) | NULLABLE — the last failure reason with email addresses redacted; cleared when the outcome becomes `SENT` (M23-S38) |
| **UNIQUE** | (tenant_id, alert_id, matching_window, channel) | One notification per alert per matching window per channel |

### `booking.future_commitment_exceptions` (M23 Cluster 3)

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| source_type | VARCHAR(30) | NOT NULL |
| source_id | UUID | NOT NULL |
| affected_type | VARCHAR(20) | NOT NULL |
| affected_id | UUID | NOT NULL |
| status | VARCHAR(20) | NOT NULL DEFAULT 'OPEN' — CHECK IN ('OPEN', 'RESOLVED', 'DISMISSED') |
| owner_staff_id | UUID | NULLABLE |
| resolution_type | VARCHAR(20) | NULLABLE — CHECK IN ('KEEP', 'REASSIGN', 'RESCHEDULE', 'CANCEL') when set |
| resolution_reason | TEXT | NULLABLE — the manager's reason, or a system code on a system dismissal: `RESOURCE_REACTIVATED`, `BOOKING_NO_LONGER_ACTIVE`, `RESOURCE_NO_LONGER_USED` (M23-S48) |
| resolved_by_staff_id | UUID | NULLABLE — null while `OPEN` and for a system dismissal (M23-S48) |
| resolved_at | TIMESTAMPTZ | NULLABLE |
| notification_outcome | VARCHAR(30) | NULLABLE — vestigial: no notification outcome is recorded (UC-077 step 3), the column is always NULL and is kept only until a cleanup migration drops it |
| alternatives | JSONB | NOT NULL DEFAULT '[]' — advisory `{ resourceId, resourceName }[]` computed at raise time and kept for closed entries; the worklist read recomputes it for `OPEN` ones (M23-S14); always revalidated at resolve time (M23-S08) |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **INDEX** | (tenant_id, affected_type, affected_id) | |
| **INDEX** | (tenant_id, owner_staff_id, status) | |
| **UNIQUE** | (tenant_id, source_type, source_id, affected_type, affected_id) WHERE status = 'OPEN' | A repeat trigger for the same unresolved impact updates the existing open row instead of duplicating it |

### `booking.booking_quote_revisions` (M23 Cluster 3)

Append-only, source-exclusive across the two booking families (appointment reschedule now; class attendee removal once Cluster 4 ships).

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| booking_id | UUID | NULLABLE — FK (tenant_id, booking_id) → `bookings` |
| class_session_booking_id | UUID | NULLABLE — FK (tenant_id, class_session_booking_id) → `class_session_bookings` (table added Cluster 4); unreachable until then |
| revision_no | INT | NOT NULL |
| amount | NUMERIC(10,2) | NOT NULL |
| currency | VARCHAR(3) | NOT NULL DEFAULT 'BRL' |
| reason | VARCHAR(30) | NOT NULL |
| actor_type | VARCHAR(20) | NOT NULL |
| actor_id | UUID | NULLABLE |
| occurred_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **CHECK** | `(booking_id IS NOT NULL AND class_session_booking_id IS NULL) OR (booking_id IS NULL AND class_session_booking_id IS NOT NULL)` | Source-exclusive |
| **INDEX** | (tenant_id) — `IDX_booking_bkg_quote_revisions_tenant` | Tenant base filter |
| **UNIQUE** | (tenant_id, booking_id, revision_no) WHERE booking_id IS NOT NULL | Partial revision sequence per source |
| **UNIQUE** | (tenant_id, class_session_booking_id, revision_no) WHERE class_session_booking_id IS NOT NULL | **Not created yet** — migration `1748500000016` creates `class_session_booking_id` as a plain UUID with no FK and no unique; M24 adds both with `class_session_bookings` |

### `booking.booking_status_transitions` (M23 Cluster 3)

Append-only audit of a booking's status changes — who moved it, from what, to what, why, when. `bookings` itself keeps only the latest actor and time per transition type (`approved_by`, `completed_by`, …), so a no-show followed by a correction would otherwise leave no history. M23-S09 introduced it for the no-show (`APPROVED → NO_SHOW`) and its correction (`NO_SHOW → COMPLETED`); since M23-S26 the `Booking` aggregate records every transition and `TypeOrmBookingRepository.save()` appends them, so the table is **complete for every transition from M23-S26 onward** (no backfill — bookings that changed status before it shipped have no rows). Same shape as M24's `class_session_booking_transitions`.

**Read path (M23-S27):** the staff booking detail (`GET /bookings/:id`, STAFF/MANAGER callers only) reads a booking's rows through `IBookingStatusTransitionRepository.findByBooking(tenantId, bookingId)` — tenant-scoped, ordered by `(occurred_at, id)` — and returns them as `statusHistory`; the customer-facing read never loads this table.

| Column | Type | Constraints |
|---|---|---|
| id | UUID | NOT NULL — UUIDv7 (time-ordered) |
| tenant_id | UUID | NOT NULL |
| booking_id | UUID | NOT NULL — FK (tenant_id, booking_id) → `bookings` |
| from_status / to_status | VARCHAR(30) | NOT NULL |
| reason | TEXT | NULLABLE — widened from `VARCHAR(500)` by M23-S26: the reject and cancel reasons are uncapped and the booking's own `rejection_reason` / `cancellation_reason` are `TEXT` |
| actor_type | VARCHAR(20) | NOT NULL |
| actor_id | UUID | NULLABLE |
| occurred_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| correlation_id | UUID | NOT NULL |
| **PRIMARY KEY** | (tenant_id, id) | Tenant-first; partition-ready |
| **INDEX** | (tenant_id, booking_id, occurred_at) | Every read is per booking |

**Retention and growth:** the business/audit record — no deletion job, ever. Rows are tiny and every access is a point/range lookup by `(tenant_id, booking_id)`, so the composite index is enough for now; the tenant-first primary key and time-ordered `id` keep the table partition-ready. If it passes roughly 100M rows, open a TD for monthly time-based partitioning (by `occurred_at`) — a decision for then, not now.

### `booking.bookings` — modified (M23 Cluster 3)

| New column | Type | Constraints |
|---|---|---|
| recurring_schedule_id | UUID | NULLABLE — FK (tenant_id, recurring_schedule_id) → `recurring_booking_schedules` |
| created_by_staff_id | UUID | NULLABLE — no FK (cross-context ref to `staff.staff`); set only when staff created the booking on the customer's behalf (UC-108, M23-S39). Additive, no backfill: every existing row is correctly `NULL` |
| status (existing column) | — | **No schema change.** `bookings.status` is an unconstrained `VARCHAR(30)` (no status CHECK exists in any migration), so `'NO_SHOW'` — new terminal state, `APPROVED → NO_SHOW` (UC-074) — needs no constraint change; the correction and the no-show itself are recorded in `booking_status_transitions` below |
| **UNIQUE** | (tenant_id, recurring_schedule_id, scheduled_at) WHERE recurring_schedule_id IS NOT NULL | Materialization idempotency key — reuses `scheduled_at` directly (no separate `occurrence_start` column exists); a schedule's term is materialized exactly once, so a re-run hits this key and is a no-op |

**Migration ordering (expand/contract), M23 Cluster 3:** straightforward expand — every table above is wholly new, and `bookings`' column changes (`recurring_schedule_id`, and `created_by_staff_id` from M23-S39) are additive with no existing-row backfill required (no booking is retroactively a no-show, and every existing booking was self-service). No contract phase needed.

---

> ⚠️ **Planned, not built:** every `(M24 Cluster 4)` table below — and the forward-looking columns it adds to existing tables (`loyalty_entries.class_session_booking_id`, `CHK_loyalty_entries_source_exclusive`, the `class_session_booking_id` FK and unique index on `booking_quote_revisions`) — has no migration or entity yet. `resource_occupancy.class_session_id` is the only part already in the schema.

### `booking.class_schedule_templates` / `booking.class_schedule_template_slots` (M24 Cluster 4)

> Introduced by M24 — Multi-Vertical Scheduling, Cluster 4 (Classes/Sessions). See `docs/DOMAIN_MODEL.md` § `ClassScheduleTemplate`.

`class_schedule_templates`:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services` |
| recurrence | JSONB | NOT NULL |
| capacity | INT | NOT NULL CHECK > 0 |
| trial_slots | INT | NOT NULL DEFAULT 0 CHECK (trial_slots >= 0 AND trial_slots <= capacity) |
| valid_from | DATE | NULLABLE |
| valid_until | DATE | NULLABLE |
| is_active | BOOLEAN | NOT NULL DEFAULT true |
| created_at / updated_at | TIMESTAMPTZ | DEFAULT now() |
| **UNIQUE** | (tenant_id, id) | |
| **CHECK** | valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from | |
| **INDEX** | (tenant_id, service_id, is_active) | |
| **INVARIANT** | at most `MAX_ACTIVE_TEMPLATES_PER_RESOURCE = 50` active templates reference any one resource (via `class_schedule_template_slots`) | App-enforced |

`class_schedule_template_slots` — the template's own resolved pick per slot, each `resource_id` must be a member of `service_class_resource_pool` for the same `(service_id, resource_type)` (app-enforced):

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| template_id | UUID | NOT NULL — FK (tenant_id, template_id) → `class_schedule_templates` |
| resource_type | VARCHAR(20) | NOT NULL — denormalized from `resources.type`, also the natural key (no `slot_index`) |
| resource_id | UUID | NOT NULL — FK (tenant_id, resource_id) → `resources` |
| **UNIQUE** | (tenant_id, template_id, resource_type) | |

### `booking.class_sessions` / `booking.class_session_resources` (M24 Cluster 4)

`class_sessions`:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| template_id | UUID | NOT NULL — FK (tenant_id, template_id) → `class_schedule_templates`; ad-hoc sessions out of scope |
| service_id | UUID | NOT NULL — FK (tenant_id, service_id) → `services`; denormalized from the template |
| start_time / end_time | TIMESTAMPTZ | NOT NULL — CHECK end_time > start_time |
| capacity | INT | NOT NULL CHECK > 0 |
| reserved_count | INT | NOT NULL DEFAULT 0 CHECK (reserved_count >= 0 AND reserved_count <= capacity) |
| trial_slots | INT | NOT NULL DEFAULT 0 CHECK (trial_slots >= 0 AND trial_slots <= capacity) |
| reserved_non_member_count | INT | NOT NULL DEFAULT 0 CHECK (reserved_non_member_count >= 0 AND reserved_non_member_count <= reserved_count) |
| status | VARCHAR(30) | NOT NULL DEFAULT 'SCHEDULED' — CHECK IN ('SCHEDULED', 'AWAITING_ATTENDANCE', 'CANCELLED', 'CLOSED') |
| version | INT | NOT NULL DEFAULT 1 — optimistic-lock guard, mirrors `bookings.version` |
| created_at / updated_at | TIMESTAMPTZ | DEFAULT now() |
| **UNIQUE** | (tenant_id, id) | |
| **UNIQUE** | (tenant_id, template_id, start_time) | Generation idempotency key (UC-081) |
| **INDEX** | (tenant_id, service_id, start_time) | |
| **INDEX** | (tenant_id, status, start_time) | |

`class_session_resources` — per-instance snapshot/override of the template's resolved slots (UC-083):

| Column | Type | Constraints |
|---|---|---|
| tenant_id | UUID | NOT NULL |
| class_session_id | UUID | NOT NULL — FK (tenant_id, class_session_id) → `class_sessions` |
| resource_type | VARCHAR(20) | NOT NULL |
| resource_id | UUID | NOT NULL — FK (tenant_id, resource_id) → `resources` |
| **PK** | (tenant_id, class_session_id, resource_type) | |

### `booking.class_session_bookings` / `booking.class_session_booking_attendees` (M24 Cluster 4)

> See `docs/DOMAIN_MODEL.md` § `ClassSessionBooking` for the full property list — table below is the physical column mapping.

`class_session_bookings`:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| session_id | UUID | NOT NULL — FK (tenant_id, session_id) → `class_sessions` |
| service_id | UUID | NOT NULL — denormalized from session_id |
| type | VARCHAR(20) | NOT NULL — CHECK IN ('GUEST', 'CUSTOMER') |
| customer_id | UUID | NULLABLE — no FK, cross-context; null iff guest |
| created_by_staff_id | UUID | NULLABLE — no FK, cross-context |
| contact_email / contact_name / contact_phone | VARCHAR(255) / VARCHAR(255) / VARCHAR(30) | NOT NULL — mirrors `bookings`' contact fields exactly |
| quantity | INT | NOT NULL DEFAULT 1 CHECK > 0 |
| status | VARCHAR(30) | NOT NULL — CHECK IN ('PENDING_EMAIL_VERIFICATION', 'PENDING_APPROVAL', 'CONFIRMED', 'WAITLISTED', 'PROMOTION_PENDING', 'CANCELLED', 'CLOSED') |
| series_id | UUID | NULLABLE — FK (tenant_id, series_id) → `recurring_enrollments` |
| contract_id | UUID | NULLABLE — FK (tenant_id, contract_id) → `class_access_contracts` |
| payment_source | VARCHAR(20) | NOT NULL — CHECK IN ('CONTRACT', 'GUEST_TRIAL', 'IN_PERSON') |
| waitlist_access_intent | VARCHAR(20) | NULLABLE — CHECK IN ('CONTRACT', 'IN_PERSON'); required iff `status IN ('WAITLISTED','PROMOTION_PENDING')` |
| rescheduled_from_id | UUID | NULLABLE — FK (tenant_id, rescheduled_from_id) → `class_session_bookings` (self-referencing) |
| service_name_at_booking | VARCHAR(255) | NOT NULL |
| price_at_booking_amount | NUMERIC(10,2) | NOT NULL |
| points_value_at_booking | INT | NOT NULL DEFAULT 0 |
| offer_offered_at / offer_expires_at / offer_responded_at | TIMESTAMPTZ | NULLABLE |
| offer_response | VARCHAR(20) | NULLABLE — CHECK IN ('ACCEPTED', 'DECLINED', 'EXPIRED') |
| cancellation_reason | VARCHAR(30) | NULLABLE |
| created_at / updated_at | TIMESTAMPTZ | DEFAULT now() |
| **UNIQUE** | (tenant_id, id) | |
| **UNIQUE** | (tenant_id, rescheduled_from_id) WHERE rescheduled_from_id IS NOT NULL | One replacement per skipped occurrence — no double make-up |
| **CHECK** | one-seat CUSTOMER rows and a non-null `waitlist_access_intent` for `WAITLISTED`/`PROMOTION_PENDING` | |
| **INDEX** | (tenant_id, session_id, status) | |
| **INDEX** | (tenant_id, customer_id, status) | Minha Conta / recurring-enrollment listings |
| **INDEX** | (tenant_id, status, offer_expires_at) | Feeds the offer-expiry worker (UC-106) |

`class_session_booking_attendees`:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| class_session_booking_id | UUID | NOT NULL — FK (tenant_id, class_session_booking_id) → `class_session_bookings` |
| name | VARCHAR(255) | NOT NULL |
| customer_id | UUID | NULLABLE |
| attendance | VARCHAR(20) | NULLABLE — CHECK IN ('PRESENT', 'NO_SHOW') |
| removed_at / removed_by_actor_type / removed_by_actor_id / removal_reason | TIMESTAMPTZ / VARCHAR(20) / UUID / TEXT | NULLABLE |
| **INDEX** | (tenant_id, class_session_booking_id) WHERE removed_at IS NULL | Active-attendee roster reads |

**Invariant, enforced app-side in the same transaction:** active attendee count on `class_session_booking_attendees` must equal the parent `class_session_bookings.quantity` (UC-105).

### `booking.recurring_enrollments` (M24 Cluster 4)

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| customer_id | UUID | NOT NULL — no FK, cross-context |
| template_id | UUID | NOT NULL — FK (tenant_id, template_id) → `class_schedule_templates` |
| service_id | UUID | NOT NULL — denormalized from template_id |
| start_date / end_date | DATE | NOT NULL / NULLABLE |
| status | VARCHAR(20) | NOT NULL — CHECK IN ('ACTIVE', 'PAUSED', 'CANCELLED') |
| created_by_staff_id | UUID | NULLABLE |
| created_at / updated_at | TIMESTAMPTZ | DEFAULT now() |
| **UNIQUE** | (tenant_id, id) | |
| **INDEX** | (tenant_id, customer_id, status) | |
| **INDEX** | (tenant_id, template_id, status) | |

### `booking.class_access_contracts` (M24 Cluster 4)

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| customer_id | UUID | NOT NULL — no FK, cross-context |
| starts_on / ends_on | DATE | NOT NULL |
| status | VARCHAR(20) | NOT NULL — CHECK IN ('ACTIVE', 'CANCELLED', 'EXPIRED') |
| eligible_service_ids | UUID[] | NOT NULL |
| created_at / updated_at | TIMESTAMPTZ | DEFAULT now() |
| **INDEX** | (tenant_id, customer_id, status) | Feeds the overlap check on create (UC-099 A2) — app-enforced, since array-overlap-across-rows isn't a simple DB constraint |

### `booking.class_schedule_template_exceptions` (M24 Cluster 4)

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| template_id | UUID | NOT NULL — FK (tenant_id, template_id) → `class_schedule_templates` |
| range_start | DATE | NOT NULL |
| range_end | DATE | NULLABLE — null = "from this date forward" |
| created_by_staff_id | UUID | NOT NULL |
| created_at | TIMESTAMPTZ | DEFAULT now() |
| **INDEX** | (tenant_id, template_id) | Consulted by the generation worker to skip excluded occurrences |

### `booking.class_session_booking_transitions` / `booking.class_session_payments` (M24 Cluster 4)

`class_session_booking_transitions` — append-only audit source for approval, cancellation, offer, and close-out decisions:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| class_session_booking_id | UUID | NOT NULL — FK (tenant_id, class_session_booking_id) → `class_session_bookings` |
| from_status / to_status | VARCHAR(30) | NOT NULL |
| reason | VARCHAR(50) | NULLABLE |
| actor_type | VARCHAR(20) | NOT NULL |
| actor_id | UUID | NULLABLE |
| occurred_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| correlation_id | UUID | NOT NULL |
| **INDEX** | (tenant_id, class_session_booking_id, occurred_at) | |

`class_session_payments` — manual operational record only, never a payment gateway:

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| class_session_booking_id | UUID | NOT NULL — FK (tenant_id, class_session_booking_id) → `class_session_bookings` |
| amount | NUMERIC(10,2) | NULLABLE — required `> 0` only for `outcome = 'PAID'` |
| currency | VARCHAR(3) | NOT NULL DEFAULT 'BRL' |
| method | VARCHAR(30) | NULLABLE |
| outcome | VARCHAR(20) | NOT NULL — CHECK IN ('PAID', 'UNPAID', 'WAIVED') |
| collected_by_staff_id | UUID | NOT NULL |
| collected_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| reversal_of_payment_id | UUID | NULLABLE — FK (tenant_id, reversal_of_payment_id) → `class_session_payments` (self-referencing); a correction never overwrites the original row |
| correction_reason | TEXT | NULLABLE |
| **INDEX** | (tenant_id, class_session_booking_id) | |

### `booking.guest_class_booking_email_verifications` / `booking.guest_class_trial_redemptions` (M24 Cluster 4)

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| class_session_booking_id | UUID | NOT NULL — FK (tenant_id, class_session_booking_id) → `class_session_bookings` |
| token_hash | VARCHAR(255) | NOT NULL |
| expires_at | TIMESTAMPTZ | NOT NULL |
| verified_at | TIMESTAMPTZ | NULLABLE |
| **INDEX** | (tenant_id, token_hash) | The verification-link click looks up by token, not by booking |

`guest_class_trial_redemptions` — tracks `FIRST_FREE_PER_EMAIL` consumption, tenant-wide per normalized email:

| Column | Type | Constraints |
|---|---|---|
| tenant_id | UUID | NOT NULL |
| normalized_email | VARCHAR(255) | NOT NULL |
| class_session_booking_id | UUID | NOT NULL — FK (tenant_id, class_session_booking_id) → `class_session_bookings` |
| redeemed_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **UNIQUE** | (tenant_id, normalized_email) | One free trial per email per tenant, ever |

**Migration ordering (expand/contract), M24 Cluster 4:** straightforward expand — every table above is wholly new, no existing table is modified except the additive FK targets already created in Cluster 2 (`resource_occupancy.class_session_id` becomes reachable once `class_sessions` exists) and Cluster 3 (`booking_quote_revisions.class_session_booking_id`). No contract phase, no backfill.

**Retention (all tables in this section):** `class_session_bookings`/`class_session_booking_attendees`/`class_session_booking_transitions`/`class_session_payments`/`booking_quote_revisions` are the business/audit record — no deletion job, ever, matching this platform's own stated BI-layer direction (`CLAUDE.md` § Project Facts). If size ever becomes a real operational problem, the answer is time-based partitioning (by month, on `start_time`/`created_at`), not deletion — a decision for implementation time, not now.

---

## Schema: `loyalty`

Owned by: **Loyalty Context** (`src/contexts/loyalty/`)

### `loyalty.loyalty_entries`
One immutable row per `BookingLine` completed for an authenticated customer. Append-only: the row is never updated or deleted. Expiry never touches it either; the daily `ExpirePointsJob` decrements `loyalty_balances` and records the entry in `loyalty.balance_expiry_log`, and the read side treats an entry as active while `expires_at > now()`. `expires_at` is computed once, at earn time, as `earned_at + settings.loyalty.expiryDays` (the tenant's value at that moment): changing `expiryDays` later is not retroactive. It is never shifted by a tenant suspension (M25-S27: points keep expiring while a tenant is suspended).

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| customer_id | UUID | NOT NULL — no FK (cross-context ref to `customer.customers`) |
| booking_id | UUID | NOT NULL today (planned, M24 Cluster 4, not built: widened to NULLABLE — see below) — no FK (cross-context ref to `booking.bookings`) |
| booking_line_id | UUID | NOT NULL today (planned, M24 Cluster 4, not built: widened to NULLABLE) — no FK (cross-context ref to `booking.booking_lines`) |
| class_session_booking_id | UUID | NULLABLE; planned (M24 Cluster 4, not built: the column does not exist yet) — no FK (cross-context ref to `booking.class_session_bookings`) |
| service_id | UUID | NOT NULL — no FK (cross-context ref to `booking.services`; denormalised for per-service queries) |
| points | INT | NOT NULL, CHECK > 0 — = `booking_lines.points_value_at_booking` (appointment) or `class_session_bookings.points_value_at_booking` (class), at completion |
| earned_at | TIMESTAMP WITH TIME ZONE | NOT NULL, DEFAULT now() |
| expires_at | TIMESTAMP WITH TIME ZONE | NOT NULL — `earned_at + tenants.settings.loyalty.expiryDays` |
| **UNIQUE** | (tenant_id, booking_line_id) | Idempotency — replaying `BookingCompleted` is a no-op. Postgres permits multiple NULLs under a plain UNIQUE, so this keeps enforcing uniqueness only among non-null values once the column is nullable. |
| **UNIQUE** | (tenant_id, class_session_booking_id) WHERE class_session_booking_id IS NOT NULL | Planned (M24 Cluster 4, not built) — idempotency for `ClassSessionBookingCompleted` |
| **CHECK** | `CHK_loyalty_entries_source_exclusive`: `(booking_id IS NOT NULL AND booking_line_id IS NOT NULL AND class_session_booking_id IS NULL) OR (booking_id IS NULL AND booking_line_id IS NULL AND class_session_booking_id IS NOT NULL)` | Planned (M24 Cluster 4, not built) — source-exclusive across the two booking families |
| **INDEX** | (tenant_id) — `IDX_loyalty_entries_tenant_id` | Tenant base filter |
| **INDEX** | (tenant_id, customer_id) — `IDX_loyalty_entries_tenant_customer` | A customer's entries |
| **INDEX** | (tenant_id, customer_id, expires_at) — `IDX_loyalty_entries_tenant_customer_expires` | Active balance query |
| **INDEX** | (expires_at) — `IDX_loyalty_entries_expires_at` | Standalone (no `tenant_id` first), TD60-S01: the daily expiry sweep's slice and the weekly warning job's seven-day window read across every tenant with no `tenant_id` predicate, which no composite index above can seek |

**Rules:**
- INSERT only. No UPDATE, no DELETE.
- `loyalty_balances.current_points` is the authoritative active balance — read from there, not from a SUM over entries.
- **M24 Cluster 4 migration:** widen `booking_id` and `booking_line_id` to NULLABLE together (both, not just one — a migration touching only one would still block every class-session-completion insert), add `class_session_booking_id`, and add `CHK_loyalty_entries_source_exclusive` — only after the `ClassSessionBookingCompleted` event path is live. No cross-context DB FK is introduced.

---

### `loyalty.loyalty_balances`
One row per `(tenant_id, customer_id)`. Maintained as a running total: incremented on earn, decremented on redemption and daily expiry cron. O(1) reads.

| Column | Type | Constraints |
|--------|------|-------------|
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| customer_id | UUID | NOT NULL |
| current_points | INT | NOT NULL DEFAULT 0, CHECK >= 0 |
| updated_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **PRIMARY KEY** | (tenant_id, customer_id) | One balance row per customer per tenant |
| **INDEX** | (tenant_id, customer_id) | `IDX_loyalty_balances_tenant_customer` (redundant with the primary key) |

**Rules:**
- Written by `LoyaltyBalanceRepository.upsert` (`INSERT … ON CONFLICT (tenant_id, customer_id) DO UPDATE`), always with the **absolute** `current_points` of the aggregate: the writer first reads the balance under the row lock (`findByCustomerForUpdate`, or `findOrCreateByCustomerForUpdate` for the earn), applies `increment` / `decrement` in memory and upserts the result. It is not a SQL `current_points = current_points + …` increment.
- Writers: the earn and the discount settlement in `CompleteBookingLoyaltyEffectsUseCase` (on `BookingCompleted`), `RedeemPointsUseCase` (after inserting the redemption row) and the daily expiry cron (`ExpirePointsJob`).
- **Locking:** every writer takes the balance row lock (`SELECT … FOR UPDATE`, `docs/LOCK_CATALOG.md` R6) before it reads, inside its transaction, so two writers on the same customer serialise; there is no version column. A first earn with no row inserts it with `ON CONFLICT DO NOTHING` and then locks it.
- `current_points` can never go below 0 (CHECK constraint + application guard).

---

### `loyalty.loyalty_redemptions`
Append-only audit log of every redemption. Never updated or deleted.

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| customer_id | UUID | NOT NULL |
| points_redeemed | INT | NOT NULL, CHECK > 0 |
| points_per_currency_unit | INTEGER | NOT NULL DEFAULT 0 — conversion rate snapshot at redemption time |
| redeemed_by | UUID | NOT NULL — staffId who recorded the redemption |
| notes | TEXT | NULLABLE — optional admin note |
| booking_id | UUID | NULLABLE — booking the redemption was applied to |
| redeemed_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **INDEX** | (tenant_id, customer_id) | History per customer |

**Rules:**
- INSERT only.
- Written in the same transaction as the `loyalty_balances` decrement.

---

### `loyalty.balance_expiry_log`
Idempotency guard for the daily expiry cron. One row per `loyalty_entry` whose expiry has been applied to the balance. Prevents double-decrement if the cron runs twice.

| Column | Type | Constraints |
|--------|------|-------------|
| entry_id | UUID | PRIMARY KEY — FK → `loyalty.loyalty_entries(id)` |
| processed_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |

**Usage pattern (cron).** `ExpirePointsJob` (`expire-points.job.ts`) reads a bounded slice, never the whole history. It captures `runStart = now`, reads the watermark (`loyalty.expiry_sweep_state`, next section) and loads through `findUnprocessedDueBetween(watermark - 1 day, runStart)` the entries due in that slice that are not yet in this table (the `NOT EXISTS` below, served by `IDX_loyalty_entries_expires_at`; with no watermark the lower bound is dropped). It groups them by `(tenant_id, customer_id)` and runs each group, one after another, in its own transaction through the shared `mapSequentiallyIsolated`: lock the balance row (R6), re-check the group against this table (`findProcessedEntryIds`), upsert the balance decremented by `Math.min(expired points, current_points)` (it clamps, it never throws) and write every mark of the group with one `markProcessedMany` (`INSERT … ON CONFLICT DO NOTHING`, so a re-run keeps the original `processed_at`). A group that fails is logged with its tenant and customer ids and does not stop the others; when any group failed the run throws once at the end so the trigger is redelivered, and the watermark stays where it was. The sweep is system-wide and ignores the tenant's suspension (decision O-L1, M25-S27: points keep expiring while a tenant is suspended), but it skips a tenant with a purge requested (M27-S21): once per run, before any write, it reads `TenantAccessPort.listPurgingTenantIds()`, drops those tenants' groups and logs `job_skipped_purge`; a failed read throws, so the run fails and is redelivered. The list is read once, so a purge requested mid-run is seen from the next run: a group of an erased tenant then fails on the `balance_expiry_log.entry_id` foreign key and the retry is clean.
```sql
-- The sweep's read: due in (watermark - 1 day, runStart] and not yet processed
SELECT le.* FROM loyalty.loyalty_entries le
WHERE le.expires_at <= $runStart
  AND le.expires_at > $watermarkMinusOneDay
  AND NOT EXISTS (
    SELECT 1 FROM loyalty.balance_expiry_log bel WHERE bel.entry_id = le.id
  );

-- In the same transaction as the balance decrement, mark the customer's entries as processed
INSERT INTO loyalty.balance_expiry_log (entry_id)
VALUES ($1), ($2), ...
ON CONFLICT (entry_id) DO NOTHING;
```

Partial-failure safe: each customer's decrement and its log rows commit together, so if the cron crashes after 5 of 10 customers the next run only reprocesses the rest.

### `loyalty.expiry_sweep_state`
The expiry sweep's watermark (TD60-S01): one row (keyed by job name, `loyalty-expiry-sweep`) whose `processed_through` is the run start of the last fully successful sweep. **Invariant:** after a run that did not throw, every entry with `expires_at <= processed_through` is in `loyalty.balance_expiry_log`. The sweep therefore reads only `(processed_through - 1 day, runStart]`, and the cost of its read depends on the entries due since the last good run, not on how much history exists. The table has no `tenant_id` (the sweep is system-wide, like `balance_expiry_log`) and is keyed by a descriptive name rather than a UUID because its rows are not entities, the same way `platform.chatbot_provider_balance` is keyed by provider.

| Column | Type | Constraints |
|--------|------|-------------|
| job_name | VARCHAR(64) | PRIMARY KEY — `'loyalty-expiry-sweep'` |
| processed_through | TIMESTAMP WITH TIME ZONE | NOT NULL |
| updated_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |

**Rules:**
- Advanced only after a run in which every customer group succeeded or was already processed by an overlapping run. A failing run leaves it where it was, so the retry (and the next night's run) re-reads the same slice and only the still-unprocessed entries come back. `advanceTo` writes `GREATEST(stored, new)`, so it never moves backwards and overlapping runs cannot undo each other.
- The lower bound starts one day before the watermark. The expiry log filters what is already done, so the overlap costs nothing; it absorbs clock skew between instances. A new entry cannot land behind the watermark, because `tenants.settings.loyalty.expiryDays` has a minimum of 1.
- **Reset:** deleting the row forces one full re-read from the beginning (the first run has no watermark either). The `NOT EXISTS` keeps that correct.
- **Not built, the next step:** the slice is read into memory at once, so after a very long outage it could be large. When that matters, read it in chunks ordered by `(expires_at, id)` and cap the batch.

Tenant purge (UC-132, M27-S09): the schema's tables are erased in the order of `LOYALTY_PURGE_TABLES` (`src/contexts/loyalty/domain/loyalty-purge-tables.ts`): `balance_expiry_log`, `loyalty_redemptions`, `loyalty_entries`, `loyalty_balances`. `balance_expiry_log` has no `tenant_id`, so its rows are reached through their entry (`DELETE … WHERE ctid IN (SELECT l.ctid FROM balance_expiry_log l JOIN loyalty_entries e ON e.id = l.entry_id WHERE e.tenant_id = $1 LIMIT $2)`, served by `IDX_loyalty_entries_tenant_id`), and it goes first because its foreign key to `loyalty_entries` has no `ON DELETE`. `expiry_sweep_state` is global and is never erased (`LOYALTY_PURGE_KEPT_TABLES`). `typeorm-loyalty-tenant-eraser.repository.integration.spec.ts` fails if a table, a foreign-key order or a trigger on the schema is not accounted for; a new `loyalty` table is added to the list in the same change. An expiry run that started before the purge request can write a log row after the log was emptied: deleting that entry then fails on `FK_balance_expiry_log_entry`, and that one conflict starts another pass (`LOYALTY_VERIFY_MAX_PASSES`, then the kit's exhausted error); any other integrity error stays a permanent failure. No `PointsExpired`, `LoyaltyRedeemed` or notification is published.

---

## Schema: `notification`

Owned by: **Notification Context** (`src/contexts/notification/`)

### `notification.notification_templates`

Each row is a rendered template for one `(trigger_event, channel)` pair. Rows with `tenant_id IS NULL` are **global defaults** seeded by migration. When a new tenant is provisioned, a `TenantProvisioned` handler copies all global-default rows into tenant-specific rows (`tenant_id = newTenantId`), allowing per-tenant customisation later.

**Platform-scoped rows (M26-S11).** Billing's 17 manager emails are `tenant_id IS NULL` rows whose `trigger_event` is a `platformScoped` key (`PLATFORM_SCOPED_TEMPLATE_KEYS`, derived from the flag on `NOTIFICATION_TEMPLATE_KEY_MAPPING`). They are **never copied to a tenant**: `copyGlobalDefaultsForTenant` and the seed copies exclude them, and they are read only through `findPlatformTemplate(key, locale)`. The row proves the key is provisioned; the email text still comes from `notifications.json`. A tenant-strict lookup never returns one.

`trigger_event` stores the `NotificationTemplateKey` enum value (kebab-case, e.g. `'booking-approved-customer'`), not the domain event name. Multi-variant events (e.g. `BookingRequested`) use distinct keys: `'booking-requested-admin'` and `'booking-requested-customer'`.

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NULLABLE — NULL = global default; no FK (cross-schema, §2) |
| trigger_event | VARCHAR(100) | NOT NULL — `NotificationTemplateKey` enum value, e.g. `'booking-approved-customer'` |
| channel | VARCHAR(20) | NOT NULL DEFAULT `'EMAIL'` — `'EMAIL'` now; `'SMS'`/`'WHATSAPP'` when those channels are built |
| locale | VARCHAR(10) | NOT NULL DEFAULT `'pt-BR'` — seeded from `packages/i18n/locales/<locale>/notifications.json`, one row per `trigger_event × locale` (TD02-S10) |
| subject | VARCHAR(255) | NOT NULL |
| body | TEXT | NOT NULL — plain text for SMS, HTML for EMAIL |
| created_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| updated_at | TIMESTAMP WITH TIME ZONE | DEFAULT now() |
| **UNIQUE INDEX** | `(trigger_event, channel, locale) WHERE tenant_id IS NULL` | One global default per key+channel+locale |
| **UNIQUE INDEX** | `(tenant_id, trigger_event, channel) WHERE tenant_id IS NOT NULL` | One tenant template per key+channel — note: **not** locale-scoped, unlike the global-default index above |
| **INDEX** | `(tenant_id)` | Fast lookup of all templates for a tenant |

### `notification.notification_logs`

Audit trail of every notification send attempt. Consumer idempotency is handled by `shared.inbox`; this table additionally carries a UNIQUE so a replayed send for the same event, type and channel cannot log twice.

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, no FK (cross-schema, §2) |
| event_id | UUID | NOT NULL — source domain event's `eventId` |
| notification_type | VARCHAR(64) | NOT NULL — `NotificationTemplateKey` value (the longest key today is 43 characters; a longer key needs a widening migration) |
| channel | VARCHAR(32) | NOT NULL — `'EMAIL'` \| `'SMS'` \| `'WHATSAPP'` |
| recipient_email | VARCHAR(255) | NOT NULL DEFAULT `''` |
| status | VARCHAR(20) | NOT NULL DEFAULT `'PENDING'`, `CHK_notification_logs_status` CHECK IN (`'PENDING'`, `'SENT'`, `'FAILED'`). Unchanged by the Billing release: a suspended tenant's notification events are stopped by the event-subscription gate before a handler runs (the handlers that must run, such as the reason-neutral customer notice and Billing's emails, declare `skipWhenSuspended: false`), so no skipped status is stored (UC-123; the `SKIPPED_TENANT_SUSPENDED` status planned as M25-S23 was dropped) |
| retry_count | SMALLINT | NOT NULL DEFAULT 0 |
| error_message | TEXT | NULLABLE |
| sent_at | TIMESTAMP WITH TIME ZONE | NULLABLE |
| created_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **INDEX** | (tenant_id) | Tenant-scoped queries |
| **INDEX** | (tenant_id, status) | Retry queue / monitoring queries |
| **INDEX** | (tenant_id, recipient_email) | All notifications sent to a recipient |
| **UNIQUE** | (tenant_id, event_id, notification_type, channel) — `UQ_notification_logs_event_type_channel` | One log row per event, type and channel |

Tenant purge (UC-132, M27-S10): the schema's tables are erased in the order of `NOTIFICATION_PURGE_TABLES` (`src/contexts/notification/domain/notification-purge-tables.ts`): `notification_logs`, then `notification_templates`. No foreign key or trigger enters or leaves the schema, so the order is free. Both are deleted `WHERE "tenant_id" = $1`, which never matches the `tenant_id IS NULL` rows of `notification_templates` (the global defaults and the platform-scoped Billing e-mails), so those stay untouched and keep working for every other tenant; `typeorm-notification-tenant-eraser.repository.integration.spec.ts` and the use-case integration spec pin it with a snapshot of those rows. The purge warnings' own log rows are erased with the rest. `typeorm-notification-tenant-eraser.repository.integration.spec.ts` fails if a table, a foreign key or a trigger on the schema is not accounted for; a new `notification` table is added to the list in the same change. Nothing is sent and no domain event is published.

### `notification.processed_events` — never existed (TD24-S04, migration history squashed)

Replaced by `shared.inbox` (see **Schema: `shared`** below). Pre-production, so rather than creating this table and then copying-and-dropping it, the migration that would have created it (`CreateNotificationProcessedEvents`) was deleted outright — no environment has ever run it. The old composite key `(event_id, notification_type, channel)` is preserved as `shared.inbox`'s `consumer_name` column, composed as `` `${notificationType}:${channel}` ``.

---

## Schema: `loyalty` (addition)

### `loyalty.processed_events` — never existed (TD24-S04, migration history squashed)

Replaced by `shared.inbox` (see **Schema: `shared`** below). Pre-production, so rather than creating this table and then copying-and-dropping it, the `CREATE TABLE "loyalty"."processed_events"` block was removed from `CreateLoyaltyLoyaltyEntries` outright — no environment has ever run it. The `UNIQUE(tenant_id, booking_line_id)` on `loyalty_entries` already guarantees idempotency for `BookingCompleted` inserts; the shared inbox provides the uniform deduplication layer consistent with other consumers and guards against any future event types Loyalty may subscribe to.

---

## Schema: `billing`

> **Schema built (M25-S03); domain code for the price list (M25-S04) and for subscriptions and billing accounts (M25-S08).** The first migration (`CreateBillingSchema`, `apps/backend/src/contexts/billing/infrastructure/migrations/`) creates every table below except the ones marked *slice E/F2/H*. Entities, aggregates, repositories and use cases arrived with their own M25 and M26 stories, so a table described here (one marked *slice E/F2/H*) may still have no code reading or writing it. Today (M25 is complete, all 36 stories done): `feature_prices` and `feature_price_versions` have an entity and a read-write repository (writes: M26-S38); `subscriptions` and `subscription_items` have entities and a read-write repository (decorated by `CachingSubscriptionRepository` for the access read); `billing_accounts`, `signup_registrations` (`SignupRegistrationEntity`, `typeorm-signup-registration.repository.ts`) and `operator_audit` (`OperatorAuditEntity`, `typeorm-operator-audit.repository.ts`) have an entity and a read-write repository. `charges` and `charge_lines` (`typeorm-charge.repository.ts`) and `provider_events` (`ProviderEventEntity`, `typeorm-provider-event.repository.ts`, M26-S04) have an entity and a read-write repository; `provider_health` (`ProviderHealthEntity`, `typeorm-provider-health.repository.ts`, M26-S06: the status sweep reads the frozen keys; reconcile and self-heal write it, built in M26-S07 and S08) has an entity and a read-write repository; `tenant_purge_jobs` and `tenant_purge_steps` have entities and a read-write repository (`TenantPurgeJobEntity`, `TenantPurgeStepEntity`, `typeorm-tenant-purge-job.repository.ts`, M27-S02); the coordinator (M27-S13) creates and advances jobs; the operator delete and retry routes, the manager discard and the daily `cron-billing-tenant-purge` sweep (UC-132, UC-141, UC-147, UC-149) drive it (the production scheduler job is paused until M26-S39).

Owned by: **Billing Context** (`src/contexts/billing/`) — Ikaro charging its tenants (`docs/DOMAIN_MODEL.md` § Billing Context, `docs/USE_CASES.md` UC-110–UC-145 and UC-147–UC-150). A new schema; the first migration touches no existing table (**expand only**). `tenant_id` is a plain NOT NULL UUID with **no** FK to `platform.tenants` (§2), which is also what lets the billing history outlive a purged tenant. Every composite FK is `(tenant_id, id)`.

**First-schema scope (BR-only):** the first migration is BR-only. Everything marked *slice E* (Stripe/US tax columns and `charge_tax_lines`, `feature_prices.tax_behavior`), *slice F2* (`charges.origin`) or *slice H* (annual billing) is **deferred** and added later by an expand migration; the provider port already carries the tax shape, so nothing else changes. `tax_amount_minor` etc. therefore do not exist until slice E. **Slice E is deferred beyond M28** (M28-S01 found Stripe Tax unavailable to Ikaro's Brazilian account, `docs/STRIPE_PROVIDER.md` § 1): M28 charges are taxless, so no tax column, no `charge_tax_lines` and no nullable `amount_minor` are created by it; the specification below waits for the US tax work.

> **Tenant-id exemptions (listed in `docs/TENANT_ISOLATION_STRATEGY.md`):** `billing.feature_prices` and `billing.feature_price_versions` (the global price list, no tenant owner), `billing.provider_health` (one row per merchant profile) and the **primary key** of `billing.provider_events` (`(provider, event_id)`, because the webhook must dedupe before it can resolve a tenant; its `tenant_id` column is still NOT NULL and resolved first) and `billing.signup_registrations.tenant_id` (NULL until completed: the row is created before the tenant exists). Precedent: `platform.chatbot_provider_balance`.

### `billing.feature_prices` *(no `tenant_id`)*
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| feature_key | VARCHAR(20) | NOT NULL — closed enum `FeatureKey` (`HOTSITE`, `BOOKING`, `LOYALTY`, `CHATBOT`, `LEAD_FORM`); CHECK mirrors it (`closed-enum-registry`). Recurring reservations and availability alerts are part of `BOOKING` |
| country_code | CHAR(2) | NOT NULL — `BR`, `US` in v1 |
| tier | VARCHAR(20) | NOT NULL DEFAULT `'STANDARD'` — `BASIC`/`PLUS` for `CHATBOT` |
| cycle | VARCHAR(10) | NOT NULL DEFAULT `'MONTHLY'`, CHECK = `'MONTHLY'`; **slice H** relaxes it to `MONTHLY` \| `ANNUAL` by expand migration |
| currency | CHAR(3) | NOT NULL — BR→`BRL`, US→`USD` (validated by the VO) |
| tax_behavior | VARCHAR(10) | *slice E* — `INCLUSIVE` (BR) \| `EXCLUSIVE` (US); until then the column does not exist. The fact lives per country in `CountrySpec.taxBehavior` (M26-S23): the public price list and the provider charge read it from there. If this per-price column is ever added, M28 decides whether it replaces that field or must agree with it |
| selectable | BOOLEAN | NOT NULL DEFAULT true — false hides the row from **new** selection; it never stops renewal of an existing item |
| created_at / updated_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **UNIQUE** | (feature_key, country_code, tier, cycle) | |

The amount lives in `feature_price_versions`, so a price change is a new dated row, never an in-place edit. Public read: `WHERE country_code = :c AND selectable`; the renewal lookup deliberately ignores `selectable`.

### `billing.feature_price_versions` *(no `tenant_id`)*
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| feature_price_id | UUID | NOT NULL, FK → `billing.feature_prices(id)` (intra-context) |
| amount_minor | BIGINT | NOT NULL CHECK (>= 0) — centavos / cents |
| effective_from | DATE | NOT NULL — the first **service period starting on or after this date** uses the amount; its early-issued invoice snapshots it |
| announced_at | TIMESTAMP WITH TIME ZONE | NULLABLE — when managers were notified (NULL for seed versions) |
| created_by | VARCHAR(100) | NOT NULL — operator id |
| reason | TEXT | NOT NULL |
| superseded_at | TIMESTAMP WITH TIME ZONE | NULLABLE — set when a newer pending version replaces this not-yet-effective one; the row is kept as history |
| batch_id | UUID | NULLABLE — groups the versions created by one percentage adjustment (`feature-prices/adjust`); NULL for a single exact-amount change |
| created_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **UNIQUE** | (feature_price_id, effective_from) WHERE superseded_at IS NULL | |
| **INDEX** | (feature_price_id, effective_from DESC) WHERE superseded_at IS NULL | the amount in force: `effective_from <= :periodStart` ordered DESC |

**Seed (M25-S04, `SeedFeaturePrices`):** the BR launch list (`BRL`, monthly, tax-inclusive: HOTSITE 4900, BOOKING 10900, LOYALTY 2900, CHATBOT `BASIC` 3900 / `PLUS` 7900, LEAD_FORM 1900 minor units) is inserted with one version each, `effective_from = 2026-01-01` (a fixed constant, identical in every environment, not the run date), `created_by = 'SYSTEM'`, `reason = 'Initial catalog (M25-S02)'`, `announced_at` / `batch_id` NULL. The `USD` list (the BR amounts plus 40%, unrounded: 6860 / 15260 / 4060 / 5460 / 11060 / 2660 in the same order) is inserted the same way in **every environment, production included**; the migration reads no environment variable. The migration is idempotent: the price is upserted on its natural key and a version is inserted only for a price that has none.

M26-S38 writes this table: a percentage or exact change inserts one version per changed price (`announced_at` = the apply instant, `batch_id` shared by one percentage run and `NULL` for the exact route and for a created price's first version) and sets `superseded_at` on the pending versions it replaces, all under the B-P1 row lock (`docs/LOCK_CATALOG.md`); `billing.feature_prices.updated_at` is set by the repository on a hide, there is no trigger. A create is a duplicate when `UQ_billing_feature_prices_key` fires (`PRICE_ALREADY_EXISTS`).

Versions already in effect are immutable history. Price-list changes are audited **here** (`created_by`, `reason`, `batch_id`, `created_at`, `superseded_at`) — they have no tenant, so they are not in `operator_audit`. Growth: one row per price change.

### `billing.billing_accounts` (one per tenant)
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, UNIQUE; also UNIQUE (tenant_id, id) for composite FKs |
| tax_id_type | VARCHAR(10) | NULLABLE — `CNPJ` \| `CPF` \| `EIN` \| `OTHER` (`EIN` added by M25-S06's `AllowEinTaxIdType1748500000042`). **BR: required from signup** (check digits validated; the provider needs `cpfCnpj`) — enforced by the aggregate and the signup endpoint, the column stays nullable for US and exempt tenants |
| tax_id | VARCHAR(32) | NULLABLE — normalised: CPF digits-only, CNPJ digits and uppercase letters (alphanumeric CNPJ, July 2026); which types a country accepts comes from the `taxId` entry in `CountrySpec` (BR: CNPJ or CPF; US: `EIN` (optional, digits-only) or a declared `OTHER` (free text); any other country: `OTHER`) |
| legal_name | VARCHAR(255) | NULLABLE |
| billing_email | VARCHAR(255) | NULLABLE — falls back to the managers' emails |
| address | JSONB | NULLABLE — **BR and US: required before the first paid-plan selection** (BR for provider-automatic NFS-e, US for tax; not asked at signup). Shaped like the shared `Address` value object (`street`, `number`, `complement?`, `neighborhood?`, `city`, `state`, `zipCode`), validated with the billing country's `AddressSpec`; the country is `subscriptions.country_code`. A single bounded object |
| provider | VARCHAR(10) | NULLABLE — `ASAAS` \| `STRIPE` |
| provider_customer_id | VARCHAR(100) | NULLABLE |
| auto_billing | VARCHAR(20) | NOT NULL DEFAULT `'NONE'` — `NONE` \| `PIX_AUTOMATICO` \| `CARD_RECURRING` (*slice F2*, the provider-hosted recurring-card checkout; API tokenization is never offered); mirrored from the provider, no card data |
| auto_billing_status | VARCHAR(25) | NOT NULL DEFAULT `'INACTIVE'` — `INACTIVE` \| `PENDING_AUTHORIZATION` \| `ACTIVE` |
| auto_billing_label | VARCHAR(100) | NULLABLE — display label supplied by the provider; never a PAN |
| terms_version | VARCHAR(20) | NULLABLE — accepted at signup |
| terms_accepted_at | TIMESTAMP WITH TIME ZONE | NULLABLE |
| terms_accepted_by | VARCHAR(255) | NULLABLE — Google email of the signing user |
| created_at / updated_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **UNIQUE** | (provider, provider_customer_id) WHERE provider_customer_id IS NOT NULL — `UQ_billing_billing_accounts_provider_customer` | **standalone** — the webhook resolves the tenant from the provider customer id before any tenant context exists |
| **INDEX** (standalone) | (tax_id) WHERE tax_id IS NOT NULL — `IDX_billing_billing_accounts_tax_id` | **standalone** (the documented exception to tenant-first indexes): the trial-farming rule (UC-127 A3) asks "does this normalised CPF/CNPJ already belong to a billing account whose subscription never paid?" before any tenant context exists. `tax_id` is stored normalised (no punctuation, uppercase), so the lookup is a direct equality (joined to `subscriptions.has_ever_paid = false`); no extra lookup column, hash or secret is needed |

A separate aggregate from `subscriptions` (different actor, different reasons to change; a shared row would create write conflicts). Tax identity is financial data: never in `tenants.settings`.

### `billing.subscriptions` (one per tenant)
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL, `UQ_billing_subscriptions_tenant`; also UNIQUE (tenant_id, id) |
| status | VARCHAR(12) | NOT NULL — `TRIALING` \| `ACTIVE` \| `PAST_DUE` \| `SUSPENDED` |
| suspension_reason | VARCHAR(20) | NULLABLE — `NON_PAYMENT` \| `CANCELED` \| `PAYMENT_REVERSED` \| `OPERATOR` \| `SELF_DISCARD` (the manager's discard of a never-paid tenant, UC-141; M27-S16b); CHECK: NOT NULL iff status = `'SUSPENDED'` |
| country_code | CHAR(2) | NOT NULL — fixed at start |
| currency | CHAR(3) | NOT NULL — fixed at start |
| timezone | VARCHAR(64) | NOT NULL — IANA zone copied from `TenantProvisioned`, **immutable**; every "tenant-local" value here uses it |
| merchant_profile_key | VARCHAR(40) | NOT NULL — immutable key for the selling legal entity / provider-account configuration: live keys in production, `BRL_FAKE`/`USD_FAKE`/`BRL_ASAAS_SANDBOX`/`USD_STRIPE_TEST` elsewhere (a fake or sandbox key is rejected when `APP_ENV=production`) |
| cycle | VARCHAR(10) | NOT NULL DEFAULT `'MONTHLY'` — `MONTHLY` in the first schema; `ANNUAL` with **slice H**; applies to the whole subscription |
| anchor_day | SMALLINT | NOT NULL CHECK (1..28) — avoids the 29–31 problem |
| anchor_month | SMALLINT | *slice H* — NULLABLE CHECK (1..12), the renewal month of an annual subscription |
| next_cycle / next_cycle_from | VARCHAR(10) / DATE | *slice H* — a cycle switch scheduled by the manager, applied at the next paid period start |
| trial_ends_at | TIMESTAMP WITH TIME ZONE | NULLABLE — the tenant-local midnight closing day 14. An **instant** in `timezone`: a timezone correction recomputes it from `next_due_date`, together with the trial's item rows that start at it (`docs/RUNBOOKS.md` § Correct a tenant's timezone (operator)) |
| current_period_start / current_period_end | TIMESTAMP WITH TIME ZONE | NULLABLE — NULL while `TRIALING` until the first charge is paid and the sweep turns it `ACTIVE`; set at payment of a recovery charge |
| next_due_date | DATE | NULLABLE — tenant-local due date of the **next period still to be issued**; advanced by one cycle in the same transaction that inserts the `PERIOD` charge for it; a recovery payment sets it to the day after the new period's end |
| past_due_since | TIMESTAMP WITH TIME ZONE | NULLABLE |
| grace_until | TIMESTAMP WITH TIME ZONE | NULLABLE — operator override of the 14-day grace |
| cancel_at | TIMESTAMP WITH TIME ZONE | NULLABLE — end of the last paid period when the manager cancelled |
| plan_confirmed_at | TIMESTAMP WITH TIME ZONE | NULLABLE — when the manager confirmed the first paid selection; while `TRIALING` and NULL, the first invoice is not issued until `trial_ends_at − 3 days` |
| suspended_at | TIMESTAMP WITH TIME ZONE | NULLABLE — starts the clean-up clock |
| purge_warning_30_sent_at | — | **Dropped** by M27-S22 (`DropPurgeWarning30SentAt1748500000063`): never written; the clean-up sends one warning, seven days before. |
| purge_warning_7_sent_at | TIMESTAMP WITH TIME ZONE | NULLABLE — the instant the seven-day clean-up warning was handed to Notification (set with the `TenantPurgeWarning` outbox row, M27-S22); the purge needs it set and at least seven days old; cleared on reactivation |
| purge_requested_at | TIMESTAMP WITH TIME ZONE | NULLABLE — *(M27-S01, built: `AddPurgeRequestedAtToSubscriptions1748500000053`, expand only)* set once, under B-R1, in the same transaction that inserts the `tenant_purge_jobs` row; **never cleared**. While set the access decision denies the tenant (an `exempt` or `TRIALING` one too), ordinary Billing work excludes the subscription, both `listSuspendedTenantIds` and `findTenantIdsNotEntitledTo` include its ID, `getBookableUntil` returns null, and reactivation, unsuspend and payment-link are refused (`BILLING_PURGE_IN_PROGRESS`). Survives the purge (the subscription is kept for tax reasons). Replaces the earlier idea of a `purged_at` set by the BILLING step |
| **INDEX** (partial, standalone) | (purge_requested_at) WHERE purge_requested_at IS NOT NULL | *(M27)* supports positive searches for marked tenants, among them `listPurgingTenantIds` (M27-S21: ids only, `ORDER BY purge_requested_at`; its `EXPLAIN` is pinned in `typeorm-subscription.repository.access-batch.integration.spec.ts`). Test separate due selectors for `IS NULL` against their own indexes |
| has_ever_paid | BOOLEAN | NOT NULL DEFAULT false — set on the first confirmed payment; **alone** selects the clean-up delay (false = 90 days, true = 180 days; a `SELF_DISCARD` suspension is the one exception, 24 hours, UC-141) and gates further self-signup trials; **can never be cleared** (no reactivation, refund or operator action resets it) |
| exempt | BOOLEAN | NOT NULL DEFAULT false — free access: all features, never charged, suspended, purged or emailed about billing (replaces "price 0" items); reversible except for the tenant whose slug is `PLATFORM_OWNER_TENANT_SLUG` |
| version | INT | NOT NULL DEFAULT 0 — optimistic lock, a second line of defence next to `FOR UPDATE` |
| created_at / updated_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **INDEX** (standalone, partial) | (next_due_date) WHERE status IN ('TRIALING','ACTIVE') AND NOT exempt | charge issuing |
| **INDEX** (standalone, partial) | (next_due_date) WHERE status IN ('TRIALING','ACTIVE','PAST_DUE') AND NOT exempt | reminders job |
| **INDEX** (standalone) | (status, past_due_since); (trial_ends_at) WHERE status = 'TRIALING'; (cancel_at) WHERE cancel_at IS NOT NULL | status sweep |
| **INDEX** (standalone) | (suspended_at) WHERE status = 'SUSPENDED' | tenant clean-up |

The cross-tenant jobs cannot seek a `tenant_id`-leading index, so each has its own standalone index (§ Indexing Strategy). Self-heal needs no billing index and **no cross-schema join**: it lists tenants through the read-only tenant-info port (backed by the standalone `platform.tenants(created_at)` index added by M26-S08 `AddTenantsCreatedAtIndex`, expand-only), then diffs that list against `billing.subscriptions` in application code. The access resolver reads `created_at` through the same port for the 15-minute provisioning window (`PROVISIONING_GRACE_MINUTES`); the live trial handler stays event-driven and never calls Platform.

### `billing.subscription_items` — the selected plan
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| subscription_id | UUID | NOT NULL — composite FK `(tenant_id, subscription_id)` → `billing.subscriptions(tenant_id, id)` |
| feature_key | VARCHAR(20) | NOT NULL |
| tier | VARCHAR(20) | NOT NULL DEFAULT `'STANDARD'` |
| starts_at | TIMESTAMP WITH TIME ZONE | NOT NULL |
| ends_at | TIMESTAMP WITH TIME ZONE | NULLABLE — NULL = open-ended |
| created_by | VARCHAR(100) | NOT NULL — operator id, manager actor id, or `SYSTEM` |
| created_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **EXCLUDE USING gist** — `EX_billing_subscription_items_window` | (tenant_id WITH =, subscription_id WITH =, feature_key WITH =, tstzrange(starts_at, coalesce(ends_at,'infinity'), '[)') WITH &&) | no overlapping entitlement windows per feature; the current row may end exactly when its replacement starts. Needs `CREATE EXTENSION IF NOT EXISTS btree_gist` (migration step 1) |
| **INDEX** | (tenant_id, subscription_id) | access read (≤ ~20 live rows per tenant) |

Items carry **no price** and there are **no trial rows**: at trial start one default paid row per feature `[trial_ends_at, ∞)` is created and trial access is computed from `status = TRIALING`. Suspension does not touch the rows. A plan change is saved by id-diff, only when the aggregate's `itemsDirty` flag is set (a status-only save writes no item row): rows that were removed before they started are deleted, changed rows are end-dated (or re-opened, when a scheduled removal is withdrawn) by an update of their window, new rows are inserted, in that order so the exclusion constraint never sees an overlap. Setting or clearing `exempt` goes through the same path: not-yet-started rows are deleted, running rows are end-dated at `now`, and the replacement rows start at `now` (touching windows are accepted). Feature dependencies are an aggregate rule, not SQL.

### `billing.charges` — one bill per period (own aggregate)
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL; UNIQUE (tenant_id, id) for composite FKs |
| subscription_id | UUID | NOT NULL — composite FK `(tenant_id, subscription_id)` → `billing.subscriptions(tenant_id, id)` |
| kind | VARCHAR(10) | NOT NULL DEFAULT `'PERIOD'` — `PERIOD` \| `RECOVERY` (one-month charge to reactivate a suspended subscription, always the monthly price) \| `ADDON` (*slice H*: a feature added in the middle of an annual period) |
| period_start / period_end | DATE | NULLABLE — CHECK: NOT NULL for `PERIOD` (and `ADDON`, slice H), **NULL forever** for `RECOVERY` (the period lives on `subscriptions.current_period_*`; `paid_at` is its start) |
| due_date | DATE | NOT NULL — tenant-timezone date |
| subtotal_minor | BIGINT | NOT NULL — cached sum of `charge_lines`, written once at insert |
| tax_amount_minor | BIGINT | *slice E* — immutable tax snapshot of a tax-exclusive (US) charge, written once when the provider finalizes the invoice |
| amount_minor | BIGINT | NOT NULL — payable amount, set at insert (BR is tax-inclusive, so equals `subtotal_minor`); slice E relaxes it to nullable for charges finalized by the provider |
| currency | CHAR(3) | NOT NULL |
| merchant_profile_key | VARCHAR(40) | NOT NULL — snapshot copied from the subscription |
| status | VARCHAR(12) | NOT NULL — `PENDING` \| `PAID` \| `OVERDUE` \| `FAILED` \| `CANCELED` \| `REFUNDED` \| `CHARGEBACK` (`FAILED` = the provider reported a final non-recoverable failure; a fresh link starts a new provider attempt, not a new Ikaro charge) |
| method | VARCHAR(10) | NULLABLE — `CARD` \| `PIX` \| `BOLETO` |
| paid_at | TIMESTAMP WITH TIME ZONE | NULLABLE |
| provider / provider_charge_id | VARCHAR(10) / VARCHAR(100) | NULLABLE |
| payment_url / payment_url_expires_at | TEXT / TIMESTAMP WITH TIME ZONE | NULLABLE — the provider's hosted page; may expire (regenerated on demand); a Stripe hosted URL differs on every read and earlier values keep working, so its adapter stores the creation URL with no expiry |
| receipt_url | TEXT | NULLABLE — the provider's hosted receipt link, exposed on a paid charge |
| payment_return_seen_at | TIMESTAMP WITH TIME ZONE | NULLABLE — set when the manager returns from the hosted page; backs `paymentConfirmationPending` and extends the trial-end settlement margin from 24 h to 3 business days |
| origin | VARCHAR(25) | *slice F2* — `IKARO_ISSUED` (default) \| `PROVIDER_SUBSCRIPTION` (a charge generated by the provider's hosted recurring-card subscription and mirrored from its webhook) |
| refunded_amount_minor | BIGINT | NOT NULL DEFAULT 0 — partial-refund total; `status = REFUNDED` only for a full refund |
| provider_creation_status | VARCHAR(10) | NOT NULL DEFAULT `'PENDING'` — `PENDING` \| `READY` \| `FAILED` (`FAILED` only on a `CANCELED` charge with no provider id, written by the TD64 resolver when the provider holds nothing for it); CHECK: `READY` ⇒ `provider_charge_id` NOT NULL. Every charge is inserted `PENDING`; a durable retry query inside the issuing job owns remote creation after local commit |
| provider_creation_attempts / provider_creation_last_attempt_at | INT NOT NULL DEFAULT 0 / TIMESTAMP WITH TIME ZONE NULLABLE | retry observability **and the claim**: before any provider create call a short transaction claims the charge (an open `PENDING` / `OVERDUE` charge whose creation is `PENDING` with no provider id, `last_attempt_at` null or older than 10 minutes, `attempts` + 1, `FOR UPDATE SKIP LOCKED`), so two concurrent creators do not both call the provider **within the lease**: a provider call that outlasts the 10 minutes lets a second creator claim the charge, which is why `createCharge` is idempotent per charge id (it is the provider-side guard against a duplicate bill) |
| provider_cancel_pending | BOOLEAN | NOT NULL DEFAULT false — set before the post-commit provider cancel of a locally cancelled charge, cleared when the provider confirms; reconcile retries every charge still flagged (a provider answer "already paid" goes through `ApplyChargeFactService`) |
| version | INT | NOT NULL DEFAULT 0 — optimistic-concurrency version (M26-S02, migration `1748500000046`): `save()` of an existing charge is guarded by it, the second line of defence next to the charge row lock B-C1 (`docs/LOCK_CATALOG.md`). The creation claim never bumps it and `save()` never writes the claim columns |
| created_at / updated_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **UNIQUE** — `UQ_billing_charges_period` | (tenant_id, subscription_id, period_start) WHERE kind = 'PERIOD' AND status <> 'CANCELED' | the issuing cron is idempotent; a cancelled (plan-change re-issue) charge does not block its replacement |
| **UNIQUE** — `UQ_billing_charges_open_recovery` | (tenant_id, subscription_id) WHERE kind = 'RECOVERY' AND status IN ('PENDING','OVERDUE') | at most one open recovery charge |
| **UNIQUE** (standalone) — `UQ_billing_charges_provider_charge` | (provider, provider_charge_id) WHERE provider_charge_id IS NOT NULL | webhook / reconcile lookup |
| **INDEX** | (tenant_id, due_date DESC) | billing-page history |
| **INDEX** (standalone) | (status, due_date) WHERE status IN ('PENDING','OVERDUE') | reconcile / open-charge scan |
| **INDEX** (standalone) | (provider_creation_status, provider_creation_last_attempt_at) WHERE provider_charge_id IS NULL | creation retry |
| **INDEX** (standalone) | (provider_creation_last_attempt_at, id) WHERE status = 'CANCELED' AND provider_creation_status = 'PENDING' AND provider_charge_id IS NULL — `IDX_billing_charges_ambiguous_creation` (TD64, M26-S08's self-heal) | the self-heal step's cross-tenant selector of charges cancelled while their provider creation was in flight: ordered by last attempt then id, one keyset page at a time; the index holds only those rows (none in a healthy system) |
| **INDEX** (standalone) | (paid_at) WHERE status = 'PAID' — `IDX_billing_charges_paid_recent` | the daily reconcile pass re-reads "recently changed" charges (PAID within the last 35 days: a card `RECEIVED` arrives about 32 days after `CONFIRMED`) |
| **INDEX** (standalone) | (status, due_date) WHERE provider_cancel_pending | provider-cancel retry (reconcile) |

Charges are not a child of `subscriptions` (one per period forever = unbounded). After insert only status and payment fields are written (and, in slice E, the provider-finalized tax/amount of a US charge). **Retention:** kept (anonymized) after a tenant purge for fiscal reasons — the number of years is the accountant's decision.

### `billing.charge_lines` — snapshot of what was billed
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| charge_id | UUID | NOT NULL — composite FK `(tenant_id, charge_id)` → `billing.charges(tenant_id, id)` |
| feature_key / tier | VARCHAR(20) | NOT NULL |
| unit_price_minor | BIGINT | NOT NULL — **price snapshot at charge time**, from the version in force at the charge's service-period start (a recovery charge: the issue date) |
| **INDEX** | (tenant_id, charge_id) | |

### `billing.charge_tax_lines` — *slice E, not in the first migration*
Immutable tax snapshot, zero or more per US charge: `tenant_id`, `charge_id` (composite FK to `charges`), `jurisdiction`, `tax_type`, `rate_basis_points` (NULL for amount-only results), `amount_minor`, `provider_calculation_id`; PK `(tenant_id, charge_id, jurisdiction, tax_type)`. Written once with the charge when the provider finalizes the invoice; later rate changes never mutate it.

### `billing.provider_events` — webhook idempotency inbox
| Column | Type | Constraints |
|--------|------|-------------|
| provider | VARCHAR(10) | NOT NULL |
| event_id | VARCHAR(100) | NOT NULL — the provider's event id |
| tenant_id | UUID | NOT NULL — **resolved before insert** from `billing_accounts` (the provider customer id) or, when that customer is not stored yet, from the charge's `external_reference`, which is our own charge id (M26-S04), or, for a Stripe refund or dispute event that names only a PaymentIntent, from the charge the port's PaymentIntent lookup resolves (M28); events whose tenant resolves neither way are acknowledged and logged, not stored |
| event_type | VARCHAR(60) | NOT NULL |
| received_at / processed_at | TIMESTAMP WITH TIME ZONE | NOT NULL — `received_at` is taken when the delivery reaches the use case and `processed_at` right before the apply transaction opens (the provider re-read is inside the span), and is saved in that transaction with the local change and the outbox rows |
| **PRIMARY KEY** | (provider, event_id) | tenant-first exemption (see above) |
| **INDEX** (standalone) | (received_at) | retention purge (rows older than 30 days) and the webhook processing-lag KPI (p95 of `processed_at − received_at` over the trailing 7 days, M26-S36) |

### `billing.signup_registrations` — the provisioning registration
Created **before** the tenant exists, by every provisioning path (self-signup through BFF orchestration, the operator script through `POST /internal/billing/registrations`, with `source = OPERATOR`); `TenantProvisioned` carries only its `registrationId` as the billing reference (it also carries `adminEmail`, the tenant's first manager, as it always did), so the Google `sub`, the tax id and the terms never travel through Pub/Sub or the audit log.
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY — the reservation id |
| tenant_id | UUID | NULLABLE, UNIQUE when not null (`UNIQUE(tenant_id)`, Postgres allows many NULLs) — NULL until completed: set when the `TenantProvisioned` handler completes it. A tenant-id exemption (the row exists before the tenant) |
| source | VARCHAR(12) | NOT NULL — `SELF_SIGNUP` \| `OPERATOR` |
| status | VARCHAR(10) | NOT NULL — `RESERVED` \| `COMPLETED`; a `RESERVED` row older than one hour is released (deleted) by the self-heal job's release step *(built, M26-S08: `ReleaseStaleSignupRegistrationsUseCase`)*; the filter `status = 'RESERVED' AND created_at < cutoff` runs once an hour over a tiny table and needs no index of its own |
| google_sub | VARCHAR(100) | NULLABLE — NOT NULL for `SELF_SIGNUP` |
| tax_id_type / tax_id | VARCHAR(10) / VARCHAR(32) | NULLABLE (same types as `billing_accounts`) — copied to `billing_accounts` by the handler and **cleared from this row on completion** |
| exempt | BOOLEAN | NOT NULL DEFAULT false — the tenant is provisioned free (`ACTIVE`, exempt subscription); only an `OPERATOR` registration may set it (the aggregate refuses it for `SELF_SIGNUP`); an exempt registration needs no tax id |
| terms_version / terms_accepted_at | VARCHAR(20) / TIMESTAMP WITH TIME ZONE | NULLABLE — NOT NULL for `SELF_SIGNUP` |
| created_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **INDEX** (standalone) | (google_sub) | the signup eligibility check runs before any tenant context exists |

The trial rule is checked under `pg_advisory_xact_lock(hashtextextended('signup:'||google_sub, 0))` (`docs/LOCK_CATALOG.md`). It refuses a second trial (`trialAvailable: false`, and **no row is inserted**) when the Google `sub`'s history is not entirely paid (an unpaid earlier tenant, a `COMPLETED` row whose subscription does not exist yet, or an in-flight `RESERVED` row) **or** the normalised tax id already belongs to a `billing_accounts` row whose subscription never paid (`IDX_billing_billing_accounts_tax_id`) or to an in-flight `RESERVED` registration (a tiny, short-lived table: no extra index). The lock is on the Google `sub` only, so the tax-id half of the rule is **best-effort under concurrency** (two simultaneous signups from different Google accounts with one tax id can both pass; see B-A1 in the lock catalog). A `RESERVED` row is released (deleted) by the signup flow itself after a **definitive** refusal of provisioning (an HTTP 4xx), never after a timeout, a network error or a 5xx, because the tenant may have committed and `COMPLETED` is set later by the `TenantProvisioned` handler (`POST /internal/billing/registrations/{id}/release`, idempotent, one conditional `DELETE` that never matches a `COMPLETED` row); the one-hour sweep is the backstop. The row is deleted by the purge's `BILLING` step and, immediately, by the self-service discard of a never-paid tenant (which frees the trial eligibility). **Retention:** a `COMPLETED` row keeps only the minimum needed for the trial-eligibility rule (`google_sub`, `terms_version` / `terms_accepted_at`, `tenant_id`; the tax id is already cleared) until the tenant is purged, then it is deleted; there is no separate TTL while the tenant lives because the eligibility rule needs it. Only a `RESERVED` row has a TTL (released after one hour). Retention summary: `docs/DATA_RETENTION_AND_PRIVACY.md` § Billing data retention (Billing release; partly built).

### `billing.tenant_purge_jobs` / `billing.tenant_purge_steps` — erasure coordinator *(slice G)*
`tenant_purge_jobs`: `id`, `tenant_id`, `reason` (`SUSPENSION_AGE` \| `SELF_SERVICE_DISCARD` \| `OPERATOR_REQUEST`), `status` (`REQUESTED` \| `IN_PROGRESS` \| `FAILED` \| `COMPLETED`), `requested_at`, `completed_at`, `last_error`, audit timestamps; `UNIQUE(tenant_id) WHERE status <> 'COMPLETED'` permits one in-flight purge (a tenant can in principle have several rows over time, though a second request is refused once `purge_requested_at` is set; "latest" is the newest `requested_at`, and the table is kept after completion as erasure evidence). `tenant_purge_steps`: one idempotent completion per required participant (`BOOKING`, `CUSTOMER`, `STAFF`, `LOYALTY`, `NOTIFICATION`, `PLATFORM`, `BILLING`, `STORAGE`, `PROVIDER`) with `completed_at` and diagnostic metadata. DDL-level minimum (M25-S03 creates both tables; the aggregate, repository and events are M27-S02, the coordinator that writes them is built, M27-S13):

| Table | Column | Type | Constraints |
|---|---|---|---|
| `tenant_purge_jobs` | `id` | UUID | PRIMARY KEY (UUID v7) |
| | `tenant_id` | UUID | NOT NULL, no FK to Platform (cross-schema); `UNIQUE(tenant_id, id)` |
| | `reason` | VARCHAR(32) | NOT NULL, CHECK IN (`SUSPENSION_AGE`, `SELF_SERVICE_DISCARD`, `OPERATOR_REQUEST`) |
| | `status` | VARCHAR(16) | NOT NULL DEFAULT `'REQUESTED'`, CHECK IN (`REQUESTED`, `IN_PROGRESS`, `FAILED`, `COMPLETED`) |
| | `requested_at` | TIMESTAMPTZ | NOT NULL |
| | `completed_at` | TIMESTAMPTZ | NULLABLE |
| | `last_error` | TEXT | NULLABLE — *(M27-S15)* set with `FAILED` to `[PARTICIPANT] CODE constraint` (at most 200 characters, never exception text; codes in `PURGE_FAILURE_CODES`) |
| | `created_at` / `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() — *(M27-S15)* the job repository stamps `updated_at` from the injected `CLOCK` on every save (the column default only covers the insert), and the stall predicate reads it: do not write the column from SQL |
| `tenant_purge_steps` | `tenant_id` | UUID | NOT NULL |
| | `job_id` | UUID | NOT NULL, composite FK `(tenant_id, job_id)` to `tenant_purge_jobs (tenant_id, id)` |
| | `participant` | VARCHAR(16) | NOT NULL, CHECK IN (`BOOKING`, `CUSTOMER`, `STAFF`, `LOYALTY`, `NOTIFICATION`, `PLATFORM`, `BILLING`, `STORAGE`, `PROVIDER`) |
| | `completed_at` | TIMESTAMPTZ | NOT NULL |
| | `metadata` | JSONB | NULLABLE — from M27, nested shape `{ counts, metadata }`: `counts` is the participant's per-table deleted-row tally (no personal data) and `metadata` is an optional free-form object the participant defines (PROVIDER: `{ warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds }` after N failed attempts); no `metadata` key when none |
| | | | PRIMARY KEY `(tenant_id, job_id, participant)` (one idempotent completion per participant) |

Indexes: the partial unique `UQ_billing_tenant_purge_jobs_in_flight` on `(tenant_id) WHERE status <> 'COMPLETED'`. This is the minimum the slice needs; column types are chosen here because the discovery data model is prose only.

**M27 additions (built, expand-only).** Preserve the existing status and reason checks. No progress, repair or due column is added (M27-S15 dropped the monitor, 2026-12-19): a stall is computed on read from the job's `updated_at` and the work rows' `updated_at`. `last_error` holds `[PARTICIPANT] CODE constraint` (at most 200 characters, no raw exception text). The one warning timestamp (`purge_warning_7_sent_at`) is cleared on reactivation; there is no notice table to scrub.

**Shared technical persistence (M27, `shared.tenant_purge_work`, M27-S04, migration `1748500000054`, expand only).** One row per `(tenant_id, job_id, participant)`: primary key `(tenant_id, job_id, participant)`; `tenant_id`, `job_id` UUID NOT NULL; `participant` VARCHAR(20) NOT NULL with a CHECK over the nine `PURGE_PARTICIPANTS`; composite FK `(tenant_id, job_id)` to `billing.tenant_purge_jobs (tenant_id, id)` (`UQ_billing_tenant_purge_jobs_tenant_id`), so a work row for a missing or another tenant's job is rejected by the database; `counts` JSONB NOT NULL default `{}` (confirmed deletions only); `unknown_outcomes` JSONB NOT NULL default `{}` (operations whose result is not known, never counted as confirmed; finalize is refused while an entry is not resolved by the participant, and clears the resolved entries in the same transaction that stores the result, so a crash before finalize leaves them recorded for the redelivery); `checkpoint` JSONB NOT NULL default `{}` (a cursor or opaque ids, never personal data); `counts`, `unknown_outcomes` and `checkpoint` are each CHECKed to be a JSON object, and `checkpoint` and `unknown_outcomes` to at most 8192 bytes and `result` to at most 16384 bytes, measured as `octet_length(col::text)`, i.e. the text PostgreSQL renders (`": "` and `", "` separators), which the application measures the same way before writing; the kit stores integer numbers only in these objects, so a number prints the same in both forms; `lease_generation` BIGINT NOT NULL default 0 and `lease_expires_at` TIMESTAMPTZ; `result` JSONB (`{ counts, metadata }`) and `completed_at` TIMESTAMPTZ, set together by a CHECK; `created_at`, `updated_at`. A claim alone has no completion meaning: only `result` and `completed_at` do. Index: only the primary key (tenant first); the `next_due_at` column and the two partial indexes S04 built for a progress monitor were dropped by `DropPurgeWorkNextDueAt1748500000061` (M27-S15). Column table: § Schema: `shared`. Finalization clears the temporary slug and operational cursor (`checkpoint`) and the lease, and retains only the minimal completion evidence. Never infer shared work ownership via cross-context SQL: the Billing job is read only through the dispatch validator port. (A second shared table for outstanding external operations was part of the dropped write fence, S03c, and is not built.)

Execution record only: suspension age, payment history and the seven-day warning mark decide automatic eligibility, and the job is **not** a `Subscription` status (`subscriptions.purge_requested_at` is the denial marker, set with the job). The `BILLING` step anonymizes in place: it keeps `subscriptions` (no personal data) and every `charges` / `charge_lines` / `charge_tax_lines` row for fiscal reasons (`tenant_id` stays as an opaque id), clears `payment_url`, `payment_url_expires_at` and `receipt_url`, anonymizes the `billing_accounts` personal fields (name, e-mail, tax id and type, address, `terms_accepted_by`, `auto_billing_label`), deletes the `signup_registrations` row, keeps `provider_events` (no personal data; opaque-id evidence tied to the kept charges, already on its own 30-day retention job), and sets every `operator_audit.payload` to `{}` **except** the `DELETE_TENANT` row, which keeps the fixed deletion reason code as accountability evidence (the `OperatorAudit` record must reconstitute from `{}`, with `reason = ''`). Built in M27-S12: `BILLING_PURGE_TABLES` (`src/contexts/billing/domain/billing-purge-tables.ts`) lists the four targets (`signup_registrations` deleted; `billing_accounts`, `operator_audit` and `charges` changed in place), each batch one statement filtered by `tenant_id` inside the purge kit's transaction; the `DELETE_TENANT` audit row is set to exactly `{"reason":"OPERATOR_REQUEST"}` and every other audit payload to `{}`; the charge update also bumps `version`; `typeorm-billing-tenant-eraser.repository.integration.spec.ts` fails if a `billing` table with a `tenant_id` is neither a target nor on its kept list.

### `billing.provider_health` *(no `tenant_id`)*
One row per `merchant_profile_key`: `last_reconcile_ok_at`, `last_full_reconcile_at`, `webhook_status` (`OK` \| `PAUSED` \| `UNKNOWN`), `freeze_active`, `freeze_since`, `health_read_failures`, `webhook_reenabled_at`, `updated_at`.

| Column | Type | Constraints |
|---|---|---|
| `merchant_profile_key` | VARCHAR(40) | PRIMARY KEY |
| `last_reconcile_ok_at` | TIMESTAMPTZ | NULLABLE |
| `last_full_reconcile_at` | TIMESTAMPTZ | NULLABLE; set by the daily full reconcile pass so a redelivery after the full-pass hour cannot skip the day's pass (M26-S07) |
| `webhook_status` | VARCHAR(16) | NOT NULL DEFAULT `'UNKNOWN'`, CHECK IN (`OK`, `PAUSED`, `UNKNOWN`) |
| `freeze_active` | BOOLEAN | NOT NULL DEFAULT false |
| `freeze_since` | TIMESTAMPTZ | NULLABLE; CHECK `freeze_active = (freeze_since IS NOT NULL)` |
| `health_read_failures` | SMALLINT | NOT NULL DEFAULT 0; consecutive failed provider health reads (the second one starts the freeze; a successful read resets it). Added by `AddHealthReadFailuresToProviderHealth` (M26-S08, expand-only) |
| `webhook_reenabled_at` | TIMESTAMPTZ | NULLABLE; when self-heal last re-enabled the provider's webhook queue; a processed `provider_events` row received after it closes the alert. Only a re-enable writes it. Added by `AddWebhookReenabledAtToProviderHealth` (M26-S08, expand-only) |
| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() |

Types are the minimum M25-S03 needs (the discovery data model lists column names only). Written by the reconcile job (built, M26-S07: `last_reconcile_ok_at` and, on a complete full pass, `last_full_reconcile_at`, by a column-scoped upsert that never touches the freeze columns, so a freeze written while a run was in flight survives it) and the self-heal job (built, M26-S08: the webhook status, the failed-read counter and the freeze, each by a column-scoped write; the instant a delivery must post-date to close the alert is `webhook_reenabled_at`, written only by a re-enable); read by the status sweep, which applies no `NON_PAYMENT` suspension while `freeze_active` (a scheduled-cancel suspension, `cancelAt` reached, is unaffected).

### `billing.operator_audit` — who changed what
| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY |
| tenant_id | UUID | NOT NULL |
| actor | VARCHAR(100) | NOT NULL — on a dashboard action the signed-in operator's staff UUID (`RequestContext.actorId`, verified); on a CLI (`PLATFORM_ADMIN_KEY`) action a self-chosen operator name (a person, trimmed, never empty), because the shared key cannot tell operators apart, so it is not a verified identity |
| action | VARCHAR(20) | NOT NULL — `GRACE` \| `SUSPEND` (reason `OPERATOR`) \| `UNSUSPEND` (only for an `OPERATOR` suspension) \| `SET_EXEMPT` \| `DELETE_TENANT` *(M27: the tenant purge requested by the operator, UC-147 and the CLI `delete`; keeps only the reason enum after the purge)* \| `RETRY_PURGE` *(M27-S15, UC-149, built: migration `1748500000060`; carries no reason)* (tenant-scoped actions only; there is no operator payment override, and price-list changes are audited on `feature_price_versions`). The code-side const `OPERATOR_AUDIT_ACTIONS` and the CHECK change together, as one migration (drop and `ADD … NOT VALID`, then `VALIDATE`; adding an action is an expand step, removing one is a contract step) |
| payload | JSONB | NOT NULL — flat JSON scalars, at most 4 KB serialized; M27 requires `{}` on `RETRY_PURGE` and only the allowlisted `OPERATOR_REQUEST` (UC-147) code as `reason` for `DELETE_TENANT`, never raw input. Otherwise carries the required `reason` as `payload.reason` (the table has no `reason` column), plus action-specific facts such as `graceUntil`. Enforced by the `OperatorAudit` domain record, not by a DB check |
| occurred_at | TIMESTAMP WITH TIME ZONE | NOT NULL |
| **INDEX** | (tenant_id, occurred_at DESC) | append-only |
| **INDEX** (standalone) | (occurred_at) — `IDX_billing_operator_audit_occurred_at` (M26-S36) | the operator-intervention KPI counts rows across every tenant since a date (`countSince`, the daily `billing_kpi_daily` line); a query with no `tenant_id` cannot seek the index above |

### Modified existing tables (Billing release)
- `platform.tenants`: **one expand-only index**, a standalone `(created_at)` index (`AddTenantsCreatedAtIndex`, built in M26-S08, `(created_at, id)`) so the tenant-info port can list tenants by age for self-heal and the provisioning window; no column change from Billing. `platform.tenants.is_active` no longer exists (dropped by M27-S03e, `DropTenantsIsActive1748500000059`): a Billing suspension is the only state that ends a tenant's access. `platform.hotsite_configs`: **no change** (`is_published` stays the manager's preference; the effective value is computed).
- Platform-level (`tenant_id IS NULL`) Billing notification templates are inserted by migration (one row per template key and locale; content comes from `packages/i18n/locales/{pt-BR,en}/notifications.json`).
- Slug rules (length 3–30, no leading/trailing hyphen, reserved words with a typed error) live in `apps/backend/src/contexts/platform/domain/slug-policy.ts`; the `Slug` value object (`apps/backend/src/shared/value-objects/slug.vo.ts`, only `isValid` / `create`) and existing tenants are unchanged (not a table).
- `tenants.settings.chatbot.*` overrides stay, as operator-only values (a direct database edit; no API writes them). Each value resolves as the tenant's override, else the chatbot tier's constants in code (`docs/TENANTS_SETTINGS_SCHEMA.md`); no column change.

### Billing constraint naming and closed-value CHECKs (first migration, M25-S03)

**Naming:** `CHK_billing_<table>_<rule>`, `FK_billing_<table>_<ref>`, plus the `UQ_` / `IDX_` / `EX_` names already given per table. Every constraint is named so the integration test can enumerate `pg_constraint` / `pg_indexes` deterministically.

**Every closed value set gets a CHECK** (the repo precedent is `CHK_notification_logs_status`). First-schema values only; a value added by a later slice (`ADDON`, `ANNUAL`, a new status) arrives with that slice's expand migration, using `NOT VALID` + `VALIDATE` (`docs/ANTI_PATTERNS.md`, plain `ALTER TABLE`):

| Column | Allowed values |
|---|---|
| `subscriptions.status` | `TRIALING`, `ACTIVE`, `PAST_DUE`, `SUSPENDED` |
| `subscriptions.suspension_reason` | `NON_PAYMENT`, `CANCELED`, `PAYMENT_REVERSED`, `OPERATOR`, `SELF_DISCARD` (`CHK_billing_subscriptions_suspension_reason_value`; `SELF_DISCARD` joined in M27-S16b by the expand-only `AddSelfDiscardSuspensionReason1748500000062`); NOT NULL iff `status = 'SUSPENDED'` (`CHK_billing_subscriptions_suspension_reason`) |
| `subscriptions.cycle`, `feature_prices.cycle` | `MONTHLY` |
| `subscription_items.feature_key`, `charge_lines.feature_key`, `feature_prices.feature_key` | the `FeatureKey` set (`closed-enum-registry` mirror) |
| `charges.kind` | `PERIOD`, `RECOVERY` |
| `charges.status` | `PENDING`, `PAID`, `OVERDUE`, `FAILED`, `CANCELED`, `REFUNDED`, `CHARGEBACK` |
| `charges.method` | `CARD`, `PIX`, `BOLETO` |
| `charges.provider_creation_status` | `PENDING`, `READY`, `FAILED` (`READY` ⇒ `provider_charge_id` NOT NULL) |
| `charges.period_start` / `period_end` | NOT NULL for `PERIOD`, NULL for `RECOVERY` (`CHK_billing_charges_period_dates`) |
| `billing_accounts.provider`, `charges.provider`, `provider_events.provider` | `ASAAS`, `STRIPE` |
| `billing_accounts.tax_id_type`, `signup_registrations.tax_id_type` | `CNPJ`, `CPF`, `EIN`, `OTHER` |
| `billing_accounts.auto_billing` | `NONE`, `PIX_AUTOMATICO`, `CARD_RECURRING` |
| `billing_accounts.auto_billing_status` | `INACTIVE`, `PENDING_AUTHORIZATION`, `ACTIVE` |
| `signup_registrations.source` | `SELF_SIGNUP`, `OPERATOR` |
| `signup_registrations.status` | `RESERVED`, `COMPLETED` |
| `signup_registrations.google_sub` | NOT NULL when `source = 'SELF_SIGNUP'` |
| `signup_registrations.terms_version` / `terms_accepted_at` | both NOT NULL when `source = 'SELF_SIGNUP'` (`CHK_billing_signup_registrations_terms`) |
| `operator_audit.action` | `GRACE`, `SUSPEND`, `UNSUSPEND`, `SET_EXEMPT`, `DELETE_TENANT`, `RETRY_PURGE` (M27-S01 added `DELETE_TENANT` and a sixth value for the operator deactivate action; M27-S03e removed that sixth value again; M27-S15 added `RETRY_PURGE`, migration `…060`) |
| `tenant_purge_*`, `provider_health.*` | as specified in their own tables above |

**Index and unique-constraint names** (the first migration, plus indexes later migrations added; each name is also in the table it belongs to above where the doc gives one):

| Table | Names |
|---|---|
| `feature_prices` | `UQ_billing_feature_prices_key` |
| `feature_price_versions` | `UQ_billing_feature_price_versions_effective` (unique index), `IDX_billing_feature_price_versions_in_force` |
| `billing_accounts` | `UQ_billing_billing_accounts_tenant`, `UQ_billing_billing_accounts_tenant_id`, `UQ_billing_billing_accounts_provider_customer`, `IDX_billing_billing_accounts_tax_id` |
| `subscriptions` | `UQ_billing_subscriptions_tenant`, `UQ_billing_subscriptions_tenant_id`, `IDX_billing_subscriptions_issuing`, `IDX_billing_subscriptions_reminders`, `IDX_billing_subscriptions_status_past_due_since`, `IDX_billing_subscriptions_trial_ends_at`, `IDX_billing_subscriptions_cancel_at`, `IDX_billing_subscriptions_suspended_at`, `IDX_billing_subscriptions_purge_requested_at` |
| `subscription_items` | `EX_billing_subscription_items_window`, `IDX_billing_subscription_items_subscription` |
| `charges` | `UQ_billing_charges_tenant_id`, `UQ_billing_charges_period`, `UQ_billing_charges_open_recovery`, `UQ_billing_charges_provider_charge`, `IDX_billing_charges_history`, `IDX_billing_charges_open`, `IDX_billing_charges_creation_retry`, `IDX_billing_charges_paid_recent`, `IDX_billing_charges_cancel_pending`, `IDX_billing_charges_ambiguous_creation` |
| `charge_lines` | `IDX_billing_charge_lines_charge` |
| `provider_events` | `IDX_billing_provider_events_received_at` |
| `signup_registrations` | `UQ_billing_signup_registrations_tenant`, `IDX_billing_signup_registrations_google_sub` |
| `tenant_purge_jobs` | `UQ_billing_tenant_purge_jobs_tenant_id`, `UQ_billing_tenant_purge_jobs_in_flight` |
| `operator_audit` | `IDX_billing_operator_audit_tenant_occurred`, `IDX_billing_operator_audit_occurred_at` |

### Billing migration ordering
1. (M25-S03) Create schema `billing`, `CREATE EXTENSION IF NOT EXISTS btree_gist`, and all first-schema tables (including `signup_registrations`, `provider_health`) — expand only, no existing table touched.
2. (M25-S04) Seed `feature_prices` and one `feature_price_versions` row each (`effective_from` = the fixed constant `2026-01-01`) from the catalog approved in the commercial-catalog story; the US list (the BR amounts plus 40%) is seeded in every environment.
3. (M25-S05) Backfill every tenant without a subscription as `ACTIVE`, all features, `exempt = true` (idempotent; there is no production yet, so this covers local/staging tenants). It also inserts an empty `billing_accounts` row (no tax id, no provider customer) for each of those tenants (migration `1748500000041`). Tenants created later start `TRIALING` through `TenantProvisioned`; Ikaro's own tenant (`PLATFORM_OWNER_TENANT_SLUG`) is exempt. A tenant with an unsupported country (not BR/US) or an invalid timezone aborts the whole migration with an error naming the tenant; the dev seed runs the same migration code after its tenant inserts, so seeded tenants get an exempt subscription too.
3a. (M25-S06, built) `AllowEinTaxIdType1748500000042` widens the `tax_id_type` CHECK on `billing_accounts` and `signup_registrations` to `CNPJ`, `CPF`, `EIN`, `OTHER` (each constraint replaced as `NOT VALID` + a separate `VALIDATE CONSTRAINT`; expand only, so no existing row can fail it).
3b. (M25-S10, built) `AddExemptToSignupRegistrations1748500000043` adds `signup_registrations.exempt BOOLEAN NOT NULL DEFAULT false` (a constant default, no table rewrite), so the operator-only `exempt` flag travels on the registration and `TenantProvisioned` carries only the registration id.
3c. (M26-S02, built) `AddChargeVersion1748500000046` adds `charges.version INT NOT NULL DEFAULT 0` (a constant default, no table rewrite; expand only, migration `…039` is not edited) for the charge's optimistic version.
3d. (M26-S08, built) `AddHealthReadFailuresToProviderHealth1748500000048` adds `provider_health.health_read_failures SMALLINT NOT NULL DEFAULT 0` (a constant default, no table rewrite; expand only) for the consecutive failed provider health reads that start the suspension freeze.
3e. (M26-S08, built) `AddWebhookReenabledAtToProviderHealth1748500000049` adds `provider_health.webhook_reenabled_at TIMESTAMPTZ NULL` (no default, no table rewrite; expand only) for the instant self-heal last re-enabled the provider's webhook queue.
3f. (TD64, built) `AddAmbiguousCreationIndex1748500000051` adds the partial index `IDX_billing_charges_ambiguous_creation` on `billing.charges` (expand only; no column or constraint changes: `provider_creation_status = 'FAILED'` was already allowed by its CHECK).
3g. (M26-S36, built) `AddOperatorAuditOccurredAtIndex1748500000052` adds the standalone index `IDX_billing_operator_audit_occurred_at` on `billing.operator_audit (occurred_at)` for the operator-intervention KPI's cross-tenant count (expand only; no column or constraint changes).
3h. (M27-S01, built) `AddPurgeRequestedAtToSubscriptions1748500000053` adds `subscriptions.purge_requested_at TIMESTAMPTZ NULL` (no default, no table rewrite), the partial standalone index `IDX_billing_subscriptions_purge_requested_at` on `(purge_requested_at) WHERE purge_requested_at IS NOT NULL`, and widens `CHK_billing_operator_audit_action` with `DELETE_TENANT` and a sixth value for the operator deactivate action (`DROP` + `ADD … NOT VALID` + `VALIDATE`, the shape of `…042`; expand only; the sixth value is removed again by `…058`, 3j). `RETRY_PURGE` is not in it: M27-S15's own migration (`…060`, 3l) adds it. `down()` deletes the rows of the two new actions, then restores the four-action CHECK, so a rollback destroys those audit rows.
3i. (M27-S04, built) `CreateSharedTenantPurgeWork1748500000054` creates `shared.tenant_purge_work` with its composite FK to `billing.tenant_purge_jobs` (expand only; § Schema: `shared`).
3j. (M27-S03e, built) `RemoveDeactivateTenantAuditAction1748500000058` narrows `CHK_billing_operator_audit_action` to `GRACE`, `SUSPEND`, `UNSUSPEND`, `SET_EXEMPT`, `DELETE_TENANT` (`DROP` + `ADD … NOT VALID` + `VALIDATE`), because the operator deactivate action (M27-S16) was dropped and nothing ever wrote the sixth value. A contract step, safe because no row can carry the value; `VALIDATE` fails closed if one did. `down()` restores the six-action CHECK. M27-S15's migration adds `RETRY_PURGE` on top.
3k. (M27-S03e, built) `DropTenantsIsActive1748500000059` drops `platform.tenants.is_active` (`NOT NULL DEFAULT true`): the operator deactivate action was dropped, nothing ever wrote `false`, and a Billing suspension is the only state that ends a tenant's access. A contract step that runs with the code that stopped mapping the column, so the previous revision (which still selects it) fails for the length of the rollout; nothing is in production. `down()` re-adds the column `NOT NULL DEFAULT true`.
3l. (M27-S15, built) `AddRetryPurgeAuditAction1748500000060` adds `RETRY_PURGE` to `CHK_billing_operator_audit_action` (`DROP` + `ADD … NOT VALID` + `VALIDATE`; expand only, so `VALIDATE` cannot fail on existing rows); the CHECK then lists `GRACE`, `SUSPEND`, `UNSUSPEND`, `SET_EXEMPT`, `DELETE_TENANT`, `RETRY_PURGE`. `down()` restores the five-action CHECK and fails closed (`VALIDATE`) if a `RETRY_PURGE` row exists. `DropPurgeWorkNextDueAt1748500000061` (shared schema) drops `shared.tenant_purge_work.next_due_at` and `IDX_shared_tenant_purge_work_due` and `IDX_shared_tenant_purge_work_lease`: a contract step, taken under the pre-production exception of `docs/DEFINITION_OF_DONE.md` (no code reached the kit yet, so no row exists in any environment); `down()` re-adds the column and both indexes.
3m. (M27-S16b, built) `AddSelfDiscardSuspensionReason1748500000062` adds `SELF_DISCARD` to `CHK_billing_subscriptions_suspension_reason_value` (`DROP` + `ADD … NOT VALID` + `VALIDATE`; expand only, so `VALIDATE` cannot fail on existing rows); the CHECK then lists `NON_PAYMENT`, `CANCELED`, `PAYMENT_REVERSED`, `OPERATOR`, `SELF_DISCARD`. An integration spec inserts every member of `BILLING_SUSPENSION_REASONS`, so the CHECK cannot drift from the shared list.
3n. (M27-S22, built) `DropPurgeWarning30SentAt1748500000063` drops `billing.subscriptions.purge_warning_30_sent_at` (`DROP COLUMN IF EXISTS`; a contract step taken under the pre-production exception of `docs/DEFINITION_OF_DONE.md`: the column was never written in any environment); `down()` re-adds it as a nullable column.
4. Add the Notification tenant-unavailable template migration (built, M25-S28: `AddTenantUnavailableCustomerTemplate`, the `tenant-unavailable-customer` global default rows in both locales plus a per-tenant copy for every existing tenant, every insert `ON CONFLICT DO NOTHING`); the Billing platform notification templates (built, M26-S11: `SeedBillingTemplates`, 34 global `EMAIL` rows, 17 platform-scoped keys × `pt-BR` and `en`, every insert `ON CONFLICT DO NOTHING`, no per-tenant copy and no backfill, a no-op `down()`). `notification_logs` is not changed (the status widening planned as M25-S23 was dropped, UC-123).
5. Deploy code with transient-lookup fail-open only; the publisher and the Billing handler ship in the same release (the bus does not version-route). The handler does **not** tolerate a legacy payload: `CreateTrialSubscriptionUseCase` calls `CountryCode.create(input.countryCode)`, which throws on a missing value, and the handler rethrows so the message is retried (decision of M25-S11, 2026-11-12: there is no production data, so no `TenantProvisioned` without `countryCode` and `registrationId` can exist; `docs/DOMAIN_EVENTS.md` § `TenantProvisioned`).
6. Terraform. **M25 adds no cron job and no secret** — only the two Billing event topics that had a class then (`SubscriptionSuspended`, `SubscriptionReactivated`) and the Platform subscriptions to them (M25-S28 adds Booking's subscription on `SubscriptionSuspended` and the `TenantUnavailableNoticeDue` topic with Notification's subscription), all generated from `infra/terraform/pubsub-catalog.json`, plus the plain env var `PLATFORM_OWNER_TENANT_SLUG` (M25-S07). **M26 adds** the other Billing topics in the same catalog (the events `ChargeIssued`, `ChargePaid`, `SubscriptionPastDue`, `SubscriptionCancelled`, `PlanChanged`, `SubscriptionPriceChangeAnnounced` and the `BillingReminderDue` command, each with its consumers; the last three events are in the catalog before any code raises them), six Cloud Scheduler jobs (`ikaro-cron-billing-issue-charges`, `-status-sweep` [hourly], `-reminders`, `-reconcile` [hourly, full pass once a day], `-self-heal` [hourly], `-provider-events-purge`) plus their Pub/Sub topics and subscriptions (`infra/terraform/pubsub-catalog.json` is generated), the Asaas secrets (sandbox and live separately), the web's `PLATFORM_OWNER_TENANT_SLUG`, through `env.validation.ts` and the infra env contract. M27 added the seventh job, `ikaro-cron-billing-tenant-purge` (slice G; built, paused in production until M26-S39).

All Billing tables are new, and M25 changes no existing table's constraints, so no `CHECK` is added to a table that already holds rows (the `NOT VALID` + `VALIDATE` split does not apply).

---

## Schema: `shared`

Transport infrastructure for the transactional outbox/inbox pattern (TD24) and the tenant-purge work table (M27) — not a bounded context, and deliberately not tenant-scoped in its primary key (see `docs/TENANT_ISOLATION_STRATEGY.md` for the documented exemption rationale).

### `shared.outbox`

Durable staging table for every domain event/command published by an aggregate-driven write, guaranteeing at-least-once delivery to Pub/Sub even across a crash between commit and publish (TD24-S01/S02).

| Column | Type | Constraints |
|--------|------|-------------|
| id | UUID | PRIMARY KEY — the event's own `eventId` |
| dedup_key | VARCHAR(255) | NOT NULL, UNIQUE — the event's `eventId` for a `DomainEvent`, or the caller-supplied business key for a `Command` (e.g. a cron's per-tenant-batch key) |
| tenant_id | UUID | NOT NULL — carried for observability only, not a filter key (see tenant-isolation exemption) |
| event_name | VARCHAR(100) | NOT NULL |
| payload | JSONB | NOT NULL — the full serialized event/command envelope |
| created_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| published_at | TIMESTAMP WITH TIME ZONE | NULLABLE — set once the relay successfully publishes to Pub/Sub |
| lease_token | UUID | NULLABLE — opaque relay ownership token while a row is being published |
| lease_expires_at | TIMESTAMP WITH TIME ZONE | NULLABLE — expired leases are eligible for another relay to claim, preserving at-least-once delivery after a crash |
| **INDEX** | (created_at) WHERE published_at IS NULL | Sweep's unpublished-row scan |
| **INDEX** | (lease_expires_at) WHERE published_at IS NULL | Lease-expiry eligibility scan |
| **INDEX** | (published_at) WHERE published_at IS NOT NULL | Retention GC scan |

**Retention:** `OUTBOX_RETENTION_DAYS` (default 14) — batched trickle-delete of published rows on every relay sweep tick (`OutboxRelayService.gc()`).

**Relay lease:** `OUTBOX_CLAIM_LEASE_SECONDS` (default 120) bounds ownership after the relay claims rows in a short transaction. Pub/Sub publication happens outside that transaction; success is conditionally marked in another short transaction and failure releases the lease. A crash after publication may intentionally redeliver after expiry, so consumers remain idempotent.

**LGPD note:** `payload` persists the full event envelope — including customer names, emails, and phones for booking/customer events — in Postgres for the retention window above. This is not a new *class* of PII exposure (Pub/Sub already retains the same payload up to 7 days), but it is a new *store* and belongs in the data inventory.

### `shared.inbox`

Consumer-side dedup table (TD24-S04), replacing the per-context `loyalty.processed_events` and `notification.processed_events` tables with one shared shape. Two access patterns exist depending on whether the consumer's side effect is protected by its own DB constraint:

- **Check-then-mark** (loyalty, staff, booking, billing): `hasBeenProcessed` is checked before processing, outside any transaction; `markProcessed` is the one write required to happen inside the same transaction as the consumer's business effect. Loyalty's and staff's writes are guarded by their own DB unique constraints (`UNIQUE(tenant_id, booking_line_id)` on `loyalty_entries`, `UNIQUE(tenant_id, email)` on `staff.staff`), so a race just costs a failed insert and a clean retry, never duplicate data. Booking's consumers instead check for the existing row (`create-tenant-location-resource`) or serialize on a tenant-staff lock (`cascade-staff-deactivation`); Billing's trial subscription is unique per tenant (`UQ_billing_subscriptions_tenant`).
- **Atomic claim** (notification): `tryClaim` — `INSERT ... ON CONFLICT (event_id, consumer_name) DO NOTHING RETURNING event_id` — is the gate itself, not just a check. Required here because notification's actual side effect (the email/SMS send) happens *before* any DB write, with no constraint to catch a duplicate send after the fact; two concurrent redeliveries racing a plain check-then-mark could both dispatch. `unclaim` (`DELETE`) reverses a claim whose send then failed, so a later redelivery can legitimately retry instead of being permanently skipped. For multi-recipient dispatch (`dispatchTemplatesToMany`), the claim is per-recipient, not per-batch (AUD-004 item 3) — each `(eventId, notificationType:channel:recipientEmail)` claims/retries independently, so a redelivery only re-sends to the recipient(s) whose dispatch actually failed, not the whole batch.

| Column | Type | Constraints |
|--------|------|-------------|
| event_id | UUID | NOT NULL — from the event envelope's `eventId` |
| consumer_name | VARCHAR(400) | NOT NULL — a stable per-consumer key; composed as `` `${notificationType}:${channel}` `` for notification's single-recipient dispatch, `` `${notificationType}:${channel}:${recipientEmail}` `` for notification's multi-recipient dispatch (AUD-004 item 3 — sized to fit an appended email), a fixed string for loyalty/staff |
| processed_at | TIMESTAMP WITH TIME ZONE | NOT NULL DEFAULT now() |
| **PRIMARY KEY** | (event_id, consumer_name) | One row per event × consumer |
| **INDEX** | (processed_at) | Retention GC scan |

**Usage pattern — check-then-mark (loyalty, staff):**
```typescript
// Before processing:
if (await this.inboxRepo.hasBeenProcessed(eventId, consumerName)) return;

// After the business effect, inside the same transaction:
await this.inboxRepo.markProcessed(eventId, consumerName);
```

**Usage pattern — atomic claim (notification):**
```typescript
// The claim is the gate — only one concurrent caller can ever get true for this pair.
if (!(await this.inboxRepo.tryClaim(eventId, consumerName))) return;
try {
  await this.dispatcher.dispatch(...); // the actual send — no DB constraint protects this
  await this.saveLog(...);             // audit record; also re-marks processed_at (harmless)
} catch (err) {
  await this.inboxRepo.unclaim(eventId, consumerName); // let a future redelivery retry
  throw err;
}
```

**Retention:** `INBOX_RETENTION_DAYS` (default 14, hard minimum 8 — must stay above Pub/Sub's 7-day max redelivery window or the dedup guarantee weakens) — batched trickle-delete on the same relay sweep tick as the outbox's own GC (`OutboxRelayService.gc()`).

---

### `shared.tenant_purge_work`

The purge kit's durable progress and lease row, one per `(tenant, job, participant)` (M27-S04; migrations `1748500000054`, `1748500000061`). Behaviour is described under § `billing.tenant_purge_jobs` / `billing.tenant_purge_steps`; the lock is P-K1 (`docs/LOCK_CATALOG.md`).

| Column | Type | Notes |
|---|---|---|
| tenant_id | UUID | NOT NULL |
| job_id | UUID | NOT NULL |
| participant | VARCHAR(20) | NOT NULL, `CHK_shared_tenant_purge_work_participant`: the nine `PURGE_PARTICIPANTS` |
| counts / unknown_outcomes / checkpoint | JSONB | NOT NULL DEFAULT '{}'; each a JSON object; `checkpoint` and `unknown_outcomes` at most 8192 bytes |
| lease_generation | BIGINT | NOT NULL DEFAULT 0 |
| lease_expires_at | TIMESTAMPTZ | NULLABLE |
| result | JSONB | NULLABLE, at most 16384 bytes; set together with `completed_at` (CHECK) |
| completed_at | TIMESTAMPTZ | NULLABLE |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL DEFAULT now() |
| **PK** | (tenant_id, job_id, participant) | `PK_shared_tenant_purge_work`; no secondary index |
| **FK** | (tenant_id, job_id) → `billing.tenant_purge_jobs` (tenant_id, id) | `FK_shared_tenant_purge_work_job` |

---

## Event Publishing

> **Context:** `docs/DOMAIN_EVENTS.md` states that event publication must be transactional with the state change that produced it. TD24 (S01–S03) implemented the transactional-outbox solution below for both aggregate-driven and cron-published events; TD24-S04 (above) closed the equivalent gap on the consumer/dedup side.

### Publish-side: transactional outbox (TD24-S01/S02/S03)

```typescript
// Inside a repository's save() (simplified) — the aggregate's own repository, not the use case
await manager.save(BookingEntity, entity);              // 1. Write state, inside the transaction
await drainDomainEvents(booking, this.outboxPublisher); // 2. Insert outbox row, same transaction
// ... the transaction commits only after both writes above succeed — neither is durable until
// then. After commit: OutboxPublisher's after-commit callback relays the row via Pub/Sub —
// inline on the happy path, or the scheduled sweep (SKIP LOCKED) if that fails/crashes.
```

The 9 event-emitting aggregates (`Booking`, `Staff`, `Tenant`, `LeadFormSubmission`, `RecurringBookingSchedule`, `AvailabilityAlert`, `FutureCommitmentException`, and Billing's `Subscription` and `Charge`) get this transactionally-safe path automatically via their repositories — no use case writes a publish loop for them anymore. The 7 `Command` events (the cron-published `BookingReminderDue`, `BookingReminderDueToday`, `AdminDailyScheduleReminder`, `PointsExpiringSoon`, `RecurringScheduleRenewalDue` and `BillingReminderDue`, the last one written per subscription in its own short transaction, M26-S09; and `TenantUnavailableNoticeDue`, raised by a `SubscriptionSuspended` reaction) publish through `OUTBOX_PUBLISHER` too, wrapped in a per-tenant-batch transaction (TD24-S03) — every publish site in the system now goes through the same durable path. A crash between the DB commit and the Pub/Sub publish no longer loses the event: the outbox row is durable, and the sweep delivers it on the next tick (worst case ~5 minutes later, `var.outbox_relay_schedule`).

### Consume-side: shared inbox (TD24-S04)

Every event/command consumer — each domain-event handler (including the per-context `audit-log` handlers: `LogDomainEventUseCase` claims with `tryClaim`) `create-initial-manager.use-case.ts` (`TenantProvisioned` → staff) and `create-trial-subscription.use-case.ts` (`TenantProvisioned` → billing) — checks `shared.inbox` before applying its effect and marks the row processed inside the same transaction as that effect, so Pub/Sub's at-least-once redelivery never produces more than one effect per consumer. See `shared.inbox` above for the table shape and `docs/DOMAIN_EVENTS.md` for the full design.

**Remaining evolution:** further evolution is operational (e.g. tightening the sweep interval, alerting on outbox/inbox lag — TD24-S05) rather than a new mechanism — see `docs/DOMAIN_EVENTS.md`.

---

## Indexing Strategy

Every index **MUST** start with `tenant_id` to ensure query plans use tenant isolation first, **except** global-uniqueness, global-table and trigram indexes (each documented in its table's rows) and a standalone index that exists specifically to support a system-triggered, cross-tenant job's own unscoped scan (a retention purge or the tenant age listing) (`chatbot_messages.IDX_platform_chatbot_messages_created_at`/`ChatbotRetentionPurgeJob`; `lead_form_submissions.IDX_platform_lead_form_submissions_expires_at`/`LeadFormRetentionPurgeJob`, M20-S04; `loyalty_entries.IDX_loyalty_entries_expires_at`/`ExpirePointsJob` and `NotifyExpiringPointsJob`, TD60-S01; `chatbot_sessions.IDX_chatbot_sessions_started_at_last_message_at`/`ChatbotRetentionPurgeJob`'s orphaned-session delete; `resource_occupancy.IDX_booking_resource_occupancy_ends_at`/`ResourceOccupancyRetentionPurgeJob`, TD40-S02; `platform.tenants.IDX_platform_tenants_created_at`/Billing self-heal's tenant listing, M26-S08) — these jobs deliberately delete or list across every tenant in one pass (no tenant_id predicate, matching `ExpirePointsJob`'s own precedent), so a tenant_id-leading composite index can't be seeked for that query; the Billing cross-tenant jobs follow the same rule with standalone partial indexes (`billing.subscriptions` on `next_due_date` / `trial_ends_at` / `cancel_at` / `suspended_at` / `purge_requested_at`, `billing.charges` on open status and on provider creation status, `billing.provider_events` on `received_at`, `billing.operator_audit` on `occurred_at` (the KPI count, M26-S36), `billing.signup_registrations` on `google_sub`) because no tenant id arrives with a Cloud Scheduler trigger; per-tenant queries on the same column continue to use their own composite index as normal (Codex review finding, PR #422 — documented here to avoid future confusion, not itself a new pattern):

Representative indexes, under the names the migrations create (the authoritative list is each table's `INDEX` rows above and its migration):

```sql
-- Booking context
CREATE INDEX "IDX_booking_bookings_tenant_status"    ON booking.bookings (tenant_id, status);
CREATE INDEX "IDX_booking_bookings_tenant_scheduled" ON booking.bookings (tenant_id, scheduled_at);
CREATE INDEX "IDX_booking_bookings_tenant_customer"  ON booking.bookings (tenant_id, customer_id);

-- Loyalty context
CREATE INDEX "IDX_loyalty_entries_tenant_customer_expires" ON loyalty.loyalty_entries (tenant_id, customer_id, expires_at);

-- Customer context
CREATE INDEX "IDX_customer_customers_tenant_oauth" ON customer.customers (tenant_id, google_oauth_id);

-- Staff context
CREATE INDEX "IDX_staff_staff_tenant_oauth" ON staff.staff (tenant_id, google_oauth_id);
```

---

## Migrations

- Migrations are per-context and live in `apps/backend/src/contexts/<context>/infrastructure/migrations/`; the `shared` schema's (outbox, inbox, relay grants, tenant-purge work) live in `apps/backend/src/shared/infrastructure/migrations/`
- Run as a **separate CI job** (Stage 4.5) before application deployment — never at app startup (`synchronize: false`)
- Every migration must follow the **Expand/Contract** pattern for rolling-deploy safety
- Must provide a `down()` method for emergency rollback
