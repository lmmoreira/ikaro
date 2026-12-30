# Dev Notes — MANAGER: Recursos (Resource Management)

**Journey:** MANAGER — Recursos (Resource Management)
**UCs:** UC-044 (list), UC-045 (create), UC-046 (edit), UC-047 (deactivate), UC-048 (staff-deactivation cascade), UC-049 (reactivate)
**Prototype:** `manager/prototypes/resources/`
**Status:** ✅ Done — backend/BFF `M21-S01`, dashboard frontend `M21-S04`

---

## Overview

Dashboard section for creating and managing the tenant's `Resource` rows (`LOCATION`/`STAFF`/`ROOM`/`EQUIPMENT`) — the M21 Multi-Vertical Scheduling Cluster 1 (Foundation) feature. Fully shipped: backend/BFF endpoints (`M21-S01`), the historical `LOCATION` backfill + going-forward `TenantProvisioned` handler (`M21-S02`), and the manager dashboard UI (`M21-S04`, this document). Originally relocated from `docs/discovery/multivertical-booking/prototype/` (`manager-01-resources-list.html`, `manager-04-criar-recurso.html`, `manager-04b-criar-recurso-erro.html`).

---

## Routes (all ✅ shipped, no `[slug]` segment — dashboard is JWT/session-scoped)

| Prototype file | Production route | Page component |
|---|---|---|
| `01-resources-list.html` / `01b-resources-loading.html` / `01c-resources-empty.html` / `01d-resources-load-error.html` | `/dashboard/resources` | `ResourceListPage` |
| `02-criar-recurso.html` / `02b-criar-recurso-erro.html` | `/dashboard/resources/new` | `ResourceCreateForm` |
| Not prototyped (built from `SettingsHoursSection.tsx`'s pattern) | `/dashboard/resources/[id]` | `ResourceEditForm` / `ResourceEditFormFields` |
| Not prototyped (built from `equipe/03-deactivate-confirm.html`'s shape) | `/dashboard/resources/[id]/deactivate` | `ResourceDeactivatePage` (deactivate only — redirects away if the resource is already inactive) |

## BFF calls (all ✅ shipped)

| Action | Method + Path | Role guard | Request body | Success |
|---|---|---|---|---|
| List resources | `GET /v1/resources?type=&isActive=` | MANAGER | — | `ResourceListResponse` |
| Get one resource | `GET /v1/resources/:id` | MANAGER | — | `ResourceResponse` (added during `M21-S04` — no prior single-resource read endpoint existed) |
| Create resource | `POST /v1/resources` | MANAGER | `CreateResourceRequest` | `201` |
| Edit resource | `PATCH /v1/resources/:id` | MANAGER | `UpdateResourceRequest` (every field independently optional) | `200` |
| Deactivate resource | `DELETE /v1/resources/:id` | MANAGER | — | `204` |
| Reactivate resource | `POST /v1/resources/:id/reactivate` | MANAGER | — | `200` |
| STAFF picker options | `GET /v1/resources/staff-options?excludeResourceId=` | MANAGER | — | `ResourceStaffOptionsResponse` (BFF-composed from Staff + Resource reads) |

All endpoints exist (`apps/bff/src/features/booking/resource.controller.ts`; backend `apps/backend/src/contexts/booking/infrastructure/controllers/resource.controller.ts`). Full contract: `docs/API_CONTRACTS.md` § Resource Management.

## Screen: ResourceListPage (`/dashboard/resources`, UC-044)

Lists every `Resource`, sorted by `type` (`LOCATION` first — always exactly one, then `STAFF`, `ROOM`, `EQUIPMENT`), each row showing name, a working-hours summary ("Herda do negócio" when `workingHours = null`, otherwise the per-weekday summary), and an Ativo/Inativo badge. Filterable by both `type` (Todos/Local/Profissionais/Salas/Equipamentos tabs — the shipped list has a "Local" tab, since UC-044 lists `LOCATION` as a filterable type) and `isActive` (Todos/Ativos/Inativos, added during PR #459 bot review to satisfy UC-044's main flow). Inactive rows show a "Reativar" action instead of "Desativar" (a row has no avatar and no "Horários" action, and the prototype draws it that way) — same one-click-row-action pattern `manager/equipe.md`'s "Ativar" already established for `UC-031`. `LOCATION` never offers a "Desativar" action (UC-047 doesn't cover deactivating a tenant's one default resource).

**Layout (corrected to the built screen, TD78 Story 11).** One `ListCard` (`shared/components/ui/list-card`): its header holds the type chips (`Todos`, `Local`, `Profissionais`, `Salas`, `Equipamentos`, each with its count) and, on a second row, the status chips (`Todos`, `Ativos`, `Inativos`, `data-testid="resource-status-filters"`); a bottom border separates the header from the rows, and the rows are grouped by type under a small uppercase heading (`resource-type-group-heading`). The earlier drawing had a loose chip row above the card and no status chips or group headings; the code won.

**States of the list** (the screens of the state checklist; each is the same card with the chips at `(0)` until the list arrives):

| File | State | Built as |
|---|---|---|
| `01b-resources-loading.html` | loading | `ListCardSkeleton` (`aria-busy`, four rows: avatar and two lines), `resource-list-skeleton` |
| `01c-resources-empty.html` | no resource, or a filter that matches none | `ListCardEmpty` with the title "Nenhum recurso encontrado.", `resource-list-empty`; the chips stay |
| `01d-resources-load-error.html` | `GET /resources` failed | `FeedbackMessage` (`role="alert"`) with "Tentar novamente", `resource-list-error` |

**"+ Novo recurso"** — desktop topbar button + mobile FAB (`ui/floating-create-button`, shared with the Services and Team lists), same pair as `manager/equipe.md`'s "+ Convidar membro".

## Component: ResourceCreateForm (`/dashboard/resources/new`, UC-045)

Real interactive type-switcher (`ResourceIdentityFields`) — selecting Sala or Equipamento swaps the staff-picker for a display-name field, matching the discovery-stage prototype. The create and edit forms share `shared/components/ui/form-action-pane.tsx` (`FormActionPane`: save and cancel in the desktop pane and the mobile bar, with the form-level message under the buttons) and `use-resource-form-support` (the feedback hook, the staff options and tenant hours, the "an edit clears the old message" wrapper and the identity validation), so a change to either lands in both.

**Form fields:**

| Field | Component | Validation |
|---|---|---|
| `type` | 3-card selector: Profissional (STAFF) / Sala (ROOM) / Equipamento (EQUIPMENT) | required — `LOCATION` is never manually created |
| `refId` (STAFF only) | `<Select>` of existing, not-yet-wrapped, active `Staff` rows (currently-selected staff stays visible-but-disabled if since deactivated) | required when `type = STAFF` |
| `name` | `<Input type="text">` — for STAFF, auto-seeded from the picked staff member's own name but independently editable after (`Resource.name` is denormalized, per `docs/DOMAIN_MODEL.md` § Resource) | required for every type |
| `workingHours` | per-weekday open/close editor (`ResourceWorkingHoursEditor`, shared `WeekDayRow` primitive with the tenant `businessHours` editor) | optional — blank inherits tenant hours; every window must be a subset of the tenant's own hours |
| `turnoverMinutes` | `<Input type="number">` | optional, default 0, `>= 0` |
| `maxCapacity` | `<Input type="number">` (hidden for STAFF — discarded on submit even if a stale value exists from a prior type selection) | optional, `> 0` when set |

**Error messages (pt-BR, from UC-045 alt flows):** surfaced via the shared API-error resolver, not hardcoded per-code strings as originally drafted here. The form-level message renders in the action pane, in its own card below the buttons (TD57-S07); a `field` named by the server (`refId`, `name`) or by client validation marks and focuses that input, and any other `field` leaves only the form-level message.
- 409 staff already wrapped → `BOOKING_RESOURCE_STAFF_ALREADY_WRAPPED`
- 422 no working hours anywhere → `BOOKING_RESOURCE_NO_WORKING_HOURS`

## Component: ResourceEditForm / ResourceEditFormFields (`/dashboard/resources/[id]`, UC-046)

No discovery-stage prototype — built from `SettingsHoursSection.tsx`'s existing per-weekday hours editor pattern (same shape minus the timezone key, since a Resource always inherits the tenant's timezone). Every field is independently editable (broadened from working-hours-only in PR #457 round 9+). Split into an outer `ResourceEditForm` (fetch + topbar status + load-error state) and an inner `ResourceEditFormFields` (keyed by `resourceId`, initializes local form state directly from the loaded resource — no `useEffect` sync).

## Component: ResourceDeactivateConfirm (`/dashboard/resources/[id]/deactivate`, UC-047)

No discovery-stage prototype — mirrors `manager/prototypes/equipe/03-deactivate-confirm.html`'s shape. Shows three static warning bullets and no list of commitments. Deactivating does not cancel the resource's future bookings: they are raised as scheduling-exception entries in the manager's worklist (`manager/scheduling-exceptions.md`). This route only ever serves an active resource — `ResourceDeactivatePage` redirects back to the list if reached for one that's already inactive.

## Reactivation (UC-049) — inline row action, no dedicated screen

Corrected during live manual testing (2026-09-02, superseding an earlier confirm-screen implementation) to mirror `TeamListPage`/`MemberRow`'s own established precedent: reactivating a resource is a one-click action directly on `ResourceListPage`'s inactive row (`ReactivateResourceAction`, in `ResourceRow.tsx`), not a navigation to a confirmation screen. On success, no event is published (`ResourceReactivated` descoped during `M21-S01` story discovery — no consumer exists yet).

## Known limitations

- `01-resources-list.html`: the built row is a link to the edit route (`ResourceRow`, `resource-row-edit-link`, covering the whole row) and its "Desativar" action is a link to the confirmation screen. The prototype draws the rows and the action as static elements because no edit or confirmation screen is drawn in this folder (`02`/`02b` are the create form); a link to a screen that is not drawn would be a dead end.
- `01-resources-list.html`: the chips are drawn, not wired (a static prototype); the shipped list filters client-side (`ResourceListPage`). The rows show only active resources, so `Inativos (0)`; an inactive row (badge "Inativo", the inline "Reativar" action) is described above but not drawn.
- Cluster 2 and 3 features this journey integrates with (`Service.classResourceSlots` eligibility pools, `resource_occupancy`-based availability) shipped in M22/M23 and exist in the backend; Cluster 4 (class sessions, M24) is not built yet.
- The STAFF picker (`ResourceCreateForm`/`ResourceEditFormFields`) gets its options from the BFF's `GET /resources/staff-options`, which merges the Staff and Resource reads server-side with a hard-coded `limit: 100` on the staff read (`resource.controller.ts`), so only the first 100 staff rows are offered. No pagination/search UI exists anywhere in the codebase to build one from; worth a dedicated staff-search TD if team sizes ever realistically exceed 100.
- The resource list itself has no pagination — `GET /resources` has no `limit`/`offset` params in its documented contract, and Resources (rooms/equipment/staff-wrappers/one location) is an inherently small, physically-bounded dataset by domain nature, unlike customer/booking-scale entities.

## TD51-S3 — units on the numeric fields

"Tempo de virada" shows `min` and "Capacidade" shows `vagas` inside the field, through `ui/number-input` (the `.input-suffix-group` pattern drawn here).
