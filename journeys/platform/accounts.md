# PLATFORM — Accounts (operator actions on tenant subscriptions)

**Actor(s):** MANAGER of Ikaro's own tenant (`isPlatformOwner`), never a manager of any other tenant
**Goal:** Look up the billing state of every tenant and run the operator cases (suspend, lift an operator suspension, extend grace, set or clear `exempt`, and, from M27, deactivate and delete a tenant and retry a failed purge) from the dashboard, with the person's own login as the audit actor, instead of `scripts/billing-operator.sh` on the relay VM.
**UCs covered:** UC-111 (grace, suspend, unsuspend, the investigation list), UC-137 (set or clear `exempt`), UC-147 (delete a tenant), UC-148 (deactivate a tenant), UC-149 (purge progress and retry); UC-150 (`repurge`) is CLI only and has no screen
**Status:** Built in story `M26-S42` (the screens, the owner guard and the owner-session routes; the use cases are M25-S15b and M26-S38). **M27 extension (UC-147 to UC-149): ❌ GAP, drawn (`01e`, `08`–`10`), not built.**

> The source of the rules is `docs/USE_CASES.md` UC-111 and UC-137; this file only draws the screens and does not restate them. "Operator" in those UCs is Ikaro staff; here the operator is the manager who signs in to Ikaro's own tenant.
>
> **Visibility rule (decided with the product owner, 2026-12-11).** The `Platform` section ("Somente Ikaro" in the sidebar) and its routes exist only for a MANAGER of the tenant whose slug is `PLATFORM_OWNER_TENANT_SLUG`. The backend decides it (`PlatformOwnerPolicy`, M26-S26) in one `PlatformOwnerGuard` on the owner routes; the web learns it from one read, `GET /v1/billing/operator/context` → `{ isPlatformOwner }`, never from a slug or from the hotsite editor's flag. A manager of any other tenant never sees the nav item, and a direct URL answers like a page that does not exist (`07-not-available.html`), so the route does not reveal the section.
>
> **What changes against the script.** The audit row records the signed-in manager's staff id (`actorId` from the session, decided at M26-S42 discovery), never a name typed by whoever holds the shared key; the page prints "Registrado como <name>" read-only from the session; `reason` is still required (1–500 characters). The relay VM is no longer the way to run these cases; it stays for staging verification (`provision-tenant.sh`, `billing-simulate.sh`).

## Flow

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Nav(["Sidebar 'Somente Ikaro' → Contas (owner's manager only)"]) --> List
    NotOwner["Direct URL by a manager of another tenant<br/>looks like a missing page (07)"]
    List["/dashboard/platform/accounts<br/>Contas — status filter, rows with the cases each state allows (01), UC-111"]

    List -->|"loading / fetch error / empty filter"| ListStates["01b / 01c / 01d"]
    ListStates --> List

    List -->|"Suspender (ACTIVE, TRIALING, PAST_DUE)"| Suspend["Suspender conta — reason (02), UC-111"]
    Suspend -->|"empty reason"| SuspendInvalid["02b"]
    Suspend -->|"tenant is exempt → 403"| SuspendProtected["02c"]
    Suspend -->|"confirm"| Suspended["List + 'Conta suspensa' (02d)"]

    List -->|"Reativar (SUSPENDED, reason OPERATOR)"| Unsuspend["Reativar conta (03), UC-111"]
    Unsuspend -->|"suspension is payment-based → 409"| UnsuspendRefused["03b"]
    Unsuspend -->|"confirm"| Unsuspended["List + 'Conta reativada' (03c)"]

    List -->|"Estender carência (PAST_DUE)"| Grace["Estender carência — date + reason (04), UC-111"]
    Grace -->|"date too early → 409"| GraceEarly["04b"]
    Grace -->|"no longer past due → 409"| GraceNotAllowed["04c"]
    Grace -->|"confirm"| GraceDone["List + 'Carência estendida' (04d)"]

    List -->|"Isentar (any status)"| ExemptSet["Isentar conta (05), UC-137"]
    List -->|"Remover isenção (exempt)"| ExemptClear["Remover isenção (05b), UC-137"]
    ExemptClear -->|"Ikaro's own tenant → 403"| ExemptProtected["05c"]
    ExemptSet -->|"confirm"| ExemptDone["List + 'Conta isenta' (05d)"]
    ExemptClear -->|"confirm"| ExemptDone

    List -->|"Desativar (not Ikaro's own) — M27, UC-148"| Deactivate["Desativar conta — reason (08)"]:::gap
    Deactivate -->|"validation / provider error"| DeactivateStates["08b / 08c / 08d"]:::gap
    Deactivate -->|"confirm → 202, suspension is asynchronous"| DeactivateDone["List + 'Desativando…' (08e)"]:::gap

    List -->|"Excluir (SUSPENDED for 24 h or more) — M27, UC-147"| Delete["Excluir conta — type the slug + reason (09)"]:::gap
    Delete -->|"validation / submitting / error"| DeleteStates["09b / 09c / 09d"]:::gap
    Delete -->|"exempt, or suspended under 24 h (UC-147 A3, A6)"| DeleteExempt["refused: exempt, remove the exemption and wait 24 h (09e); suspended under 24 h, with the date it becomes available (09j)"]:::gap
    Delete -->|"own tenant 403 / active 409 / in flight 409"| DeleteRefused["09f / 09g / 09h"]:::gap
    Delete -->|"confirm → 202"| DeleteDone["List + 'Excluindo… n/9' (09i, 01e)"]:::gap
    DeleteDone --> Progress["Andamento n/9 (10) — UC-149"]:::gap
    Progress -->|"a participant failed"| Failed["Falhou — Tentar novamente (10b)"]:::gap
    Failed -->|"retry 202 / 409"| Retried["10c / 10d"]:::gap
    Progress -->|"all nine steps done"| PurgeDone["Concluída — the row leaves the list (10e)"]:::gap

    Suspend -.->|"another writer won the race → 409 BILLING_CONCURRENT_MODIFICATION"| Concurrent["Reload and retry (06)"]
    Concurrent -.-> List
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/platform/accounts` | `PlatformAccountsPage`, `AccountRow` (the status filter is `FilterChip`s inside the page) | M26-S42 | ✅ Done |
| `/dashboard/platform/accounts/[tenantId]/suspend` and `/unsuspend`, `/grace`, `/exempt` | `AccountActionPage` (one component, four actions) | M26-S42 | ✅ Done |
| `GET /internal/billing/tenants`, `POST /internal/tenants/{id}/billing/suspend` \| `unsuspend` \| `grace`, `PUT …/exempt` | operator controller (built) | M25-S15b | ✅ Built (internal, script only) |
| `/dashboard/platform/accounts/[tenantId]/deactivate` and `/delete`, `/purge` (M27) | `AccountActionPage` with `action = deactivate` \| `delete`; the row gains Desativar / Excluir, the job badge and "Tentar novamente" (`PlatformAccountsPage`, `AccountRow`); the job detail is `PurgeJobDetailPage` (proposed, locked at story discovery) | M27 | ❌ Gap (UC-147, UC-148, UC-149) |
| `POST /v1/billing/operator/accounts/{tenantId}/deactivate` \| `/delete` \| `/purge/retry` and the `purgeJob` field of the list read (M27); the CLI twins `POST /internal/tenants/{id}/billing/deactivate` \| `/delete` \| `/purge/retry` \| `/repurge` | backend `billing-owner-operator.controller.ts` + the internal key-guarded operator controller; BFF `billing-operator.controller.ts` | M27 | ❌ Gap (`docs/API_CONTRACTS.md` § Billing — Owner Operator API) |
| Owner guard on those routes and the BFF routes under `/v1/billing/operator/*` (the data is Billing's, so the code lives in `features/billing/`, not `features/platform/`) | `PlatformOwnerGuard` + `billing-owner-operator.controller.ts` (backend `/billing/operator/*`), `billing-operator.controller.ts` (BFF) | M26-S42 | ✅ Done |

## Decided at M26-S42 discovery (2026-12-12)

- **Guard shape.** New backend controller on the manager's own session, `ManagerRoleGuard` then `PlatformOwnerGuard` (404 for a non-owner), reusing the same use cases as the key-guarded routes; the BFF holds no key and no owner check. `PLATFORM_OWNER_POLICY` is provided and exported by `PlatformSettingsModule` (the lighter module Billing already imports).
- **Audit actor.** The staff UUID from `RequestContext`, never a request field.
- **Tenant names.** One batched read added to `IBillingPlatformPort`; the backend list use case enriches the page, the BFF forwards it.
- **Pagination.** The numbered bar becomes a shared `ui/pagination` extracted from `LeadFormSubmissionsList`.
- **Success message.** A `FeedbackMessage` above the list after an action, as `TeamListPage` does after an invite; a row whose badge changes needs no other confirmation.
- **Charge-derived fields** (`overdueDays`, `lastCharge`, `openRecovery`, M26-S14) are returned by the read and drawn in the row's detail lines.

## Open questions / gaps

- [ ] **UC text.** UC-111 and UC-137 name only "Operator" and `scripts/billing-operator.sh` as the way in. M26-S42 adds the "owner's manager from the dashboard" alternative to `docs/USE_CASES.md` (`docs/USE_CASES.md` is not edited by this journey).
- [ ] **No free-text search.** The read is offset-paginated and filterable by `status` only. The prototype draws a status filter and paging, not a search box; searching by name is a separate decision.
- [ ] **The owner's own tenant.** Its row is never given a suspend or exempt action (clearing `exempt` on it is refused by the backend, `BILLING_EXEMPT_PROTECTED`; the screen hides every action on it).
- [ ] **M27 screens (UC-147 to UC-149) are drawn, not built.** The rows of `01e` use the discovery's `member-row` layout; the built list uses the `.acc-cols` grid. Reconcile at M27 story discovery. The new screens also carry a short sidebar and no mobile bottom-nav, and `01e` omits the filter chips, pagination and charge second line of the built list: copy the shipped shell and redraw `01e` on `.acc-cols` then. The three list-state variants of the discovery were not duplicated (`01b`, `01c`, `01d` cover them).
- [x] Billing hosts deactivation via the Platform port (UC-148). Hide new deactivation for suspended and exempt tenants. Progress uses the exact tenant filter and requires explicit completion.
- [ ] **The data-subject erasure response time** the runbook promises is an open owner decision (M17-S51).
- [ ] **Relay VM carry in M26-S39.** The criteria that run `provision-tenant.sh` and validate the relay VM boot stay (they are staging verification), but "operator path through the relay VM" stops being a production requirement once this ships; `billing-operator.sh` is marked obsolete for production in `docs/RUNBOOKS.md`, not deleted.
