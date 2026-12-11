# PLATFORM — Accounts (operator actions on tenant subscriptions)

**Actor(s):** MANAGER of Ikaro's own tenant (`isPlatformOwner`), never a manager of any other tenant
**Goal:** Look up the billing state of every tenant and run the operator cases (suspend, lift an operator suspension, extend grace, set or clear `exempt`) from the dashboard, with the person's own login as the audit actor, instead of `scripts/billing-operator.sh` on the relay VM.
**UCs covered:** UC-111 (grace, suspend, unsuspend, the investigation list), UC-137 (set or clear `exempt`)
**Status:** Draft (no screen built; the routes behind it exist since M25-S15b through the operator script, and a dashboard guard for the owner's manager is part of the proposed story `M26-S42`)

> The source of the rules is `docs/USE_CASES.md` UC-111 and UC-137; this file only draws the screens and does not restate them. "Operator" in those UCs is Ikaro staff; here the operator is the manager who signs in to Ikaro's own tenant.
>
> **Visibility rule (decided with the product owner, 2026-12-11).** The `Platform` section ("Somente Ikaro" in the sidebar) and its routes exist only for a MANAGER of the tenant whose slug is `PLATFORM_OWNER_TENANT_SLUG`. The backend decides it (`PlatformOwnerPolicy`, the `isPlatformOwner` flag the hotsite editor already uses, M26-S26); the web never compares a slug. A manager of any other tenant never sees the nav item, and a direct URL answers like a page that does not exist (`07-not-available.html`), so the route does not reveal the section.
>
> **What changes against the script.** The audit row records the signed-in manager's name (`operator`), not a name typed by whoever holds the shared key; `reason` is still required (1–500 characters). The relay VM is no longer the way to run these cases; it stays for staging verification (`provision-tenant.sh`, `billing-simulate.sh`).

## Flow

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Nav(["Sidebar 'Somente Ikaro' → Contas (owner's manager only)"]) --> List
    NotOwner["Direct URL by a manager of another tenant<br/>looks like a missing page (07)"]:::gap
    List["❓ GAP: /dashboard/platform/accounts<br/>Contas — status filter, rows with the cases each state allows (01), UC-111"]:::gap

    List -->|"loading / fetch error / empty filter"| ListStates["01b / 01c / 01d"]:::gap
    ListStates --> List

    List -->|"Suspender (ACTIVE, TRIALING, PAST_DUE)"| Suspend["❓ GAP: Suspender conta — reason (02), UC-111"]:::gap
    Suspend -->|"empty reason"| SuspendInvalid["02b"]:::gap
    Suspend -->|"tenant is exempt → 403"| SuspendProtected["02c"]:::gap
    Suspend -->|"confirm"| Suspended["List + 'Conta suspensa' (02d)"]:::gap

    List -->|"Reativar (SUSPENDED, reason OPERATOR)"| Unsuspend["❓ GAP: Reativar conta (03), UC-111"]:::gap
    Unsuspend -->|"suspension is payment-based → 409"| UnsuspendRefused["03b"]:::gap
    Unsuspend -->|"confirm"| Unsuspended["List + 'Conta reativada' (03c)"]:::gap

    List -->|"Estender carência (PAST_DUE)"| Grace["❓ GAP: Estender carência — date + reason (04), UC-111"]:::gap
    Grace -->|"date too early → 409"| GraceEarly["04b"]:::gap
    Grace -->|"no longer past due → 409"| GraceNotAllowed["04c"]:::gap
    Grace -->|"confirm"| GraceDone["List + 'Carência estendida' (04d)"]:::gap

    List -->|"Isentar (any status)"| ExemptSet["❓ GAP: Isentar conta (05), UC-137"]:::gap
    List -->|"Remover isenção (exempt)"| ExemptClear["❓ GAP: Remover isenção (05b), UC-137"]:::gap
    ExemptClear -->|"Ikaro's own tenant → 403"| ExemptProtected["05c"]:::gap
    ExemptSet -->|"confirm"| ExemptDone["List + 'Conta isenta' (05d)"]:::gap
    ExemptClear -->|"confirm"| ExemptDone

    Suspend -.->|"another writer won the race → 409 BILLING_CONCURRENT_MODIFICATION"| Concurrent["Reload and retry (06)"]:::gap
    Concurrent -.-> List
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/platform/accounts` | `PlatformAccountsPage`, `AccountsStatusFilter`, `AccountRow` | M26-S42 (proposed) | ❓ GAP |
| `/dashboard/platform/accounts/[tenantId]/suspend` and `/unsuspend`, `/grace`, `/exempt` | `AccountActionPage` (one component, four actions) | M26-S42 (proposed) | ❓ GAP |
| `GET /internal/billing/tenants`, `POST /internal/tenants/{id}/billing/suspend` \| `unsuspend` \| `grace`, `PUT …/exempt` | operator controller (built) | M25-S15b | ✅ Built (internal, script only) |
| Owner guard on those routes and the BFF routes under `/v1/billing/operator/*` (the data is Billing's, so the code lives in `features/billing/`, not `features/platform/`) | to be decided at story discovery | M26-S42 (proposed) | ❓ GAP |

## Open questions / gaps

- [ ] **UC text.** UC-111 and UC-137 name only "Operator" and `scripts/billing-operator.sh` as the way in. They need an alternative for "the owner's manager from the dashboard" (and the audit actor rule above) before the story is implemented. `docs/USE_CASES.md` is not edited by this journey; `/story-discovery` for M26-S42 decides where it lands.
- [ ] **Guard shape.** Today the routes sit behind `InternalApiGuard` + `PlatformAdminGuard` (a shared key). The dashboard path must not put that key in the browser or make the BFF carry the owner decision (CLAUDE.md §7: a layer never re-implements a decision another layer makes). Candidate: new backend routes under the manager's own session, guarded by `PlatformOwnerPolicy`, reusing the same use cases. Decided at story discovery.
- [ ] **Tenant names.** `GET /internal/billing/tenants` returns `tenantId` and billing fields only. The list needs the tenant's name and slug, so the BFF would orchestrate one Platform read (cross-context data through the BFF, never a SQL join). Not decided.
- [ ] **No free-text search.** The read is offset-paginated and filterable by `status` only. The prototype draws a status filter and paging, not a search box; searching by name is a separate decision.
- [ ] **The owner's own tenant.** Its row is never given a suspend or exempt action (clearing `exempt` on it is refused by the backend, `BILLING_EXEMPT_PROTECTED`; the screen hides every action on it).
- [ ] **Operator identity.** `operator` is the signed-in manager's name from the JWT (`userName`); confirm the field can be filled by the server so a client never sends it.
- [ ] **Relay VM carry in M26-S39.** The criteria that run `provision-tenant.sh` and validate the relay VM boot stay (they are staging verification), but "operator path through the relay VM" stops being a production requirement once this ships; `billing-operator.sh` is marked obsolete, not deleted, until then.
