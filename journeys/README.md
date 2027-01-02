# Journey Maps (`journeys/`)

> **When to load:** creating, changing or reading any journey or prototype, or building a screen from one.
> **Tags:** prototypes

## Purpose

A **journey** documents one cohesive sequence of screens and actions a specific actor moves through to accomplish a goal, built from one or more use cases (`docs/USE_CASES.md`). Journeys bridge use cases and pages, and are the primary tool for finding IA gaps: places where a use case implies a step but no page or route exists yet.

A **prototype** makes the journey clickable in a browser and serves as the handoff from UX validation to implementation.

This file specifies the journey documents. **How a prototype screen is built** (which tokens and components, exported or hand-written, what may be edited) is `docs/DESIGN_SYSTEM.md` § 13; start with `/prototype`. Editing an old page under `journeys/*/prototypes/` also needs `journeys/LEGACY_PROTOTYPES.md`.

---

## Folder structure

```
journeys/
├── README.md                     ← this file
├── LEGACY_PROTOTYPES.md          ← rules for the old hand-written pages (removed by TD78 Story 20)
├── shared/                       ← assets of the old pages only
└── <actor>/                      ← guest, customer, staff, manager, platform
    ├── use-cases.md              ← UC inventory for this role
    ├── <journey-slug>.md         ← one file per journey
    ├── <journey-slug>.manifest.json  ← generates the hub, status, tables and index row
    └── prototypes/<journey-slug>/    ← old pages, until the journey is migrated
prototypes/<actor>/<journey-slug>/    ← exported and new screens (prototypes/README.md)
```

### Why MANAGER, not ADMIN

`docs/USE_CASES.md` uses "Admin" loosely to mean "Staff or Manager." The system has exactly two staff-side JWT roles (`docs/BUSINESS_CONTEXT.md` § Target Users): `STAFF` and `MANAGER`. `MANAGER` is a **superset** — everything `STAFF` can do, plus settings/team/hotsite management.

- A journey belongs in `staff/` if both `STAFF` and `MANAGER` can perform it.
- A journey belongs in `manager/` only if the use case explicitly restricts it to the `MANAGER` role.
- Some older journeys sit elsewhere (`manager/lead-form-submissions`, which staff also open); a migration keeps the folder.

### Why `platform/`

`platform/` is for journeys that only the `MANAGER` of **Ikaro's own tenant** (`isPlatformOwner`, decided by the backend from `PLATFORM_OWNER_TENANT_SLUG`) can open: the people who run the platform, not a tenant's staff. It is not a new JWT role: the actor is still `MANAGER`, and what separates the folder is the tenant. A screen belongs here, never in `manager/`, when a manager of any other tenant must not see it, not even as a locked item.

Its prototypes draw a third sidebar section, **"Somente Ikaro"**, below "Somente Gerente" (`.sidebar-section-label`, and the same label in the bottom sheet), holding only the `platform/` journeys. The existing `staff/` and `manager/` prototypes do not show it: they draw an ordinary tenant.

### Excluded use cases

Two UCs don't belong in any folder here:

| UC | Why excluded |
|---|---|
| UC-016b — Weekly Loyalty Expiry Warning | System cron job, email-only, no UI |
| UC-024 — Platform Operator Provisions Tenant | Platform-level CLI/API call by internal ops, not a tenant dashboard user |

---

## Journey files

### File naming

- `use-cases.md` — per-folder inventory of every UC relevant to that actor
- `<journey-slug>.md` — one file per journey, e.g. `staff/agenda.md`

Journey names are English. An old prototype folder may still carry an earlier name; the journey `.md` links it.

A "journey" = a cluster of related UCs the actor would naturally work through in one sitting — group by **goal**, not by UC number. One UC can appear in multiple journeys/folders if multiple actors are involved.

### Journey file template

```markdown
# <Role> — <Journey Title>

**Actor(s):** STAFF | MANAGER | CUSTOMER | GUEST
**Goal:** <one sentence>
**UCs covered:** UC-XXX, UC-YYY
**Status:** <generated from the manifest (Exploration, Approved, Built or Retired, `docs/DESIGN_SYSTEM.md` § 5). A journey with no manifest yet carries a hand-written line; "Reviewed" does not mean built: check its `gap` nodes and dev-notes>

## Flow

\`\`\`mermaid
flowchart TD
    ...
\`\`\`

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| /[slug]/booking | BookingForm | M12-S07 | ✅ Existing |

## Open questions / gaps

- [ ] ...

## Screen notes   <!-- exported journeys only: what each screen needs that the code does not say -->
```

### Mermaid conventions

- Diagram type: `flowchart TD` (top-to-bottom)
- **Page/screen** → rectangle: `B["/dashboard/bookings<br/>Booking Queue"]`
- **User/system action** → rounded: `B(("Click Aprovar"))`
- **Decision point** → diamond: `C{"2+ tenants?"}`
- **Start/end** → stadium: `([Login])`
- **Gap** (no page/route exists yet) → dashed red:
  ```
  classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
  ```
  Label prefixed `❓ GAP:` with the blocked UC.
- **Existing** (already built in a prior milestone) → green:
  ```
  classDef existing fill:#e6ffe6,stroke:#3a3
  ```
- Edges labeled with the triggering UC: `A -->|UC-003 Approve| B`

### What goes in the flowchart vs. the prototype

The flowchart documents **navigation** — screens the actor moves between and decisions that change which screen comes next. It does not model UI states within a single screen.

**Always include in the flowchart:**
- Decision nodes that change the actor's next screen (e.g., slot conflict → forced back to step 2)
- Terminal outcomes — both success and significant failure (booking rejected, unrecoverable error)
- IA gaps: routes that do not exist yet — dashed red `classDef gap`, label prefixed `❓ GAP:`

**Leave out of the flowchart:**
- Loading, fetch-error, empty, and validation states *within* the same screen — these are UI states for one route, not navigation events; document them in the prototype instead
- Per-field validation errors (too granular for a flow diagram)

Every journey must show at minimum: **(1)** the happy-path terminal state, **(2)** any business-rule branch that forces the actor to a different screen, **(3)** any significant rejection or failure that ends the journey outside the success path.

### Journey workflow

0. **Validate source docs**: run `/docs-audit` scoped to the relevant UCs. Resolve findings before proceeding — journeys built on stale UC text cause rework.
1. **Inventory**: every UC assigned to a folder's `use-cases.md` by primary actor.
2. **Group into journeys**: cluster related UCs by goal. Update the inventory's "Journey file" column.
3. **Draw the flow**: every screen the actor sees, in order, with decisions and gaps marked.
4. **List "Pages referenced"**: name the story in `plan/` or `td/` that builds each page.
5. **Resolve gaps**: for each gap node, propose a new story, fold into an existing story's AC, or explicitly defer with a documented reason.
6. **Update the Index** (below), then **prototype** once gaps are agreed (`/prototype`). Never a screen before the journey `.md`.

---

## Unhappy path screens (mandatory)

> **Non-negotiable rule:** Every prototype must include clickable variant screens for every meaningful non-happy-path state. Commented-out HTML blocks are only for minor inline conditional content — a reviewer clicking through `index.html` must be able to *see* every important state without reading HTML source. This applies to **every journey, every actor, every prototype**, with no exceptions.

### Naming convention

Variant screens use a letter suffix after the step number, beside the happy-path screens:

```
01-<screen>.html       ← happy-path baseline
01b-<variant>.html     ← first alternate state for step 1
01c-<variant>.html     ← second alternate state for step 1
02b-<variant>.html     ← first alternate state for step 2
```

They are listed in `index.html` under a dedicated **"Estados alternativos (unhappy paths)"** section, separate from the happy-path list, each tagged:
- `tag-green` — component handles this state correctly today
- `tag-red ⚠` — component has a gap or limitation in this state (still create the screen — it makes the gap tangible)

### State checklist — apply to every screen before declaring a prototype done

For each step/screen, ask whether it fetches data on mount, can show empty data, is a form with validation, submits to an API, or can end half done, and create one variant for every named state that applies (a screen that fetches needs both its loading and its fetch-error variant; one that submits needs submitting, server error and success). The questions and the state each "yes" names (loading, fetch error, empty, validation error, submitting, server error, success, partial success) are the design-system catalog's **`Patterns/Screen states`** entry (`apps/web/design-system/catalog/entries/pattern-screen-states.entry.ts`), where every state is a real built screen; the catalog is the source, this section keeps only what a prototype owes:

- one letter-suffixed variant per applicable named state, listed in `index.html` under "Estados alternativos";
- for a stuck or partially-broken state of a built component, a gap variant tagged ⚠ in `index.html`, documented under "Known limitations" in the screen notes.

### IA gaps vs. known limitations

- **IA gap** — a route/page does not yet exist: a dashed-red `classDef gap` node in the journey `.md` flowchart, kept until the route is built, whether or not a prototype screen exists. When and how that screen is drawn: `docs/DESIGN_SYSTEM.md` § 13.
- **Known limitation** — a route/page exists but a component behaves incompletely in a given state (e.g. no retry button, no empty-state copy): create the variant screen anyway, tag it ⚠, and add a bullet in the screen notes' "Known limitations" with a proposed fix and a reference to the screen file.

The hub lists them under "Estados alternativos (unhappy paths)" (generated from the manifest for a journey that has one), and its "what this prototype validates" list asks 4 to 6 yes/no questions that cover them.

---

## `dev-notes.md` template

**Screen notes**, wherever this file or a command says them: `dev-notes.md` for a hand-written folder, the "Screen notes" section of the journey `.md` for an exported one (Known limitations included).

This file is the bridge between prototype and implementation. A future agent reading it must be able to write production React + TypeScript without asking questions.

**Scope of the template:** it applies to a new `dev-notes.md` of a hand-written prototype. An exported journey gets none: its screen notes are in the journey `.md` (one exported from an older prototype, such as `manager/team`, still links its historical `dev-notes.md`). Prototypes that shipped before it existed may lack some of its sections (Overview, File map, per-screen sections, Known limitations); they are not backfilled, and a missing section is not a defect to fix unless the prototype is being changed.

```markdown
# Dev Notes — <ROLE>: <Journey Title>

## Overview
<2–3 sentences: what exists, what's new, target story>

## File map

| File | Status | Action |
|---|---|---|
| `apps/web/features/booking/components/Foo.tsx` | ✅ EXISTS | No changes |
| `apps/web/features/booking/components/Bar.tsx` | ❌ Gap | Create — step 3 |

## Screen N — <Name> (`<ComponentName>`)

**File:** `apps/web/...` (EXISTS | GAP)

**Props:** (list with types)

**BFF call:**
\`\`\`
METHOD /endpoint
  Header: X-Tenant-Slug: {slug}
  Body: { field: type }
  Response: { ... }
\`\`\`

**Validation:**
| Field | Rule | Error message |
|---|---|---|
| contactName | min 1 | "Informe seu nome." |

**States:** idle → submitting → success / error

**Error messages:** (exact pt-BR strings)

**Mobile notes:** (responsive behavior)

## Known limitations

- <a state where a route/page exists but a component behaves incompletely: the symptom, the proposed fix, and the variant screen file that draws it (tagged ⚠ in `index.html`)>
```

**Mandatory sections per screen:** file path + status, props, BFF call (if any), validation table (if form), state machine (if submit), error copy. Once per file, after the screens: a **Known limitations** section (required whenever `index.html` tags a screen ⚠ — see "IA gaps vs. known limitations").

---

## Relationship to other docs

- `docs/USE_CASES.md` — source of UCs (link UC numbers, don't restate UC text)
- `docs/DESIGN_SYSTEM.md` — how screens are built
- `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` — canonical page and folder structure; update it if a journey reveals a new page

---

## Index

A journey with a `<slug>.manifest.json` beside its `.md` has its row here, its Status line, its two tables and its prototype `index.html` generated: edit the manifest, then run `pnpm --filter @ikaro/architecture-check journey-manifest`. Between `journey:…:start` and `:end` markers, and in a hub that says it is generated, a hand edit is overwritten.

`pnpm architecture-check` (the `journey-integrity` check) fails on:

- **a new screen no manifest lists:** add it to the journey's manifest; a journey without one needs its manifest first (only a journey whose manifest says `built` or `retired` may hold unlisted screens, as may the folder a manifest names as `historyDir`, where the pages stayed when the prototype moved to `prototypes/`);
- **a stale or hand-edited generated file:** change the manifest and run `journey-manifest`;
- **a broken relative link** (an HTML `href` or `src`, a markdown link, image or reference definition; `srcset` and CSS `url()` are not checked), or a new path with a Portuguese word;
- **a hand-written colour or a pasted shell** in a new file (anything under `prototypes/`, or added here): use the design tokens and `ds:include` (`design-system/README.md`);
- **a baseline row that no longer applies:** remove it from `packages/architecture-check/journey-integrity-baseline.json`. Never add a row.

| Journey | Folder | Prototype | Status |
|---|---|---|---|
| GUEST — Book a Service | `guest/book-a-service.md` | `guest/prototypes/book-a-service/` | Reviewed (M23 extension: ✅ built — `M23-S11a`/`S11b`, incl. combined-basket screens; ✅ built — `M23-S31` alert button on the calendar step; ✅ confirmed success screen for an auto-confirmed booking — `TD65-S2`, `04j`); TD72 (Built, Story 6): `05i` picker with two labelled same-type sections, `05j` resource held by a sibling section (selectable, moves), `05k` section that needs a new pick, `04k` success with labelled lines, `04l` review with labelled picks |
| GUEST — Service Detail Page | `guest/service-detail.md` | `guest/prototypes/service-detail/` | Built (TD56-S03) |
| GUEST — Responder à Solicitação de Informação | `guest/submit-info.md` | `guest/prototypes/submit-info/` | Built (M13-S38/S39/S40) |
| GUEST — Ask Chatbot | `guest/ask-chatbot.md` | `guest/prototypes/ask-chatbot/` | Built (M19-S11) |
| GUEST — Página Indisponível (Unavailable Hotsite Page) | `guest/unpublished-hotsite.md` | `guest/prototypes/unpublished-hotsite/` | ✅ Shipped (M25-S30) |
| GUEST — Teste Grátis da Ikaro (Self-Service Trial Signup) | `guest/ikaro-trial.md` | `guest/prototypes/ikaro-trial/` | Built (M26-S22 to S24 BFF and backend, S25 resend, S26 `TRIAL_SIGNUP_CTA`, S33 pages, S34 hotsite section; US variant not offered until M28) |
| CUSTOMER — Book a Service | `customer/book-a-service.md` | `customer/prototypes/book-a-service/` | Reviewed (M23 extension: ✅ built — `M23-S11a`/`S11b`; ✅ built — `M23-S31` alert button on the calendar step; ✅ confirmed success screen for an auto-confirmed booking — `TD65-S2`, `04j`) |
| CUSTOMER — Login & Tenant Selection | `customer/login.md` | `customer/prototypes/login/` | Reviewed |
| STAFF — Login & First Access | `staff/login.md` | `staff/prototypes/login/` | Shipped (M13-S13); billing extension (suspended notice, UC-121): Built (M25-S29, M25-S31a) |
| STAFF — Agenda (Booking Queue & Lifecycle Management) | `staff/agenda.md` | `staff/prototypes/agenda/` | Built (M13-S19, S20; M23 extensions; TD57-S12 built: failure states in the action pane — `01`, `03e` redrawn; `01e`, `04c`, `05d` added; the schedule page's failure states are in `staff/prototypes/horarios/11`); TD72 (Built, Stories 2 and 7): `03l` booking detail with two labelled equipment rows, `03m` Reatribuir from the source requirement's pool, `08c` recurring approval, `09d` new recurrence with two equipment groups |
| STAFF — Horários (Schedule & Closure Management) | `staff/schedule.md` | `staff/prototypes/horarios/` | Built (M13-S21; M21-S05, M22-S06) |
| CUSTOMER — Minha Conta (Bookings + Loyalty) | `customer/my-account.md` | `customer/prototypes/minha-conta/` | Reviewed (M23 extensions: ✅ built — `M23-S30`, `S12`, `S17`, `S22`, `S41`, `S43`; billing extension: tenant-suspended screens `16`, `16b`, `16f`, `16g` and `05b`, Built (M25-S31a) (`16c`, `16d` and `16e` removed: `UnavailablePage` covers a new booking and the detail and cancel page stay available); TD57-S11 feedback-pane migration: `03c`/`03d` + in-place updates, ✅ Done); TD72 (Built, Story 7): `02i` booking detail with labelled rows, `13i`/`13j` new recurrence and review, `15l` reschedule kept picks under labels |
| STAFF — Serviços (Service Catalog) | `staff/services.md` | `staff/prototypes/servicos/` | Shipped (M22-S04); public-page tab `03g`–`03i` Built (TD56-S03); create/deactivate/list feedback states `01b`, `02b`, `02c`, `03j` Built (TD57-S13); TD72 (Built, Story 5): `03k`–`03o` Recursos tab with several requirements of one type (flat, legs, label errors, combined demand, limit) |
| STAFF — Fidelidade (Customer Loyalty Lookup) | `staff/loyalty.md` | `staff/prototypes/fidelidade/` | Built (M13-S25; TD57-S15 feedback states built: `00c` redrawn, `01d`, `01e` added) |
| MANAGER — Equipe (Team Management) | `manager/team.md` | `../prototypes/manager/team/` | Built (M13-S43, M13-S44) |
| MANAGER — Configurações (Tenant Settings) | `manager/settings.md` | `manager/prototypes/configuracoes/` | Built (M13-S31) |
| MANAGER — Hotsite (Branding & Content) | `manager/hotsite.md` | `manager/prototypes/hotsite/` | Built (M13-S35, S36, S37; visual editor TD55; templates, NAVIGATION/CONTENT_BLOCK panels and presentation controls TD56) (Billing extension built in M26-S34: `TRIAL_SIGNUP_CTA` module panel `01g`/`01h`) |
| GUEST — Submit Lead Form | `guest/submit-lead-form.md` | `guest/prototypes/lead-form/` | Built (M20-S07, M20-S09) |
| CUSTOMER — Submit Lead Form | `customer/submit-lead-form.md` | `customer/prototypes/lead-form/` | Built (M20-S09) |
| CUSTOMER — Form actions and unsaved changes (my-account kinds) | `customer/form-actions.md` | `customer/prototypes/form-actions/` | Built (TD75 Stories 4, 6, 7, 8) |
| MANAGER — Configure the Lead Form Module | `manager/lead-form-config.md` | `manager/prototypes/lead-form/` | Shipped (M20-S08) |
| MANAGER/STAFF — View Leads Submissions | `manager/lead-form-submissions.md` | `manager/prototypes/leads/` | Built (M20-S10, S12, S13) |
| MANAGER — Recursos (Resource Management) | `manager/resources.md` | `manager/prototypes/resources/` | Shipped (M21-S01, M21-S04); list corrected to the built `ListCard` layout and list states `01b`–`01d` Built (TD78-S11) |
| MANAGER — Scheduling Exceptions (Future Commitment Worklist) | `manager/scheduling-exceptions.md` | `manager/prototypes/scheduling-exceptions/` | Built (M23 Cluster 3); TD57-S12 built: `01d`, `01j`, `01k` redrawn for the feedback pattern |
| MANAGER — Feedback e painel de ações (inline feedback pattern, cross-actor) | `manager/feedback-pane.md` | `manager/prototypes/feedback-pane/` | Complete (TD57 stories 0–17 shipped; S15's loyalty states are in `staff/prototypes/fidelidade/` `00c`, `01d`, `01e`; S16's public-hotsite states are drawn in `guest/prototypes/{book-a-service,submit-info,lead-form,ask-chatbot}` and `customer/prototypes/{book-a-service,login}`, § TD57-S16 in each `dev-notes.md`) |
| MANAGER — Form actions and unsaved changes (button words, guard and action pane; dashboard kinds) | `manager/form-actions.md` | `manager/prototypes/form-actions/` | Built (TD75 Stories 2 to 8) |
| MANAGER — Onboarding Preset Wizard | `manager/onboarding.md` | `manager/prototypes/onboarding/` | Draft (M24 Cluster 4) |
| PLATFORM — Contas (operator actions on tenant subscriptions) | `platform/accounts.md` | `platform/prototypes/accounts/` | Built (M26-S42; UC-111, UC-137; 21 screens; use cases built in M25-S15b); M27 extension (UC-147, UC-149; M27-S19: `01e`, `01f`, `09`, `10` and variants, 20 more screens, 41 in all) built |
| PLATFORM — Preços (list prices, adjustments, scheduled changes) | `platform/prices.md` | `platform/prototypes/prices/` | Built (M26-S42; UC-112; 20 screens; routes are built, M26-S38) |
| MANAGER — Assinatura (Billing, Plan & Payment) | `manager/billing.md` | `manager/prototypes/billing/` | Built, Cobrança automática tab deferred (M26: BFF and backend built in S14 to S20, cancel and reactivate included; manager web screens built: the page shell, Resumo and Cobranças (S27), payment (S28), identity (S29), plan (S30), the cancel and reactivate pages (S31) and the banner (S32); the Cobrança automática tab stays a deferred "Em breve" preview) |
| CUSTOMER — Reservar Aula (Turmas) | `customer/book-a-class.md` | `customer/prototypes/reservar-aula/` | Draft (M24 Cluster 4) |
| MANAGER — Turmas (Class Configuration & Enrollment Management) | `manager/classes.md` | `manager/prototypes/turmas/` | Draft (M24 Cluster 4) |
| STAFF — Turmas (Daily Class Operations) | `staff/classes.md` | `staff/prototypes/turmas/` | Draft (M24 Cluster 4) |
| GUEST — Book a Class (Trial/Drop-In) | `guest/book-a-class.md` | `../prototypes/guest/book-a-class/` | Draft (M24 Cluster 4) |

---

## Permission protocol

These are planning docs — CLAUDE.md §0 applies. Discuss changes before writing/editing any file in `journeys/`.
