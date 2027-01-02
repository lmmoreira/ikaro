# MANAGER — Turmas (Class Configuration & Enrollment Management)

**Actor(s):** STAFF | MANAGER (Service/class configuration matches today's Service management, not manager-exclusive — see `docs/discovery/multivertical-booking/prototype/dev-notes.md` item 1; M24-S15 adds the Turmas nav item as a manager entry of the `DASHBOARD_NAV` registry (manager-only) — reconcile at story discovery)  
**Goal:** Configure recurring class templates, manage customer class-access contracts, and view/manage enrollments for a class type  
**UCs covered:** UC-079, UC-080, UC-096 (templates) · UC-099 (class-access contracts) · UC-103, UC-104 (enrollments)  
**Status:** Draft — M24, Multi-Vertical Scheduling, Cluster 4 (Classes/Sessions). Stories in `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md`: `M24-S01`/`S02`/`S13` (backend; `S08` adds template `cancel-range`, `S11` adds contract cancel), `M24-S11` (`RecurringEnrollment` aggregate: enroll / skip / cancel / reschedule, behind the Matrículas screens), `M24-S15` (manager Turmas frontend; depends on `M24-S01`, `S02`, `S11`, `S13` and `M25-S34`, the dashboard nav registry).

> Promoted from `docs/discovery/multivertical-booking/multivertical-booking_USECASES.md` (CAND-11, 12, 32, 35, 39, 40) via `/discovery-to-milestone`. See `docs/DOMAIN_MODEL.md` § `ClassScheduleTemplate`/`ClassAccessContract`/`RecurringEnrollment`. Complements `staff/classes.md`, which covers the daily operational side (roster, close-out, capacity override, guest approval) rather than configuration.

## Flow

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    List["❓ GAP: /dashboard/classes<br/>Tipos de aula (01-turmas-list)"] -->|"+ Nova aula"| Nova["❓ GAP: .../classes/new<br/>Criar tipo (02-nova-aula)"]
    Nova -->|"Adicionar horário"| Horario["❓ GAP: .../schedule<br/>Adicionar horário recorrente (03-adicionar-horario)"]
    Horario -->|"Opcional: staff por dia/slot"| DefinirStaff["❓ GAP: .../staff<br/>Definir staff (04-definir-staff)"]
    DefinirStaff -->|"POST /class-schedule-templates"| List

    List -->|"Cancelar intervalo/a partir de"| CancelRange["❓ GAP: confirmação de cancelamento em massa<br/>(UC-096)"]

    List -->|"Ver contratos"| Contract["❓ GAP: /dashboard/class-contracts<br/>Contrato de acesso (05-class-contract)"]
    Contract -->|"conflito"| ContractErr["❓ GAP: erro — período sobreposto<br/>(05b-class-contract-erro)"]

    List -->|"Ver matrículas"| Matriculas["❓ GAP: /dashboard/classes/[id]/enrollments<br/>Matrículas (06-matriculas)"]
    Matriculas -->|"+ Nova matrícula manual"| NovaMatricula["❓ GAP: .../enrollments/new<br/>Matrícula manual (07-nova-matricula)"]
    NovaMatricula -->|"cliente inelegível"| MatriculaErr["❓ GAP: erro<br/>(07b-nova-matricula-erro)"]
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/classes` | `ClassTemplateListPage` | — | ❓ GAP |
| `/dashboard/classes/new` | `ClassTemplateCreateWizard` (type → schedule → staff, 3 steps) | — | ❓ GAP |
| `/dashboard/class-contracts` | `ClassAccessContractForm` | — | ❓ GAP |
| `/dashboard/classes/[id]/enrollments` | `EnrollmentListPage` | — | ❓ GAP |
| `/dashboard/classes/[id]/enrollments/new` | `AdminEnrollmentForm` | — | ❓ GAP |

## BFF calls in this flow

| Call | When | Roles |
|---|---|---|
| `GET /v1/class-schedule-templates` | Template list page load | STAFF \| MANAGER |
| `POST /v1/class-schedule-templates` | Criar template (UC-079) | STAFF \| MANAGER |
| `PATCH /v1/class-schedule-templates/:id` | Editar (UC-080) | STAFF \| MANAGER |
| `DELETE /v1/class-schedule-templates/:id` | Desativar (UC-080) | STAFF \| MANAGER |
| `POST /v1/class-schedule-templates/:id/cancel-range` | Cancelar intervalo/a partir de (UC-096) | STAFF \| MANAGER |
| `POST /v1/class-access-contracts` | Criar contrato (UC-099) | MANAGER |
| `POST /v1/class-access-contracts/:id/cancel` | Cancelar contrato (UC-099 step 4) | MANAGER |
| `GET /v1/class-schedule-templates/:serviceId/enrollments?status=&type=` | Lista de matrículas (UC-103) | STAFF \| MANAGER |
| `POST /v1/class-session-bookings` / `POST /v1/recurring-enrollments` (`createdByStaff: true`) | Matrícula manual (UC-104) | STAFF \| MANAGER |

Full request/response shapes: `docs/API_CONTRACTS.md` § Classes & Sessions.

## Prototype

Folder: `manager/prototypes/turmas/` — relocated from `docs/discovery/multivertical-booking/prototype/manager-{turmas-list,nova-aula,adicionar-horario,definir-staff,07,07b,09,09b,09c}*.html`.

| File | Screen | UC | Status |
|---|---|---|---|
| `01-turmas-list.html` | Lista de tipos de aula (accordion por tipo) | UC-079/080 | ❓ GAP |
| `02-nova-aula.html` | Criar tipo de aula — passo 1 | UC-079 | ❓ GAP |
| `03-adicionar-horario.html` | Adicionar horário recorrente — passo 2 | UC-079 | ❓ GAP |
| `04-definir-staff.html` | Atribuição de staff por dia/slot — passo 3 (opcional) | UC-079 | ❓ GAP |
| `05-class-contract.html` / `05b-class-contract-erro.html` | Contrato de acesso + erro (período sobreposto) | UC-099 | ❓ GAP |
| `06-matriculas.html` | Lista de matrículas (4 abas: séries ativas / avulsas / fila / histórico) | UC-103 | ❓ GAP |
| `07-nova-matricula.html` / `07b-nova-matricula-erro.html` | Matrícula manual + erro (cliente inelegível) | UC-104 | ❓ GAP |

**Superseded, kept for historical reference only (not relocated):** `manager-03-class-templates.html`, `manager-06-criar-turma.html`/`06b` — the discovery's own single-step template creation, superseded by the 3-step `01`→`04` flow above (see `docs/discovery/multivertical-booking/prototype/dev-notes.md` item 34).

## Open questions / gaps

- [ ] Stories exist in `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md` (`M24-S01`, `S02`, `S08`, `S11`, `S13`, `S15`) — each needs `/story-discovery` before implementation.
- [ ] `01-turmas-list.html`'s per-row "Editar"/"Staff"/"Ver sessões" actions and `07-nova-matricula.html`'s "Cadastrar novo cliente" link have no dedicated screens yet — scope for the implementing story to design or explicitly defer.
- [ ] Whether the 3-step create wizard (`02`→`03`→`04`) is one multi-step route or three separate pages is a routing decision for the implementing story.
