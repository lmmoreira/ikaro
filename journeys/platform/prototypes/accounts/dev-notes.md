# Dev Notes — PLATFORM: Accounts (operator actions on tenant subscriptions)

## Overview
A dashboard section only the MANAGER of Ikaro's own tenant sees ("Somente Ikaro" in the sidebar and the "Mais" sheet). It lists every tenant's billing state and runs the operator cases of UC-111 and UC-137 (suspend, unsuspend, extend grace, set or clear `exempt`) and, since M27-S19, deletes a tenant and retries a failed purge (UC-147, UC-149; see § M27 screens), with the signed-in manager as the audit actor, replacing `scripts/billing-operator.sh` on the relay VM. Journey: `platform/accounts.md`. Story: `M26-S42` (discovery 2026-12-12). The rules are `docs/USE_CASES.md` UC-111 and UC-137; the use cases exist since M25-S15b, the screens go through new owner-session routes, not the key-guarded ones.

Naming: everything in code is English (`CLAUDE.md` §7). The route, the folders and the files below are what the implementer copies; Portuguese is only the visible copy.

## File map

| File | Status | Action |
|---|---|---|
| `apps/web/shells/dashboard/model/dashboard-nav.ts` | ✅ EXISTS | An item has `group: 'main' \| 'manager'` (no `section` field), `roles`, `surfaces` and optional `toggle`; the only filters are the role and the toggle / locked state. Add `group: 'platform'` (label "Somente Ikaro"), an optional `ownerOnly` flag and an `isPlatformOwner` input to `resolveDashboardNav`; the sidebar, the bottom bar and the "Mais" sheet are three views of this one list |
| `apps/web/app/dashboard/platform/layout.tsx` | ✅ EXISTS | Create: reads the owner flag from the backend and calls `notFound()` when false (`07-not-available.html`); thin |
| `apps/web/app/dashboard/platform/accounts/page.tsx` | ✅ EXISTS | Create: thin, renders `PlatformAccountsPage` |
| `apps/web/app/dashboard/platform/accounts/[tenantId]/{suspend,unsuspend,grace,exempt}/page.tsx` | ✅ EXISTS | Create: four thin pages, each renders `AccountActionPage` with its `action` |
| `apps/web/features/billing/components/operator/accounts/PlatformAccountsPage.tsx`, `AccountRow.tsx` (+ `.spec.tsx` each; no `AccountsStatusFilter`: the filter is `FilterChip`s in the page) | ✅ EXISTS | Create |
| `apps/web/features/billing/components/operator/accounts/AccountActionPage.tsx` (+ `.spec.tsx`) | ✅ EXISTS | Create: one component, four actions, shared reason field and "registered as" line |
| `apps/web/features/billing/api/operator.ts` and `operator.server.ts`, `hooks/useOperatorAccounts.ts`, `model/account-actions.ts` | ✅ EXISTS | Create: fetchers through `bffServerFetch` / `bffClient`, the per-status action rule in one function |
| `apps/bff/src/features/billing/billing-operator.controller.ts`, `billing-operator.schemas.ts` | ✅ EXISTS | Create: `/v1/billing/operator/accounts*`, thin, forwards the backend's typed answers |
| `packages/i18n/locales/{pt-BR,en}/web.json` | ✅ EXISTS | Add the keys for every string drawn here, in both locales |
| `apps/web/e2e/` platform-owner spec | ✅ EXISTS | Create: owner sees the section, a manager of another tenant gets a 404 |

**Where the code lives.** The data is Billing's, so the web, BFF and backend code is in the `billing` slice (`CLAUDE.md` §11), not `platform`; "platform" is the audience and the URL. Confirm at story discovery.

## Navigation entry
- Section label "Somente Ikaro" (`.sidebar-section-label`), items **Contas** (`/dashboard/platform/accounts`) and **Preços** (`/dashboard/platform/prices`, journey `prices.md`).
- Visible only when the backend says the tenant is Ikaro's own **and** the role is MANAGER: `GET /v1/billing/operator/context` → `{ isPlatformOwner }` (open to any MANAGER, `false` for every other tenant), read once per request and passed to `resolveDashboardNav` (not the hotsite endpoint's flag). The web never compares a slug. A manager of another tenant has no item and a direct URL is a plain not-found.

## Screen 1 — Contas list (`PlatformAccountsPage`) — `01-accounts-list.html`

**File:** `apps/web/features/billing/components/operator/accounts/PlatformAccountsPage.tsx` (EXISTS)

**BFF call:**
```
GET /v1/billing/operator/accounts?status=&limit=25&offset=0
  Response: { items: [{ tenantId, name, slug, status, suspensionReason, exempt,
                        trialEndsAt, graceUntil, pastDueSince, suspendedAt, hasEverPaid,
                        overdueDays, lastCharge, openRecovery }],
              pagination: { limit, offset, total, hasMore } }
```
Backend source: `GET /billing/operator/accounts` (new owner-session route over the same list use case as `GET /internal/billing/tenants`, M25-S15b): offset-paginated, `status` one of `TRIALING | ACTIVE | PAST_DUE | SUSPENDED`, `limit` 1–100 (default 25), newest first. The key-guarded list returns **no name or slug**: the backend list use case adds them with one batched read added to the existing `IBillingPlatformPort` (keyed by the page's tenant ids, never a join); the BFF forwards the page. The field list above is the documented one (the last three are Charge-derived, M26-S14); Since M27 each item also carries `purgeJob`, `canDelete`, `deleteAvailableAt` and `providerCancellationPending` (`BillingOperatorAccountDto`, `packages/types/src/billing.dto.ts`). The prototype draws `suspendedAt`, `pastDueSince`, `graceUntil`, `trialEndsAt` and, under each detail, the last paid charge, the overdue charge with its days or the open recovery charge (`lastCharge`, `overdueDays`, `openRecovery`).

**Actions each row offers** (the rule lives in `model/account-actions.ts`, one function, unit-tested per state):

| State | Actions |
|---|---|
| `TRIALING`, `ACTIVE` (not exempt) | Suspender, Isentar |
| `PAST_DUE` | Estender carência, Suspender, Isentar |
| `SUSPENDED`, reason `OPERATOR` | Reativar, Isentar |
| `SUSPENDED`, reason `NON_PAYMENT`, `CANCELED` or `PAYMENT_REVERSED` | Isentar only (the row says only payment reactivates) |
| exempt | Remover isenção |
| Ikaro's own tenant | none |

Since M27-S19: **Excluir** is added when the backend answers `canDelete` (shown disabled otherwise, `deleteOfferOf`), and a row with a `purgeJob` offers no action, only "Ver andamento" (`model/account-actions.ts`).

The backend is still the authority: every refusal below can happen on a stale list, and the page shows the typed error instead of trusting the row.

**Topbar badge:** the action screens (suspend, unsuspend, grace, exempt) show the account's current status in the topbar next to the date (`Ativa`, `Em atraso`, `Suspensa`, plus `Isenta`), the way `staff/prototypes/servicos/03-service-edit.html` shows `Ativo`/`Inativo`. The list, the result screens (the list already carries the status per row), and the 404 have none.

**List pattern (same as `manager/prototypes/resources/01-resources-list.html` and `leads/01-submissions-list.html`):** status filter = rounded chips with counts in the header of the list card (a `border-b border-border` row inside the same `Card`, as the built `ResourceListPage` draws it, not a row above the card), built with `shared/components/ui/filter-chip.tsx` (`FilterChip`, `aria-pressed`); one row per account = coloured initials avatar (`.list-avatar`, cycling the five colours by row index) + name and slug + status text, status badges on the right, row actions as text links; the rows are separated by `divide-y divide-border` (a bare `divide-y` draws black lines); pagination = the numbered `‹ 1 2 3 … N ›` bar as a shared `shared/components/ui/pagination` extracted from `LeadFormSubmissionsList` (`buildPageWindow`, `aria-current="page"`); the leads list then uses it too, with its own spec as the safety net. The prototype uses `.filter-tab`, `.member-row` and `.page-btn`, the class names those two prototypes already use.

**States:** loading (`01b`, skeleton rows, filter usable) · fetch error (`01c`, `FeedbackMessage` with retry) · empty filter (`01d`) · loaded.

## Screens 2 to 5 — the four actions (`AccountActionPage`)

One component, `action: 'suspend' | 'unsuspend' | 'grace' | 'exempt'`, a `/dashboard/platform/accounts/[tenantId]/<action>` route each. Layout is the standard two-column form page (`detail-layout` plus the action pane of `docs/ENGINEERING_RULES_FRONTEND.md`): content on the left, buttons and any error in the pane on the right (mobile: fixed bar above the bottom nav).

| Action | Screens | BFF call → backend route | Fields | Errors drawn |
|---|---|---|---|---|
| Suspender | `02`, `02b`, `02c`, `02d` | `POST /v1/billing/operator/accounts/:tenantId/suspend` → `POST /internal/tenants/{id}/billing/suspend` | `reason` | empty reason (400), `403 BILLING_EXEMPT_PROTECTED` |
| Reativar | `03`, `03b`, `03c` | `…/unsuspend` | `reason` | `409 BILLING_UNSUSPEND_NOT_ALLOWED` |
| Estender carência | `04`, `04b`, `04c`, `04d` | `…/grace` | `graceUntil`, `reason` | `409 BILLING_GRACE_NOT_ALLOWED` (date too early; no longer past due) |
| Isentar / Remover isenção | `05`, `05b`, `05c`, `05d` | `PUT …/exempt` `{ exempt }` | `reason` | `403 BILLING_EXEMPT_PROTECTED` (clearing Ikaro's own tenant) |
| any write | `06` | — | — | `409 BILLING_CONCURRENT_MODIFICATION` (retryable) |

**`operator` is never a form field.** The controller takes the audit actor from the signed-in manager's `RequestContext.actorId` (the staff UUID, decided at M26-S42 discovery) and stores it as `operator_audit.actor`; the page prints "Registrado como Marina Costa" read-only from the session. Contrast with the script, where the name is typed and unverified.

**Validation:**

| Field | Rule | Error message |
|---|---|---|
| `reason` | required, trimmed, 1–500 characters | "Informe o motivo." |
| `graceUntil` | required; not earlier than `pastDueSince` + 14 days, nor than a grace already set (server-checked; the page shows the minimum from the row) | "A data precisa ser depois de 16/12/2026." |

**Result.** A successful action returns to the list (refetched) with a `FeedbackMessage` success above it, the placement `TeamListPage` uses after an invite (decided at M26-S42 discovery); the action pane carries only the form's own errors.

**Error copy (pt-BR):** "Esta conta é isenta" · "Não é possível reativar" · "A conta não está mais em atraso" · "A conta mudou enquanto você alterava" · "A conta da plataforma não pode ser alterada" — exact strings are in the screens; the error-code translations go in `errors.json` for both locales (the codes already exist in `@ikaro/types`).

## Screen 7 — not available (`07-not-available.html`)
A manager of any other tenant typing `/dashboard/platform/...` gets the app's normal not-found, so the section is not revealed. Drawn once; applies to both journeys.

## M27 screens — delete, purge progress (built in M27-S19)

Screens `01e`, `09`, `10` (and variants; the `08` deactivate screens were drawn and then removed on 2026-12-19 with M27-S16, the operator suspends instead) were drawn in `docs/discovery/tenant-purge/prototype/` and moved here. Rules: `docs/USE_CASES.md` UC-147 (delete), UC-149 (progress and retry) and UC-132; the permanent *why* is `docs/discovery/tenant-purge/tenant-purge.md`. Built in M27-S19; the story is `plan/M27-TENANT-PURGE.md`.

| File | Status | Action |
|---|---|---|
| `apps/web/features/billing/components/operator/accounts/PlatformAccountsPage.tsx` + `AccountRow.tsx` | ✅ EXISTS (M26-S42, extended in M27-S19) | Excluir, the job badge with progress `n/9`, "Ver andamento" and the "Provedor incompleto" badge; the row reads the new `purgeJob` field of the existing list response (no second endpoint) |
| `apps/web/features/billing/components/operator/accounts/AccountActionPage.tsx` | ✅ EXISTS (M26-S42, extended in M27-S19) | `action = delete` renders `DeleteTenantForm`, or `DeleteRefusal` when the backend would refuse |
| `apps/web/features/billing/components/operator/accounts/PurgeJobPanel.tsx`, `PurgeStepList.tsx`, `DeleteTenantForm.tsx`, `DeleteRefusal.tsx` + `apps/web/app/dashboard/platform/accounts/[tenantId]/{delete,purge}/page.tsx` (thin) | ✅ EXISTS (M27-S19) | Built. The purge route is `…/purge?job=<purgeJobId>`: the page shows the job only when `account.purgeJob.id` equals `job` (`10g` otherwise). Polls every 5 s while in flight |
| `packages/i18n/locales/{pt-BR,en}/web.json` | ✅ EXISTS | New keys in both locales, English key names |

**Delete (`09`, `09b`–`09i`).**
```
POST /v1/billing/operator/accounts/:tenantId/delete
  Body: { reason: string, confirmSlug: string }     // the server re-checks confirmSlug === the tenant's slug
  Response 202: { purgeJobId, status: 'REQUESTED' }
  400 validation | 403 BILLING_PURGE_PROTECTED | 409 BILLING_PURGE_NOT_ALLOWED (not suspended for at least 24 hours: active, exempt, a scheduled cancel only or suspended for less, with the date it becomes available; there is no rollout flag) | 409 BILLING_PURGE_IN_PROGRESS | 409 BILLING_CONCURRENT_MODIFICATION
```
| Field | Rule | Error message |
|---|---|---|
| `confirmSlug` | exactly the tenant's slug | "O texto não confere com o endereço da conta." |
| `reason` | required, ≤ 500 | "Informe o motivo." |

The primary button stays disabled until both are valid (`09b`). A tenant that cannot be deleted yet is not offered the action: the row shows Excluir disabled (UC-147 A3, A6), with "Disponível em <data e hora>" only for one suspended for less than 24 hours (`01e`, Casa do Café); an active tenant and an exempt one show it disabled with no date, and an exempt tenant needs "Remover isenção" and then 24 hours of suspension first. The blocked variants (`09e` exempt, `09f` own tenant, `09g` active, `09j` suspended for less than 24 hours with the date it becomes available, `09h` in progress) are reached by a row that cannot normally offer the action but can race (a stale list): the page loads the account and renders the refusal instead of the form. Success returns to the list (`01e`) with the row "Excluindo… n/9".

**Purge progress (`10`, `10b`–`10h`, `PurgeJobPanel`).** Use exact tenant lookup, including after deletion: the retained subscription row answers with `name`/`slug` null and `purgeJob.status = 'COMPLETED'`. A missing row never means success. Read: `purgeJob { id, status, reason, requestedAt, completedParticipants, totalParticipants, steps: { participant, completedAt }[], failedParticipant?, failureCode?, failureConstraint?, stalled, providerIncomplete }` (`failureConstraint`, the PostgreSQL constraint name, is shown beside the code when present; prototypes `10b` do not draw it yet, S19 adds it). Nine steps: the eight participants first (Reservas, Clientes, Equipe, Fidelidade, Notificações, Cobrança, Arquivos, Provedor de pagamento), then **Plataforma, the final root step** (it starts only when the other eight are recorded, deletes the site and the tenant root and frees the slug; UC-132, decision 12). A step flagged `providerIncomplete` shows the warning badge. "Tentar novamente": `POST …/purge/retry` → `202` (`10c`); `409 BILLING_CONCURRENT_MODIFICATION` when the job is neither `FAILED` nor stalled (no committed progress for an hour, shown "Sem progresso"; a state `10` does not draw yet) or another operator restarted it (`10d`). `failureCode` is a short safe code (`FK_VIOLATION`, `CHECK_VIOLATION`, …), never an exception message or personal data. A completed job leaves the grid row (`10e`; the audit row and the ledger line remain).

**Props (`AccountActionPage`, new actions).** `action: 'delete'`, `tenantId: string`, loaded account `{ slug, name, status, exempt, hasEverPaid, purgeJob? }`; local state `reason`, `confirmSlug` (delete only), `phase`. `PurgeJobPanel` props: `tenantId: string`, `jobId: string` (from `?job=`); it reads the account's `purgeJob` (no second endpoint) and exposes `onRetry()`.

**State machine (delete and retry).**

| From | Event | To | Screen |
|---|---|---|---|
| `idle` | slug ≠ confirmSlug or empty reason | `idle` (button disabled) | `09b` |
| `idle` | valid, click | `submitting` | `09c` |
| `submitting` | `202` | the list with the banner `?done=delete`, the row "Excluindo… n/9" and "Ver andamento" | `09i`, `10` |
| `submitting` | `403` / `409 PURGE_NOT_ALLOWED` / `409 PURGE_IN_PROGRESS` | blocked page with the refusal | `09e`, `09f`, `09g`, `09h`, `09j` |
| `submitting` | `5xx` / network | `idle` + pane error, form stays filled | `09d` |
| job `FAILED` | "Tentar novamente" → `202` | `IN_PROGRESS` | `10c` |
| job not `FAILED` or restarted by another operator | "Tentar novamente" → `409 BILLING_CONCURRENT_MODIFICATION` | unchanged + pane error | `10d` |
| job `COMPLETED` | exact lookup by tenant and `?job` | one terminal card (nine steps done), provider warning if applicable | `10e`, `10h` |
| job stalled (no progress) | "Tentar novamente" | as `FAILED` | `10f` |
| `?job` missing, different or no result | opened | "unavailable", never success | `10g` |

**No `repurge`.** UC-150 was dropped (2026-12-19): after a database restore the operator runs the ordinary delete again; no page or CLI verb is drawn.

## Known limitations
- **No search by name** (`01-accounts-list.html`): the read filters by status only. Proposed: a second read parameter later; not part of M26-S42.
- **A dedicated "payment-based suspension" row cannot be reactivated by the owner** (`03b-unsuspend-not-allowed.html`): by design (UC-111 A2); the only route is making the account exempt, which the message offers.
- **Shell (resolved at M27-S19):** every M27 screen (`01e`, `01f`, `09`…`09j`, `10`…`10h`) carries the full shipped shell (sidebar, bottom nav, topbar date), copied from `02-suspend.html`. A screen about one account shows its status as the topbar badge (delete: the account situation; purge: the job state); the list screens have none.
- **`01e` and `01f` follow the built `PlatformAccountsPage`**: filter chips inside the card header, two meta lines, `member-right` badges, pagination. The job cell is a badge: `Excluindo… n/9` (info), `Falhou em <participante>` (red), `Sem progresso` (warning), plus `Provedor incompleto` (warning). The row has **no** "Tentar novamente": retry is on the purge page (decided at M27-S19). `09i` is the list with the "Exclusão solicitada" banner 1rem above the card.
- **Row actions in `01e`:** an exempt row offers Remover isenção, with Excluir disabled (no date) until the exemption is removed and 24 hours of suspension have passed (UC-147 A6); an active row shows Excluir disabled with no date; a row suspended for less than 24 hours shows it disabled with "Disponível em <data e hora>" (`Casa do Café`); the own-tenant row shows "Sem ações" (`09f` is only for a stale-list race); a row with a job shows its actions disabled.
- **Row shape:** the built `AccountRow` is a flex `li` (avatar, info, `member-right`, `member-actions`), not an `.acc-cols` grid; M27 rows use the same classes.
- **The list-state variants of the discovery (loading, load error, empty)** were not moved: `01b`, `01c` and `01d` already draw them.
- **Slug release:** the slug-release text appears only on the delete page; there is no "reserved slug" notice (released immediately, a documented accepted risk).

## Open questions
- UC-111 and UC-137 need the "owner's manager from the dashboard" alternative added (done by M26-S42 in `docs/USE_CASES.md`).
