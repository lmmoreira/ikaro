# CUSTOMER — Reservar Aula (Turmas)

**Actor(s):** CUSTOMER  
**Goal:** Authenticated customer with an active class-access contract (or a service-permitted pay-per-class path) browses the class catalog and enrolls in a new class — a one-off drop-in session or a standing recurring series  
**UCs covered:** UC-085, UC-086, UC-087, UC-090, UC-093 (`docs/USE_CASES.md`)  
**Status:** ❓ Gap — M24, Multi-Vertical Scheduling, Cluster 4 (Classes/Sessions). Stories: `M24-S17` (Reservar Aula frontend), `M24-S18` (Minha Conta class extension).

> Promoted from `docs/discovery/multivertical-booking/prototype/reservar-aula-journey.md` via `/discovery-to-milestone` — that file already reached implementation-grade rigor (route tables, BFF contracts, GAP tags) during discovery UX work, so this promotion carries its content forward with canonical UC numbers substituted for `CAND-XX`, rather than redrafting from scratch. Complements `minha-conta.md`'s Turmas section, which covers managing an *existing* enrollment (skip a session, cancel, watch a waitlist, respond to a waitlist offer). This journey is the "before" — creating a new one.

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Dashboard(["customer-dashboard<br/>'Novo → Reservar aula'"]) --> AuthGuard{"Logado como CUSTOMER?"}
    AuthGuard -- "não" --> Login["/{slug}/login?returnTo=/{slug}/classes"]
    AuthGuard -- "sim" --> Catalog["❓ GAP: /{slug}/classes<br/>Catálogo de aulas (01-lista-aulas)"]

    Catalog -->|"Clica numa aula"| TypeCheck{"allowsDropIn E allowsSeries?"}
    TypeCheck -- "ambos" --> TipoReserva["❓ GAP: .../book<br/>Escolher tipo (00-tipo-reserva)"]
    TypeCheck -- "só avulsa" --> DropIn
    TypeCheck -- "só série" --> SerieDias

    TipoReserva -->|"Avulsa"| DropIn["❓ GAP: .../book/drop-in<br/>Sessões disponíveis (02-dropin)"]
    TipoReserva -->|"Série"| SerieDias["❓ GAP: .../book/series<br/>Montar série (03b-serie-dias)"]

    DropIn -->|"Sessão com vaga"| DropConfirm["❓ GAP: .../book/drop-in/confirm<br/>Confirmar (03-dropin-confirmar)"]
    DropIn -->|"Sessão lotada"| DropLotada["❓ GAP: mesma rota, estado lotada<br/>Entrar na fila (02b-dropin-lotada)"]
    DropLotada -->|"Confirma entrada na fila"| DropConfirm

    SerieDias -->|"Slots + data de início escolhidos"| SerieConfirm["❓ GAP: .../book/series/confirm<br/>Confirmar série (04-serie-confirmar)"]

    DropConfirm --> PostBooking(("POST /v1/class-session-bookings<br/>UC-086/087"))
    SerieConfirm --> PostEnrollSerie(("POST /v1/recurring-enrollments<br/>UC-093"))

    PostBooking -->|"status: CONFIRMED"| Success["❓ GAP: .../book/success<br/>Vaga confirmada (05-success-ativo)"]
    PostBooking -->|"status: WAITLISTED / PROMOTION_PENDING"| Waitlist["❓ GAP: mesma rota<br/>Na fila/oferta (05b-success-waitlist)"]
    PostEnrollSerie -->|"status: ACTIVE"| Success
    PostEnrollSerie -->|"status: WAITLISTED / PROMOTION_PENDING"| Waitlist

    Success -->|"'Ver minhas turmas'"| MinhasTurmas["❓ GAP: /{slug}/my-account/classes<br/>Minhas Turmas (journey: minha-conta.md)"]
    Waitlist -->|"'Ver minhas turmas'"| MinhasTurmas

    class Login existing
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/{slug}/login?returnTo=/{slug}/classes` | existing login page (reads the optional `returnTo` param, added by M20-S09 — `app/[slug]/login/page.tsx`) | M03 | ✅ Existente |
| `/{slug}/classes` | `ClassCatalogPage` | M24-S17 | ❓ GAP |
| `/{slug}/classes/[serviceId]/book` | `ReservaTypePicker` | M24-S17 | ❓ GAP |
| `/{slug}/classes/[serviceId]/book/drop-in` | `DropInSessionPicker` | M24-S17 | ❓ GAP |
| `/{slug}/classes/[serviceId]/book/drop-in/confirm` | `DropInConfirmPage` | M24-S17 | ❓ GAP |
| `/{slug}/classes/[serviceId]/book/series` | `SeriesBuilderPage` | M24-S17 | ❓ GAP |
| `/{slug}/classes/[serviceId]/book/series/confirm` | `SeriesConfirmPage` | M24-S17 | ❓ GAP |
| `/{slug}/classes/[serviceId]/book/success` | `EnrollmentSuccessPage` | M24-S17 | ❓ GAP |

**Story alignment (`M24-S17`, `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md`):** the story plans `apps/web/app/[slug]/classes/page.tsx` and `classes/[serviceId]/page.tsx` (the route segment is the SESSION service's `serviceId`, not a `classTypeId`), `features/booking/components/public/ClassAgendaPage.tsx` and `ClassBookingConfirm.tsx`, and `features/booking/api/class-session-bookings.ts` — in the `booking` slice, not `customer`. The page-level component names in the table above are the prototype's working labels; the story itself says to verify the exact segment naming against `guest/book-a-class.md` (`/{slug}/classes/agenda`) and the implementing story's `/story-discovery` settles the final tree (including whether `ReservaTypePicker` is a page or a client-side branch).

## BFF calls in this flow

| Call | When | Roles |
|---|---|---|
| `GET /v1/class-types` — **superseded/unconfirmed** discovery-era route (no story or `API_CONTRACTS` entry defines it; contract to confirm in M24-S17) | Catálogo de aulas — page load. `ClassType` is a BFF read model composed from `Service` + `ClassScheduleTemplate` + next-session projection — **never** a persistence aggregate (canonical vocabulary: `docs/USE_CASES.md` UC-081/UC-079). | CUSTOMER |
| `GET /class-sessions?serviceId=&from=` | Seleção de sessão drop-in (UC-085) — authoritative browse read (`docs/API_CONTRACTS.md`, plan/M24 S04); replaces the discovery-era `GET /v1/class-types/:classTypeId/sessions?from=&limit=` | CUSTOMER |
| `GET /v1/class-types/:classTypeId/recurring-slots` — **superseded/unconfirmed** discovery-era route (not in `API_CONTRACTS` or M24 S04/S11; contract to confirm in M24-S17) | Montagem da série | CUSTOMER |
| `POST /v1/class-session-bookings` | Confirmação drop-in (UC-086/087) | CUSTOMER |
| `POST /v1/recurring-enrollments` | Confirmação série (UC-093) | CUSTOMER |

Full request/response shapes: `docs/API_CONTRACTS.md` § Classes & Sessions.

## Open questions / gaps

- [ ] **Stories exist for this journey:** `M24-S17` (routes of this journey), `M24-S18` (Minha Conta extension) — each still begins with `/story-discovery`.
- [x] **`ClassSessionBooking.status` is canonicalized.** The BFF projection exposes `CONFIRMED | PENDING_APPROVAL | WAITLISTED | PROMOTION_PENDING | CANCELLED` occurrence state and separates recurring intent (`RecurringEnrollment`) from occurrence state.
- [x] **`trialSlots`/`reservedNonMemberCount` are part of the availability/access contract** for authenticated pay-per-class customers (UC-087) as well as guests (UC-097).
- [ ] Reposição/`classSkipWindowHours` (UC-102, UC-094) belong to `minha-conta.md`'s Turmas section (managing an *existing* enrollment), not here — this journey only covers creating a new one.
- [x] **`ClassType` is explicitly a BFF read model, not an aggregate.** Mapped from `Service`, `ClassScheduleTemplate`, the next-session projection, and resolved resource display data; must not become a literal persistence endpoint or aggregate.
- [x] **Catalog fields are documented in the discovery data model only.** `class_catalog_color`/`class_catalog_allows_drop_in`/`class_catalog_allows_series` belong to the SESSION service catalog contract. They are not yet in the schema (`docs/DATABASE_SCHEMA.md` has no such columns); only `docs/discovery/multivertical-booking/multivertical-booking_DATA_MODEL.md` draws them.
- [x] **Contract-less authenticated customers use UC-087.** The BFF contract branches between contract-backed access and pay-per-class access; no payment is processed by Ikaro.
- [x] **Series responses expose separate recurring intent and occurrence state.** The read model represents one `RecurringEnrollment` plus its generated `ClassSessionBooking` occurrences; it does not persist a generic `Enrollment` aggregate.

## Prototype

Folder: `customer/prototypes/reservar-aula/` — relocated from `docs/discovery/multivertical-booking/prototype/customer-reservaraula-*.html`.

| File | Screen | UC | Status |
|---|---|---|---|
| `00-tipo-reserva.html` | Bifurcação avulsa/série | — | ❓ GAP |
| `01-lista-aulas.html` | Catálogo de aulas | UC-085 | ❓ GAP |
| `01b-lista-aulas-vazia.html` | Catálogo — estado vazio (filtro sem resultado) | UC-085 A1 | ❓ GAP |
| `02-dropin.html` | Seleção de sessão drop-in, badges de vagas | UC-085/086 | ❓ GAP |
| `02b-dropin-lotada.html` | Sessão lotada → entrada na fila | UC-090 | ❓ GAP |
| `03-dropin-confirmar.html` | Confirmação drop-in | UC-086/087 | ❓ GAP |
| `03b-serie-dias.html` | Montagem de série (slots + data + preview) | UC-093 | ❓ GAP |
| `04-serie-confirmar.html` | Confirmação série | UC-093 | ❓ GAP |
| `05-success-ativo.html` | Sucesso — vaga garantida (CONFIRMED) | UC-086/087 | ❓ GAP |
| `05b-success-waitlist.html` | Sucesso — na fila/oferta (`WAITLISTED`/`PROMOTION_PENDING`) | UC-090 | ❓ GAP |

**Navigation/handoff files:** `index.html` and `dev-notes.md` now exist in `prototypes/reservar-aula/` — they were added as part of this promotion (see below); no discovery-stage equivalent existed. (The dev-notes file is still a Draft stub: no props, validation table or state machine yet.)
