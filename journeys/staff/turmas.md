# STAFF — Turmas (Daily Class Operations)

**Actor(s):** STAFF | MANAGER  
**Goal:** View upcoming class sessions, manage a session's roster (capacity override, guest approval, close-out with attendance and optional manual charge record)  
**UCs covered:** UC-082 (list), UC-083 (capacity override), UC-091 (waitlist promotion, staff-triggered entry point), UC-098 (guest approval), UC-101 (close-out), UC-107 (manual payment record at close-out)  
**Status:** ❓ Gap — M24, Multi-Vertical Scheduling, Cluster 4 (Classes/Sessions). Stories: `M24-S06` (session list + capacity override, backend/BFF), `M24-S14` (close-out + manual payment record) and `M24-S16` (Staff "Turmas" frontend), in `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md`; not yet shipped.

> Promoted from `docs/discovery/multivertical-booking/multivertical-booking_USECASES.md` (CAND-13b, 14, 34, 37) via `/discovery-to-milestone`. Mirrors `staff/agenda.md`'s own shape for private appointments — a list first, then a detail/roster page per item. `manager-roster-dia.html` is the single canonical roster screen (superseding an earlier, independently-built `staff-02-session-roster.html` — see `docs/discovery/multivertical-booking/prototype/dev-notes.md` item 41 for the reconciliation rationale), despite its discovery-era "manager-" filename prefix; the actual actor is STAFF|MANAGER shared, so it lives here per this repo's staff-vs-manager folder convention (`journeys/README.md` § Why MANAGER, not ADMIN).

## Flow

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    class List,Roster,CapOverride,CapErr,GuestApproval,GuestErr,FecharTurma gap

    List["❓ GAP: /dashboard/classes/staff<br/>Turmas próximas (01-turmas-proximas)"] -->|"'mine' vs 'all' toggle"| List
    List -->|"Seleciona sessão"| Roster["❓ GAP: SessionRoster (rota a definir no /story-discovery)<br/>Roster (02-roster-dia)"]

    Roster -->|"Ajustar capacidade/recursos"| CapOverride["❓ GAP: override de capacidade<br/>(04-capacity-override)"]
    CapOverride -->|"nova capacidade < reservedCount"| CapErr["❓ GAP: erro<br/>(04b-capacity-override-erro)"]

    Roster -->|"Revisar solicitação de convidado"| GuestApproval["❓ GAP: aprovar/rejeitar<br/>(05-guest-approval)"]
    GuestApproval -->|"já resolvido (race)"| GuestErr["❓ GAP: erro<br/>(05b-guest-approval-erro)"]

    Roster -->|"Após endTime: 'Fechar turma'"| FecharTurma["❓ GAP: CloseSessionSheet — fechar com presença<br/>(03-fechar-turma)"]
    FecharTurma -->|"POST /class-sessions/:id/close"| Closed["Sessão CLOSED"]
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/classes/staff` (`app/dashboard/classes/staff/page.tsx`) — story M24-S16 allows "or a role-adaptive branch of S15's list page"; the manager's own `/dashboard/classes` is `M24-S15`'s template list, so staff gets a separate route | upcoming-sessions list (`01-turmas-proximas`) | M24-S16 | ❓ GAP |
| session roster (`02-roster-dia`) — M24-S16 names the component `SessionRoster` and lists no separate route; whether it is a sub-route or a panel of the staff page is left to `/story-discovery` | `SessionRoster` | M24-S16 | ❓ GAP |
| guest-approval queue (`05`, `05b`) | `GuestApprovalQueue` | M24-S16 | ❓ GAP |
| close-out with attendance and manual payment record (`03-fechar-turma`) — a **sheet** in the story, not a page | `CloseSessionSheet` | M24-S16 (close-out API: M24-S14) | ❓ GAP |

> **Reconciled with `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md` § M24-S16 (docs audit):** the earlier draft of this table named `/dashboard/classes`, `/dashboard/classes/[sessionId]` and `/dashboard/classes/[sessionId]/close` with `ClassSessionListPage`, `ClassSessionRosterPage` and `ClassSessionCloseOutPage`. The story's file list is the source of truth: `app/dashboard/classes/staff/page.tsx`, `SessionRoster`, `GuestApprovalQueue`, `CloseSessionSheet`. The story names no list component and no capacity-override form (`M24-S06` is backend/BFF only — session list + capacity override — and ships no UI), so those two stay as journey-proposed names to settle at `/story-discovery`.

## BFF calls in this flow

| Call | When | Roles |
|---|---|---|
| `GET /v1/class-sessions?scope=mine\|all&from=&to=` | Session list page load (UC-082) | STAFF \| MANAGER |
| `PATCH /v1/class-sessions/:id` | Capacity/resource override (UC-083) | STAFF \| MANAGER |
| `POST /v1/class-session-bookings/:id/approve` / `.../reject` | Guest approval (UC-098) | STAFF \| MANAGER |
| `POST /v1/class-sessions/:id/close` | Close-out with attendance (UC-101) | STAFF \| MANAGER |
| `POST /v1/class-session-bookings/:id/payment` | Manual charge record at close-out (UC-107) | STAFF \| MANAGER |

Full request/response shapes: `docs/API_CONTRACTS.md` § Classes & Sessions.

## Prototype

Folder: `staff/prototypes/turmas/` — relocated from `docs/discovery/multivertical-booking/prototype/{staff-04-turmas-proximas,manager-roster-dia,staff-02b-fechar-turma,staff-03,staff-03b,staff-06,staff-06b}.html`.

| File | Screen | UC | Status |
|---|---|---|---|
| `01-turmas-proximas.html` | Lista de turmas próximas (mine/all toggle) | UC-082 | ❓ GAP |
| `02-roster-dia.html` | Roster do dia — check-in, fila de espera, aprovação de convidado, drop-in | UC-091/098 | ❓ GAP |
| `03-fechar-turma.html` | Fechar turma — presença individual + cobrança manual opcional | UC-101/107 | ❓ GAP |
| `04-capacity-override.html` / `04b-capacity-override-erro.html` | Override de capacidade/recursos + erro | UC-083 | ❓ GAP |
| `05-guest-approval.html` / `05b-guest-approval-erro.html` | Aprovar/rejeitar reserva de convidado + erro (race) | UC-098 | ❓ GAP |

**Superseded, kept for historical reference only (not relocated):** `staff-02-session-roster.html` — the original STAFF-only roster screen, merged into `02-roster-dia.html` as the single canonical STAFF|MANAGER-shared roster (see `docs/discovery/multivertical-booking/prototype/dev-notes.md` item 41).

**Not relocated, no direct use case:** `manager-dashboard.html` and `manager-agenda-dia.html` — discovery-stage "daily operation" screens with no corresponding CAND in the promoted use-case catalogue. `manager-agenda-dia.html` in particular overlaps with UC-057's already-promoted combined day grid (`staff/prototypes/horarios/08-visao-geral-manager.html`, M22 Cluster 2). Left in the discovery folder as illustrative-only; not part of this milestone's scope.

## Open questions / gaps

- [ ] Stories exist in `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md` (`M24-S06`, `M24-S14`, `M24-S16`; waitlist and guest approval in `M24-S08`/`M24-S09`) — still needs `/story-discovery` before implementation.
- [ ] Whether `02-roster-dia.html`'s live check-in toggle and "+ Drop-in" action correspond to a use case beyond UC-091/098, or are UI sugar over existing capacity-check flows, is worth confirming during `/story-discovery`.
