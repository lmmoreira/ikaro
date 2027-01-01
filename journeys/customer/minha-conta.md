# CUSTOMER — Minha Conta (UC-006 + UC-007 + UC-016 summary)

**Actor(s):** CUSTOMER  
**Goal:** Logged-in customer views their booking history, checks loyalty balance, and cancels eligible bookings — all scoped to the current tenant  
**UCs covered:** UC-121 (Billing extension, built in M25-S31a, appended section), UC-006, UC-007, UC-016 (balance summary + full breakdown), UC-023 (trigger), UC-005 A2 (authenticated customer path) — all ✅ Done · UC-069 (✅ Done — M23 Cluster 3, customer reschedule, `M23-S30`) · UC-070 (✅ Done — M23 Cluster 3: management `M23-S12`, creation `M23-S17`, renewal of an ended schedule `M23-S22`; services with no resource requirement or only the default location can recur from `TD49-S03`, and a staff + room bundle from `TD49` Stories 0 to 2; the "Renovar" on a schedule about to end shipped in `M23-S41`, behind `M23-S21`'s `renewable` flag) · UC-076 (✅ Done — M23 Cluster 3, availability alerts: list, detail and cancel `M23-S43`, creation `M23-S31`) · UC-089, UC-091, UC-094, UC-095, UC-102 (❓ Gap — M24 Cluster 4, class-session enrollment management)
**Status:** Base flow implemented via `M13-S27`–`M13-S30` (all ✅ Done). M23 Cluster 3 is built (reschedule `M23-S30`, recurring reservations `M23-S12`/`S17`/`S22`, alert creation `M23-S31` in the booking flow; the alerts management pages `M23-S43` and the Início tiles and "Renovar" card `M23-S41` are too); only the M24 Cluster 4 extension (Turmas) is not built, see its ❓ GAP section in `dev-notes.md`.

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Hotsite["/{slug}<br/>Hotsite (logged in)"] -->|"Clica 'Minha Conta' no nav"| MinhaConta
    BookingConfirm["/{slug}/booking<br/>Confirmação (UC-002 step 10)"] -.->|"GAP: 'Ver meus agendamentos'<br/>(não construído — o código só tem 'Voltar para o site')"| MinhaConta
    InfoEmail["E-mail de info solicitada<br/>(UC-005 main flow)"] -->|"Link direto → detalhe"| Detail

    MinhaConta["/{slug}/my-account/bookings<br/>Minha Conta — Agendamentos"] -->|"Aba Fidelidade"| LoyaltyFull["/{slug}/my-account/loyalty<br/>Minha Fidelidade (UC-016)<br/>GET /v1/loyalty/balance"]
    Inicio["/{slug}/my-account<br/>Início (HomeDashboard)"] --> MinhaConta
    MinhaConta --> AvatarMenu(("Avatar dropdown"))
    AvatarMenu -->|"'Trocar empresa'<br/>(2+ tenants apenas)"| SwitchTenant["/switch-tenant<br/>POST /v1/auth/switch-tenant"]
    SwitchTenant -->|"Sucesso"| NewTenant["Hotsite nova empresa"]
    MinhaConta --> BookingList["Seções de agendamentos<br/>GET /v1/bookings"]

    BookingList --> Upcoming["Próximos<br/>APPROVED · data ≥ hoje"]
    BookingList --> Pending["Pendentes<br/>PENDING · INFO_REQUESTED"]
    BookingList --> Past["Histórico<br/>COMPLETED · CANCELLED · REJECTED · NO_SHOW"]

    Upcoming -->|"Clica card"| Detail
    Pending -->|"Clica card"| Detail
    Past -->|"Clica card (read-only)"| Detail

    Upcoming -->|"Clica 'Cancelar' (dentro da janela)"| CancelPage["Página: Confirmar cancelamento<br/>(não é um sheet — página completa)"]
    Pending -->|"Clica 'Cancelar solicitação'"| CancelPage

    Detail["/{slug}/my-account/bookings/[id]<br/>Detalhe do Agendamento<br/>GET /v1/bookings/:id"] -->|"APPROVED · PENDING · INFO_REQUESTED<br/>→ botão Cancelar"| CancelPage

    Detail -.->|"Built TD72-S7: dois requisitos do mesmo tipo"| DetailT["Detalhe (02i)<br/>uma linha por requisito, pelo rótulo"]:::existing

    Detail -->|"INFO_REQUESTED<br/>→ mostra mensagem do admin + form UC-005 A2"| InfoSubmit(("PATCH /v1/bookings/:id/submit-info"))
    InfoSubmit -->|"200 → status volta a PENDING"| Detail

    CancelPage -->|"Confirma"| CancelCall(("PATCH /v1/bookings/:id/cancel"))
    CancelCall -->|"200 → status CANCELLED"| Inicio
    CancelCall -->|"422 CANCELLATION_WINDOW_EXPIRED (APPROVED)"| CancelError["Página de erro dedicada (.../cancel/error):<br/>'Cancelamento fora do prazo'"]

    class Hotsite,BookingConfirm,Inicio,MinhaConta,Detail,CancelPage,LoyaltyFull,SwitchTenant,NewTenant existing
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/{slug}` (hotsite, logged-in nav) | `HotsiteLayout` logged-in state | M12 | ✅ Existente |
| `/{slug}/booking` (post-booking CTA) | `BookingForm` / confirmation | M12-S07 | ❌ GAP — só "Voltar para o site" |
| `/{slug}/my-account` (Início tab) | `HomeDashboard` | M13-S27 | ✅ Existente |
| `/{slug}/my-account/bookings` (Agendamentos tab — the booking list prototyped as `01-minha-conta.html`) | `BookingsList` | M13-S27 | ✅ Existente |
| `/{slug}/my-account/bookings/[id]` | `BookingDetailPage` | M13-S28 | ✅ Existente |
| Cancel confirmation — full page, not a sheet | dedicated `.../bookings/[id]/cancel` page | M13-S28 | ✅ Existente |
| Info submit form (UC-005 A2) | inline section on detail page (customer auth path) | M13-S28 | ✅ Existente |
| `/{slug}/my-account/loyalty` | `LoyaltyPage` | M13-S29 | ✅ Existente |
| `/{slug}/my-account/bookings/[id]/reschedule` | `CustomerReschedulePage` | M23-S30 | ✅ Existente |
| `/{slug}/my-account/bookings/[id]/cancel/error` | `CancelErrorPage` | M13-S28 | ✅ Existente |
| `/{slug}/my-account/recurring-schedules`, `/[id]`, `/[id]/end` | `RecurringScheduleList`, `RecurringScheduleDetail`, `RecurringScheduleEndConfirm` | M23-S12 | ✅ Existente |
| `/{slug}/my-account/recurring-schedules/new` | `NewRecurringSchedulePage` | M23-S17 | ✅ Existente |
| `/{slug}/my-account/alerts`, `/[id]`, `/[id]/cancel` | `AvailabilityAlertList`, `AvailabilityAlertDetail`, `AvailabilityAlertCancelConfirm` | M23-S43 | ✅ Existente |
| Tenant switch modal/page (UC-023) | `SwitchTenantPage` (`app/switch-tenant/page.tsx`) + `SwitchTenantClient` — avatar dropdown trigger | M13-S30 | ✅ Existente |

**Início extension (✅ built — `M23-S41`, drawn in `journeys/shared/customer-dashboard.html`):** all four tiles link (Pontos to Fidelidade, Agendamentos to the list) and two are new, "Recorrências · N ativa(s)" and "Avisos · N ativo(s)", each linking to its list, shown only when the count is above zero (no tenant flag — zero hides them), and one amber "Renovar" card for the active schedule that ends first ("N reservas terminando" with several, whose button opens the recurring list), placed after the points-expiry strip. A customer with neither sees today's page. Frontend only; the card reads the `renewable` flag that `M23-S21` adds to the list item (S21 owns the renewal lead time; S22 only shows the button).

**Tab roles (decided 2026-10-09):** Início is the glance (points, active counts, the "Renovar" card, a short booking preview); Agendamentos is the booking list plus the two sub-lists that are bookings in disguise — "Reservas recorrentes" and "Meus avisos" — each shown only when the customer has any item in it, in any status, so an ended schedule can still be reached and renewed; Fidelidade is the only full points view. Points are not repeated on Agendamentos.

**Tabs follow the tenant's features (decided 2026-11-17, M25-S31a):** a tenant without `LOYALTY` shows no Fidelidade tab (top nav and bottom nav), and one without `BOOKING` shows no Agendamentos tab, no "+ Novo" menu and no bookings on Início (the Agendamentos URL returns to Início); Início is always there. The feature keys come from the role-reduced `GET /v1/billing/access` the layout already reads for the "Empresa inativa" badge. If that read fails every tab stays, and a direct URL to a hidden tab's page sends the customer back to Início.

## BFF calls in this flow

| Call | When | Roles |
|---|---|---|
| `GET /v1/bookings` | Minha-conta page load — full booking list | CUSTOMER (filtered to own bookings) |
| `GET /v1/loyalty/balance` | Início page (`my-account/page.tsx`) and Fidelidade page load — points card; the Agendamentos list no longer calls it | CUSTOMER |
| `GET /v1/loyalty/entries` | Fidelidade page — earning history (paginated) | CUSTOMER |
| `GET /v1/loyalty/redemptions` | Fidelidade page — redemption history (paginated) | CUSTOMER |
| `POST /v1/auth/switch-tenant { targetTenantId }` | UC-023 — customer selects new tenant | CUSTOMER |
| `GET /v1/bookings/:id` | Detail page load | CUSTOMER (ownership enforced) |
| `PATCH /v1/bookings/:id/cancel` | Customer confirms cancel — BFF routes to `/cancel-customer` | CUSTOMER |
| `PATCH /v1/bookings/:id/submit-info` | Customer submits info on INFO_REQUESTED booking (UC-005 A2) | CUSTOMER |
| `GET /v1/billing/access` | Suspended-tenant behaviour (UC-121); `apps/bff/src/features/billing/billing.controller.ts`, no `@Roles`, so it answers for a suspended tenant. A CUSTOMER response is `{ operational, features }` with `features` limited to `BOOKING` and `LOYALTY` (`billing.mapper.ts`) | any authenticated role |
| `GET /customers/tenants` | Tenant switcher (UC-023); `customers.controller.ts`, returns `TenantOption[]`, each with the per-tenant `operational` flag (the "Empresa inativa" marker) | CUSTOMER (`@Roles('CUSTOMER')`) |

## Section logic (UC-006 step 1)

| Section | Statuses shown | Date filter | Action |
|---|---|---|---|
| **Próximos** | APPROVED | `scheduledAt ≥ today` | Cancel button (if within window) |
| **Pendentes** | PENDING, INFO_REQUESTED | any | "Cancelar solicitação" always shown |
| **Histórico** | COMPLETED, CANCELLED, REJECTED, NO_SHOW (UC-074, M23) | any | Read-only; no action |

Cancel button visibility for **Próximos** (APPROVED): hidden with note when `scheduledAt − now() < tenants.settings.booking.cancellation_window_hours` (UC-006 A2).

**Known limitation (built behavior, not a decision):** `splitBookingSections` (`apps/web/features/customer/booking-sections.ts`) puts an APPROVED booking whose `scheduledAt` is before today in **no** section — it is not in Próximos (date filter) and APPROVED is not a Histórico status — although the "Agendamentos" stat (`countActiveBookings`) still counts it. Until a booking is COMPLETED or NO_SHOW (staff action), a past APPROVED booking is invisible in the list.

## Open questions / gaps

- [x] **"Total washes completed" + "Most recently completed service" (UC-006 step 6) — closed (2026-10-09):** the points strip left the Agendamentos list, so neither field is shown there; the story is ✅ Done. Original question: `GET /v1/loyalty/balance` returns only `{ currentPoints, nextExpiryDate, nextExpiryPoints }`. Neither "total washes" nor "last service" is available from this endpoint. Options: (a) add fields to balance endpoint, (b) derive from `GET /v1/loyalty/entries` pagination `total` + first entry's `serviceName`, (c) drop from MVP minha-conta. Decide before `M13-S27` starts.
- [x] **`CustomerBookingListResponse` DTO missing from `packages/types/src/`:** — **Resolved.** It now exists at `packages/types/src/booking.dto.ts` (`CustomerBookingListResponse`).
- [x] **UC-005 A2 scope:** should the info submission form live in this journey's detail page or a separate journey? Recommendation: include it inline in `M13-S28` (detail page) since the customer reaches it from "My Bookings" — it's not a separate navigation destination. — **Resolved.** It is inline: `InfoSubmitForm` is rendered by `BookingDetailPage`.
- [x] **Post-cancel destination:** after successful cancel from the detail page, navigate back to `/{slug}/my-account` list (recommended) or show inline CANCELLED state on the detail page and let the customer navigate back manually? — **Resolved.** Redirects to `returnTo` or, by default, `/{slug}/my-account` (Início, which previews only upcoming and pending bookings — the cancelled booking is listed under Histórico on Agendamentos), implemented in `M13-S28`.
- [x] **Empty state CTA (UC-006 A1):** when customer has no bookings, what does the CTA say? "Fazer um agendamento" → `/{slug}/booking`? — **Resolved.** The CTA reads "Fazer agendamento" (`customer.emptyState.cta`) and links to `/{slug}/booking` (`BookingEmptyState.tsx`).
- [x] **`GET /v1/bookings` query params for customer:** the existing endpoint accepts `status` filter. Should the frontend call it once (all statuses) and split client-side, or call it three times (one per section)? Single call + client split is simpler. — **Resolved.** One call with every status and `limit=50` (`fetchCustomerBookings`), split client-side by `splitBookingSections()`.
- [x] **Pagination:** UC-006 doesn't specify pagination behaviour. The backend supports `limit`/`offset`. — **Resolved.** `limit=50`, no infinite scroll, implemented in `M13-S27`.
- [x] **Loyalty conversion-rate display (`04-fidelidade.html` balance card):** shows a points→currency conversion rate ("10 pts = R$ 1,00 · Valor total: R$ 12,00"), gated on `points_per_currency_unit > 0`. — **Resolved/shipped.** The real `LoyaltyPage.tsx` renders this conversion row exactly when `balance.conversionRate > 0`, matching the prototype. Not cut from MVP.

## Prototype

Folder: `customer/prototypes/minha-conta/`

| File | Screen | UC | Story | Status |
|---|---|---|---|---|
| `index.html` | Navigation hub | — | — | ✅ Criado |
| `00-hotsite-logged-in.html` | Hotsite logged-in state (entry point) | — | — | ✅ Criado |
| `01-minha-conta.html` | Minha Conta — booking list + entries to the recurring and alerts lists (the loyalty strip was removed 2026-10-09: points live on Início and Fidelidade) | UC-006 | M13-S27 | ✅ Criado |
| `01b-minha-conta-empty.html` | Minha Conta — estado vazio (nenhum agendamento) | UC-006 A1 | M13-S27 | ✅ Criado |
| `02-agendamento-detail.html` | Detalhe do Agendamento (APPROVED/PENDING). **Redesenhado 2026-10-15**: cartões novos (recursos, trajeto, participantes, suas respostas, endereço, origem) por `?forma=simples\|recurso\|pacote\|trajeto\|formulario\|retirada\|recorrente\|equipe\|completo` — os cartões novos estão ✅ entregues (M23-S47, ver "Detalhe completo" abaixo); `02b`, `02c`, `02f`, `02g` e `02h` têm os mesmos cartões | UC-006 step 5 | M13-S28 | ✅ Criado (M23-S47) |
| `02i-booking-detail-two-equipment.html` | Detalhe do Agendamento — cartão "Recursos reservados" com duas linhas de equipamento do mesmo serviço, cada uma pelo rótulo ("Equipamento · Kit de iluminação", "Equipamento · Câmera do estúdio") | UC-006 step 5 | TD72 Story 7 | ✅ Built — `archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md` Story 7 |
| `02b-agendamento-info-requested.html` | Detalhe — INFO_REQUESTED + form de resposta | UC-005 A2 | M13-S28 | ✅ Criado |
| `02c-agendamento-historico.html` | Detalhe — COMPLETED (read-only, sem ações) | UC-006 step 5 | M13-S28 | ✅ Criado |
| `02f-agendamento-nao-compareceu.html` | Detalhe — NO_SHOW (read-only, sem ações; sem motivo interno; orienta a contatar o estabelecimento) | UC-006 step 5 · UC-074 | M23-S09 (status display) · M23-S27 | ✅ Criado |
| `02g-agendamento-cancelado.html` | Detalhe — CANCELLED (somente leitura, sem ações): faixa vermelha, cartão **Cancelamento** (quem — só "Você" ou "O estabelecimento" —, quando, motivo) e os mesmos cartões por `?forma=`; `?por=cliente\|estabelecimento` troca quem cancelou. Recursos e ordem do trajeto continuam; os trechos ficam sem horário (a reserva foi liberada). Desenhado 2026-10-16 | UC-006 step 5 · UC-007 | M23-S47 | ✅ Criado |
| `02h-agendamento-recusado.html` | Detalhe — REJECTED (somente leitura, sem ações): faixa vermelha, cartão **Recusa** (quando e o motivo que o estabelecimento escreveu; nunca quem da equipe recusou) e os mesmos cartões por `?forma=`; recursos continuam, trechos sem horário. Desenhado 2026-10-16 | UC-006 step 5 · UC-004 | M23-S47 | ✅ Criado |
| `02d-info-sent.html` | Detalhe — após envio de resposta (booking volta a PENDING) | UC-005 A2 | M13-S28 | ✅ Criado |
| `02e-submit-error.html` | Detalhe — erro ao enviar resposta (rede/5xx no PATCH submit-info) | UC-005 A2 | M13-S28 | ✅ Criado |
| `03-cancel-confirm.html` | Página de confirmação de cancelamento (dedicated page, not a sheet) | UC-007 | M13-S28 | ✅ Criado |
| `03b-cancel-error.html` | Erro — cancelamento fora da janela de prazo | UC-007 A1 | M13-S28 | ✅ Criado |
| `03c-cancel-confirm-feedback.html` | Confirmar cancelamento com o painel de ações do TD57 (título dentro do primeiro cartão, sem mensagem) | UC-007 | TD57-S11 | ✅ Done (TD57-S11) |
| `03d-cancel-confirm-feedback-erro.html` | Erro ao cancelar: cartão de mensagem sob os botões, dentro do painel | UC-007 | TD57-S11 | ✅ Done (TD57-S11) |
| `04-fidelidade.html` | Minha Fidelidade — saldo + tabs ganhos/resgates | UC-016 | M13-S29 | ✅ Criado |
| `04b-fidelidade-empty.html` | Fidelidade — estado vazio (0 pontos) | UC-016 | M13-S29 | ✅ Criado |
| `05-trocar-empresa.html` | Trocar empresa — seleção de tenant (UC-023 trigger) | UC-023 | M13-S30 | ✅ Criado |
| `06-reserva-recorrente.html` | Gerenciar reserva recorrente (pular/reagendar/encerrar — sem pausar) | UC-070 A2 | M23-S12 | ✅ Criado (M23-S12) |
| `06e-pular-fora-do-prazo.html` | Erro — pular uma ocorrência fora do prazo de cancelamento (decidido em M23-S08: a ocorrência é uma reserva) | UC-070 A2 | M23-S12 | Substituída (2026-10-09): reaproveita a página de erro do cancelamento de qualquer reserva / a tela de prazo vencido de `15j` |
| `06f-reagendar-fora-do-prazo.html` | Erro — reagendar uma ocorrência fora do prazo de reagendamento | UC-070 A2 | M23-S12 | Substituída (2026-10-09): reaproveita a página de erro do cancelamento de qualquer reserva / a tela de prazo vencido de `15j` |
| `06g-encerrar-recorrencia.html` | Encerrar a reserva recorrente — página de confirmação (nunca um painel inline) | UC-070 A2 | M23-S12 | ✅ Criado (M23-S12) |
| `06h-recorrencia-encerrada.html` | Reserva recorrente encerrada ou cancelada — detalhe somente leitura; painel com "Renovar" (encerrada, ✅ M23-S22) e "Nova reserva recorrente" (desenhado; ❓ não construído — `RecurringScheduleDetail` não tem esse link num estado terminal, só o CTA da lista vazia) | UC-070 A2 | M23-S12 | ✅ Criado (M23-S12) |
| `15-reagendar.html` | Reagendar: escolher o novo horário (data e hora; duração e escolhas mantidas) | UC-069 | M23-S30 | ✅ Criado |
| `15b-reagendar-escolhas-mantidas.html` | Reagendar: pacote / jornada / profissional escolhido (escolhas mostradas só para leitura) | UC-069 A2 | M23-S30 | ✅ Criado |
| `15l-reschedule-kept-picks-two-equipment.html` | Reagendar: escolhas mantidas listadas pelo rótulo do requisito (profissional + dois equipamentos; a sala automática não é uma escolha mantida) | UC-069 A2 | TD72 Story 7 | ✅ Built — `archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md` Story 7 |
| `15c-carregando-horarios.html` | Carregando horários | UC-069 | M23-S30 | ✅ Criado |
| `15d-sem-horarios.html` | Sem horários disponíveis | UC-069 | M23-S30 | ✅ Criado |
| `15e-erro-horarios.html` | Erro ao carregar horários | UC-069 | M23-S30 | ✅ Criado |
| `15f-enviando.html` | Enviando (Reagendando…) | UC-069 | M23-S30 | ✅ Criado |
| `15g-reagendado.html` | Reagendado (continua aprovado) | UC-069 | M23-S30 | ✅ Criado |
| `15h-conflito-horario.html` | Erro: horário indisponível (409) | UC-069 A1 | M23-S30 | ✅ Criado |
| `15i-conflito-pacote-jornada.html` | Erro: parte do pacote / etapa indisponível (409) | UC-069 A2 | M23-S30 | ✅ Criado |
| `15j-fora-do-prazo.html` | Erro: reagendamento fora do prazo (422) | UC-069 | M23-S30 | ✅ Criado |
| `15k-erro-envio.html` | Erro ao enviar (rede / outros) | UC-069 | M23-S30 | ✅ Criado |
| `06b-reserva-recorrente-erro.html` | Erro — conflito de padrão futuro, com as ocorrências em conflito | UC-070 A1 | M23-S17 | ✅ Criado (M23-S17) |
| `06c-recorrente-em-analise.html` | Solicitação recorrente pendente de aprovação | UC-070 (MANUAL_APPROVAL branch) | M23-S17 | ✅ Criado (M23-S12 — o detalhe de uma recorrência em análise; M23-S17 a reaproveita logo após criar) |
| `06d-reserva-recorrente-erro-horario.html` | Erro — ocorrências fora do horário ou em dia fechado (decidido em M23-S18: recusa na criação; a API já devolve a lista) | UC-070 A1 | M23-S17 (constrói a tela) | ✅ Criado (M23-S17) |
| `07-availability-alert.html` | Meus avisos — lista e cancelar aviso de disponibilidade (sem editar por enquanto) (sem botão de criar: a criação sempre parte do fluxo de agendamento); entrada: link "Meus avisos" em Agendamentos (`01`) | UC-076 | M23-S43 | ✅ Done (M23-S43) |
| `07b-avisos-vazio.html` | Meus avisos — vazio (orienta a usar "Avise-me quando abrir" ao agendar) | UC-076 | M23-S43 | ✅ Done (M23-S43) |
| `07c-avisos-carregando.html` | Meus avisos — carregando | UC-076 | M23-S43 | ✅ Done (M23-S43) |
| `07d-avisos-erro.html` | Meus avisos — erro ao carregar, com "Tentar novamente" | UC-076 | M23-S43 | ✅ Done (M23-S43) |
| `07f-aviso-detalhe.html` | Detalhe do aviso ativo — detalhe central + painel de ações ("Cancelar aviso"), mesmo padrão de `02-agendamento-detail` | UC-076 | M23-S43 | ✅ Done (M23-S43) |
| `07g-aviso-detalhe-historico.html` | Detalhe de um aviso já avisado/expirado — somente leitura, sem cancelar | UC-076 A1 | M23-S43 | ✅ Done (M23-S43) |
| `07h-cancelar-aviso.html` | Confirmar o cancelamento do aviso — detalhe central + painel de ações, mesmo padrão de `03-cancel-confirm` | UC-076 | M23-S43 | ✅ Done (M23-S43) |
| `07i-cancelar-aviso-erro.html` | Falha ao cancelar (rede / 5xx) — o aviso continua ativo, com "Tentar novamente" | UC-076 | M23-S43 | ✅ Done (M23-S43) |
| `13-nova-recorrencia.html` | Nova reserva recorrente — padrão (serviço, recurso, dias, horário, período) | UC-070 | M23-S17 | ✅ Criado (M23-S17) |
| `13b-nova-recorrencia-revisar.html` | Nova reserva recorrente — revisar e confirmar (`#pacote`: variante com uma linha por recurso) | UC-070 | M23-S17 / TD49-S02 | ✅ Criado (M23-S17); variante de pacote ✅ Criado (TD49-S02) |
| `13h-nova-recorrencia-pacote.html` | Nova reserva recorrente — serviço com mais de um recurso (profissional + sala): um grupo de escolha por requisito de escolha do cliente e uma linha informativa por automático; cobre todas as composições aceitas pelo servidor (A/A2, D tudo automático, E conjunto de unidades, F local + profissional, G três requisitos, H carregando/erro/sem opções) | UC-070 | TD49-S02 | ✅ Criado (TD49-S02) |
| `13i-new-recurrence-two-equipment.html` | Nova reserva recorrente — serviço com dois requisitos do mesmo tipo (profissional + sala automática + dois equipamentos): um grupo por requisito de escolha, titulado pelo rótulo; estado C (um equipamento sem opção disponível) | UC-070 | TD72 Story 7 | ✅ Built — `archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md` Story 7 |
| `13j-new-recurrence-review-two-equipment.html` | Revisar a recorrência (passo 2) de dois equipamentos: uma linha por requisito, pelo rótulo; desenhada como o código a desenha (`<dl>`, título sob o passo, painel só com botões) | UC-070 | TD72 Story 7 | ✅ Built — `archive/td/TD72-MULTIPLE-SAME-TYPE-RESOURCE-REQUIREMENTS.md` Story 7 |
| `13c-nova-recorrencia-sucesso.html` | Recorrência criada (ACTIVE) | UC-070 | M23-S17 | ✅ Criado (M23-S17) |
| `13d-nova-recorrencia-limite.html` | Erro — limite de recorrências ativas (409 A4) | UC-070 A4 | M23-S17 | ✅ Criado (M23-S17) |
| `13f-renovar-recorrencia.html` | Renovar — formulário pré-preenchido (A) e aviso de reserva não encontrada sobre o formulário em branco (B, não é uma tela) | UC-070 | M23-S22 | ✅ Criado (M23-S22) |
| `13g-nova-recorrencia-sem-servicos.html` | Nova reserva recorrente — nenhum serviço oferecido (A: nenhum habilitado · B: habilitado, mas nenhum atende à regra) | UC-070 | TD49-S03 | ✅ Criado (TD49-S03) |
| `13e-nova-recorrencia-erro.html` | Erro — validação do padrão e falha de envio | UC-070 | M23-S17 | ✅ Criado (M23-S17) |
| `14-recorrentes-lista.html` | Minhas reservas recorrentes — lista com status, prazo de cada uma e "Renovar" | UC-070 | M23-S12 (S17 adiciona o botão de criar) | ✅ Criado (M23-S12; "Renovar" nas encerradas, M23-S22; nas ativas terminando, M23-S41; o botão de criar e o menu "+ Novo ▾" são de M23-S17, já feitos) |
| `14b-recorrentes-lista-vazia.html` | Minhas reservas recorrentes — estado vazio | UC-070 | M23-S12 (S17 adiciona o botão de criar) | ✅ Criado (M23-S12; "Renovar" nas encerradas, M23-S22; nas ativas terminando, M23-S41; o botão de criar e o menu "+ Novo ▾" são de M23-S17, já feitos) |
| `08-turmas-lista.html` | Minhas Turmas — lista de matrículas | UC-089/091/094/095 | — | ❓ Gap (M24 Cluster 4) |
| `09-turma-detail.html` | Detalhe da matrícula (turma fixa) | UC-094 | — | ❓ Gap (M24 Cluster 4) |
| `09b-turma-detail-waitlist.html` | Detalhe — status `WAITLISTED`/`PROMOTION_PENDING` | UC-090/091 | — | ❓ Gap (M24 Cluster 4) |
| `09c-turma-detail-serie.html` | Detalhe — variante série com fim | UC-094 | — | ❓ Gap (M24 Cluster 4) |
| `09d-turma-detail-promovida.html` | Detalhe — banner pós-promoção (prazo da oferta) | UC-091 | — | ❓ Gap (M24 Cluster 4) |
| `10-pular-sessao.html` | Pular sessão — formulário | UC-094 | — | ❓ Gap (M24 Cluster 4) |
| `10b-pular-sessao-confirmado.html` | Pular sessão — sucesso | UC-094 | — | ❓ Gap (M24 Cluster 4) |
| `10c-pular-sessao-erro.html` | Pular sessão — erro (janela/rede) | UC-094 A3 | — | ❓ Gap (M24 Cluster 4) |
| `11-cancelar-matricula.html` | Cancelar matrícula — confirmação | UC-095 | — | ❓ Gap (M24 Cluster 4) |
| `11b-cancelar-matricula-erro.html` | Cancelar matrícula — erro | UC-095 | — | ❓ Gap (M24 Cluster 4) |
| `12-waitlist-offer.html` | Aceitar/recusar oferta de vaga | UC-091 | — | ❓ Gap (M24 Cluster 4) |
| `12b-waitlist-confirmed.html` | Oferta aceita — confirmação | UC-091 | — | ❓ Gap (M24 Cluster 4) |
| `dev-notes.md` | Implementation handoff | — | M13-S27–M13-S30 | ✅ Criado |

## M23 — Reagendar uma reserva (UC-069, ✅ Done, story `M23-S30`)

> The customer area had no reschedule screen. Decisions (2026-10-03): the customer changes **only the date and time** — the chosen staff/room/equipment and the duration are **kept** (shown read-only for a bundle/journey), so there is no picker, no duration control and no quote preview; only an `APPROVED` booking inside the reschedule window can be rescheduled, and it stays `APPROVED`. Full handoff detail in `prototypes/minha-conta/dev-notes.md` § Reagendar.

```mermaid
flowchart TD
    Detail["Detalhe do agendamento (02)<br/>APPROVED + dentro do prazo"] -->|"Reagendar"| Page
    Occ["Reserva recorrente (06)<br/>ocorrência = reserva comum"] -->|"Reagendar esta ocorrência"| Page
    Page["Reagendar (15 / 15b)<br/>só data e horário"] --> Load{"horários"}
    Page -.->|"Built TD72-S7: dois requisitos do mesmo tipo"| PageT["Reagendar (15l)<br/>escolhas mantidas pelo rótulo"]:::existing
    Load -->|"carregando"| L["15c"]
    Load -->|"vazio"| E["15d"]
    Load -->|"erro"| F["15e"]
    Load -->|"ok"| Pick(("escolhe horário"))
    Pick -->|"Confirmar novo horário"| Sub["15f enviando<br/>PATCH /bookings/:id/reschedule { scheduledAt }"]
    Sub -->|"200"| Ok["15g reagendado (continua APPROVED)"]
    Sub -->|"409 slot"| C1["15h → volta aos horários, horário limpo"]
    Sub -->|"409 pacote / etapa"| C2["15i → volta aos horários, horário limpo"]
    Sub -->|"422 prazo"| W["15j fora do prazo"]
    Sub -->|"rede / outros"| X["15k erro, tentar de novo"]
```

**BFF call:** `PATCH /bookings/:id/reschedule` — the BFF dispatches the `CUSTOMER` role to `reschedule-customer`; body `{ scheduledAt }` only. `GET /schedule/availability` for the slot list (with the kept picks and duration pinned — see the open questions).

**Resolved at `/story-discovery M23-S30` (2026-10-07):** the customer booking read carries a server-resolved `reschedule` block (kept picks, availability pins, effective window, `eligibleUntil`) — a backend/BFF change in the same story; the booking's own current window shows as unavailable in the slot list (public availability reads, same as the staff reschedule); the S33 window errors show in `15k`; the `BookingRescheduled` customer email exists. Details: `customer/prototypes/minha-conta/dev-notes.md` § Reagendar.

## Billing — tenant suspended (UC-121, built in M25-S31a)

> Added for the Billing milestone (`docs/USE_CASES.md` UC-121). The shipped flows above are unchanged; this describes how the same account pages behave while the tenant is `SUSPENDED`. **Status: built (M25-S31a).** The screens were drawn during the tenant-billing discovery and moved here as `16`, `16b` and `16c` (`14` and `15` were taken by the recurring-reservation and reschedule screens), then redrawn at M25-S31a as `16`, `16b`, `16f`, `16g` and `05b` (`16c` was dropped).

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Login(["Customer signs in (never blocked)"]) --> List["✅ /{slug}/my-account/bookings<br/>'Empresa inativa' badge on open rows, no 'Responder', entry rows hidden<br/>(16-agendamentos-empresa-inativa)"]
    Login --> Switch["✅ /switch-tenant<br/>'Empresa inativa' marker on a suspended tenant, still selectable<br/>(05b-trocar-empresa-inativa)"]
    List -->|"open row (APPROVED · PENDING · INFO_REQUESTED)"| Detail["✅ /{slug}/my-account/bookings/[id]<br/>'Empresa inativa' notice, no 'Reagendar', no info form<br/>(16b-detalhe-empresa-inativa)"]
    List -->|"history row"| Hist["✅ same route, read-only<br/>notice, no 'Fazer novo agendamento'<br/>(16g-detalhe-historico-empresa-inativa)"]
    List -->|"Cancelar link on an open future row"| Cancel["✅ .../bookings/[id]/cancel — unchanged"]
    Detail -->|"Cancelar agendamento"| Cancel
    List -->|"+ Novo (disabled)"| NewBlocked["✅ /{slug}/booking already renders UnavailablePage while suspended (M25-S25/S30) — no screen of its own"]
    Resch["Reschedule URL typed by hand"] -.-> Detail
    Loy["✅ /{slug}/my-account/loyalty"] --> LoyRO["read-only notice, balance and history visible<br/>(16f-fidelidade-somente-leitura)"]

        class Login,Cancel,NewBlocked,Loy,List,Switch,Detail,Hist,LoyRO existing
```

**Behaviour (decided 2026-11-16: the booking detail stays readable while suspended, so the existing pages and patterns are kept).** Open bookings (`PENDING`, `INFO_REQUESTED`, `APPROVED`) stay listed in the list's three real sections with a neutral "Empresa inativa" badge, lose "Responder" (the information response is refused) and still open the detail; history rows open the detail too. The detail is the page an operational tenant sees, with a neutral "Empresa inativa" notice above it and no "Reagendar", no information form and no "Fazer novo agendamento" (the booking page is the neutral "Página indisponível" while suspended, M25-S30); **cancelling a future booking is unchanged**: the same "Cancelar" link on the list row and on the detail, the same cancel page, the same `PATCH /bookings/:id/cancel` (Booking decides the record rules such as the cancellation deadline, `docs/USE_CASES.md` UC-121). "+ Novo" is rendered disabled; the "Reservas recorrentes" / "Meus avisos" entry rows disappear on their own, because their summary reads are refused while suspended and the list renders an entry row only when its summary is non-null; the reschedule URL typed by hand lands on the booking's detail. The loyalty page is read-only (`16f`): balance and history are visible under a short notice, earning and redemption are blocked. The account's tenant-switch list marks a suspended tenant "Empresa inativa" (`05b`). The badge is driven by `operational`, read from the customer-reduced `GET /v1/billing/access` for the current tenant (fail open: no answer shows no badge) and from the per-tenant `operational` flag on the customer tenant-switch list (`GET /customers/tenants`); no separate customer flag or route is added. The loyalty expiry clock keeps running while suspended, by decision (UC-121 O-L1, M25-S27); a reason-neutral email to customers with approved future bookings is UC-121's O-B1 (built, M25-S28). The "+ Novo" menu is a disabled button everywhere (topbar, Início, bookings list), and a typed URL to a recurring-reservation or availability-alert page returns the customer to the bookings list (their reads are refused). **A tenant without the `LOYALTY` feature** (a separate case from suspension): Início shows no points tile and no expiry strip, and the Fidelidade URL returns the customer to Início; the web never reads a billing denial (`BILLING_FEATURE_NOT_ENTITLED`, `BILLING_TENANT_SUSPENDED`) as a logged-out session, so the account always opens.

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/{slug}/my-account/bookings` | `BookingsList` / `BookingListItem` with the "Empresa inativa" badge (the `showInactiveNotice` capability, M25-S34) | M25-S31a | ✅ Done (M25-S31a) |
| `/{slug}/my-account/bookings/:id` | `BookingDetailPage` with the neutral notice and without reschedule, information form and new-booking link (the tenant's capabilities, M25-S34) | M25-S31a | ✅ Done (M25-S31a) |
| `/{slug}/my-account/bookings/:id/cancel` | `CancelConfirmPage`, unchanged | — | ✅ Existing |
| `/{slug}/my-account/bookings/:id/reschedule` (suspended) | redirects to the detail | M25-S31a | ✅ Done (M25-S31a) |
| `/{slug}/my-account/loyalty` (suspended) | `LoyaltyPage` read-only notice (`16f`) | M25-S31a | ✅ Done (M25-S31a) |
| `/switch-tenant` | `SwitchTenantClient` + `TenantOptionRow` "Empresa inativa" marker (`05b`) | M25-S31a | ✅ Done (M25-S31a) |
| `/{slug}/booking` (suspended) | none — `UnavailablePage` already renders (M25-S25/S30) | M25-S30 | ✅ Done |

| File | Screen | UC | Story | Status |
|---|---|---|---|---|
| `16-agendamentos-empresa-inativa.html` | Account list with the "Empresa inativa" badge on open rows, three sections, "+ Novo" disabled | UC-121 | M25-S31a | ✅ Criado (M25-S31a) |
| `16b-detalhe-empresa-inativa.html` | An open booking's detail while suspended: notice, no "Reagendar", "Cancelar agendamento" kept | UC-121 | M25-S31a | ✅ Criado (M25-S31a) |
| `16g-detalhe-historico-empresa-inativa.html` | A completed booking's detail while suspended: notice, no "Fazer novo agendamento" | UC-121 | M25-S31a | ✅ Criado (M25-S31a) |
| `16f-fidelidade-somente-leitura.html` | Loyalty read-only: notice, balance and history | UC-121 | M25-S31a | ✅ Criado (M25-S31a) |
| `05b-trocar-empresa-inativa.html` | Tenant-switch list with the "Empresa inativa" marker | UC-121 | M25-S31a | ✅ Criado (M25-S31a) |
| ~~`16c-novo-agendamento-bloqueado.html`~~, ~~`16d-cancelar-da-lista.html`~~, ~~`16e-reagendar-bloqueado.html`~~ | Superseded 2026-11-16: a suspended tenant's `/{slug}/booking` renders `UnavailablePage`, and the detail and the cancel page stay available, so no blocked-notice or list-row dialog is needed; files removed | UC-121 | M25-S31a | Removed |
| `17-erro-de-rota.html` | Erro ao carregar a conta: `my-account/error.tsx` como mensagem de página com "Tentar novamente" | — | TD57-S11 | ✅ Done (TD57-S11) |

---

## M24 — Multi-Vertical Scheduling, Cluster 4 extension (❓ Gap, not yet built)

> Promoted from `docs/discovery/multivertical-booking/prototype/minha-conta-turmas-journey.md` via `/discovery-to-milestone` — that file already reached implementation-grade rigor during discovery UX work, so this carries its content forward with canonical UC numbers substituted for `CAND-XX`. "Minha Conta" gains a third section — Turmas — alongside the existing Agendamentos and Fidelidade. Full implementation-handoff detail lives in `dev-notes.md`'s own ❓ GAP section — not duplicated here.

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    MinhaConta["/{slug}/my-account<br/>Minha Conta (real, shipped)"] -->|"Tab 'Turmas' (nav)"| MinhasTurmas["❓ GAP: /{slug}/my-account/classes<br/>Minhas Turmas (08-turmas-lista)"]
    MinhasTurmas -->|"Clica card ativo"| TurmaDetail
    MinhasTurmas -->|"Clica card em fila"| TurmaWaitlist["❓ GAP: mesma rota, status WAITLISTED/PROMOTION_PENDING<br/>Fila/oferta (09b-turma-detail-waitlist)"]
    MinhasTurmas -->|"'Ver agenda de turmas'"| Catalog["❓ GAP: /{slug}/classes<br/>(journey: reservar-aula.md)"]

    TurmaDetail["❓ GAP: /{slug}/my-account/classes/[enrollmentId]<br/>Detalhe (09-turma-detail)"] -->|"tipo série"| TurmaSerieDetail["❓ GAP: mesma rota, variante série<br/>(09c-turma-detail-serie)"]
    TurmaDetail -->|"'Pular' (sessão futura)"| PularSessao
    TurmaDetail -->|"'Cancelar matrícula'"| CancelarMatricula

    TurmaWaitlist -.->|"e-mail: oferta de vaga<br/>(aceite explícito)"| Promovida["❓ GAP: oferta com prazo no detalhe<br/>(09d-turma-detail-promovida / 12-waitlist-offer)"]
    Promovida --> TurmaDetail

    PularSessao["❓ GAP: .../skip<br/>Pular sessão (10-pular-sessao)"] -->|"Confirma"| PularOk(("PATCH /v1/recurring-enrollments/:id/occurrences/:sessionId"))
    PularOk -->|"200"| PularConfirmado["❓ GAP: mesma rota, sucesso<br/>(10b-pular-sessao-confirmado)"]
    PularOk -->|"422 janela / erro rede/5xx"| PularErro["❓ GAP: mesma rota, erro<br/>(10c-pular-sessao-erro)"]

    CancelarMatricula["❓ GAP: .../cancel<br/>Cancelar matrícula (11-cancelar-matricula)"] -->|"Confirma"| CancelMatriculaCall(("POST /v1/recurring-enrollments/:id/cancel"))
    CancelMatriculaCall -->|"200"| MinhasTurmas
    CancelMatriculaCall -->|"erro rede/5xx"| CancelMatriculaErro["❓ GAP: mesma rota, erro<br/>(11b-cancelar-matricula-erro)"]
```

**BFF calls (new endpoints — see `docs/API_CONTRACTS.md` § Classes & Sessions; the two `GET /v1/enrollments` routes are not in that document, contract to confirm in M24-S18. The handoff comments in the old prototype pages still name `/v1/enrollments` routes for other calls too: `docs/API_CONTRACTS.md` wins):**
```
GET /v1/enrollments?status=CONFIRMED,WAITLISTED,PROMOTION_PENDING   -- Minhas Turmas list (composed from RecurringEnrollment + ClassSessionBooking)
GET /v1/enrollments/:id                                              -- detail, ownership enforced (404 if customerId != JWT.sub)
PATCH /v1/recurring-enrollments/:id/occurrences/:sessionId            -- skip (UC-094)
POST /v1/recurring-enrollments/:id/occurrences/:sessionId/reschedule  -- reposição (UC-102)
POST /v1/recurring-enrollments/:id/cancel                             -- UC-095
POST /v1/class-session-bookings/:id/waitlist-offer/accept|decline     -- UC-091's offer response
```

**Open questions / gaps:**
- [ ] Stories for this extension live in `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md`; each still begins with `/story-discovery`.
- [x] **Waitlist promotion:** explicit `PROMOTION_PENDING` offer with accept/decline/expiry — resolved, see `docs/DOMAIN_MODEL.md` § `ClassSessionBooking`.
- [x] **Skip-session minimum-notice window:** dedicated `classSkipWindowHours`, separate from `classCancellationWindowHours` — resolved, UC-094 A3, `docs/TENANTS_SETTINGS_SCHEMA.md`.
- [ ] Reposição (UC-102) needs its own prototype pass beyond `10-pular-sessao.html`'s existing "reagendar" link — the discovery's own `customer-04d-reagendada.html` screen was discovery-stage only, not relocated at implementation-grade rigor; the implementing story should design this properly rather than treating that screen as a shortcut.
- [x] **Promotion offer deadline:** returned by the backend as `offerExpiresAt`; the client does not derive offer state from a local 24-hour calculation.
- [x] **The canonical persistence/domain names are `Service`, `ClassScheduleTemplate`, `ClassSessionBooking`, and `RecurringEnrollment`.** `ClassType`/`Enrollment` are BFF read-model labels only, never aggregates.

## M23 — Multi-Vertical Scheduling, Cluster 3 extension (recurring reservations ✅ built; availability alerts management ✅ built by M23-S43)

> Promoted from `docs/discovery/multivertical-booking/`. "Minha Conta" gains two new sections: a standing recurring-reservation area (UC-070 — **creating** a schedule and **managing** it) and "Meus avisos" — the manager of the customer's availability alerts (UC-076, `M23-S43`). Alert **creation** is not here: it is a page of the booking flow (UC-072, `M23-S31`, `customer/book-a-service.md` § Availability alert page). Full implementation-handoff detail lives in `dev-notes.md`'s own built M23 sections — not duplicated here.
>
> The creation flow (`13`–`13e`, `14`, `14b`, and the re-shelled `06b`/`06c`, plus the proposed `06d`) was added on 2026-09-29 as a deliberately simple first pass, all inside the same account shell `08-turmas-lista.html` uses (Vitta Studio tenant, Agendamentos tab active). Before that, only the post-creation screens existed — nothing collected the pattern itself. Every choice below is a default to be rechecked at story discovery.

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    Agendamentos["/{slug}/my-account/bookings<br/>Agendamentos (real, shipped)"] -->|"Card 'Meus avisos'"| Avisos["/{slug}/my-account/alerts<br/>Meus avisos (07 / 07b–07d)"]
    Avisos -->|"Toca um aviso"| AvisoDetalhe[".../alerts/[id]<br/>Detalhe (07f / 07g histórico)"]
    AvisoDetalhe -->|"'Cancelar aviso' (ativo)"| AvisoCancelar[".../alerts/[id]/cancel<br/>Confirmação (07h / 07i erro)"]
    Agendamentos -->|"Card 'Reservas recorrentes'"| Lista["/{slug}/my-account/recurring-schedules<br/>Lista (14-recorrentes-lista / 14b vazia)"]
    Lista -->|"topbar '+ Novo ▾' → 'Reserva recorrente' (any my-account screen; mobile: the same menu in the page)"| Padrao[".../recurring-schedules/new<br/>Padrão (13-nova-recorrencia)"]
    Lista -->|"'Renovar' (encerrada ou terminando) ou link do e-mail de aviso"| Renovar[".../recurring-schedules/new?renewFrom=id<br/>Pré-preenchido (13f-renovar-recorrencia)"]
    Renovar -->|"'Revisar'"| Revisar
    Lista -->|"Clica em uma encerrada ou cancelada"| Terminal[".../recurring-schedules/[id] (status terminal)<br/>Somente leitura + Renovar (06h; o link "Nova reserva" desenhado ali ainda não existe)"]
    Lista -->|"Clica em uma reserva"| Gerenciar[".../recurring-schedules/[id]<br/>Detalhe + painel de ações (06-reserva-recorrente)"]
    Gerenciar -->|"'Encerrar recorrência'"| Encerrar[".../recurring-schedules/[id]/end<br/>Confirmação (06g-encerrar-recorrencia)"]
    Encerrar -->|"Confirma"| Lista
    Gerenciar -->|"'Pular esta ocorrência'"| PularOcc["Cancelar a reserva da ocorrência<br/>(03-cancel-confirm; recusa fora do prazo = 03b)"]
    Gerenciar -->|"'Reagendar esta ocorrência'"| ReagOcc["Reagendar a reserva da ocorrência<br/>(15-reagendar, M23-S30; recusa = 15j)"]

    Padrao -->|"'Revisar' (um pacote pede uma escolha por requisito: 13h)"| Revisar["mesma rota, passo 2<br/>Revisar (13b-nova-recorrencia-revisar; pacote: 13b#pacote)"]
    Padrao -.->|"Built TD72-S7: dois requisitos do mesmo tipo (13i)"| RevisarT["mesma rota, passo 2<br/>Revisar (13j-new-recurrence-review-two-equipment)"]:::existing
    Padrao -->|"validação 400"| ErroForm["mesma rota, erro<br/>(13e-nova-recorrencia-erro)"]
    Revisar -->|"'Confirmar recorrência'"| Envio(("POST /recurring-booking-schedules"))

    Envio -->|"201 ACTIVE"| Sucesso["mesma rota, sucesso<br/>(13c-nova-recorrencia-sucesso)"]
    Envio -->|"201 PENDING_APPROVAL"| Analise["mesma rota, em análise<br/>(06c-recorrente-em-analise)"]
    Envio -->|"409 conflito de ocupação"| Conflito["mesma rota, erro<br/>(06b-reserva-recorrente-erro)"]
    Envio -->|"409 fora do horário / dia fechado<br/>(decidido em M23-S18: recusa na criação)"| ConflitoHorario["mesma rota, erro<br/>(06d-reserva-recorrente-erro-horario)"]
    Envio -->|"409 limite de recorrências ativas"| Limite["mesma rota, erro<br/>(13d-nova-recorrencia-limite)"]
    Envio -->|"erro rede/5xx"| ErroForm

    Sucesso --> Gerenciar
    Analise --> Lista
    Conflito -->|"'Alterar padrão'"| Padrao
    ConflitoHorario -->|"'Alterar padrão'"| Padrao
    Limite --> Lista
    ErroForm -->|"'Tentar novamente'"| Padrao
```

**BFF calls (existing endpoints — see `docs/API_CONTRACTS.md` § Recurring Private Reservation Schedules):**
```
POST  /recurring-booking-schedules        -- create (UC-070) → 201 { id, status, approvalHoldExpiresAt } | 409 | 422
GET   /recurring-booking-schedules        -- list (own schedules; CUSTOMER sees only theirs)
GET   /bookings?recurringScheduleId=<id>  -- a schedule's occurrences are bookings (M23-S08)
PATCH /bookings/:id/cancel                -- skip one occurrence = cancel its booking (cancellation window applies)
PATCH /bookings/:id/reschedule            -- reschedule one occurrence (reschedule window applies)
POST  /recurring-booking-schedules/:id/end       -- end early (the `…/pause` route was removed by `M23-S20`)
```

### Availability alerts — management only (UC-076)

"Meus avisos" (`07`) lists the customer's alerts (active first, then notified / expired history; a cancelled alert is gone), and opens an alert's detail page, from whose action pane an active one is cancelled through a confirmation page (the same detail → cancel pattern as a booking; editing is not in the UI yet — the API supports it, a customer who wants different criteria cancels and creates a new alert). There is **no create button**: an alert is created from the booking flow's calendar step, on a page of that flow in the tenant's branding (`customer/book-a-service.md` § Availability alert page, screens `book-a-service/16*`). When the 10-alert cap is hit, that page links here so the customer can cancel one.

**Open questions / gaps:**
- [x] Stories exist: `M23-S12` (recurring reservations: list, detail, end, and the Agendamentos entry), `M23-S43` (availability alerts: list, detail, cancel), `M23-S42` (the service name and the by-id reads), `M23-S31` (alert creation — in the booking flow, see `customer/book-a-service.md`), `M23-S17` (creation flow, this prototype's `13*`/`06b`/`06c`), `M23-S18` (the shared hours-and-closures check and the single `409` occurrence-list payload — backend, and it lands before `M23-S05`; `06d` is now the chosen UI for it, built in `M23-S17`). Each still begins with `/story-discovery`.
- [x] **Schedule detail variants (audit 2026-10-09, drawn 2026-10-09):** `06` is the active schedule; `06h` is the `ENDED`/`CANCELLED` read-only detail (the ended pane has "Renovar" and "Nova reserva recorrente", the cancelled one only the latter — same shape as a completed booking's "Fazer novo agendamento" pane); a `PENDING_APPROVAL` schedule opens `06c`, rendered right after creation by `M23-S17` and from the list by `M23-S12` (one component).
- [x] **Entry point (decided 2026-10-10 at M23-S17's `/story-discovery`, built by it):** the menu's second item is "Reserva recorrente"; on mobile the menu sits in the page header beside the title (Início, Agendamentos incl. its empty state, the recurring list). Originally drawn as: a "Reservas recorrentes" link on the Agendamentos page leading to `14`. **Creating** is the shared topbar "+ Novo ▾" menu (decided 2026-10-09): "Agendamento" (the one-off booking, as before) and "Reserva recorrente" (→ `13`), the same shape as the staff Agenda's "+ Novo" menu; `CustomerTopbar` renders it on every my-account screen, on mobile the same menu sits in the page (`01` body, `14` header). The list page has no create button of its own; the empty state (`14b`) keeps its call to action. Alternatives to recheck: a "repetir toda semana" option inside the one-off booking flow, or an entry on the service page. Nav placement (a new top-level tab vs. folded into Agendamentos) is the same open UI decision as before.
- [x] **Conflict screen content:** `06b` shows the conflicting occurrences, which the API returns since `M23-S18` — one payload, `conflicts: [{ occurrenceStart, reason }]` with `reason` `OCCUPIED` / `CLOSED` / `OUTSIDE_HOURS` — and `M23-S17` only renders it. Suggesting an alternative resource, which the original discovery prototype showed, is a much bigger feature and is **not** drawn here.
- [x] **Duration:** drawn as read-only, defined by the service. A `durationPolicy = CUSTOMER_SELECTED` service is not offered for a recurring reservation (`features/booking/model/recurring-service-eligibility.ts` and the `recurrence-shape` blockers), so no variable-duration control is needed.
- [x] **Staff creating on a customer's behalf** (allowed by UC-070) is a dashboard surface, not part of this customer journey; it is prototyped in `staff/prototypes/agenda/09`, `09b` and `09c` (`staff/agenda.md`).
- [x] **Hours and closures (`06d`) — decided 2026-09-29 in `M23-S18`'s discovery:** creation rejects the whole request with a `409` listing every affected occurrence and why (`OCCUPIED` / `CLOSED` / `OUTSIDE_HOURS`, merged into one list). Because occupancy and hours reasons arrive in one payload, `06b` and `06d` are **one** component with a reason label per row (`M23-S17`); the two prototype files show its two data shapes.
- [x] **Fixed term — decided 2026-09-29; the prototypes were updated in the same-day prototype pass (`13`, `13b`, `13c`, `13e`, `06`, `06b`, `06c`, `06d`, `14`, `14b`, new `13f`):** a recurring schedule always has an end date, chosen by the customer up to the service's maximum term (90 days by default); every occurrence is checked at creation and created once (immediately, or on staff approval). There is no rolling generation and no open-ended schedule, the screens now show: `13`/`13b` (an end-date field with a "máx. N dias" hint; "sem data final" copy removed), `13c` ("geradas… até 90 dias à frente" and "pode levar alguns minutos" no longer true — the whole term appears immediately), `13e` (states for a missing and an over-cap end date), `06`/`06b`/`06d` (the "geradas até 90 dias" copy), and `14`/`14b` (each row's term "até dd/mm", and an "Encerrada" badge for `ENDED`).
- [x] **Pause is removed (prototype `06` and `14` no longer draw it):** with every occurrence already a booking, pausing has no effect and nothing can resume it; `M23-S20` deleted the endpoint (the Pause sheet was removed from prototype `06`). Skipping one occurrence and ending the schedule stay.
- [x] **Renewal (built for ended schedules in `M23-S22`; the running-schedule "Renovar" shipped in `M23-S41` and the email in `M23-S21` — see the next item):** a customer who wants to continue after the term creates a new schedule. `M23-S21` sends the reminder email; `M23-S22` adds the "Renovar" button on the list (`14`) and the pre-filled form (`13`, opened by `?renewFrom=<id>`); the POST carries `renewsScheduleId` (the schedule being renewed) with the same service, weekdays, time and duration and a `startsOn` no later than the old `endsOn` + 1 day, which is what exempts it from the minimum-notice and maximum-days checks (`M23-S35`; a request that does not qualify is simply treated as a new schedule). `Começa em` stays editable (minimum today), and the form skips its own minimum-notice/maximum-days check in renewal mode, leaving it to the backend (decided at `M23-S22` discovery, 2026-10-10). `M23-S22` ships "Renovar" on `ENDED` schedules only; the `ACTIVE`-about-to-end "Renovar" (`14`, `06`) moves to `M23-S41`, behind `M23-S21`'s `renewable` flag. The button on `14` and the pre-filled form with its "Renovando sua reserva de …" banner and not-found notice (`13f`) are prototyped; the reminder email (`M23-S21`) has no screen. The "Renovar" visibility rule on an `ACTIVE` schedule is the `renewable` flag from `M23-S21`; recheck it at `/story-discovery M23-S22`.
- [x] **"Renovar" on a running schedule about to end, and the reminder email (`M23-S41`, `M23-S21`):** built — they need `M23-S21`'s `renewable` flag on the list item (`14`, `06`, the Início card) and its email, which links to the same `?renewFrom=` URL `M23-S22` shipped.
- [x] **The form offers the default shape (no requirement, or a stored `NONE` location row), a service with one explicit resource requirement and, since TD49 Story 2, a bundle (several requirements, none with quantity above 1 or legs).** The API has accepted a bundle since TD49 Story 0; the form draws it in `13h` (one pick group per `CUSTOMER_CHOICE` requirement, the automatic requirement as an info line) and `13b#pacote`. The customer's list and detail do not show resources (they never did), and a conflict keeps the standard `06b` message with the dates.
- [x] `06`'s production route was proposed as `/my-account/recurring-reservations/[id]`; the built route is `/my-account/recurring-schedules/[id]` (`M23-S12`). A creation has no id, so `06b`/`06c` are states of the `new` route, not of `[id]`.

### Detalhe completo do agendamento (auditoria de 2026-10-15)

O detalhe entregue (`BookingDetailMain.tsx` do cliente) mostra data e horário, serviços, resumo da conclusão, observações, sua resposta e fotos; os cartões abaixo, entregues em M23-S47 e renderizados por `CustomerBookingExtras`, vêm desenhados em `02`, `02b`, `02c`, `02f`, `02g` e `02h`: **Recursos reservados** (o que o cliente escolheu e o que foi atribuído; "Do conjunto" para um conjunto sem item), **Trajeto** (um passo numerado por trecho: nome, horário e todos os recursos do trecho), **Participantes**, **Suas respostas** (o formulário que o próprio cliente preencheu e o aceite do termo, só leitura), **Endereços** (a retirada) e **Origem** (liga à página da recorrência, `06`, quando o agendamento é uma ocorrência). Nunca aparecem as notas internas, "Criado por" nem o motivo interno de um não comparecimento. `CustomerBookingDetailResponse` agora traz esses campos (nomes de recursos, trajeto, participantes, respostas do formulário, endereço de retirada ou `recurringScheduleId`): foi trabalho de backend + BFF + web (M23-S47, entregue em dois PRs), junto com o detalhe da equipe (`staff/agenda.md`, "Full booking detail"). **Cancelado e recusado (adicionado 2026-10-16):** o cliente já abre esses detalhes hoje (o Histórico lista `CANCELLED` e `REJECTED` e toda linha leva ao detalhe), e a página não tinha ramo para eles: sem painel de ações e sem dizer quem cancelou, quando ou por quê (construído no M23-S47: faixa, cartão e painel). `02g` e `02h` desenham esses dois estados. Quem cancelou aparece só como "Você" (o `cancelledBy` é o próprio cliente) ou "O estabelecimento" — nunca o nome nem o id de quem da equipe cancelou ou recusou. O motivo de cancelamento é o registrado na hora (do cliente ou da equipe); o motivo de recusa é o que o estabelecimento escreveu ao recusar. Recursos e a ordem do trajeto continuam aparecendo (vêm do último registro de atribuição de cada vaga, que a liberação não apaga); os horários dos trechos não, porque só existem na reserva do recurso, que o cancelamento e a recusa liberam. Um concluído ou não compareceu mostra os horários dos trechos até a limpeza de 90 dias após o fim.

Texto antigo em `02b`: "Horário a confirmar após aprovação" não vale mais — o agendamento sempre tem horário.

## TD57 — Feedback inline e painel de ações (✅ Done, `TD57-S11`)

Cross-cutting pattern, source of truth `archive/td/TD57-INLINE-FEEDBACK-AND-ACTION-PANE-PATTERN.md` and `manager/feedback-pane.md`. `TD57-S11` migrates every customer screen that shows an error or success message: the message moves to a card under the buttons inside the action pane (page-level load failures get a retry), the offending field is marked, the title and intro sit inside the first card, and every control sits in a card. `03c`/`03d` are the reference; the other pane screens (booking detail and info form, reschedule, end schedule, schedule detail, new-recurring outcomes, alert detail and cancel) and the page-level ones (alerts list error, route error, switch tenant, information-completion modal) are migrated in place. Decided 2026-11-02: customer panes adopt the shared fixed bottom bar (`bottom-0`; these drill-down routes hide the customer bottom nav). Informational banners (points earned, renewal, no-show and ended notices) stay as page content.

**Migrated in place (2026-11-02):** `02`, `02b`, `02c`, `02d`, `02e`, `02f`, `02g`, `02h`, `03`, `03b`, `03c`, `03d`, `05` (+ load and switch failure states), `06`, `06b`, `06c`, `06d`, `06e`, `06f`, `06g` (+ failure state), `06h`, `07d`, `07f`, `07g`, `07h`, `07i`, `13c`, `13d`, `15`–`15k`; new `17`. All link `shared/customer-shell.css` (Ikaro tokens, no `--ba-*`). **Migrated in TD57-S14 (2026-11-03):** `13`, `13e`, `13f`, `13h` (message placement, field marks, heading inside the first card); `13b` and `13g` audited and left as they are. **Not drawn yet:** the information-completion modal (no prototype exists for it).
