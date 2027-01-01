# GUEST — Book a Class (Trial/Drop-In)

**Actor(s):** GUEST  
**Goal:** Anonymous visitor browses a tenant's class agenda, verifies email, and requests a trial/drop-in seat without creating an account. A visitor who signs in on the way continues as a customer, with or without a contract  
**UCs covered:** UC-085 (browse), UC-086 (contract customer), UC-087 (pay-per-class customer), UC-088 (verified guest books multiple named units in one action), UC-090 (waitlist boundary), UC-097 (e-mail verification and request)  
<!-- journey:status:start -->
**Status:** Draft — M24 Cluster 4. Stories: M24-S19, M24-S20
<!-- journey:status:end -->

> Promoted from `docs/discovery/multivertical-booking/multivertical-booking_USECASES.md` (CAND-21, 24 A3, 33) via `/discovery-to-milestone`. Parallel to `guest/book-a-service.md` (appointment booking) — this is the SESSION-family equivalent for an anonymous visitor. See `docs/DOMAIN_MODEL.md` § `ClassSessionBooking`.

## Flow

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3

    Hotsite(["Hotsite /{slug}"]) --> Agenda["❓ GAP: agenda de turmas<br/>(01, 01a, 01b, 01c)"]
    Agenda -->|"Sessão com vaga"| Access["❓ GAP: reserva de vaga, visitante<br/>(02, 02a, 02a2)"]
    Agenda -->|"Sessão lotada, visitante"| Login["❓ GAP: precisa entrar<br/>(03c)"]
    Login -->|"entra"| Confirm["❓ GAP: confirmar fila, com contrato<br/>(03e)"]
    Confirm --> Waitlist["❓ GAP: na fila, uma vaga<br/>(03)"]
    Confirm -->|"sem contrato"| ConfirmPay["❓ GAP: confirmar fila, avulsa<br/>(03f)"]
    ConfirmPay --> Waitlist
    Confirm -->|"sem contrato nem avulsa"| NoWaitlist["❓ GAP: fila indisponível<br/>(03g)"]
    Waitlist -.->|"já inscrito"| Duplicate["❓ GAP: erro<br/>(03b)"]
    Duplicate -->|"ver minha entrada"| Waitlist
    Access -->|"Sou cliente"| SignIn["❓ GAP: entrar<br/>(02f)"]
    SignIn --> Contract["❓ GAP: com contrato<br/>(02b2)"]
    Access -->|"serviço sem visitantes"| MembersOnly["❓ GAP: só para clientes<br/>(02f2)"]
    MembersOnly --> Contract
    MembersOnly -->|"sem contrato"| Required["❓ GAP: precisa de contrato<br/>(02b8)"]
    Contract -->|"lotou ao confirmar"| MemberFilled["❓ GAP: turma lotou<br/>(02b7)"]
    Contract --> ContractConfirmed["❓ GAP: confirmada<br/>(02b6)"]
    SignIn -->|"sem contrato"| PayPerClass["❓ GAP: aula avulsa<br/>(02b3)"]
    PayPerClass -->|"no limite ou acima"| Received["❓ GAP: aguardando a equipe<br/>(02b4)"]
    PayPerClass -->|"abaixo do limite"| MemberConfirmed["❓ GAP: confirmada<br/>(02b5)"]

    Access -->|"Envia e-mail para verificação"| Verify["❓ GAP: link enviado<br/>(02b)"]
    Verify -->|"não convidados + pedidos ≤ trialSlots"| Confirmed["❓ GAP: confirmada<br/>(02c)"]
    Verify -->|"cabe na turma, mas passa do trialSlots"| Pending["❓ GAP: aguardando aprovação<br/>(02c2)"]
    Verify -->|"token expirado"| Expired["❓ GAP: link expirado<br/>(02d)"]
    Verify -->|"lotou durante a verificação"| Filled["❓ GAP: turma lotou<br/>(02e)"]
    Filled -->|"entra"| FilledConfirm["❓ GAP: confirmar fila da turma que lotou<br/>(03h)"]
    FilledConfirm --> FilledWaitlist["❓ GAP: fila da turma que lotou<br/>(03d)"]
    PayPerClass -->|"turma lotou"| PayFilled["❓ GAP: lotou ao confirmar avulsa<br/>(02b9)"]
    PayFilled -->|"entra"| FilledWaitlist
    FilledConfirm -->|"sem contrato"| FilledPay["❓ GAP: confirmar avulsa<br/>(03i)"]
    FilledPay --> FilledWaitlist
    FilledConfirm -->|"sem contrato nem avulsa"| FilledNone["❓ GAP: fila indisponível<br/>(03j)"]
    MemberFilled -->|"entrar na fila"| FilledWaitlist
    Expired -->|"recomeça"| Agenda

    class Hotsite existing
```

## Pages referenced

<!-- journey:pages:start -->
| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/{slug}/classes/agenda` | `GuestClassAgendaPage` | M24-S19 | ❓ GAP |
| `/{slug}/classes/agenda/[sessionId]/access` | `GuestClassAccessFlow` (+ `GuestClassVerificationPending` for the e-mail verification landing state) | M24-S19 | ❓ GAP |
| `/{slug}/classes/agenda/[sessionId]/waitlist` | `GuestClassWaitlistStatus` | M24-S19 | ❓ GAP |
<!-- journey:pages:end -->

## BFF calls in this flow

| Call | When | Roles |
|---|---|---|
| `GET /v1/class-sessions?serviceId=&from=` | Agenda de turmas (UC-085) | Guest |
| `POST /v1/class-session-bookings/guest-verification` | Envia e-mail de verificação (UC-097 step 1) | Guest |
| `POST /v1/class-session-bookings/guest-verification/:token/confirm` | Confirma e-mail (UC-097 step 2–3) | Guest |
| `POST /v1/class-session-bookings` | Cliente logado confirma ou pede a vaga (UC-086, UC-087) | Customer only |
| `POST /v1/class-sessions/:id/waitlist` | Entrar na fila — requer autenticação (UC-090 A3) | Customer only |

Full request/response shapes: `docs/API_CONTRACTS.md` § Classes & Sessions.

## Prototype

Folder: `prototypes/guest/book-a-class/`, generated from the real components by `pnpm design-system:screens` (screen definitions in `apps/web/design-system/spec-screens/journeys/`). Never edit a generated page.

<!-- journey:prototype:start -->
| File | Screen | UC | Status |
|---|---|---|---|
| `index.html` | Navigation hub + dry-run checklist | — | ❓ GAP |
| `01-class-agenda.html` | Agenda por dia, com turma lotada | UC-085 | ❓ GAP |
| `01a-class-agenda-loading.html` | Agenda carregando | UC-085 | ❓ GAP |
| `01b-class-agenda-empty.html` | Sem aulas nos próximos dias | UC-085 A1 | ❓ GAP |
| `01c-class-agenda-error.html` | Falha ao carregar a agenda | UC-085 | ❓ GAP |
| `02-class-access.html` | Visitante, grupo de 2 pessoas | UC-088/097 | ❓ GAP |
| `02a-class-access-invalid.html` | Visitante solo com e-mail inválido, primeira aula gratuita | UC-097 | ❓ GAP |
| `02a2-class-access-submitting.html` | Enviando o link de verificação | UC-097 | ❓ GAP |
| `02f-class-access-sign-in.html` | Visitante escolhe entrar na conta | UC-086 | ❓ GAP |
| `02f2-class-access-members-only.html` | Serviço sem acesso de visitante | UC-087 A1 | ❓ GAP |
| `02b-verification-sent.html` | E-mail de verificação enviado | UC-097 step 1 | ❓ GAP |
| `02b2-class-access-contract.html` | Cliente com contrato confirma a vaga | UC-086 | ❓ GAP |
| `02b3-class-access-pay-per-class.html` | Cliente sem contrato pede aula avulsa | UC-087 | ❓ GAP |
| `02b4-pay-per-class-received.html` | Pedido de aula avulsa no limite, aguardando aprovação | UC-087 | ❓ GAP |
| `02b5-pay-per-class-confirmed.html` | Pedido abaixo do limite, confirmado | UC-087 | ❓ GAP |
| `02b6-contract-confirmed.html` | Cliente com contrato, vaga confirmada | UC-086 | ❓ GAP |
| `02b7-contract-session-filled.html` | Turma lotou enquanto o cliente confirmava | UC-086 A1 | ❓ GAP |
| `02b8-class-access-contract-required.html` | Cliente sem contrato e sem aula avulsa | UC-087 A1 | ❓ GAP |
| `02b9-pay-per-class-session-filled.html` | A última vaga saiu enquanto o cliente sem contrato confirmava | UC-087 A2 | ❓ GAP |
| `02c-guest-verified.html` | Link verificado, vagas confirmadas | UC-097 step 3 | ❓ GAP |
| `02c2-guest-pending-approval.html` | Link verificado, aguardando a equipe | UC-097 step 3 | ❓ GAP |
| `02d-guest-verification-expired.html` | Link de verificação expirado | UC-097 A1 | ❓ GAP |
| `02e-guest-session-filled.html` | Turma lotou durante a verificação | UC-097 A3 | ❓ GAP |
| `03-waitlist.html` | Cliente na fila, uma vaga | UC-090 | ❓ GAP |
| `03b-waitlist-error.html` | Segunda entrada na mesma turma | UC-090 A1 | ❓ GAP |
| `03c-waitlist-login-required.html` | Visitante precisa entrar para usar a fila | UC-090 A3 | ❓ GAP |
| `03d-waitlist-filled-session.html` | Entrada na fila da turma que lotou durante a verificação | UC-097 | ❓ GAP |
| `03e-waitlist-confirm.html` | Cliente com contrato confirma a entrada na fila | UC-090 | ❓ GAP |
| `03f-waitlist-confirm-pay-per-class.html` | Cliente sem contrato entra na fila como aula avulsa | UC-090 | ❓ GAP |
| `03g-waitlist-unavailable.html` | Sem contrato e sem aula avulsa | UC-090 A2 | ❓ GAP |
| `03h-waitlist-confirm-filled-session.html` | Confirmação da fila depois que a turma lotou na verificação | UC-097 A3 / UC-090 | ❓ GAP |
| `03i-waitlist-confirm-pay-per-class-filled-session.html` | Mesma confirmação, sem contrato | UC-097 A3 / UC-090 | ❓ GAP |
| `03j-waitlist-unavailable-filled-session.html` | Sem contrato e sem aula avulsa, depois que a turma lotou | UC-097 A3 / UC-090 A2 | ❓ GAP |
<!-- journey:prototype:end -->

**Not relocated, superseded reference only:** `public-02-class-session-picker.html` — superseded by agenda-first `01-class-agenda.html`; must not be presented as a parallel public route (`docs/discovery/multivertical-booking/prototype/ROUTE_MAP.md`).

**Removed:** the business profile screen (`04-business-profile.html`). No use case or story covers it, and the tenant's hotsite already shows that information.

## Screen notes

- **Access screen** — one screen with three ways in: an anonymous guest (e-mail verification), an authenticated customer without a contract (UC-087, no verification step) and an authenticated customer with a contract (UC-086). The implementing story confirms one screen handles all three, or splits it.
- **E-mail verification** — the token needs a real landing state, an expired state with restart (UC-097 A1), and a state for a session that filled while the guest was verifying (UC-097 A3).
- **Waitlist** — a guest cannot join a waitlist: the screen explains it and routes to sign in or account creation (UC-090 A3). One seat per authenticated customer (UC-090).
- **Group bookings** — the quantity is capped by the remaining capacity, a group pays in person and the free first class applies to a solo guest only (UC-088).

## Open questions / gaps

- [x] The customer's waitlist offer page (`minha-conta/12-waitlist-offer.html`) now offers one seat, as UC-090 requires (2027-01-01). The waitlist screens do not link to it until that journey is migrated.
- [ ] Visual review at `M24-S19` discovery: these screens fix the flow, states and copy, not the final look. Review there the faint outline of the secondary button, the single full-width buttons, the link list under an outcome and the spacing of the status icon.
- [ ] Stories exist: `M24-S19` (Guest Book-a-Class frontend), `M24-S20` (class entry point) — each still begins with `/story-discovery`.
