# Dev Notes — PLATFORM OPERATOR: Deactivate and delete a tenant (M27 discovery)

## Overview
Discovery-stage prototype of the operator's new actions in the accounts grid: **Desativar** (UC-142 emitter), **Excluir** (typed-slug tenant purge, CAND-01) and the purge-job status states. Layout follows the built sibling `journeys/platform/prototypes/accounts/` (action-pane pages, grid rows with `member-row`). Nothing here is built; target milestone M27. UC-141 (manager discard) is **not** redrawn here — it already has `journeys/manager/prototypes/billing/`.

## File map

| File | Status | Action |
|---|---|---|
| `apps/web/features/billing/components/operator/accounts/PlatformAccountsPage.tsx` + `AccountRow.tsx` | ✅ EXISTS (M26-S42) | Add row actions Desativar / Excluir, job badge + progress, "Tentar novamente"; the row reads the new `purgeJob` summary from the existing list response (no second endpoint) |
| `apps/web/features/billing/components/operator/accounts/AccountActionPage.tsx` | ✅ EXISTS (M26-S42) | Add `action = deactivate` and `action = delete` (reason textarea shared; delete adds the typed-slug field) |
| `apps/web/features/billing/components/operator/accounts/PurgeJobDetailPage.tsx` | ❌ Gap | Create — job detail (nine steps, error, retry) |
| `apps/web/app/dashboard/platform/accounts/[tenantId]/purge/page.tsx` (thin) | ❌ Gap | Create — route for the detail (sibling of the existing `…/platform/accounts` routes) |
| `packages/i18n/locales/{pt-BR,en}/web.json` | ✅ EXISTS | New keys, both locales, English key names |

(Component and route names above are proposals; story discovery locks them against the built sibling.)

## Screen: Deactivate (`operator-deactivate*.html`, `AccountActionPage` action=deactivate)

**BFF call:**
```
POST /v1/billing/operator/accounts/:tenantId/deactivate
  Body: { reason: string }          // operator = signed-in manager, set by the server
  Response 200: { status, suspensionReason, graceUntil, purgeEligibleAt }
  400 empty/long reason | 403 BILLING_PURGE_PROTECTED (Ikaro's own tenant) | 409 BILLING_CONCURRENT_MODIFICATION | 503 BILLING_PROVIDER_UNAVAILABLE
```
**Validation:** reason required, ≤ 500 chars ("Informe o motivo.").
**States:** idle → submitting (button "Desativando…", disabled) → success (grid + `fb-success`) / error (`fb-error` in the action pane, the form stays filled).

## Screen: Delete (`operator-delete*.html`, `AccountActionPage` action=delete)

**BFF call:**
```
POST /v1/billing/operator/accounts/:tenantId/delete
  Body: { reason: string, confirmSlug: string }   // server re-checks confirmSlug === tenant slug
  Response 202: { purgeJobId, status: 'REQUESTED' }
  400 validation | 403 BILLING_PURGE_PROTECTED | 409 BILLING_PURGE_NOT_ALLOWED (active, not exempt) | 409 BILLING_PURGE_IN_PROGRESS | 409 BILLING_CONCURRENT_MODIFICATION
```
**Validation:**
| Field | Rule | Error message |
|---|---|---|
| confirmSlug | exactly the tenant's slug | "O texto não confere com o endereço da conta." |
| reason | required, ≤ 500 | "Informe o motivo." |

The primary button stays disabled until both are valid (variant `operator-delete-validation.html`). **States:** idle → submitting → 202 success (grid row shows "Excluindo… n/9") / error. An **exempt** tenant (`operator-delete-exempt.html`) is offered the action directly and the page says it is blocked as soon as the operator confirms (the access decision denies while a job is in flight; no fake suspension). The blocked variants (`own-tenant`, `active`, `in-progress-conflict`) are reached by a row that cannot normally offer the action but can race (stale list) — the page loads the account and renders the refusal instead of the form.

## Screen: Job status (`operator-purge-job-*.html`, `PurgeJobDetailPage`)

Read from the accounts list row: `purgeJob { id, status, reason, requestedAt, completedParticipants, totalParticipants, failedParticipant?, lastError? }`. Nine steps in fixed order (Reservas, Clientes, Equipe, Fidelidade, Notificações, Plataforma, Cobrança, Arquivos, Provedor de pagamento). Retry: `POST …/purge/retry` → 202; `409` when the job is not `FAILED` or another operator restarted it (variant `retry-conflict`). `lastError` must never contain PII (counts and the failing table only).

## Known limitations
- The list row today has no job summary — adding it is an extension of the existing read (CLAUDE.md §8: no duplicate read endpoint). Variant `operator-accounts-list.html` draws it. ⚠️ gap tag in `index.html`.
- Deactivating an exempt tenant and then deleting it is allowed (operator's choice); the grid does not warn beyond the dialog text.
- The slug-release text appears only on the delete page; there is no "reserved slug" notice (decision: released immediately).
- The manager-side screens live elsewhere: `journeys/manager/prototypes/billing/10-discard-trial-confirm.html` already exists (UC-141); at promotion it needs the submitting, error, slug-mismatch, `BILLING_DISCARD_NOT_ALLOWED` and "Descartando…" variants.
- At promotion these screens move to `journeys/platform/prototypes/accounts/` as `08`–`10` (01–07 are taken) with `journeys/platform/accounts.md`, `use-cases.md` and the README index.
- Mobile: the action pane collapses into the bottom bar as in `02-suspend.html`; the progress bar stays inside the row.
