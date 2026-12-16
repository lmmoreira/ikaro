# STAFF — Serviços (Service Catalog Management)

**Actor(s):** STAFF | MANAGER  
**Goal:** Create, edit, and deactivate services offered by the tenant  
**UCs covered:** UC-012, UC-013 (shipped, `M13-S22`–`S24`; A5 public page — ✅ built, `TD56-S03`) · UC-050, UC-051, UC-052, UC-053, UC-054, UC-055, UC-056 (✅ shipped — M22-S04, resource requirements/bundles/legs/buffer/intake-schema/booking-policy/booking-model extensions)  
**Status:** Base CRUD and M22 Cluster 2 extension both shipped (M22-S04) — see `dev-notes.md` for implementation detail. The "Página pública" tab (UC-013 A5) is built (`TD56-S03`); its screens are `03g`–`03i`.

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Start(["Dashboard /dashboard"]) --> List["/dashboard/services<br/>Service List"]

    List --> CreateBtn(("Click '+ Criar serviço'"))
    List --> EditClick(("Click serviço existente"))

    %% UC-012 — Create
    CreateBtn --> CreateForm["✅ ServiceCreatePage<br/>/dashboard/services/new"]
    CreateForm --> CreateSubmit(("Click 'Criar serviço'"))
    CreateSubmit --> NameCheck{"Nome único?<br/>(regra NÃO construída hoje)"}
    NameCheck -- "não → 409" --> NameError["❓ GAP — Inline duplicate-name error<br/>Campo nome em vermelho (UC-012 A1, não construído)"]
    NameError --> CreateForm
    NameCheck -- "sim" --> PriceCheck{"Preço e duração válidos?"}
    PriceCheck -- "não" --> ValError["✅ Inline validation<br/>campos inválidos em vermelho"]
    ValError --> CreateForm
    PriceCheck -- "sim → 201" --> CreateSuccess["✅ Redirect direto para a edição<br/>Banner inline na aba Detalhes"]

    %% UC-013 — Edit
    EditClick --> EditForm["/dashboard/services/[id]/edit<br/>Edit Service Form — 5 abas: Detalhes/Recursos/Políticas de reserva/Formulário de reserva/Página pública (TD56-S03; also exposes Ativar/Desativar)"]
    EditForm --> EditSubmit(("Click 'Salvar alterações'"))
    EditSubmit --> EditCheck{"Válido?"}
    EditCheck -- "não" --> EditForm
    EditCheck -- "sim → 200" --> EditSuccess["✅ Permanece na edição<br/>Aba salva in-place, dot de alteração some,<br/>'Alterações salvas' no painel de ações"]

    EditForm --> DeactivateBtn(("Click 'Desativar serviço'"))
    DeactivateBtn --> DeactivateConfirm["/dashboard/services/[id]/deactivate<br/>Confirmação de desativação"]
    DeactivateConfirm --> ConfirmYes(("Confirmar"))
    DeactivateConfirm --> ConfirmNo(("Cancelar"))
    ConfirmYes --> DeactivateSuccess["Lista com badge Inativo<br/>isActive = false"]
    ConfirmNo --> EditForm

    %% UC-013 A4 — Reactivate (inactive service)
    EditForm -- "serviço inativo" --> InactiveEdit["✅ /dashboard/services/[id]/edit<br/>(inactive-state variant — 'Ativar' action)"]
    InactiveEdit --> ActivateBtn(("Click 'Ativar serviço'"))
    ActivateBtn --> ActivateSuccess["✅ Permanece na edição<br/>Badge Ativo, PATCH /v1/services/:id/activate"]

    %% UC-013 A5 — Public service page (TD56-S03)
    EditForm --> PublicTab["Aba 'Página pública' (03g)<br/>chave Publicar · capa · galeria · descrição Markdown · incluídos · preparo"]
    PublicTab --> PublishToggle{"Chave 'Publicar página do serviço'"}
    PublishToggle -- "ligada + salvar" --> PublicLive["Página publicada em /{slug}/services/…<br/>(endereço gerado pelo sistema; visitante: guest/service-detail)<br/>cartão do site mostra 'Ver detalhes'"]
    PublishToggle -- "desligada + salvar (03h)" --> Unpublished["Página despublicada — conteúdo salvo é mantido<br/>cartão do site volta a mostrar só 'Agendar'"]
    PublicLive --> ViewLink(("Ver página pública ↗<br/>abre em nova aba do navegador"))
    PublicTab -- "STAFF" --> StaffLocked["Imagens bloqueadas, chave e textos editáveis (03i)"]

    %% TD72 — several requirements of one resource type (Recursos tab) — GAP until TD72 Story 5
    EditForm --> ResTab["Aba 'Recursos' (03)<br/>um cartão por tipo; um tipo com 1 item = hoje"]
    ResTab --> SameType["GAP — '+ Adicionar outro equipamento' (03k, 03l)<br/>rótulo por item · limite 4 por tipo, 8 no total (03o)"]
    SameType --> SameTypeErr["GAP — rótulo repetido/vazio (03m) · demanda combinada (03n)"]
    SameType --> EditSuccess

    CreateSuccess --> EditForm
    EditSuccess --> EditForm
    DeactivateSuccess --> List
    ActivateSuccess --> EditForm

    class List,EditForm,DeactivateConfirm,EditSuccess,DeactivateSuccess,InactiveEdit,ActivateSuccess existing
    class PublicTab,PublicLive,Unpublished,StaffLocked existing
    class NameError gap
    class SameType,SameTypeErr gap
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/services` | `ServiceListPage` | M13-S22 | ✅ Done |
| `/dashboard/services/new` | `ServiceCreatePage` | M13-S23 | ✅ Done |
| `/dashboard/services/[id]/edit` | `ServiceEditPage` | M13 | ✅ Done |
| Deactivate confirmation | `ServiceDeactivatePage` (`/dashboard/services/[id]/deactivate`) | M13 | ✅ Done |

## Open questions / gaps

- [ ] **Duplicate service name (UC-012 A1) is specified and drawn (`02b`) but NOT built.** `booking_services` has no unique constraint on `name` (`1748000000011-CreateBookingServices.ts:9`, plain `VARCHAR(255) NOT NULL`), the domain only knows `SERVICE_NAME_REQUIRED` (`booking-service.error.ts:48`), `@ikaro/types` has no duplicate-name error code and no i18n file carries this message. Creating a second service with an existing name succeeds today. Decide: build the rule (backend constraint or check + error code + both-locale copy + the `02b` wiring) or drop UC-012 A1 and `02b`. Until then `02b` shows a target state, not shipped behaviour.
- [x] **Route location** — are service pages under `/dashboard/services/` or `/[slug]/dashboard/services/`? — **Resolved.** `/dashboard/services` (no slug) — `M13-S22`/`M13-S23`/`M13-S24` all use this, consistent with every other M13 dashboard route.
- [x] **Create as inactive** — UC-012 field list includes `isActive` (default: true). The create form now exposes the toggle and defaults it to ON.
- [x] **Deactivate UX** — **Resolved/shipped:** a dedicated confirmation page (`/dashboard/services/[id]/deactivate`, `ServiceDeactivatePage.tsx`), as in the prototype.
- [x] **Reactivate** — **Resolved/shipped.** `ServiceEditPage` includes a `ServiceEditStatusSection` with an "Ativar serviço" action (via a `useActivateService` hook) wired to the same `PATCH` endpoint.
- [x] **Public service page — TD56-S03 (2026-10-23, decided at story-discovery and revised after prototype review):** it is its own fifth tab, "Página pública", with its own save (same per-tab pattern as the others). A "Publicar página do serviço" switch publishes/unpublishes it (like the hotsite); there is **no address field** — the system generates the URL on first publish and never changes it. "Ver página pública ↗" opens a new browser tab so the manager stays in the editor. Unpublished services show only "Agendar" on the site cards (never a dead "Ver detalhes"). Image upload is MANAGER-only (STAFF see image fields disabled, `03i`). The visitor side is the new journey `guest/service-detail.md`.
- [x] **Public page reachability (TD56-S05):** the "Ver detalhes" link on the hotsite service cards needs `SERVICE_LIST.data.itemAction = 'details'`, which the manager sets in the Serviços module panel of the hotsite editor ("Ao clicar em um serviço" → "Abrir a página do serviço"); a card whose service page is not published goes to booking instead. The page is also reachable by URL and sitemap.
- [ ] **Service ordering** — does the service list have a drag-to-reorder or fixed sort (e.g. alphabetical, creation date)? Affects the list page design.
- [ ] **`requiresPickupAddress` label** — "Coleta e Entrega" toggle in the form — should the label be the feature name ("Requer endereço de coleta") or a free-text helper?
- [ ] **Price change warning** — UC-013 A2 says past bookings are unaffected. Show an inline note on the price field? Prototype includes it; confirm if it's needed in production.

## Prototype

Folder: `staff/prototypes/servicos/`

| File | Screen | UC | Status |
|---|---|---|---|
| `index.html` | Navigation hub + dry-run checklist | — | ✅ Criado |
| `01-servicos-list.html` | Service list (active + inactive tabs); the filter chips sit inside the list card (TD57-S13) | — | ✅ Criado |
| `01b-servicos-list-load-error.html` | List load failure — page-level message with "Tentar novamente" inside the list card (the page used to show "no services") | — | ✅ Criado (TD57-S13) |
| `02-service-create.html` | Create service form | UC-012 | ✅ Criado |
| `02b-service-create-error.html` | Duplicate name error state — the name field is marked and the message sits under the buttons in the action pane (TD57-S13) | UC-012 A1 | ❓ GAP — prototype drawn, **rule not built** (no unique constraint on the service name, no error code, no copy; the form-feedback pattern itself is built) |
| `02c-service-create-success.html` | Service created — redirects straight to the edit page (Detalhes tab, success message in the action pane — TD57-S13, was an inline banner), all 4 tabs unlocked showing their empty/default state | UC-012 | ✅ Criado — redesigned 2026-09-17, was previously a banner on the list page |
| `03-service-edit.html` | Edit service form — 4 tabs (the 5th, Página pública, is `03g`–`03i`): Detalhes (UC-013, shipped) · Recursos (UC-050–053) · Políticas de reserva (UC-055) · Formulário de reserva (UC-054) | UC-013, 050–055 | ✅ Criado — all 4 tabs shipped (M22-S04) |
| `03b-deactivate-confirm.html` | Deactivation confirmation | UC-013 A1 | ✅ Criado (still branded for the pre-M22 protagonist — see `dev-notes.md`'s known follow-up) |
| `03j-deactivate-error.html` | Deactivation failure — the error under the buttons in the action pane | UC-013 A1 | ✅ Criado (TD57-S13) |
| `03c-service-edit-inactive.html` | Edit form, inactive-service variant — same 4 tabs as `03`, "Ativar" action instead of Salvar+danger-zone on Detalhes (reactivation, shipped 2026-07-31; rebuilt with tabs 2026-09-17) | UC-013 A4 | ✅ Criado |
| `03d-service-edit-policy-error.html` | Error — variable duration without pricing policy (Políticas de reserva tab) | UC-055 A2 | ✅ Criado — shipped (M22-S04) |
| `03k-service-edit-two-equipment.html` | Recursos tab, flat service: Equipamento appears twice (Kit de iluminação + Câmera do estúdio), each block with its own rótulo, quantity, eligible pool and "Como é escolhido"; "+ Adicionar outro equipamento" | UC-050, 051 (TD72) | ❓ GAP — drawn, not built (`td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md` Story 5) |
| `03l-service-edit-legs-two-equipment.html` | Recursos tab, "Jornada com múltiplas etapas": step 2 needs two equipamentos (same type, same step) | UC-052 (TD72) | ❓ GAP — drawn, not built (TD72 Story 5) |
| `03m-service-edit-requirement-label-errors.html` | Error — duplicate rótulo within the type and empty rótulo when the type repeats (field errors inline, summary in the action pane) | UC-050 (TD72) | ❓ GAP — drawn, not built (TD72 Story 5) |
| `03n-service-edit-requirement-combined-demand.html` | Error — two same-type items whose pools overlap and cannot satisfy both at once (+ the amber overlap note) | UC-050, 051 (TD72) | ❓ GAP — drawn, not built (TD72 Story 5) |
| `03o-service-edit-requirement-limit.html` | State — the per-type limit (4) reached, "+ Adicionar outro equipamento" disabled with a hint | UC-050 (TD72) | ❓ GAP — drawn, not built (TD72 Story 5) |
| `03e-service-edit-intake-error.html` | Error — booking-intake form with 0 questions and no consent text (Formulário de reserva tab) | UC-054 | ✅ Criado — shipped (M22-S04) |
| `03f-service-edit-recurrence-hint.html` | Políticas de reserva tab — advisory hint under "Permitir recorrência" when the saved service cannot recur (never blocks saving) | UC-055 step 3 | ✅ Criado (TD49-S03) |
| `03g-service-edit-public-page.html` | New 5th tab "Página pública" — MANAGER view, page published (switch on) | UC-013 A5 | ✅ Built — TD56-S03 |
| `03h-service-edit-public-page-unpublished.html` | Same tab with the switch off — chip "Não publicada", link disabled, content still editable | UC-013 A5 | ✅ Built — TD56-S03 |
| `03i-service-edit-public-page-staff.html` | STAFF view — image fields disabled (upload endpoint is MANAGER-only); switch and text fields editable | UC-013 A5 | ✅ Built — TD56-S03 |
| `dev-notes.md` | Implementation handoff | — | ✅ Criado |

Note: the booking-model picker for UC-056 (Agendamento/Turma, at creation time) lives on `02-service-create.html`, not a separate file — see that file's own header comment.

## M22 — Multi-Vertical Scheduling, Cluster 2 extension (✅ shipped — M22-S04)

> Promoted from `docs/discovery/multivertical-booking/`. Full implementation detail lives in `dev-notes.md`.

- [x] Assigned to `M22-S04` — see `plan/M22-MULTIVERTICAL-SERVICE-AVAILABILITY.md`.
- [x] UC-054 (booking-intake schema) now has a prototype screen — `03-service-edit.html`'s "Formulário de reserva" tab (redesigned 2026-09-17, replacing the old separate-page structure and the 2 flat checkboxes that used to stand in for the whole schema) — still confirm the exact layout with the user during `/story-discovery M22-S04`, it's genuinely new UI.
- [x] **Real functional gap, resolved — M22-S04:** a `GET /services/:id/intake-schema` endpoint (backend + BFF) now reads a service's active intake schema and version history, folded into this story's own scope at `/story-discovery M22-S04` (2026-09-18).
- [ ] UC-056's SESSION branch (declaring `classResourceSlots`) is schema-only in this cluster — not actionable until Cluster 4 ships `ClassScheduleTemplate`. The creation-time Agendamento/Turma picker itself (UC-056 main flow) now has a real prototype on `02-service-create.html`.
- [x] **UX decision, 2026-09-17 (user-proposed):** `POST /services` success now redirects straight to the edit page (Detalhes tab, inline banner, all 4 tabs unlocked) instead of back to the list — see `02c-service-create-success.html`'s own header comment. This also produced the first prototype screens showing Recursos/Políticas de reserva/Formulário de reserva in their **empty/default state** (no resource requirements, policy fields inheriting tenant defaults, no intake schema published) — `03-service-edit.html` only ever modeled the fully-configured case.
- [x] **Field-completeness audit, 2026-09-17:** `03-service-edit.html`'s Recursos and Políticas de reserva tabs were checked field-by-field against the real Zod contracts (`ResourceRequirementSchema`, `UpdateServiceBookingPolicySchema` in `packages/validation/src/booking.ts`) and were missing real, independently-submittable fields — fixed: `requiredQuantity` per resource type (Recursos), and on Políticas de reserva: `minBookingAdvanceHoursOverride`/`maxBookingAdvanceDaysOverride` ("Janela de reserva" card) plus the full duration-policy (`durationMinMinutes`/`Max`/`IncrementMinutes`) and pricing-policy (`pricingIncrementMinutes`/`pricePerIncrementAmount`/`minimumChargeAmount`) detail fields, previously collapsed into one disabled `<select>` showing a single pre-baked string. Also made `fieldKey` (Formulário de reserva) visible as an auto-derived, read-only value instead of a silently-omitted required field.
- [x] **Legged services can't be customer-duration, 2026-10-02 (M23-S29):** the Duração card's "Cliente escolhe" option is disabled, with a hint, for a service that has legs (a legged service's length is the sum of its legs — UC-052 A2 / UC-055 A4, enforced by the aggregate and surfaced as 409 `BOOKING_SERVICE_LEGS_CUSTOM_DURATION_CONFLICT`). The prototypes (`03-service-edit.html`, `02c-service-create-success.html`, `03c-service-edit-inactive.html`) draw this variant: switching the resource mode to legs disables the option and shows the hint; see `prototypes/servicos/dev-notes.md`.
- [ ] **TD72 (2026-12-16) — several requirements of one type.** Drawn in `03k`–`03o`: the type card stays, a type with one requirement looks exactly as today, and a type with two or more shows a bordered block per requirement with a "Rótulo". Pending: the user's review of these screens, then `/story-discovery` of TD72 Story 5 (label rules, caps 4/8, default label for existing rows). Note: the older `03-service-edit.html` draws only two "Como é escolhido" options and no "Não se aplica (padrão)"; the built component and the new files draw all three.
- [x] **Field-completeness audit correction, 2026-09-30 (M23-S16):** the 2026-09-17 audit above declared the Políticas de reserva tab complete against `UpdateServiceBookingPolicySchema`, but `recurringHorizonDays` (the recurring-schedule maximum term, added to the schema by M23-S04) was never in it. Added to `03`, `03c`, `03d` and `02c` as a number input under the recurrence checkbox (disabled while recurrence is off, 1–180 days, blank = 90-day default). `dev-notes.md`'s field list is now 17.
- [x] **UX heuristic review, 2026-09-17 (round 2):** full pass across every file, checked against usability heuristics (not just docs/contracts). Found and fixed 2 critical issues — no per-tab dirty-state visibility combined with every "Salvar" navigating to the list (would have forced a manager to re-open the service after every single tab, defeating the point of tabs) and no unsaved-changes warning on navigating away — plus `02b`'s missing booking-model picker, `03c`'s complete lack of the 4-tab structure, a missing "Turma" badge + a wrong link on the list page, a missing intake-schema error state, an incorrect "disabled/inherited" treatment on the buffer field, and 3 smaller polish items (merged Duração/Preço cards, ARIA roles, mobile tab labels). Full detail in `dev-notes.md`'s own "UX review fixes, round 2" section.
