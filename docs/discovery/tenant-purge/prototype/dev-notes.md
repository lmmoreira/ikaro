# Dev Notes — PLATFORM OPERATOR: Delete a tenant (M27 discovery; the deactivate screens were dropped on 2026-12-19)

> **Promoted on 2026-12-14.** The screens moved to `journeys/platform/prototypes/accounts/` (`01e`, `09`, `10` and variants; the `08` deactivate screens were removed on 2026-12-19 with M27-S16; the three list-state variants that duplicated the built `01b`/`01c`/`01d` were dropped). The living notes are now in that folder's `dev-notes.md` (§ M27 screens) and `journeys/platform/accounts.md`; this file stays as the discovery-time history (its former `operator-*` file names are mapped below to the moved files; the synchronous deactivate `200` and the `503 BILLING_PROVIDER_UNAVAILABLE` are superseded: deactivate answers `202`, the provider cancellation runs in the UC-142 consumer and is retried, and no provider error comes back on the request; Plataforma is the ninth, final step).

## Overview
Discovery-stage prototype of the operator's new actions in the accounts grid: **Excluir** (typed-slug tenant purge, CAND-01) and the purge-job status states. Layout follows the built sibling `journeys/platform/prototypes/accounts/` (action-pane pages, grid rows with `member-row`). Nothing here is built; target milestone M27. UC-141 (manager discard) is **not** redrawn here — it already has `journeys/manager/prototypes/billing/`.

## File map

| File | Status | Action |
|---|---|---|
| `apps/web/features/billing/components/operator/accounts/PlatformAccountsPage.tsx` + `AccountRow.tsx` | ✅ EXISTS (M26-S42) | Add the row action Excluir, job badge + progress, "Tentar novamente"; the row reads the new `purgeJob` summary from the existing list response (no second endpoint) |
| `apps/web/features/billing/components/operator/accounts/AccountActionPage.tsx` | ✅ EXISTS (M26-S42) | Add `action = delete` (reason textarea shared; delete adds the typed-slug field) |
| `apps/web/features/billing/components/operator/accounts/PurgeJobDetailPage.tsx` | ❌ Gap | Create — job detail (nine steps, error, retry) |
| `apps/web/app/dashboard/platform/accounts/[tenantId]/purge/page.tsx` (thin) | ❌ Gap | Create — route for the detail (sibling of the existing `…/platform/accounts` routes) |
| `packages/i18n/locales/{pt-BR,en}/web.json` | ✅ EXISTS | New keys, both locales, English key names |

(Component and route names above are proposals; story discovery locks them against the built sibling.)

## Screen: Delete (`09`–`09i` (`09-delete.html` …), `AccountActionPage` action=delete)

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

The primary button stays disabled until both are valid (variant `09b-delete-validation.html`). **States:** idle → submitting → 202 success (grid row shows "Excluindo… n/9") / error. An **exempt** tenant (`09e-delete-exempt.html`) is offered the action directly and the page says it is blocked as soon as the operator confirms (the access decision denies while a job is in flight; no fake suspension). The blocked variants (`own-tenant`, `active`, `in-progress-conflict`) are reached by a row that cannot normally offer the action but can race (stale list) — the page loads the account and renders the refusal instead of the form.

## Screen: Job status (`10`–`10e` (`10-purge-job-in-progress.html` …), `PurgeJobDetailPage`)

Read from the accounts list row: `purgeJob { id, status, reason, requestedAt, completedParticipants, totalParticipants, failedParticipant?, failureCode?, stalled }`. Nine steps in fixed order (Reservas, Clientes, Equipe, Fidelidade, Notificações, Plataforma, Cobrança, Arquivos, Provedor de pagamento). Retry: `POST …/purge/retry` → 202; `409` when the job is neither `FAILED` nor stalled or another operator restarted it (variant `retry-conflict`). `failureCode` is a short safe code and never carries PII (the failing participant and the constraint name only).

## Known limitations
- The list row today has no job summary — adding it is an extension of the existing read (CLAUDE.md §8: no duplicate read endpoint). Variant `01e-accounts-list-purge.html` draws it. ⚠️ gap tag in `index.html`.
- Deactivating an exempt tenant and then deleting it is allowed (operator's choice); the grid does not warn beyond the dialog text.
- The slug-release text appears only on the delete page; there is no "reserved slug" notice (decision: released immediately).
- The manager-side screens live elsewhere: `journeys/manager/prototypes/billing/10-discard-trial-confirm.html` already exists (UC-141); at promotion it needs the submitting, error, slug-mismatch, `BILLING_DISCARD_NOT_ALLOWED` and "Descartando…" variants.
- Done: the screens moved to `journeys/platform/prototypes/accounts/` as `01e` and `08`–`10` with `journeys/platform/accounts.md`, `use-cases.md` and the README index.
- Mobile: the action pane collapses into the bottom bar as in `02-suspend.html`; the progress bar stays inside the row.
