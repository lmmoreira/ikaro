# STAFF — Agenda (Booking Queue & Lifecycle Management)

**Actor(s):** STAFF | MANAGER  
**Goal:** Review the daily booking queue, action each request — approve, reject, or request more information — and manage an approved booking through to completion, cancellation, or reschedule  
**UCs covered:** UC-003, UC-004, UC-005, UC-008, UC-009 (incl. A6 — loyalty redemption during completion) · UC-070 (staff creating a recurrence on a customer's behalf), UC-071, UC-074, UC-108 (staff creating a one-off booking on a customer's behalf) (M23 Cluster 3 — UC-074 appointment no-show ✅ Criado by M23-S27; recurring-schedule creation on behalf ✅ M23-S19 and approval ✅ M23-S13)  
**Status:** Built — lifecycle screens built in `M13-S19`/`M13-S20`; the M23 extensions are built (`M23-S13`, `S19`, `S27`, `S40`, `S46`, `S47`, `S50`); failure states in the action pane: built (`TD57-S12`)

> Note: the lifecycle screens referenced here were later implemented in M13-S19 and M13-S20; this document remains the prototype and journey reference.
>
> Validation note (2026-06-29, corrected 2026-11-10): `apps/web/e2e/staff-booking-lifecycle.spec.ts` covers quick approve from the queue, reject, request info, complete success, the loyalty earn-and-redeem flow, reschedule success and cancel success (7 tests). No-show, new booking and recurring each have their own spec (`staff-no-show`, `staff-new-booking`, `staff-recurring-approval`, `dashboard-recurring-schedule-create`); the slot-conflict flow is not in this file.

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Start(["Dashboard /dashboard"]) --> Queue["/dashboard/bookings<br/>Booking Queue"]
    Queue --> CardClick(("Click booking card"))
    CardClick --> Detail["/dashboard/bookings/[id]<br/>Booking Detail"]

    Detail --> StatusBranch{"Status?"}
    Detail -->|"has an open 'Reservas a resolver' entry (M23-S46)"| Marked["banner 'Precisa de decisão' (03j / 03k):<br/>MANAGER → decision panel Reatribuir · Reagendar · Cancelar<br/>STAFF → 'Peça a um gerente', no actions<br/>(see manager/scheduling-exceptions.md)"]

    Detail -->|"service with two requirements of one type (TD72 Story 7)"| TwoEq["resources card: one labelled row per requirement<br/>(03l-booking-detail-two-equipment — built, TD72 Story 7)"]:::existing
    Marked -->|"MANAGER → Reatribuir (TD72 Story 2 + 7)"| ReassignTwo["sheet lists only the pool of the requirement the source resource filled<br/>(03m-reassign-two-equipment — built)"]:::existing

    StatusBranch -->|"PENDING / INFO_REQUESTED"| ActionChoice{"Ação"}

    ActionChoice -->|"UC-003 Aprovar"| ApproveBtn(("Click Aprovar"))
    ApproveBtn --> SlotCheck{"409 Conflict?"}
    SlotCheck -- "não → PATCH 200" --> ApproveSuccess["estado inline<br/>PENDING → APPROVED<br/>banner verde + badge atualiza"]
    SlotCheck -- "sim → 409" --> SlotConflict["estado de erro inline<br/>Mostra slots adjacentes livres"]
    SlotConflict --> AltSlot(("Seleciona slot alternativo"))
    AltSlot --> ApproveSuccess

    ActionChoice -->|"UC-004 Rejeitar"| RejectBtn(("Click Rejeitar"))
    RejectBtn --> RejectSheet["Bottom sheet<br/>Motivo (≥ 10 chars, validado pelo BFF)"]
    RejectSheet --> RejectValid{"BFF: reason ≥ 10?"}
    RejectValid -- não --> RejectSheet
    RejectValid -- sim --> RejectSubmit(("Confirmar rejeição"))
    RejectSubmit --> RejectSuccess["estado inline<br/>PENDING → REJECTED<br/>banner vermelho + badge"]

    ActionChoice -->|"UC-005 Pedir info"| InfoBtn(("Click Pedir info"))
    InfoBtn --> InfoSheet["Bottom sheet<br/>Texto da pergunta"]
    InfoSheet --> InfoSubmit(("Enviar pergunta"))
    InfoSubmit --> InfoSuccess["estado inline<br/>PENDING → INFO_REQUESTED<br/>badge azul"]

    ApproveSuccess --> Back(("Voltar à agenda"))
    RejectSuccess --> Back
    InfoSuccess --> Back

    StatusBranch -->|"APPROVED"| ApprovedActionChoice{"Ação"}

    ApprovedActionChoice -->|"UC-009 Marcar concluído"| CompleteBtn(("Click Marcar concluído"))
    CompleteBtn --> CompleteSheet["MarkCompleteBookingPage<br/>Ajusta preço cobrado por linha<br/>+ faixa de fidelidade (UC-009 A6)<br/>+ upload fotos + notas"]
    CompleteSheet --> LoyaltyChoice{"Usar pontos?<br/>(se customerId + points_per_currency_unit > 0)"}
    LoyaltyChoice -->|"Não"| CompleteSubmit(("Confirmar conclusão"))
    LoyaltyChoice -->|"Sim — UC-009 A6"| PointsInput(("Insere pontos / Usar todos"))
    PointsInput --> CompleteSubmit
    CompleteSubmit --> CompleteSuccess["estado inline<br/>APPROVED → COMPLETED<br/>resumo cotado vs cobrado + desconto pontos"]

    ApprovedActionChoice -->|"UC-008 Cancelar"| AdminCancelBtn(("Click Cancelar"))
    AdminCancelBtn --> AdminCancelSheet["AdminCancelBookingSheet<br/>Motivo (opcional)"]
    AdminCancelSheet --> AdminCancelSubmit(("Confirmar cancelamento"))
    AdminCancelSubmit --> AdminCancelSuccess["estado inline<br/>APPROVED → CANCELLED<br/>banner vermelho"]

    ApprovedActionChoice -->|"UC-008 A1 Reagendar"| RescheduleBtn(("Click Reagendar"))
    RescheduleBtn --> RescheduleCalendar["RescheduleBookingPage<br/>Seleciona novo slot no calendário"]
    RescheduleCalendar --> RescheduleSlotCheck{"Novo slot livre?"}
    RescheduleSlotCheck -- "não → 409" --> RescheduleConflict["estado de erro<br/>Sugere slots alternativos"]
    RescheduleConflict --> RescheduleCalendar
    RescheduleSlotCheck -- "sim → PATCH 200" --> RescheduleSuccess["estado inline<br/>scheduledAt atualizado<br/>permanece APPROVED"]

    CompleteSuccess --> Back
    AdminCancelSuccess --> Back
    RescheduleSuccess --> Back

    Back --> Queue

    class Queue,Detail,SlotConflict,ApproveSuccess,RejectSuccess,InfoSuccess,CompleteSheet,CompleteSuccess,AdminCancelSheet,AdminCancelSuccess,RescheduleCalendar,RescheduleConflict,RescheduleSuccess existing
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/bookings` | `BookingQueuePage` | M13-S17 | ✅ Done |
| `/dashboard/bookings/[id]` | `BookingDetailPage` + `BookingDetailAsideCard` (mounts `BookingActionPanel`) | M13-S18 | ✅ Done |
| `/dashboard/bookings/new` | `NewBookingChooserPage` | M23-S40 | ✅ Done |
| `/dashboard/bookings/new/booking` | `NewBookingForStaffPage` | M23-S40 | ✅ Done |
| `/dashboard/bookings/recurring/new` | `NewRecurringScheduleForStaff` | M23-S19 | ✅ Done |
| `/dashboard/bookings/recurring/[id]` | `RecurringScheduleApprovalDetail` | M23-S13 | ✅ Done |
| Slot conflict inline state | `SlotConflictAlert` in the main column of `BookingDetailPage` | M13-S18 | ✅ Done |
| Approve success inline state | inline banner within `BookingDetailPage` | M13-S18 | ✅ Done |
| Reject bottom sheet | `RejectBookingSheet` within `BookingDetailPage` | M13-S18 | ✅ Done |
| Request info bottom sheet | `RequestInfoSheet` within `BookingDetailPage` | M13-S18 | ✅ Done |
| Mark-complete screen | `MarkCompleteBookingPage` (per-line `actualPriceCharged` override + loyalty redemption strip UC-009 A6 + after-photo upload + notes) | M13 | ✅ Done |
| Complete success state | `MarkCompleteSuccessView` on the `/complete` route (shows per-line cotado vs cobrado + optional loyalty discount row) | M13 | ✅ Done |
| Admin cancel bottom sheet | `AdminCancelBookingSheet` within `BookingDetailPage` | M13 | ✅ Done |
| Reschedule screen | `RescheduleBookingPage` (reuses UC-011 availability calendar) | M13 | ✅ Done |
| Reschedule slot-conflict state | inline within `RescheduleBookingPage` | M13 | ✅ Done |
| Booking detail, two same-type resources | `BookingResourcesCard` (rows labelled `{type} · {label}`) — prototype `03l` | TD72 Story 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |
| Reassign sheet, two same-type requirements | `ReassignSheet` (candidates from the source requirement's pool) — prototype `03m` | TD72 Story 2 + 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |
| Recurring request approval, two same-type requirements | `RecurringScheduleRequestSummary` / `buildResourceRows` (by requirement id) — prototype `08c` | TD72 Story 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |
| New recurring schedule, two same-type requirements | `NewRecurringScheduleResources` / `ResourceFields` / `buildResourceRecap` (by requirement id) — prototype `09d` | TD72 Story 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |

## Open questions / gaps

- [x] **Success state UX** — **Resolved.** The admin stays on the detail page after approval; production renders the inline success banner in place (no navigation). The prototype shows `02-approve-success.html` as a separate page only for review clarity — see its `STATE`/`PROTOTYPE` HTML comment, which states "same page, no navigation" explicitly. The aside panel's only action is "Voltar à agenda", a manual back-link, not an auto-redirect.
- [x] **Reject/info success** — **Resolved.** Same pattern as approval: after REJECTED or INFO_REQUESTED, the admin stays on the detail page with an inline banner (`01c-reject-success.html`, `01d-info-success.html`) and a manual "Voltar à agenda" link (shown for reject; an info-requested booking keeps Aprovar and Rejeitar in the aside instead, with no link) — no auto-navigate. The same pattern is also used for cancel (`03b-cancel-success.html`), complete (`04b-complete-success.html`), and reschedule (`05c-reschedule-success.html`), confirming this is the system-wide convention for every booking-lifecycle action, not just approve.
- [x] **Queue scope** — **Resolved 2026-06-16; the filter sentence below was superseded 2026-10-08 by M23-S13 (see the M23 section).** Grouped by urgency, not by date: "Precisa de ação" (PENDING + INFO_REQUESTED inside the visible window, sorted by `scheduledAt`; the window is `welcomeStaffScreenDays` days from today, `app/dashboard/bookings/page.tsx`. Decided 2026-10-21 (owner): no previous days; a request for a date that has already passed is not something staff can act on, so the queue starts at today) → "Hoje" (today's APPROVED, actionable) → "Próximos dias" (future APPROVED, read-only glance, no quick actions). The previous date-first grouping split same-kind triage work across day sections (a PENDING booking for tomorrow was separated from today's PENDING items). Decorative filter tabs (Pendentes/Info solicitada/Confirmados/Todos) were removed — the sections themselves were the filter. *(2026-10-08: once recurrence requests join "Precisa de ação" the sections can no longer tell the two kinds apart, so M23-S13 adds one real, floating "Filtrar agenda" balloon — not tabs — that shows or hides the four blocks.)*
- [ ] **Queue real-time updates** — polling interval or WebSocket? Two staff members might be viewing the same booking simultaneously.
- [x] **Slot conflict suggestion count** — prototype shows 3 adjacent free slots. **Resolved:** the web shows every free slot the availability call returns for the day (not 3), with a loading and an empty state.
- [x] **Notification on approve** — **Resolved.** `BookingApproved` is consumed by `BookingApprovedHandler` (notification context), which sends the customer e-mail.
- [x] **INFO_REQUESTED → PENDING re-entry** — UC-005 Alt flow A2 (customer submits info) is handled in `customer/` and `guest/` journeys. **Resolved:** the response moves the booking back to `PENDING`, so it returns to the queue automatically.
- [x] **Queue surfacing of APPROVED bookings** — **Resolved 2026-06-16** by the "Hoje" and "Próximos dias" sections above — see `00-agenda.html`.
- [x] **Week-strip click target for future days** — **Resolved by the shipped page (redrawn 2026-10-14):** picking a day in `WeekNav` filters the "Próximos dias — confirmados" section to that day (title becomes "Próximos dias — dd/mm", cards are emphasized; clicking the day again clears it). It does not touch "Precisa de ação" (PENDING bookings of any date stay there).
- [x] **Mark-complete UX** — **Resolved:** shipped as the dedicated `MarkCompleteBookingPage` with per-line inputs. Original question: per-line `actualPriceCharged` override: inline editable fields next to each line (as shown in UC-009's doc example), or a separate "review charges" step before confirming? Photo upload — does it reuse the same upload component as the guest/customer "before" photos (UC-001 step 8)?
- [x] **Reschedule calendar reuse** — does `RescheduleBookingPage` reuse the guest/customer booking flow's `AvailabilityCarousel` + `SlotPicker` (UC-011), or does staff need a simplified version? — **Resolved.** Confirmed reused; reschedule duration is frozen at the existing booking's `totalDurationMins` (no basket/duration recompute) (`M13-S19`).
- [x] **Admin cancel reason validation** — backend `CancelBookingAsAdminBody.reason` is optional with no minimum length (unlike UC-004 Reject's required ≥10 chars). — **Resolved.** Genuinely optional, no minimum length, confirmed against `CancelBookingAsAdminBody` (`M13-S19`).
- [x] **Cancel vs. Reschedule entry point** — does the Detail page show both "Cancelar" and "Reagendar" as equally-weighted buttons, or is one primary and the other a secondary/menu action (to avoid accidental cancellation of a confirmed booking)? — **Resolved:** both are secondary (`surface`) buttons; only "Marcar concluído" is primary.
- [x] **TD72 — row label format (settled 2026-12-16).** Every screen and the TD use "{type} · {label}" when a requirement has a label, and only the type otherwise; the type prefix is always shown on a labelled row (decided at TD72 Story 7 discovery, 2026-12-22).
- [ ] **TD72 — the Reatribuir sheet does not name the requirement.** `03m` draws the built `ReassignSheet` unchanged. With two same-type requirements and several open entries on one booking, the decision panel button reads "Reatribuir {resource}" from `entry.booking.resourceName`, which two same-type resources may not tell apart; decide at Story 2/7 whether the entry carries the requirement label.

## Prototype

Folder: `staff/prototypes/agenda/`

| File | Screen | UC | Story | Status |
|---|---|---|---|---|
| `index.html` | Navigation hub + validation checklist | — | — | ✅ Criado |
| `00b-agenda-month-boundary.html` | Agenda whose 14-day window crosses a month: `WeekNav` shows `Outubro – Novembro 2026` (whole visible range; same month stays `Outubro 2026`) | UC-003 | M18-S11 | ✅ Criado |
| `00-agenda.html` | Booking queue — an **exact copy of the shipped page** (redrawn 2026-10-14 after drifting): `WeekNav`, "+ Novo" (two items: Agendamento and Recorrência), "Precisa de ação" (PENDING + INFO_REQUESTED inside the window) → "Hoje — confirmados" → "Próximos dias — confirmados", real `BookingCard` | UC-003, UC-008, UC-009 | M13-S19 | ✅ Criado |
| `01-booking-detail.html` | Booking detail + inline Reject/Info bottom sheets. **Redrawn 2026-10-15** with the new cards (resources, itinerary, participants, intake, notes, addresses, origin) switched by `?forma=` — the new cards are ✅ built (M23-S47), see "Full booking detail" below | UC-003, UC-004, UC-005 | M13-S18 | ✅ Criado (M23-S47) |
| `01b-slot-conflict.html` | Slot conflict error + adjacent slot picker | UC-003 Alt A1 | M13-S18 | ✅ Criado |
| `01c-reject-success.html` | Reject success inline state (actionState = 'rejected') | UC-004 | M13-S18 | ✅ Criado |
| `01d-info-success.html` | Info-request success inline state (actionState = 'info-requested') | UC-005 | M13-S18 | ✅ Criado |
| `02-approve-success.html` | Approval success (prototype page; production = inline) | UC-003 | M13-S18 | ✅ Criado |
| `00-agenda-next.html` | Booking queue — the next `welcomeStaffScreenDays` window (reached with ›): no "Hoje" section, "Próximos dias" starts at the window's first day | — | — | ✅ Criado |
| `03-booking-detail-approved.html` | Booking detail, APPROVED state (Cancel/Complete/Reschedule actions); same `?forma=` cards as `01` | UC-008, UC-009 | — | ✅ Criado (M23-S47) |
| `03b-cancel-success.html` | Cancel success inline state, triggered from `03-booking-detail-approved.html` | UC-008 | — | ✅ Criado |
| `04-mark-complete.html` | Mark complete flow | UC-009 | — | ✅ Criado |
| `04b-complete-success.html` | Completion confirmed inline state | UC-009 | — | ✅ Criado |
| `05-reschedule.html` | Reschedule flow | UC-008 Alt A1 | — | ✅ Criado |
| `05b-reschedule-conflict.html` | Reschedule Alt A2 — new slot became unavailable on confirm | UC-008 Alt A2 | — | ✅ Criado |
| `05c-reschedule-success.html` | Reschedule confirmed inline state | UC-008 Alt A1 | — | ✅ Criado |
| `08-recurring-schedule-approval.html` | Detail of a recurring-schedule request — details centred, action panel on the right (desktop) / bottom action bar (mobile), approve and reject confirmation sheets; the resource rows follow the service shape (`#simples`, `#um`, `#pacote`, redrawn 2026-10-15). Same shell as `01-booking-detail.html` | UC-071 | M23-S13 | ✅ Criado — M23-S13 |
| `08b-recurring-approval-result.html` | Inline result states of the detail page (banner on top, data kept, action panel swapped, as in `04b`): approved, rejected, 409 conflict list, 409 already decided/expired, 422 customer has no phone, network/5xx | UC-071 | M23-S13 | ✅ Criado — M23-S13 |
| `09-escolher-cliente.html` | **Shared customer chooser** for everything staff creates on a customer's behalf (`?type=single` or `recurring`): *Cliente cadastrado* (search by name, e-mail or phone; recent; no result; search error) and *Novo contato* (name, phone, e-mail, all required → guest booking; disabled for a recurrence) | UC-108, UC-070 | M23-S40 · M23-S19 | ✅ Criado — M23-S40 (the Recorrência mode is consumed by M23-S19) |
| `10-novo-agendamento.html` | Novo agendamento — the public flow's steps in the dashboard skin (the public step engine: services, a picker per requirement that needs a choice — per leg for a legged service —, duration, date/time, intake, confirm; the step count depends on the basket and there is no personal step; "Passo 1 de 3" is the simplest case), summary and actions in the right pane; staff see slots inside the minimum notice. The picker, duration, intake, pickup and itinerary steps are built as dashboard views of the public steps, not drawn here (decided 2026-10-13) | UC-108 | M23-S40 | ✅ Criado — M23-S40 |
| `10b-novo-agendamento-resultado.html` | Inline outcomes: created `APPROVED`, 409 slot taken, outside the window, customer without phone, customer not found, network/5xx | UC-108 | M23-S40 | ✅ Criado — M23-S40 |
| `09b-nova-recorrencia-padrao.html` | Nova recorrência — padrão (serviço, recursos, dias, horário, período) para o cliente escolhido, com **variantes** por forma de serviço (`#simples`, `#padrao` sem campo de recurso, `#pacote` / `#pacote-duas` com um grupo por requisito de escolha e uma linha para cada automático, `#opcoes`) e por recusa do padrão (`#erros`, `#recusa`, `#sem-ocorrencia`) e de lista vazia (`#sem-servicos`, `#sem-elegivel`). Redesenhada em 2026-10-15 após o TD49 | UC-070 | M23-S19 | ✅ Criado — M23-S19 |
| `09c-nova-recorrencia-resultado.html` | Desfechos: criada, conflito, limite, cliente sem telefone, cliente não encontrado, falha (resumo por forma de serviço: `?forma=simples\|padrao\|pacote`). `#aguardando` não ocorre para a equipe: quem cria é quem aprova (decidido na discovery de M23-S19, 2026-10-16) | UC-070 | M23-S19 | ✅ Criado — M23-S19 |
| `03-booking-detail-approved.html` — "Marcar não compareceu" (extended) | Nova ação + bottom sheet (motivo opcional) no detalhe de um agendamento aprovado | UC-074 | M23-S09 (backend/BFF) · M23-S27 | ✅ Criado |
| `03c-no-show-not-yet-ended.html` | Atendimento ainda não terminou: ação desativada com dica; erro 422 `BOOKING_NOT_YET_ENDED` (`#rejeitado`) | UC-074 A1 | M23-S27 | ✅ Criado |
| `03d-no-show-success.html` | Sucesso inline (`actionState = 'no-show'`), status "Não compareceu" | UC-074 | M23-S27 | ✅ Criado |
| `03e-no-show-error.html` | Erros: 409 `BOOKING_ALREADY_TERMINAL` (`#terminal`) e falha de rede/5xx (`#falha`) | UC-074 A2 | M23-S27 | ✅ Criado |
| `03f-booking-detail-no-show.html` | Detalhe de um não comparecimento + histórico; gerente vê "Corrigir para concluído", staff não (`#equipe`) | UC-074 A3 | M23-S27 | ✅ Criado |
| `03h-booking-detail-completed.html` | Read-only COMPLETED detail (the charge summary in the banner already ships — the separate "Cobrança" card was removed 2026-10-16), after photos and internal notes; same `?forma=` cards | UC-009 | — | ✅ Criado (M23-S47) |
| `03i-booking-detail-cancelled.html` | Read-only CANCELLED detail with the "Cancelamento" card (who, when, why); same `?forma=` cards. The resources and itinerary cards stay (legs without times) — redrawn 2026-10-16 | UC-008 | — | ✅ Criado (M23-S47) |
| `03g-correct-no-show.html` | Correção (somente gerente): motivo obrigatório (10–500), sucesso com pontos, falha, 403 | UC-074 A3 | M23-S27 | ✅ Criado |
| `00d-agenda-precisa-decisao.html` | A fila com o selo "Precisa de decisão" em três cards (Precisa de ação, Hoje, Próximos dias); a reserva continua na fila, ganha o selo e **perde as ações rápidas** (Aprovar, Marcar concluído); a barra lateral do gerente mostra "Reservas a resolver" logo abaixo de "Agenda" | UC-073 · UC-077 | M23-S46 | ✅ Criado |
| `03j-booking-detail-precisa-decisao.html` | Detalhe de uma reserva aprovada com o aviso laranja "Esta reserva precisa de uma decisão" e, ao lado (barra no celular), o **painel de decisão** do gerente: Reatribuir, Reagendar e Cancelar (as mesmas três ações de Reservas a resolver, para esta reserva); as ações normais (concluir, não compareceu) não aparecem. Redesenhada em 2026-10-15: o botão "Abrir Reservas a resolver" foi removido | UC-073 · UC-077 | M23-S46 | ✅ Criado |
| `03k-booking-detail-precisa-decisao-staff.html` | O mesmo aviso para a equipe: sem link e sem painel de decisão (a ação é do gerente), "Peça a um gerente para resolver" | UC-073 · UC-077 | M23-S46 | ✅ Criado |
| `03l-booking-detail-two-equipment.html` | Booking detail APPROVED for a service with two `EQUIPMENT` requirements: the "Recursos reservados" card shows one row per requirement, labelled "{type} · {label}" (Profissional · Fotógrafo, Sala, Equipamento · Kit de iluminação, Equipamento · Câmera do estúdio) | UC-008 · UC-009 | TD72 Story 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |
| `03m-reassign-two-equipment.html` | The booking-detail decision panel with the Reatribuir sheet open: candidates are the pool of the requirement the deactivated resource filled (Kit LED painel), never the other requirement's pool | UC-073 · UC-077 | TD72 Story 2 + 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |
| `08c-recurring-approval-two-equipment.html` | Detail of a recurring-schedule request whose service has two `EQUIPMENT` requirements: one resource row per requirement under its label | UC-071 | TD72 Story 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |
| `09d-new-recurrence-two-equipment.html` | Staff new recurring pattern for a service with two `EQUIPMENT` requirements, each with its own pool (variants `#two-equipment`, `#empty-pool`); pills as built | UC-070 | TD72 Story 7 | Built — archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md Story 7 |
| `11-filtro-flutuante.html` | The floating filter movable to any of the four corners: `#cantos` (the pill in each corner, popover toward the centre, drag demo), `#posicao` (the "Posição" row in the popover), `#mobile` (bottom corners clear the bottom nav). Drawn for the Agenda's "Filtrar agenda"; Horários' stacked pair is `horarios/10-filtros-flutuantes.html` | — | M23-S50 | ✅ Criado (M23-S50) |
| `01e-acao-falhou.html` | **TD57-S12.** Approve, reject, request-info or cancel fails: the message sits **under the buttons in the action pane** (desktop sticky; the fixed mobile bar carries it above its buttons), replacing today's red card at the top of the page. A validation error from a sheet stays inside the sheet | UC-003/004/005/008 | TD57-S12 | ✅ Criado |
| `04c-concluir-erro.html` | **TD57-S12.** Mark-complete failure under the buttons of the action rail (`MarkCompleteActionRail`) | UC-009 | TD57-S12 | ✅ Criado |
| `05d-reagendar-erro.html` | **TD57-S12.** A generic reschedule failure under the buttons of the action rail (`RescheduleActionRail`): the chosen slot stays selected and Confirm stays enabled (a slot conflict stays `05b`) | UC-008 Alt A1 | TD57-S12 | ✅ Criado |

(Story numbers left as `—` above where they couldn't be confirmed against a specific milestone story — do not guess when citing these in a new story; check `git log` or ask.)

### Full booking detail — what the page must show (audit of 2026-10-15)

When this audit was written the staff detail (`BookingDetailMain.tsx`) rendered customer, info exchange, date and time, a services table, photos and the status history — nothing about the new scheduling fields; `M23-S47` has since built every card below (the "Where the data comes from" column is the shipped `StaffBookingDetailResponse`, `packages/types/src/booking.dto.ts`). `01`, `03` and `03f` were redrawn with **shape variants** (`?forma=simples|recurso|pacote|trajeto|formulario|retirada|recorrente|equipe|completo`, default `completo` — every card; the real page shows only the cards that have data, `simples` is the bare booking) and two read-only states were added: `03h` (COMPLETED, with the charge summary) and `03i` (CANCELLED, with who/when/why). The same cards appear in all of them.

| Card (screen) | Fields | Where the data comes from |
|---|---|---|
| Recursos reservados (`?forma=recurso\|pacote`) | One row per requirement, labelled by resource type, or "{type} · {label}" when the requirement has a label (TD72 Story 7); name when there is a resource (tag "escolhido pelo cliente" / "atribuído pelo sistema"), "Do conjunto" for a fungible pool | `resources` (`BookingLineResourceEntry[]`) in `StaffBookingDetailResponse`; the list card has `assignedResources`. Source for every status, a cancelled or rejected booking included: the latest `booking_line_resource_assignments` row per slot (the audit table a cancel does not delete), through a query beside `LATEST_RESOURCE_ASSIGNMENTS_SQL` that also returns line, leg and quantity position (M23-S47 decision 2) |
| Trajeto (`?forma=trajeto`) | One numbered step per leg: leg name, start–end, and every resource of the leg beneath it | `itinerary` (`BookingItineraryLeg[]`, one entry per resource of a leg) in `StaffBookingDetailResponse`; the web groups the entries by `lineId` + `legIndex` into one step per leg (`groupItineraryByLeg`, TD51-S04). Leg order and resources come from the assignments; the leg times come from `resource_occupancy` and exist only while those rows do (never after a cancel or reject, and not after the 90-day purge): such a leg is drawn without a time (`03i`) |
| Participantes (`?forma=formulario`) | `participantCount`, `attendees` (name, minor) | `participantCount` and `attendees` in `StaffBookingDetailResponse` |
| Formulário de entrada (`?forma=formulario\|equipe`) | Answers by question, schema version, consent date; "não coletado" for a staff-created booking | `intake` (`StaffBookingDetailIntake`, with the consent data) in `StaffBookingDetailResponse` |
| Observações do cliente | `notes` | `notes` in `StaffBookingDetailResponse` |
| Endereços (`?forma=retirada\|completo`) | `pickupAddress`, `contactAddress` | `pickupAddress` and `contactAddress` in `StaffBookingDetailResponse` |
| Origem | "Solicitado em" (`createdAt`), recurrence link (`recurringScheduleId`), "Criado por" (`createdByName`) | `createdAt`, `recurringScheduleId` and `createdByName` in `StaffBookingDetailResponse` (`createdByName` is set only for a booking staff created on the customer's behalf) |
| Notas internas (`03h`: one card, shown whenever `adminNotes` is set; `?forma=completo` elsewhere) | `adminNotes` | `adminNotes` in `StaffBookingDetailResponse`. Staff only |
| Cobrança (`03h`) | **Not S47 work** — the completed banner already shows quoted, discount, charged and points earned (`BookingCompletionSummary`); the separate card drawn on 2026-10-15 was removed on 2026-10-16 | Already built |
| Cancelamento / Rejeição (`03i`) | Who, when, reason (a customer's own cancel has no reason). A request nobody answered, cancelled by the system (`cancellation.by.kind === 'SYSTEM'`, TD51), renders the same card as "Solicitação expirada" with the fixed reason "A solicitação expirou sem resposta" (`BookingTerminationCard`, `kind="expiry"`); `03i` has no variant for it | `cancellation` and `rejection` (`StaffBookingTermination`: `at`, `reason`, `by`) in `StaffBookingDetailResponse` |
| Duração escolhida (service line note) | **Dropped from M23-S47 (2026-10-16):** the line already shows the duration; saying it was chosen would need the service's current duration mode, which may have changed | — |

Built by M23-S47 (the "Cobrança" and "Duração escolhida" rows excluded, see their rows); the screens were the reference for a "full staff booking detail" story (backend + BFF fields, then the web cards). The customer detail has the matching cards in `customer/prototypes/minha-conta/02*`.

## TD57-S12 — failure states move into the action pane (✅ Built — `TD57-S12`)

> Source of truth: `archive/td/TD57-INLINE-FEEDBACK-AND-ACTION-PANE-PATTERN.md` Story 12 and `manager/feedback-pane.md`. Result banners (approved, rejected, info requested, cancelled, completed, no-show, rescheduled, the "precisa de decisão" notices, the recurring hold banners) stay as page content and are **not** redrawn. Redrawn: `01-booking-detail.html` (the aside becomes the action pane; the message sits under the buttons, in the fixed mobile bar on small screens) and `03e-no-show-error.html` (`#falha` in the pane; the "Resposta do servidor" line is dropped, the shipped page does not print it). Added: `01e`, `04c`, `05d` (the schedule page's own failure states are in `staff/prototypes/horarios/11-erros-carregar.html`, because `SchedulePage` belongs to the Horários journey). `03e` keeps `#terminal` (409, someone else closed the booking) as a page banner, because it is a state of the booking, and moves only `#falha` (network/5xx) into the pane. Screens that differ from the shipped page but are not part of this migration (for example `10b` `#ocupado`, `08b` banner tones) are recorded in `dev-notes.md` § "Prototype vs shipped code — known differences"; code wins there.

## M23 — Multi-Vertical Scheduling, Cluster 3 extension (UC-071 approval ✅ Criado by M23-S13 · UC-074 no-show ✅ Criado by M23-S27 · staff creation ✅ Criado by M23-S19)

> Promoted from `docs/discovery/multivertical-booking/`. **UC-071's approval queue lives inside the existing "Precisa de ação" block of the Agenda (decided 2026-10-08)** — a recurrence request is something that needs a staff decision now, exactly like a pending booking, so it sits in the same hot list instead of a separate tab. See "Recurrence requests in the Agenda" below. UC-074 (no-show) extends `03-booking-detail-approved.html`'s existing Cancel/Complete/Reschedule action set with a new "Marcar não compareceu" action — same route and component, no new page; the prototype adds its states as `03c`–`03g` (added 2026-09-30 after the M23-S09 discovery; M23-S09 shipped the backend/BFF; the UI was built in M23-S27). Full implementation-handoff detail lives in `dev-notes.md` § "M23 Cluster 3 extension" — not duplicated here.

> **Staff creating a recurring schedule on a customer's behalf** (UC-070 allows it, and `POST /recurring-booking-schedules` already accepts a `customerId` from `STAFF|MANAGER`) was added on 2026-09-29 as a deliberately small first pass (`09`, `09b`, `09c`), in the same staff dashboard shell as `08`. **Redrawn 2026-10-15 after TD49:** `09b` now shows every service shape the server accepts (single choice, the default shape with no resource field, a bundle with one pick group per `CUSTOMER_CHOICE` requirement and a line per automatic one), the empty states and the pattern refusals; `09c` gained the customer-without-phone outcome and shape-neutral limit/conflict copy. Creation is direct (no review step, decided 2026-10-15). **Shipped by M23-S19 (2026-10-16):** the staff create straight away and, being the approver, a schedule for an approval-required service is created `ACTIVE` (the `#aguardando` panel is not reachable for them); the route is `/dashboard/bookings/recurring/new?customerId=`.

**Recurrence requests in the Agenda (M23-S13, decided 2026-10-08):**

- **Same queue, clearly marked.** A `PENDING_APPROVAL` recurring schedule is a card in "Precisa de ação", pinned above the bookings and ordered by its decision deadline (it carries a 30-minute hold; it has no appointment date, so it cannot share the bookings' sort and is not limited to the week the strip shows). It differs from a booking card by a teal **"Recorrência"** badge, the pattern as its title ("toda terça · 10:00–12:00", period, number of reservations), a "Decidir até HH:mm" line, a teal left border, and a single **"Ver pedido"** button — **no quick "Aprovar"**, because one decision creates every occurrence of the term and must go through the detail screen.
- **Filter balloon.** The floating "Filtrar agenda" balloon (same trigger + popover shape as Horários' `ResourceFilterMenu` / `ScheduleStatusFilterMenu`) has two groups: *Precisa de ação* → Agendamentos, Recorrências; *Confirmados* → Hoje, Próximos dias. Default = all visible; "Padrão" resets; a badge on the trigger counts hidden options; hiding everything shows an empty state with "Limpar filtro". The header count follows the filter ("4 agendamentos · 1 recorrência").
- **Detail screen `08`** follows the shared detail pattern (details centred, action panel on the right, bottom action bar on mobile). Approve and reject each open a confirmation sheet; reject has **no reason field** (the endpoint takes no body). Outcomes are in `08b`. The request card ends with a "Solicitado em" row: M23-S13 adds `createdAt` to the schedule read (decided 2026-10-15).

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    Fila["/dashboard/bookings<br/>Agenda — 'Precisa de ação'<br/>cards 'Recorrência' + balão 'Filtrar agenda'<br/>(00-agenda)"] -->|"'Ver pedido'"| Pedido["✅ detalhe do pedido<br/>(08-recurring-schedule-approval)"]
    Pedido -->|"'Aprovar recorrência' → confirmar"| ApAprova(("POST …/approve"))
    Pedido -->|"'Recusar' → confirmar"| ApRecusa(("POST …/reject"))
    ApAprova -->|"200"| R1["✅ aprovada (08b #aprovada)"]
    ApAprova -->|"409 conflito (A3)"| R3["✅ lista de datas (08b #conflito)"]
    ApAprova -->|"409 já decidido / expirou (A1/A2)"| R4["✅ (08b #expirada)"]
    ApAprova -->|"422 cliente sem telefone"| R5["✅ (08b #telefone)"]
    ApAprova -->|"rede/5xx"| R6["✅ (08b #falha)"]
    ApRecusa -->|"200"| R2["✅ recusada (08b #recusada)"]
    ApRecusa -->|"409 / rede"| R4
    R3 -->|"'Voltar ao pedido'"| Pedido
    Pedido -->|"serviço com dois requisitos do mesmo tipo (TD72 Story 7)"| PedidoDois["linha por requisito, sob o rótulo<br/>(08c-recurring-approval-two-equipment — built)"]:::existing
```

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    Agenda["/dashboard/bookings<br/>Agenda — botão '+ Novo' (real, shipped)"] -->|"menu: Recorrência"| Cliente["escolher cliente<br/>(09-escolher-cliente ?type=recurring, M23-S40)"]
    Cliente -->|"busca e seleciona (só cliente cadastrado)"| Padrao["padrão para o cliente<br/>(09b-nova-recorrencia-padrao — variantes por forma de serviço)"]
    Padrao -->|"serviço com dois requisitos do mesmo tipo (TD72 Story 7)"| PadraoDois["um grupo por requisito, título 'Equipamento · rótulo'<br/>(09d-new-recurrence-two-equipment — built; #empty-pool)"]:::existing
    Padrao -->|"nenhum serviço qualifica"| SemServ["lista vazia<br/>(09b #sem-servicos / #sem-elegivel)"]
    Padrao -->|"'Criar recorrência'"| Envio(("POST /recurring-booking-schedules<br/>com customerId"))
    Padrao -->|"'Trocar cliente'"| Cliente

    Envio -->|"422 padrão recusado (data final, prazo, passado, sem ocorrência)"| Recusa["volta ao formulário, padrão mantido<br/>(09b #erros / #recusa / #sem-ocorrencia)"]
    Recusa --> Padrao
    Envio -->|"201 ACTIVE"| Criada["mesma rota, resultado — sempre ACTIVE para a equipe<br/>(09c #criada)"]
    Envio -->|"409 conflito"| Conflito["(09c #conflito)"]
    Envio -->|"409 limite de recorrências ativas"| Limite["(09c #limite)"]
    Envio -->|"422 cliente sem telefone"| Telefone["(09c #telefone)"]
    Envio -->|"404 cliente não encontrado"| ClienteNaoEncontrado["(09c #cliente)"]
    Envio -->|"erro rede/5xx"| Falha["(09c #falha)"]

    Conflito -->|"'Alterar padrão'"| Padrao
    Limite -->|"'Alterar padrão'"| Padrao
    Telefone -->|"'Escolher outro cliente'"| Cliente
    ClienteNaoEncontrado -->|"'Escolher outro cliente'"| Cliente
    Falha -->|"'Alterar padrão'"| Padrao
```

**UC-108 — Staff creates a booking on a customer's behalf (added 2026-10-08):**

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    Agenda["/dashboard/bookings<br/>Agenda — botão '+ Novo'<br/>(00-agenda)"] -->|"menu: Agendamento"| Quem["escolher o cliente<br/>Cliente cadastrado | Novo contato<br/>(09-escolher-cliente)"]
    Agenda -->|"menu: Recorrência"| Quem
    Quem -->|"Agendamento + continuar"| Passos["passos do fluxo público no dashboard<br/>(10-novo-agendamento)"]
    Quem -->|"Recorrência + continuar (só cliente cadastrado)"| Padrao["padrão da recorrência<br/>(09b)"]
    Passos -->|"'Criar agendamento'"| Envio(("POST /bookings/staff"))
    Envio -->|"201 APPROVED"| Ok["(10b #criado)"]
    Envio -->|"409 horário ocupado"| Oc["(10b #ocupado)"]
    Envio -->|"422 fora do prazo"| Jan["(10b #janela)"]
    Envio -->|"422 sem telefone / 404 cliente"| Cli["(10b #telefone, #cliente)"]
    Envio -->|"rede/5xx"| Fal["(10b #falha)"]
    Oc -->|"'Escolher outra data'"| Passos
    Jan -->|"'Escolher outra data'"| Passos
```

**UC-074 — Não comparecimento (added 2026-09-30):**

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    Det["/dashboard/bookings/:id<br/>Detalhe APPROVED (real, shipped)<br/>03-booking-detail-approved"] -->|"Antes do fim do atendimento"| Desat["ação desativada + dica<br/>(03c)"]
    Det -->|"'Marcar não compareceu' (após o fim)"| Sheet["bottom sheet, motivo opcional<br/>(03 — sheet)"]
    Sheet -->|"'Confirmar'"| Post(("POST /bookings/:id/no-show"))
    Post -->|"200"| Ok["sucesso inline, NO_SHOW<br/>(03d)"]
    Post -->|"409 já encerrado"| Terminal["(03e #terminal)"]
    Post -->|"422 ainda não terminou"| Rej["(03c #rejeitado)"]
    Post -->|"rede/5xx"| Falha["(03e #falha)"]
    Ok -->|"Detalhe"| NS["detalhe NO_SHOW + histórico<br/>(03f)"]
    NS -->|"Gerente: 'Corrigir para concluído'"| Fix["folha de correção, motivo obrigatório<br/>(03g)"]
    NS -->|"Staff: sem botão (#equipe)"| Nada["sem ação disponível"]
    Fix -->|"POST /bookings/:id/no-show/correct"| Corr(("BookingCompleted → pontos"))
    Corr -->|"200"| CorrOk["(03g #sucesso)"]
    Corr -->|"403"| Perm["(03g #permissao)"]
    Corr -->|"rede/5xx"| CorrFalha["(03g #falha)"]
```

**Open questions / gaps:**
- [x] Stories exist: `M23-S13` (approval queue, UC-071), `M23-S09` (no-show backend/BFF, UC-074 — the button and correction UI are M23-S27) and `M23-S19` (staff creating on a customer's behalf). Each still begins with `/story-discovery`.
- [x] **Entry point — decided 2026-10-08:** a single **"+ Novo"** button above the Agenda queue opens a small menu with **Agendamento** and **Recorrência**; both start at the same customer picker (`09`) and use the same two-column form layout. A second button is never added for the next kind of "create on a customer's behalf". "Recorrência" is UC-070 (staff variant, `M23-S19`).
- [x] **Staff creates a one-off booking for someone who calls or messages — decided 2026-10-08, now UC-108 with stories `M23-S39` (backend/BFF, `POST /bookings/staff`) and `M23-S40` (frontend).** Locked: (1) a person who is not in the system is booked as a **guest** (name, phone and e-mail all required) because a `Customer` needs a Google account — no model change; (2) the booking is created **directly `APPROVED`**, `createdByStaffId` recorded, no manager alert, the customer gets the confirmation e-mail; (3) availability, closures and conflicts are enforced as for a customer, the **minimum notice is not** (a same-day phone booking works; past dates and the maximum advance still are); (4) one shared **customer chooser** (`09`) is the first step of both "Agendamento" and "Recorrência"; (5) the booking steps are the public flow's step engine in a dashboard skin (the public steps use the business's `--ba-*` tokens, which the dashboard may not). Decided at `M23-S40`'s discovery (2026-10-13): the click-on-an-empty-slot shortcut in Horários, pre-registering a customer without a Google account (a bigger model change) and the guest cancel link are out of scope for S40; the staff shell uses its own design system with no tenant branding, the steps share the public flow's logic but not its markup, the picker/duration/intake/pickup steps are dashboard views of the public steps, and "Recorrência" stays out of the menu until `M23-S19` ships.
- [x] **Recurring queue placement — decided 2026-10-08:** recurrence requests fold into the existing "Precisa de ação" block (not a tab, not a separate route), distinguished by badge and filterable through the "Filtrar agenda" balloon. The detail route shipped as `/dashboard/bookings/recurring/[id]` (`apps/web/app/dashboard/bookings/recurring/[id]/page.tsx`).
- [x] **`08` data (audit of 2026-10-15) — built in M23-S13.** The schedule read carries `customerId` only, so the detail loads the customer (`GET /customers/:customerId`) for name, e-mail and the "cliente autenticada" line; the schedule read gains `createdAt` in M23-S13 (decided 2026-10-15), so `08` ends with a "Solicitado em" row, hidden when the field is absent (the "Decidir até" banner still uses `approvalHoldExpiresAt`); there is no occurrence count before approval, so the page says "Até N", computed from the pattern. **Approval can create fewer than N (M23-S35):** occurrences that started while the request waited are dropped, and the approve response's `occurrenceCount` is the number to show (`08b #aprovada-parcial`). New outcomes: `#passada` (`422 BOOKING_SCHEDULED_IN_PAST`, every date already gone) and `#inelegivel` (`422 BOOKING_RECURRING_SCHEDULE_INELIGIBLE_SERVICE`); both leave the request pending with only "Recusar" useful. Resource rows are labelled by resource type (`#simples`/`#um`/`#pacote`).
- [x] **Link from a booking to its recurrence — decided 2026-10-15 (M23-S13):** the route renders any status; an `ACTIVE`, `CANCELLED` or `ENDED` schedule is read-only (a status badge, no deadline banner, no decision buttons). The read carries no `cancellationReason`, so a cancelled schedule shows only "Cancelada" (rejected, expired and ended early look alike).
- [x] **Filter persistence — decided 2026-10-15 (M23-S13):** remembered per tenant in the browser, like Horários' filters; "Padrão" clears it.
- [x] **Merged-queue paging — decided 2026-10-15 (M23-S13):** the recurrence cards are pinned above the bookings, closest decision deadline first, whatever week the strip is on (a request has no appointment date); every page of `GET /recurring-booking-schedules?status=PENDING_APPROVAL` is read (`limit=100`, following `pagination.hasMore`).
- [x] **Week strip with the "Filtrar agenda" balloon — decided 2026-10-15 (M23-S13):** while "Próximos dias" is hidden, a day pick does nothing visible (the pick is kept and applies again when the block is shown); the balloon is the only thing that decides what is visible.
- [x] **Approval on a staff-created schedule — decided 2026-10-16 (M23-S19's discovery, shipped): staff skip it.** A schedule a staff member creates for a service that requires manual approval is created `ACTIVE` at once, with `approvedByStaffId` set to that staff member: they are the approver, the same rule as UC-108's one-off booking. `09c #aguardando` is kept only as prototype history; the real screen has six outcomes.
- [x] **Customer and manager e-mails — shipped in `M23-S28` (corrected 2026-10-08; this bullet used to say nobody is notified).** The customer is e-mailed when a schedule becomes `ACTIVE` (at creation for an `AUTO_CONFIRM` service, at approval otherwise), when it is rejected, when the request expires, and when it is ended. Managers get an alert when a `MANUAL_APPROVAL` request is waiting. `08` and `08b` therefore say "Ana recebe um e-mail", and since 2026-10-15 so do `09b` ("Como funciona") and `09c #criada`.
- [x] **Route — confirmed 2026-10-16 (shipped).** The chooser is S40's `/dashboard/bookings/new` and now reads `?type=recurring` (the page passes it to `NewBookingChooserPage`); the pattern step is `/dashboard/bookings/recurring/new?customerId=` — two segments after `/dashboard/bookings/`, so it is never read as a booking id, and `matchRecurringScheduleRoute` excludes `new`. It is registered in the topbar title resolver (before the `/dashboard/bookings` entry) and the `BottomNav` drill-down matcher; it is not a new dashboard section, so no sidebar or proxy entry. The booking steps themselves live at `/dashboard/bookings/new/booking` (`app/dashboard/bookings/new/booking/page.tsx`, `NewBookingForStaffPage`): a second route reached from the chooser with `?customerId=` for a registered customer; a new contact lives in browser memory only, and an unknown `customerId` redirects back to `/dashboard/bookings/new`.
- [x] **The conflict list** in `09c #conflito` is the `409` occurrence-list payload that `M23-S18` owns (reasons `OCCUPIED` / `CLOSED` / `OUTSIDE_HOURS`, occupancy and hours merged into one list); no backend work in `M23-S19`.
- [x] **Fixed term — decided 2026-09-29; prototypes `08`, `09b`, `09c` updated in the same-day prototype pass:** a recurring schedule always has an end date, chosen up to the service's maximum term (90 days by default); every occurrence is checked at creation and created once (immediately, or when staff approve). `09b` therefore needs an end-date field with a "máx. N dias" hint and no "sem data final" copy; `09c` needs its "geradas… até 90 dias à frente" success copy replaced (the whole term appears at once) and `#conflito` needs the reason labels; and `08` should show the requested term ("até dd/mm") instead of "sem data de término", with a note that approving creates every occurrence of the term at once (after the checks re-run — if any occurrence no longer passes, approval is refused as a whole with a `409` listing the conflicts and nothing is created; decided in `M23-S05`, since the exception worklist can only hold bookings that already exist).
- [x] Variable-duration services are out of scope here, as in the customer flow. Bundled services (several resource requirements) are in scope: the API accepts them (TD49 Story 0) and staff creation inherits the customer form's per-requirement picks from TD49 Story 2. **Drawn 2026-10-15:** `09b` shows one pick group per `CUSTOMER_CHOICE` requirement and an info line per automatic one (`#pacote`, `#pacote-duas`, `#opcoes`), plus the default shape with no resource field (`#padrao`) and the empty states (`#sem-servicos`, `#sem-elegivel`), mirroring customer `13h`/`13g`. `08` was redrawn the same day: its "Recurso" row is one row per requirement (`#simples`, `#um`, `#pacote`).
- [x] **Review step — decided 2026-10-15: none.** Staff create straight from the form (unlike the customer's `13b`): they know the pattern, the picks stay visible on the form, and the server checks every occurrence on submit.
- [x] **Staff are exempt from the booking window — UC-070 A10.** `09b`'s "Começa em" accepts today and says so; a start in the past is refused (`#recusa`). The customer's minimum-notice and maximum-days pre-check must not run on this form.
- [x] **Pattern refusals return to the form, not to `09c`** (as the customer's `13e`): end before start / term exceeded / missing end date (`09b #erros`), first occurrence in the past (`#recusa`), no chosen weekday in the term (`#sem-ocorrencia`). `09c` keeps the outcomes of an accepted pattern, plus `#telefone` (`422 BOOKING_CUSTOMER_PHONE_NOT_SET`, UC-070 A12).
- [ ] **Limit copy (cap is per picked resource or per service).** `09c #limite` no longer names a resource or says "escolha outro recurso"; the customer-side `13d` and the shipped `capNext` copy still do — a small fix owned by whichever story touches them next.
- [x] **No-show: who can do what — decided 2026-09-30 (M23-S09 discovery):** marking is `STAFF|MANAGER`; correcting is `MANAGER` only and its only target is `COMPLETED`. The staff view simply does not render "Corrigir para concluído" (hidden, not disabled); "Marcar não compareceu" before the end time is disabled with the hint "Disponível após o término do atendimento (HH:mm)".
- [x] **No-show: correction reason validation — locked 2026-10-10 (M23-S27 discovery):** required, trimmed, 10–500 characters (same minimum as Reject); the confirm button is disabled until valid.
- [x] **No-show: the customer email** ("foi avisado por email" in `03`, `03d`) shipped with `M23-S25`, so the sentence is true. The staff member's reason is internal and never appears in the email or on the customer's screen (`customer/prototypes/minha-conta/02f`).
- [x] **No-show: the UI story** is `M23-S27` (dashboard actions and sheets, the status-history read, and the customer `02f` detail), created 2026-09-30; it depends on `M23-S09`, `M23-S25` and `M23-S26`. The read-only `NO_SHOW` status display (badge, history list, read-only details) ships earlier, inside `M23-S09`, because the shared status type forces it.

---

## M23-S50 addition — The floating filter can be dragged to another corner (✅ Criado, `M23-S50`)

> Discovered 2026-10-16 while M23-S13 was in review: the "Filtrar agenda" pill (and Horários' two filters) is one shared component, fixed in the bottom-right corner, and covers content on a small screen or on a page whose content ends there. Prototype: `prototypes/agenda/11-filtro-flutuante.html`. Horários' side: `horarios.md` § "M23-S50 addition".

- **Four corners, not free placement.** Dragging the pill and releasing snaps it to the nearest of top-left, top-right, bottom-left, bottom-right. The default is bottom-right, so nobody who never drags sees any change.
- **The popover opens toward the centre of the screen.** Upward from a bottom corner, downward from a top one; aligned to the right edge of the pill in a right corner and to the left edge in a left one. It is never cut off by the viewport.
- **A click is still a click.** A movement below a small threshold opens and closes the popover exactly as today; a real drag never toggles it. Only the pill is draggable, so the page scrolls everywhere else.
- **"Posição" row (single-pointer alternative).** The popover gains a row of four corner buttons, which is also how a keyboard user moves the pill and how anyone returns to the default. "Padrão" keeps meaning "reset the filter choices" and does not move the pill. No grip icon: the pill's only drag hint is the grab cursor.
- **Remembered per tenant and per page.** The choice is the corner (not coordinates), stored in the browser under the tenant, so one tenant's choice never reaches another; the Agenda has its own corner and Horários has its own.
- **Offsets (decided 2026-10-16):** the bottom corners keep today's offset that clears the mobile bottom navigation (`bottom-24`, `lg:bottom-6`); the top corners sit below the dashboard topbar; on desktop the left corners start after the 15rem sidebar plus the usual gutter. A pill may cover page content in a top or left corner — accepted: the user chose the corner and can move it back.

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    Pill["Pill 'Filtrar agenda'<br/>(bottom-right by default)"] -->|"click / tap"| Pop["Popover opens toward the centre<br/>(11 #cantos)"]
    Pill -->|"drag past threshold, release"| Snap["Snaps to the nearest corner<br/>(11 #cantos)"]
    Pop -->|"'Posição' → a corner"| Snap
    Snap --> Saved["Corner remembered for this tenant + page"]
```

- [x] **Top offset — settled at implementation (M23-S50):** a fixed class (`top-[4.75rem]`), pinned by an E2E bounding-box assertion (`apps/web/e2e/floating-filter-drag.spec.ts`), not a CSS variable.

