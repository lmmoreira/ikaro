# Implementation design

[Smart onboarding](smart-onboarding.md) · Verified against the code on 2026-12-16, corrected after the audit and revised after the second decision batch the same day; revised 2026-12-18 for the Serviços re-cut · Discovery only, nothing here is built or authorized

**What this answers.** Where the guided setup lives, what it stores, how the apply works and how it would be built with the patterns the repository already follows. **When to read it.** Before drafting stories or a spike. It is the technical base for the later milestone. Where a statement was read in code it names the file. Where it could not be confirmed it says so, and the item is listed under [Verify at story discovery](#verify-at-story-discovery).

**Labels used here.** *Owner decision* was taken by the owner. *Recommended* is the discovery's proposal, to confirm at story discovery. Never read a recommended item as decided.

Related: [data model](smart-onboarding_DATA_MODEL.md) (the single home of the draft columns and the status transitions) · [API](smart-onboarding_API.md) · [architecture](smart-onboarding_ARCHITECTURE.md) · [gap analysis](smart-onboarding_GAP_ANALYSIS.md) · [scenarios](smart-onboarding_SCENARIOS.md) · [UX](smart-onboarding_UX.md).

## Decisions

### Taken on 2026-12-16 (first batch, owner)

| # | Decision | Consequence |
| - | -------- | ----------- |
| 1 | The category catalogue ships as a **versioned package**, not an operator-edited database. | No catalogue tables, no per-tenant projection, no operator screens (the old CAND-15/16/17 and P01–P07 are dropped). Adding a business type is a reviewed change plus a deploy. A port keeps a database possible later. |
| 2 | **Hours and contact are saved step by step** through the existing tenant settings update. Only the Booking graph (services, resources, requirements, legs) is applied atomically, once, at go-live. | UC-075's "roll back the whole configuration" is narrowed to the Booking graph. No cross-context transaction is needed. |
| 3 | **The wizard invites in one simple form** (name and surname, e-mail, always role STAFF), as a live call to the existing invite endpoint, outside the draft. Everything else about people (roles, resend, remove) stays in Equipe. Decided 2026-12-16 (second revision). | The e-mail leaves while the draft is still being set up; the apply needs a real `staffId`. Open: confirm at story discovery that sending immediately is acceptable, or defer the call to go-live (then the person cannot be in the eligible lists until then). |
| 4 | **First-run entry** is decided on the post-login dashboard landing only, never on a deep link. | See [First-run entry](#first-run-entry). |
| 5 | **Rehearsal (CAND-12) is dropped.** Como fazer teaches the booking flow with the real one. | No simulated views, no A09. |
| 6 | **No new domain event** for the MVP. | `TenantSchedulingBootstrapped` is unbuilt and has no consumer. Setup state is derived from data. UC-075 is reworded at promotion. |
| 7 | Onboarding is **not a new bounded context**. The draft belongs to Platform, the apply belongs to Booking. | See [Ownership](#ownership-and-layout). |
| 8 | The milestone number is chosen at promotion. **M28–M30 are reserved** for billing targets. | |

### Owner decisions, second batch (2026-12-16)

| # | Decision | Consequence |
| - | -------- | ----------- |
| D1 | **Resource-only businesses are supported in the first release.** | The Serviços step asks "Quem atende?" with three options: *Só eu*, *Uma equipe*, *Só a sala ou equipamento*. See [Resource-only apply](#resource-only-and-staged-services). |
| D2 | **Multi-stage services, the simple way.** | One plain question per service, each stage has its own who and what (pre-filled once from the service, always editable). See [Staged services](#resource-only-and-staged-services). |
| D3 | **No reconfiguration through the wizard.** | CAND-14 and API A10 are out of scope for this milestone. The draft `mode` column is dropped. After FINISHED the wizard never reopens, and the manager changes anything in the existing screens. A later "Guided Reconfiguration" would be its own discovery. |

### Recommended, not yet decided (confirm at story discovery)

| # | Recommendation | Section |
| - | -------------- | ------- |
| D4 | Applied-draft recovery with statuses `APPLYING` and `APPLIED` | [Recovery](#recovery-after-the-apply) |
| D5 | Draft-to-Booking handoff must equal the reviewed revision | [Handoff](#the-handoff-between-draft-and-booking) |
| D6 | Reuse the staff lock key in one batched call, plus a new catalogue rule | [Locks](#locks-and-concurrent-writers) |
| D7 | Settings: last writer wins on the sections a step owns | [Settings concurrency](#settings-concurrency) |
| D8 | Name edit uses the existing rename, slug read-only | [Business name](#business-name-and-slug) |
| D9 | Sample testimonials are never published | [Website defaults](#website-without-a-template-and-sample-testimonials) |
| D10 | A default layout for "Sem modelo" | [Website defaults](#website-without-a-template-and-sample-testimonials) |
| D11 | Real readiness after the apply, seven outcome states | [Readiness](#readiness-before-publishing) |
| D12 | Honest autosave | [Autosave](#autosave-contract) |
| D13 | The welcome promises outcomes, not minutes | [UX](smart-onboarding_UX.md) |
| D14 | Buffer and approval wording, lunch break is not representable | [UX](smart-onboarding_UX.md) |
| D15 | Contact: skip action, live-settings note, E.164 | [Contact](#contact-and-phone) |
| D16 | Team handoff link to Equipe | [How a manager moves through it](#how-a-manager-moves-through-it) |
| D17 | Eligibility rollout marker and tenant-wide dismissal | [First-run entry](#first-run-entry) |
| D18 | Catalogue pinning and demand counting | [Catalogue pinning](#catalogue-pinning-and-demand) |
| D19 | Entitlement matrix | [Entitlements](#entitlements-permissions-and-navigation) |
| D20 | Retention periods | [Retention](#retention) |
| D21 | Service field rules (no 720 cap, loyalty default 0) | [Service field rules](#service-field-rules) |
| D22 | Story cut as a wave table | [Story cut](#proposed-story-cut-before-promotion) |
| D28 | Naming. **Decided (owner, 2026-12-18):** the wizard says "sala" everywhere (ROOM, as in Recursos), including resource-only; "Local" is the LOCATION type and is not used for rooms. Glossary: sala → ROOM, equipamento → EQUIPMENT, Local → LOCATION (reserved) | [Ownership](#ownership-and-layout) |
| D29 | Eligibility by kind: Não writes nothing; Sim creates one resource per unit and each service's requirement pool is the units of its ticked kinds (`uses.room` kinds are alternatives in one pool; each `uses.equip` kind is its own labelled requirement, TD72 Story 4) | [Kind-level apply](#kind-level-apply-2026-12-18) |
| D30 | One tenant-wide "Seu cliente escolhe o profissional?" (CUSTOMER or AUTO); not applicable to staged services (AUTO). "Todos, por padrão" stored as an unrestricted pool (null = any) | [Kind-level apply](#kind-level-apply-2026-12-18) |
| D31 | Catalogue-supplied stages, flagged as a suggestion, applied only when a stage kind exists; a manual change is never overridden. Owner confirmation pending | [Kind-level apply](#kind-level-apply-2026-12-18) |
| D32 | A kind used by no service is a warning, not a blocker; zero-requirement flat services are valid; resource-only limits page requires at least one sala | [Kind-level apply](#kind-level-apply-2026-12-18) |
| D23–D27 | Accessibility, analytics, scenarios, terminology, banner wording | [Test plan](#test-and-evidence-plan), [Analytics](#analytics) |

## Ownership and layout

The repository forbids a standalone top-level domain for something that belongs to an existing context, and forbids SQL joins across contexts. The split follows from that.

| Concern | Context | Where it goes |
| ------- | ------- | ------------- |
| Draft (answers, progress, revision), catalogue read, website-text drafting, demand counters | **Platform** | `apps/backend/src/contexts/platform/{domain,application,infrastructure}`, next to `HotsiteConfig` and `LeadFormConfig`, the nearest precedent for a per-tenant optimistic-revision record |
| Apply of services, resources, requirements, legs, policies, and its replay receipt | **Booking** | A new use case beside `create-service` and `create-resource`, reusing their domain methods. Not a chain of HTTP calls |
| Hours, contact, booking rules | **Platform** (existing) | `PATCH /tenants/settings` (`UpdateTenantSettingsUseCase`), unchanged |
| Business name | **Platform** (existing) | `PATCH /tenants` (`RenameTenantUseCase`), unchanged. See [Business name and slug](#business-name-and-slug) |
| Site, template, logo, publish | **Platform** (existing) | `GET /tenants/hotsite/templates`, `POST …/templates/:id/apply` (pure, persists nothing), `PATCH /tenants/hotsite`, `POST /tenants/hotsite/publish`, `POST /tenants/hotsite/images/signed-url` |
| People | **Staff** (existing) | Read only. Invitation stays in Equipe |
| Orchestration across contexts | **BFF** | A slice under `apps/bff/src/features/platform/` (flat: controller, `.schemas.ts`, `.types.ts`, `.mapper.ts`). It reads the draft from Platform and sends the plan to Booking. It carries no entitlement check of its own. The handoff shape is a Wave 0 spike, see [Handoff](#the-handoff-between-draft-and-booking) |
| Screens | **Web** | `apps/web/features/platform/components/onboarding/` reusing `SettingsHoursSection`, `SettingsContactSection` and the settings form parsers and validators. Routes stay thin under `apps/web/app/dashboard/` |
| Catalogue | **Package** | `packages/onboarding-catalogue`, modelled on `packages/hotsite-templates` |
| Lessons (Como fazer) | **Web content** | A separate feature and, later, a separate milestone. See [Como fazer](#como-fazer-is-a-separate-feature) |

Everything in code is English: routes (`/dashboard/onboarding`, `/dashboard/how-to`), i18n keys (`dashboard.onboarding.*`), `data-testid` and `data-tour` values and step ids (`business`, `services`, `hours`, `contact`, `site`, `live`). The CI `english-names` detector enforces it. Portuguese appears only in locale values and catalogue copy.

## Where each piece of information lives

| Information | Home | Notes |
| ----------- | ---- | ----- |
| Category definitions, synonyms, suggested services (no price) with `uses` by kind and optional `stages`, confidence and sources, sala and equipment kinds (English keys), why-sentences, buffer suggestion, recommended template key | `packages/onboarding-catalogue`, one definition file per type plus `copy/{pt-BR,en}`, seeded from `smart-onboarding_CATALOGUE.json` (its pt-BR display strings become copy; kind identity becomes English keys) | A test that both locales have the same keys, as in the template package (`copy.spec.ts`). No images, so no asset sync |
| Business name (live), category choice, services (name, duration, price, loyalty points), team references, space and equipment units, stages, website description, chosen template key, step progress and revision | `platform.onboarding_drafts`, one JSONB answers document plus typed columns | Prices are the manager's. A draft may hold a blank price while editing. The name is written live through rename, see below |
| Opening hours, approval mode, buffer | `tenants.settings` (`businessHours`, `booking.autoApproveEnabled`, `booking.serviceBufferMinutes`) | **Live settings, not draft data.** Written when the step is finished. Never copied into the draft: a resume reads the live settings |
| Phone, e-mail, WhatsApp, address (CEP, street, number, complemento, district, city, estado), Instagram, Facebook | `tenants.settings.businessInfo` | Same: live settings, not draft data, so contact data adds nothing to the purge inventory. The e-mail is also the Reply-To of every tenant e-mail. Estado is required by the backend when an address is set |
| Site content, template effect, logo, colors | `hotsite_configs` through the existing save | A template apply returns a materialized draft and persists nothing. The wizard saves it with the normal save. The undo is client-side and only works before that save. Applying also replaces section images, and a later save deletes the tenant's own superseded uploads irreversibly (the web warns before applying) |
| Services, resources, requirements, legs | Booking tables | Created by the apply, once |
| Apply receipt | `booking.onboarding_applications` | `tenant_id`, `request_id`, `draft_id` (opaque), `draft_revision`, `input_digest`, result JSON, `actor_id`. Unique on `(tenant_id, request_id)` and `(tenant_id, draft_id, draft_revision)` |
| Unmatched category searches | Counters only, see [Catalogue pinning and demand](#catalogue-pinning-and-demand) | No free text stored |
| A finished lesson | Open, see Como fazer | Not in the draft |

**Draft columns and the status transition table live in [the data model](smart-onboarding_DATA_MODEL.md)**, the single canonical home. This document only adds what is specific to the implementation:

- Every index starts with `tenant_id`. Retention cleanup is a cross-tenant system job, so it needs a standalone index on `updated_at` (CLAUDE.md rule on cross-tenant jobs).
- The `mode` column (initial or reconfigure) is dropped, see decision D3.
- The table is added to the M27 PLATFORM participant list and the purge data map before launch. `booking.onboarding_applications` gets a BOOKING row there too. See [Retention](#retention).

## How a manager moves through it

1. **Landing.** `apps/web/app/dashboard/page.tsx` today only redirects to the bookings page. The first-run check goes there. It is the only place that sees a post-login landing and never a deep link (`auth-staff-login.flow.ts` always sends the manager to `/dashboard`). `dashboard/layout.tsx` only holds `DismissedBannersProvider`, so there is no shared shell and a banner elsewhere would have to be repeated in each section layout. See [Entitlements, permissions and navigation](#entitlements-permissions-and-navigation) for the route obligations.
2. **Business.** `POST /onboarding/drafts` (idempotent: returns the existing draft). The catalogue is read once for the locale and searched in the browser. A search with no match increments the unmatched counter. The name edit calls rename.
3. **Services.** Edits save to the draft ([Autosave](#autosave-contract)). The sub-pages are: solo = who → services; team = who → salas ("Alguma sala limita a agenda?") → equipment ("Algum equipamento limita a agenda?") → services; resource-only = who → limits ("O que o cliente reserva?") → services. The first question is "Quem atende?" (Só eu, Uma equipe, Só a sala ou equipamento). Questions are Não/Sim, nothing is preselected, Não clears with Desfazer. "Seu cliente escolhe o profissional?" is asked once on the team page. The team list comes from the staff read. Invitations are not offered in the wizard; a "Convidar equipe" link opens the existing Equipe screen in a new tab, the draft is already saved, and the roster is refetched on return (D16, recommended, its own story). If "Uma equipe" is chosen and only the manager exists, the screen says what that means for capacity.
4. **Hours.** The settings schema checks only the HH:MM format of each day. `close` after `open` is enforced by the domain validator, so the wizard validates it in the browser too, or the manager gets a 422 instead of a field message. On Continue the step calls the existing settings update with `businessHours`, `booking.autoApproveEnabled` and `booking.serviceBufferMinutes`. Hours must be saved before any resource carrying working hours is created, because `Resource.assertValid` checks a resource's hours against the tenant's. The tenant hours hold one open and close pair per weekday, so a lunch break is not representable here (open item: where a manager sets a break). Individual staff hours are not in the wizard.
5. **Contact.** On Continue the step calls the same update with `businessInfo`. "Pular por enquanto" skips it. The note says the information is saved in the business settings and can be changed later. The CEP lookup is the existing one. It is network I/O and stays outside any transaction.
6. **Site.** The description first, then the optional website text from the model, then the optional template strip (applied locally, saved with the normal hotsite save), then logo and color. Skipping leaves the layout the tenant already has, which for a new tenant is empty, see [Website defaults](#website-without-a-template-and-sample-testimonials).
7. **Live (No ar).** One action applies the Booking graph (A07) and then saves and publishes the site. "Salvar sem publicar" applies the Booking graph and leaves the site unpublished. A failure after a successful apply keeps the applied setup, shows what was saved and offers retry of the website only.

**Layout rule.** A new tenant's site starts with an empty layout and publishing fails (`HotsiteNoEnabledModulesError`) until a module is enabled. Step 5 (Site) must therefore always save a layout, with or without a template, before step 6 (No ar) publishes. The step numbers here count Business as 1 and No ar as 6.

**After finishing.** The wizard is never reopened (D3). Going back to an earlier step after publishing shows "Configuração guiada concluída" with links to Serviços, Recursos, Horários, Configurações and Hotsite.

## The Booking apply

The one place that needs a real transaction. It is a new Booking use case, not a controller loop over existing endpoints, because creating a service and setting its requirements or legs are separate calls today and the requirements need the resources to exist first.

- **Input.** The plan, with `requestId`, `draftId`, `draftRevision`. The backend never trusts the plan: it re-validates every rule through the domain aggregates and re-reads the current tenant state.
- **One `txManager.run`.** Create space and equipment resources, create the staff resources for the people the manager marked (none in resource-only mode), create the services, set flat requirements or legs and booking policy, write the receipt. No `save()` outside the callback (the `transactional-save` detector requires it to be textually inside).
- **After commit.** Page revalidation (`revalidatePublicPages`) and any storage call run outside the transaction. Nothing crosses a service boundary inside it.
- **Replay.** The same `requestId` and digest returns the original ids. A different digest with the same `requestId`, or a second apply of the same `(draft, revision)`, conflicts. If the manager's connection dropped, the client reads the receipt before repeating. The Booking apply is never replayed after the receipt exists.
- **Already configured.** If the tenant has any non-location resource or active service at apply time, the apply refuses and the manager is sent to the normal editors. It never replays initial creation against a live business.
- **No event.** Decision 6. State is derived from data.
- **Access.** Manager only, like `POST /resources` (not staff-or-manager like `POST /services`). Verified: the BFF `resource.controller.ts` declares `@Roles('MANAGER')` (line 36), as does the BFF `tenant.controller.ts`. The new onboarding controller must declare the same. See [Entitlements](#entitlements-permissions-and-navigation) for the feature matrix.

The shape of a staff resource for a person not yet invited is moot under decision 3: only people who already exist are referenced, and a pending invitation counts (`BookingStaffAdapter.findActiveById` checks `isActive` only).

### Resource-only and staged services

Both come from the owner decisions D1 and D2. Domain facts were read in `service.aggregate.ts` (`setLegs`) and `resource-requirement-availability.ts`.

| Case | What the apply writes | What it must not write |
| ---- | --------------------- | ---------------------- |
| **Resource-only (D1)** | Space (ROOM) resources and optional EQUIPMENT resources. Each service gets ROOM, and optionally EQUIPMENT, requirements. Who picks the sala is set per service (resource-only only): customer chooses or the system assigns. No tenant-wide staff question there (no STAFF). Capacity is the number of eligible space units. Tenant hours apply | **No STAFF requirement.** No staff resource. No `maxCapacity` (open desks serving several people at once are out of scope) |
| **Flat service** | Flat requirements through the existing requirements operation | Legs |
| **Staged service (D2)** | Legs through the existing legs operation (`PUT` legs). At least 2 stages, each with name, duration and the transition to the next. Total duration is computed (sum of stages plus transitions), never typed. Assignment mode is AUTO | Flat requirements and a service-level `bufferAfterMinutes` (`setLegs` clears both; transitions replace the buffer). Customer-selected duration policy (not allowed with legs; onboarding uses fixed duration only) |

Rules for a staged service:

- **Several requirements of one type per stage and per flat service (TD72 Story 4, done).** `duplicate-type` is gone: a service or leg may carry up to 4 requirements per type, each with a label (required once a type appears more than once, unique per type, trimmed and case-insensitive), at most 8 units in total and one LOCATION. Catalogue `uses.room` kinds are alternatives (one pooled ROOM requirement); each `uses.equip` kind is required together with the others and becomes its own EQUIPMENT requirement labelled with the kind name. The package test asserts at most 4 equipment kinds per service or stage and that kind names are unique inside a category (no entry has two equipment kinds today). "Two people at the same time in one stage" is a quantity on the STAFF requirement and is not in the wizard.
- **Every stage owns its who and what.** Each stage always shows the Profissional, Espaço and Equipamento switches and the eligible chips, the same control used at service level. A new stage is pre-filled from the service once; there is no "same as the service" mode, because stages typically use different rooms and equipment.
- **Handed off to Serviços, then Recursos.** Continuity ("the same therapist follows the guest"), customer choice per stage and pools beyond the toggles are not set by the wizard. The UI copy says so.
- **Requirements and legs are separate calls today.** The Booking apply does both in one transaction.
- **Executable acceptance.** The Casa Íris spa scenario in [the scenarios](smart-onboarding_SCENARIOS.md) becomes an acceptance test: Preparação (assistente + sala), Tratamento (terapeuta + sala), Descanso (sala), Finalização (terapeuta + sala).

**Wave 0 spike (resource-only).** The only domain evidence that a service without a STAFF requirement books is that `assertResourceRequirementsAvailable` does not require a STAFF type. Prove a booking of such a service completes end to end (request, approval or auto-approval, calendar, notifications, loyalty).

### Kind-level apply (2026-12-18)

Recommended D29–D32, to confirm at story discovery. Verified against `resource-requirement.ts` (selection modes `NONE`, `CUSTOMER_CHOICE`, `AUTO_ANY`, `AUTO_FUNGIBLE_POOL`; `resourcePoolIds` null = any) and `service-leg.ts` (`requires-resource-requirement`).

| Answer | What the apply writes |
| ------ | --------------------- |
| Não on salas or equipment | Nothing: no resource and no requirement of that type |
| Sim | One SALA (ROOM) or EQUIPMENT resource per unit, named "<kind> <n>". A service gets one ROOM requirement (quantity 1) whose pool is the unit ids of the sala kinds it ticks, and one EQUIPMENT requirement per equipment kind it ticks (quantity 1, label = the kind name, pool = that kind's units; TD72 Story 4). An empty tick set on a Sim is rejected. A Sim kind with 0 units is invalid |
| Tenant-wide customer choice | `CUSTOMER_CHOICE` or `AUTO_ANY` on the STAFF requirement of every flat service. A staged service is system-assigned (legs are AUTO), so it ignores a CUSTOMER answer |
| "Todos, por padrão" / "Escolher quais" | Pool null (any, new staff join automatically; recommended) / explicit ids (an empty list is rejected) |
| Resource-only | No STAFF resource or requirement. SALA requirement per service (pool from its ticks), EQUIPMENT optional, selection mode per service from the per-service choice. The limits page requires at least one sala; a service with no sala in `uses` is valid and gets a sala chosen on the services page |
| Catalogue-supplied stages | Applied (written as legs) only when the manager has a kind a stage uses; each stage needs at least one requirement from its `staff` flag and its kinds; otherwise one block. Flagged as a suggestion, never overrides a manual structure change |
| A kind used by no service | Review warning `UNUSED_KIND` (not a blocker). Removing the last kind a stage uses blocks the review (`STAGE_REQUIRES_RESOURCE`) |
| Flat service with no sala, no equipment | Valid (STAFF requirement only). Not yet proven for a service with no requirement at all (Wave 0 spike) |
| Category change after answering | Not decided (reset, keep or re-suggest); open |

### The handoff between draft and Booking

**Problem.** The plan applied must equal the revision the manager reviewed. Two contexts own the two sides.

**Precedent.** `apps/bff/src/features/platform/signup.service.ts` is the nearest: it validates, reserves, provisions and releases across Platform and Billing ([BFF architecture](../../BFF_ARCHITECTURE.md), note under "NestJS Module Structure"). That is an orchestration with compensation, not a read-from-A-then-write-to-B relay. The BFF docs neither bless nor forbid a read-then-write relay, so there is no exact precedent.

**Recommended direction, to confirm in a Wave 0 spike** (D5):

1. Platform moves the draft to `APPLYING` with a compare-and-set on `revision`. Edits are rejected while the draft is `APPLYING`.
2. The BFF sends the plan with `draftId` and `draftRevision` to Booking. The receipt is unique on `(tenant_id, draft_id, draft_revision)`.
3. Platform moves the draft to `APPLIED`.

A crash after step 1 or 2 leaves `APPLYING`, which resumes safely because the Booking apply is idempotent by receipt. **Alternative to evaluate:** a Booking use case reading the draft through a Platform port (same-process port-and-adapter, the documented last resort). The spike chooses, and records the choice in the architecture doc.

### Recovery after the apply

Recommended (D4). Statuses are `EDITING`, `DEFERRED`, `APPLYING`, `APPLIED`, `FINISHED` (transition table in [the data model](smart-onboarding_DATA_MODEL.md)).

- The current-draft lookup and the partial unique index on `(tenant_id)` include `EDITING`, `DEFERRED`, `APPLYING` and `APPLIED`.
- An `APPLIED` draft resumes at step 6 (No ar) even though the tenant already has services. First-run eligibility therefore has the clause "or an APPLIED or APPLYING draft exists".
- The website part is derived from the hotsite's `isPublished`, not from an extra status.
- The Booking apply is never replayed (receipt).

### Locks and concurrent writers

Recommended (D6).

| Topic | Design |
| ----- | ------ |
| Staff lock | The apply reuses the existing staff key `tenantstaff:<tenantId>:<staffId>` (`typeorm-tenant-lock.adapter.ts`, line 18), taken in **one batched call with ids sorted**. This is the same staff key, not a new one |
| Catalogue rule | `docs/LOCK_CATALOG.md` lists L1 keys as "never combined with each other in one transaction today". Taking several staff locks in one apply is a first, so the catalogue needs a **new rule** (one batched call, deterministic order), not only a new entry. The `lock-catalog-coverage` detector applies |
| Order | A2 (tenant-staff, L1) then A3 (`lockResources`, L3). A3 is never taken before A2 |
| Apply advisory key | The earlier wording "the key is new" referred only to an optional onboarding-apply advisory key, a new namespace `onboardingapply:<tenantId>` that is free to choose because it has never shipped. It is not a different staff key |
| Concurrent writers | `CreateService` and `CreateResource` take no shared guard, so a dashboard creator can run during the apply. The apply re-checks "no active service and no non-LOCATION resource" inside its transaction, under the apply lock. The worst case is one extra service or resource, not corruption |
| Test | A simultaneous-manual-create integration test (T02): one manager applies while another creates a service and a resource by hand. Assert no corruption, and that either the apply refuses as configured or the extra record is the only difference |

Recommendation: document the worst case, add the test, and do not serialize every creator.

### Settings concurrency

Recommended (D7). `UpdateTenantSettingsUseCase` takes `findByIdForUpdate`, deep-merges and saves. It has no expected-revision input and does not revalidate existing resources (verified in `update-tenant-settings.use-case.ts`). The draft revision protects the draft only.

- Accept last writer wins on the sections a step owns. A first-run tenant has no resources yet, and the Booking apply validates resource hours against tenant hours at apply time.
- A conditional update on the expected `updatedAt` would be a backend change and is not recommended for the MVP.
- Owner to confirm. Until then it is listed as open in [the gap analysis](smart-onboarding_GAP_ANALYSIS.md).

## Business name and slug

Recommended (D8). Step 1's name edit uses the existing `PATCH /tenants` (BFF `apps/bff/src/features/platform/tenant.controller.ts` method `rename`, backend `RenameTenantUseCase`). The slug is read from the tenant, shown read-only and never recomputed in the browser. The shared link uses the real slug. This adds API row H05 (rename). The prototype recomputed the slug from the name, which was a bug and is fixed. The backend controller carries `@RequiresFeature('HOTSITE')` at class level (`tenant.controller.ts` line 14), so rename follows the HOTSITE entitlement. Whether rename should have its own entitlement is on the verify list.

## Website without a template, and sample testimonials

### Sample testimonials (D9, recommended)

Applying a template with sample content turns the Depoimentos module off by default. The review plan (A06) and the publish action treat "sample testimonials enabled" as a **blocker** until the manager replaces them or switches the module off. This is enforced in the BFF and Platform draft validation, not only in the UI. The hotsite domain behavior is unchanged.

### "Sem modelo" default layout (D10, recommended)

| Module | Rule |
| ------ | ---- |
| Sobre (about) | Always, from the description or the category's default copy |
| Como funciona (how) | Always, from the category's default copy |
| Serviços | From the saved services |
| Contato | Only when any contact field is filled |
| Booking action | Always |
| Depoimentos, Galeria, contact form | Never by default |

Publishing succeeds with no AI answer and no template. A missing optional field omits its section. Because a new tenant's layout is `[]`, the wizard saves this layout before publishing.

## Readiness before publishing

Recommended (D11). After the Booking apply, "Verificar agenda" uses the real availability engine (A08) and returns the first available slot. Before the apply any time shown is labelled "estimativa".

| # | Outcome | What the screen does |
| - | ------- | -------------------- |
| 1 | Configuration valid and available | Shows the first slot, offers publish |
| 2 | Valid but fully booked | Offers another date |
| 3 | Invalid configuration | Names the problem and the step to fix |
| 4 | Availability temporarily unavailable | Retry |
| 5 | Scheduling applied, publication failed | Retry only the website |
| 6 | Website published, verification failed | Explains, offers a retry of the check |
| 7 | Saved without publishing | Says how to publish later |

## Autosave contract

Recommended (D12).

- Debounced save about one second after the last edit, and an immediate save on step change.
- A visible indicator: *Salvando…*, *Rascunho salvo*, *Não salvamos. Tentar de novo*.
- Unsent edits are kept when a save conflicts.
- The save on page close (`keepalive`) is best effort, not a guarantee. What can still be lost: the browser dies and the network fails together.
- No "Salvar e sair". The owner's earlier decision stands. **Open for the owner:** an external reviewer disagrees.

## Contact and phone

The 12 contact fields are decided (owner, 2026-12-16). The rest of this paragraph is recommended (D15). Local Brazilian phone numbers are converted to E.164 with the existing parsers (the settings form parsers the Contact step reuses; confirm the exact helper at story discovery). Contact is live settings and not draft data.

## First-run entry

Hours always exist on a new tenant (default Monday to Friday 09:00–18:00, Saturday 09:00–17:00, Sunday closed), so hours cannot signal "nothing configured". The rule is composed in the BFF because services and the hotsite live in different contexts.

**Rule (landing-only entry is decided; the rollout marker and the APPLIED clause are recommended, D17).** The manager lands on `/dashboard` after login, **and**:

- no active service, **and** no non-LOCATION resource, **and** the site is unpublished, **and** no `DEFERRED` or `FINISHED` draft exists, **or**
- an `APPLYING` or `APPLIED` draft exists (recovery, [D4](#recovery-after-the-apply)).

**Rollout marker.** Older empty tenants are not enrolled automatically. A marker on the tenant (or a rollout date compared to `createdAt`; the spike picks one) limits automatic enrollment to tenants created after launch. Older empty tenants get a "Configuração guiada" card instead.

**Dismissal is per tenant.** There is one draft per tenant, so "Fazer depois" hides the welcome for every manager of that tenant. The UX says so. Existing tenants that already have a service never see the wizard. No reopen path exists in the wizard (D3).

## Entitlements, permissions and navigation

Recommended (D19). The backend staff controller carries `@RequiresFeature('HOTSITE')` (`staff.controller.ts` line 63), so the team list needs HOTSITE. On a plan without it the call returns a 403; the Serviços step must show the locked state and never fail silently.

| Operation | Feature | Role |
| --------- | ------- | ---- |
| Booking apply | `BOOKING` | Manager only |
| Settings update (hours, contact) | `HOTSITE` | Manager only |
| Site save, template, publish | `HOTSITE` | Manager only |
| Staff list | `HOTSITE` | Manager (verified controller-level) |
| Rename tenant | `HOTSITE` at backend class level; confirm whether rename needs its own entry | Manager (BFF `@Roles('MANAGER')`) |

Each route also needs an explicit `@SuspensionAccess` (the `tenant-access-route-metadata` detector). A locked step says so instead of failing at the end. A trialing tenant has every feature.

**Registry and navigation obligations.**

- Every new `page.tsx` route (`/dashboard/onboarding`, `/dashboard/how-to`) needs an entry in `apps/web/shared/lib/billing/feature-registry.ts`. `feature-registry.spec.ts` fails on an unmapped page.
- A navigation item needs an entry in `apps/web/shells/dashboard/model/dashboard-nav.ts`.
- The "Configuração guiada" card for older empty tenants follows UC-130's banner placement: `SubscriptionBanner` is manager-only and "mounted once above the page content" (`docs/USE_CASES.md`, UC-130). It does not live in a shared dashboard shell, because none exists.

## Catalogue pinning and demand

Recommended (D18).

- The draft stores the **resolved** suggestions (service names, minutes, copy) at category choice, plus `catalogue_version`. A later package release never changes or breaks an existing draft.
- Demand: store **no free-text search terms** until a review process and a retention policy exist. Count matched versus unmatched searches only. This replaces the earlier `platform.onboarding_category_demand` table with a term column (superseded).
- Counters carry no tenant link.

## Retention

Proposals (D20), owner to confirm. All go into the M27 purge participant lists.

| Data | Retention |
| ---- | --------- |
| Draft answers | Deleted 30 days after finishing, 90 days when abandoned |
| Apply receipts | Live as long as the tenant, purged with it (tiny, give idempotency and audit) |
| Demand counters | No tenant link, nothing to purge per tenant |
| AI usage counters | Per tenant per day, pruned after 35 days |

## Service field rules

Recommended (D21). The invented 720-minute duration cap is removed: the backend requires a positive integer duration with no maximum (an all-day rental needs 1440). Loyalty points default to 0, the service creation form's default. Price is in BRL and greater than zero. Wave 0 confirms a single apply can carry the loyalty value that `create-service` requires.

## Website text drafting

A new Platform use case over the existing `ILlmProvider.complete({ systemPrompt, history: [], userMessage, maxOutputTokens, model? })`. It is chat-shaped but works for one turn. What must change or be added:

- The adapter's timeout is fixed at 8 s and the chatbot's default output is 300 tokens, both tuned for chat. Three site sections need more. A per-call timeout and token option is needed, and the BFF timeout stays above the backend's.
- **Budget.** Its own small daily counter per tenant (a new table or a settings key), so drafting cannot drain the chatbot's caps. `ChatbotProviderBalance` is a per-provider health row, not a per-tenant budget. The counter and its limit are spike items.
- Do **not** copy the failure handling of `send-chat-message.use-case.ts`: on a provider error it writes a FAILURE row to `ChatbotProviderBalance`, a per-provider health row shared by every tenant. Drafting failures must never reach it. Drafting has its own outcome record.
- **Fallback.** Provider error, timeout, exhausted budget or failed validation falls back to the category's default copy (new work; the chatbot has no fallback). Failure never blocks setup, and the response says the text is a default.
- **Validation of generated fields.** Every returned field is checked before it is offered: expected fields present, length bounds, plain text only (no markup), the locale of the tenant, no contact data or prices the manager did not provide. A field that fails is replaced by the category default copy, field by field.
- **Unsupported factual claims.** The prompt forbids claims the manager did not supply (years in business, awards, certifications, prices, guarantees, the number of customers). A review step compares the output with a short list of risky patterns where feasible. Nothing is saved without the manager's review, which is the final guard.
- The undici retry, provider-selection and per-attempt-timeout rules of `docs/ENGINEERING_RULES_BACKEND.md` § OpenRouter chatbot apply.
- Input: category, business name, service names, the description. No contacts, prices or customer data. The description is never logged. Output is a suggestion, never saved by this call. "Escrever de novo para este modelo" is a manager click and sends the chosen template's section list.

## Como fazer is a separate feature

Content and presentation in the web app, nothing in the draft. It needs stable `data-tour` anchors on the live screens (none exist today, and a tour library is not installed), a lesson player, and a decision on where "finished lesson" is stored: device storage needs no server, a per-user preference works across devices, a tenant-and-user table is the heaviest. Recommended for the first release: device storage. First lesson: "Do pedido ao atendimento". It is a second milestone, planned after the onboarding ships.

## Out of scope: reconfiguration

The wizard does not reconfigure a live business (D3). CAND-14 and API A10 are out of this milestone. A future "Guided Reconfiguration" is its own discovery and must answer what the earlier design left open: a diff against live data, preserving manual edits and bookings, and future-commitment checks. After `FINISHED` the manager edits in Serviços, Recursos, Horários or Configurações, and Hotsite.

## Proposed story cut (before promotion)

Planning estimate (D22, recommended). It replaces the earlier 22–26 stories and is fixed after the Wave 0 spikes. Each story carries its unit, integration, UI, accessibility, locale and E2E obligations.

| Wave | Scope | Stories |
| ---- | ----- | ------- |
| 0 Spikes | Handoff and apply states · resource-only end to end · lock rule · eligibility and dismissal · multi-stage mapping · kind-level pools and zero-requirement service validity | 5–6 |
| 1 Foundation | Catalogue package content (English kind keys, definition files and pt-BR/en copy for 15 types plus Outro, from the JSON) · catalogue package validation test (uses kinds exist, at most 4 equipment kinds per service or stage, stage needs a requirement, at least 2 stages, minutes, key parity) · draft answers schema v1 (roomAsk, equipAsk, pickStaff, kinds and units, uses, stage origin, in BFF and backend) · draft aggregate, revision, retention. Owner review of the "~" catalogue entries is a launch gate, not a story | 8–10 |
| 2 Booking | Booking plan builder for kind-level eligibility (units to pools, selection modes, legs, resource-only), `UNUSED_KIND` and `STAGE_REQUIRES_RESOURCE` in the review plan, validation, atomic apply, locks, receipts | 6–7 |
| 3 Orchestration | Readiness, BFF orchestration, permissions, recovery | 4–5 |
| 4 Screens | Entry, welcome, resume, business · Serviços sub-pages (solo, team salas and equipment pages with Não/Sim and Desfazer, resource-only limits page) · tenant-wide customer choice and resource-only sala/equipment choice · per-service per-kind checkboxes with unit counts, added-kind propagation and unused-kind warning · catalogue stage suggestions with single-block fallback · wording and i18n (sala, espaço) · hours, contact | 11–14 |
| 5 Website | Defaults, templates, AI drafting, publication | 5–6 |
| 6 Close | E2E, accessibility, instrumentation, rollout | 3–4 |

About 42–52 stories, excluding Como fazer (about 8: anchors, player, lesson content, progress, tests).

## Test and evidence plan

### Cross-cutting checks

- **Isolation.** A different tenant's draft is unreachable even for a person who manages both. Every query filters by tenant. The catalogue is tenant-neutral.
- **Concurrency.** Two managers start together (one draft), edit the same revision (one wins, the other sees a conflict and keeps unsent edits), apply twice with the same request id (one set of records), apply twice with two ids (the second refuses as configured). Plus T02: a simultaneous manual create during the apply.
- **Atomicity.** A failure at any point of the Booking apply leaves nothing created. A failed publish after a successful apply keeps the applied setup. A crash while `APPLYING` resumes without duplicates.
- **Entry.** A deep link never triggers the wizard. An existing tenant never sees it. A dismissed manager is not prompted on the next login, and neither is another manager of the same tenant. An older empty tenant sees the card, not the wizard.
- **Plan limits.** A tenant lacking `HOTSITE` or `BOOKING` sees the locked step, never a 403 at the end.
- **Drafting.** Provider failure, timeout, invalid fields and exhausted budget all return the default copy and setup continues.
- **Accessibility (D23).** Every input has an associated label. Repeated inputs name their service. Validation moves focus to the first invalid field. Errors link with `aria-describedby`. Tabs and advanced sections are keyboard operable. On mobile the action bar never hides an invalid field.

### Representative scenarios (acceptance-test seed, D25)

| # | Scenario | Exercises |
| - | -------- | --------- |
| 1 | Solo car wash | Só eu, flat service |
| 2 | Car wash with two bays and three workers | Team, space units, capacity meter |
| 3 | Barbershop (`barber`) with several professionals | Per-service eligibility, tenant-wide customer choice |
| 4 | Newly created team with no invited workers | Only the manager exists, capacity message, inline invite form |
| 5 | Spa with stages | Legs, Casa Íris acceptance |
| 6 | Court rental (resource-only) | No STAFF requirement, customer or system picks the space |
| 7 | Clinic or dentist with salas and specialties | Staff plus salas, per-service eligibility |
| 8 | Unknown category through Outro | No suggestions, same questions |
| 9 | Tenant with partial configuration | Eligibility refuses, card instead of wizard |
| 10 | Two managers at once | Revision conflict, dismissal is per tenant |
| 11 | AI unavailable | Default copy, setup continues |
| 12 | Website publication failure after apply | Outcome 5, retry only the website |
| 13 | Team answering Não to salas and equipment | No resource, STAFF-only services |
| 14 | Team with a Sim kind no service uses | `UNUSED_KIND` warning, apply allowed |
| 15 | Salon colour, pet bath and groom, spa full treatment | Catalogue stages applied only with the stage kind; one block otherwise; a manual change not overridden |
| 16 | Tenant-wide CUSTOMER with a staged service | Staged service stays system-assigned |
| 17 | Resource-only with a service that has no sala in `uses` | Valid, sala chosen per service |

### Analytics

D24, recommended. No PII, no service names, prices or contact data. Events: welcome accepted · step completed · time to first service · time to first verified availability · time to publication · link copied or shared · first real booking · return after "Fazer depois". "Time to publication" is also the metric that later validates or replaces any time claim (D13).

## Verify at story discovery

Things the review could not settle from the code. None changes the direction, each changes a story.

**Resolved since the first version (removed from the list):** whether a single apply carries the loyalty value (now D21, default 0, confirm in the spike) · the drafting counter's home stays a spike item below · whether the BFF `@Roles('MANAGER')` exists (verified in `resource.controller.ts` line 36 and `tenant.controller.ts` line 13).

| # | Item | Why it matters |
| - | ---- | -------------- |
| 1 | Resource-only end to end: a booking of a service with no STAFF requirement completes (request, approval, calendar, notifications, loyalty) | D1 depends on it. Only the availability check was read |
| 2 | Stage selection modes: which assignment modes `setLegs` allows besides AUTO, and how a customer-picks-the-space service maps | Defines what the wizard may offer in resource-only and staged services |
| 3 | Whether narrowing tenant hours revalidates existing resources | D7. `UpdateTenantSettingsUseCase` does not (verified), but a later resource edit may |
| 4 | Whether a schema-completeness guard covers the `platform` schema for the M27 purge | Retention and purge |
| 5 | Whether `StaffInvited` mails at once | Decides whether the inline invite may send while the draft is still being set up (the form says "o convite é enviado agora") |
| 6 | The buffer: a new tenant's `serviceBufferMinutes` defaults to 60, long for most businesses | The wizard writes the category's suggestion and the Hours step shows it as a choice |
| 7 | The per-tenant drafting counter's home and its daily limit | AI budget |
| 8 | Whether `RenameTenant` needs its own feature entitlement | D19. Class-level HOTSITE seen, nothing more |
| 9 | Hotsite sub-claims never verified: the exact endpoints list, and that publishing an empty layout fails (`HotsiteNoEnabledModulesError` exists in `hotsite-config.aggregate.ts`, but the publish path was not traced) | D10 |
| 10 | The rollout marker's form (tenant flag versus a rollout date) | D17 |
| 11 | The exact E.164 parser the settings form uses | D15 |
| 12 | The handoff shape: APPLYING with compare-and-set versus a Booking-side port | D5, Wave 0 |
| 13 | How "Todos" maps to `resourcePoolIds` (null recommended) and what happens to a person invited later | D30 |
| 14 | Tenant-wide CUSTOMER with a staged service, and with a single professional | D30 |
| 15 | A service with no requirement at all (the resource-only spike proves only the absence of a STAFF requirement) | D32 |
| 16 | That a ROOM requirement whose pool spans several kinds works with `AUTO_ANY` (versus `AUTO_FUNGIBLE_POOL`) | D29 |
| 17 | Owner review of every catalogue entry (all marked ✓ or ~, none reviewed) and the lifecycle of the confidence mark (build-time only or shipped) | Launch gate |
