# Implementation design

[Smart onboarding](smart-onboarding.md) · Verified against the code on 2026-12-16 and corrected after the audit the same day · Discovery only, nothing here is built or authorized

This document answers where the guided setup lives, what it stores and how it would be built, using the patterns the repository already follows. It is the technical base for the later milestone. Where a statement was read in code it names the file. Where it could not be confirmed it says so, and the item is listed under [Verify at story discovery](#verify-at-story-discovery).

## Decisions taken on 2026-12-16

| # | Decision | Consequence |
| - | -------- | ----------- |
| 1 | The category catalogue ships as a **versioned package**, not an operator-edited database. | No catalogue tables, no per-tenant projection, no operator screens (the old CAND-15/16/17 and P01–P07 are dropped). Adding a business type is a reviewed change plus a deploy, a reversal of the earlier "no deployment" goal. A port keeps a database possible later. |
| 2 | **Hours and contact are saved step by step** through the existing tenant settings update. Only the Booking graph (services, resources, requirements) is applied atomically, once, at go-live. | UC-075's "roll back the whole configuration" is narrowed to the Booking graph. No cross-context transaction is needed. |
| 3 | **The wizard never invites people.** It lists people who already exist (the manager, active staff, staff with a pending invitation) and tells the manager to invite the rest in Equipe. | No invitation side effects, no email, no race on invitations inside the apply. The Serviços step and the published screen say it explicitly. |
| 4 | **First-run entry** is decided on the post-login dashboard landing only, never on a deep link. | See [First-run entry](#first-run-entry). |
| 5 | **Rehearsal (CAND-12) is dropped.** Como fazer teaches the booking flow with the real one. | No simulated customer or manager views, no side-effect-free decision API, no A09. |
| 6 | **No new domain event** for the MVP. | `TenantSchedulingBootstrapped` is unbuilt and has no consumer today. Setup state is derived from data. UC-075 is reworded at promotion. |
| 7 | Onboarding is **not a new bounded context**. The draft belongs to Platform, the apply belongs to Booking. | See [Ownership](#ownership-and-layout). |
| 8 | The milestone number is chosen at promotion. **M28–M30 are reserved** for billing targets. | |

## Ownership and layout

The repository forbids a standalone top-level domain for something that belongs to an existing context, and forbids SQL joins across contexts. The split follows from that.

| Concern | Context | Where it goes |
| ------- | ------- | ------------- |
| Draft (answers, progress, revision), category catalogue read, website-text drafting, demand records | **Platform** | `apps/backend/src/contexts/platform/{domain,application,infrastructure}`, next to `HotsiteConfig` and `LeadFormConfig`, the nearest precedent for a per-tenant optimistic-revision record |
| Apply of services, resources, requirements, legs, policies, and its replay receipt | **Booking** | A new use case beside `create-service` and `create-resource`, reusing their domain methods. Not a chain of HTTP calls |
| Hours, contact, booking rules | **Platform** (existing) | `PATCH /tenants/settings` (`UpdateTenantSettingsUseCase`), unchanged |
| Site, template, logo, publish | **Platform** (existing) | `GET /tenants/hotsite/templates`, `POST …/templates/:id/apply` (pure, persists nothing), `PATCH /tenants/hotsite`, `POST /tenants/hotsite/publish`, `POST /tenants/hotsite/images/signed-url` |
| People | **Staff** (existing) | Read only. Invitation stays in Equipe |
| Orchestration across contexts | **BFF** | A slice under `apps/bff/src/features/platform/` (flat: controller, `.schemas.ts`, `.types.ts`, `.mapper.ts`). It reads the draft from Platform and sends the plan to Booking. It carries no entitlement check of its own. **Open architecture decision:** the BFF docs describe orchestration as synchronous reads, so a read-then-write relay has no precedent. Alternatives: a Booking-side port into Platform, or the client sending the plan (never trusted). Decided at promotion |
| Screens | **Web** | `apps/web/features/platform/components/onboarding/` (the wizard) reusing `SettingsHoursSection`, `SettingsContactSection` and the settings form parsers and validators. Routes stay thin under `apps/web/app/dashboard/` |
| Catalogue | **Package** | `packages/onboarding-catalogue`, modelled on `packages/hotsite-templates` |
| Lessons (Como fazer) | **Web content** | A separate feature and, later, a separate milestone. See [Como fazer](#como-fazer-is-a-separate-feature) |

Everything in code is English: routes (`/dashboard/onboarding`, `/dashboard/how-to`), i18n keys (`dashboard.onboarding.*`), `data-testid` and `data-tour` values and step ids (`business`, `services`, `hours`, `contact`, `site`, `live`). The CI `english-names` detector enforces it. Portuguese appears only in locale values and catalogue copy.

## Where each piece of information lives

| Information | Home | Notes |
| ----------- | ---- | ----- |
| Category definitions, synonyms, suggested services (no price), space and equipment kinds, why-sentences, buffer suggestion, recommended template key | `packages/onboarding-catalogue`, one definition file per type plus `copy/{pt-BR,en}` | A test that both locales have the same keys, as in the template package (`copy.spec.ts`). No images, so no asset sync |
| Business name, category choice, services (name, duration, price, loyalty points), team references, rooms and equipment units, stages, website description, chosen template key, step progress and revision | `platform.onboarding_drafts`, one JSONB answers document plus typed columns | Prices are the manager's. A draft may hold a blank price while editing |
| Opening hours, approval mode, buffer | `tenants.settings` (`businessHours`, `booking.autoApproveEnabled`, `booking.serviceBufferMinutes`) | Written when the step is finished. **Not copied into the draft**: a resume reads the live settings |
| Phone, e-mail, WhatsApp, address (CEP, street, number, complemento, district, city, estado), Instagram, Facebook | `tenants.settings.businessInfo` | Same. Not in the draft, so contact data adds nothing to the purge inventory. The e-mail is also the Reply-To of every tenant e-mail. Estado is required by the backend when an address is set |
| Site content, template effect, logo, colors | `hotsite_configs` through the existing save | A template apply returns a materialized draft and persists nothing. The wizard saves it with the normal save. The undo is client-side and only works before that save. Applying also replaces section images, and a later save deletes the tenant's own superseded uploads irreversibly, which matters for a business that reopens the wizard (the web warns before applying) |
| Services, resources, requirements, legs | Booking tables | Created by the apply, once |
| Apply receipt | `booking.onboarding_applications` | `tenant_id`, `request_id`, `draft_id` (opaque), `draft_revision`, `input_digest`, result JSON, `actor_id`. Unique on `(tenant_id, request_id)` and `(tenant_id, draft_id, draft_revision)` |
| A search with no matching category | `platform.onboarding_category_demand` (candidate) | `tenant_id`, normalized term (bounded length), count, first and last seen. Unique `(tenant_id, term)`. No user id. Written by its own command, never by a GET |
| A finished lesson | Open, see Como fazer | Not in the draft |

Draft columns: `tenant_id`, `id` (UUIDv7), `status` (`EDITING`, `DEFERRED`, `APPLIED`, `FINISHED`), `revision`, `last_step`, `category_key`, `catalogue_version`, `answers` JSONB (schema-validated), `created_by`, `updated_by`, timestamps. A partial unique index on `(tenant_id)` for `EDITING` and `DEFERRED` gives one current draft per tenant. Every index starts with `tenant_id`. Retention: a finished draft's answers are deleted 30 days after finishing and an abandoned draft after 90 days (proposal, owner to confirm). That cleanup is a cross-tenant system job, so it needs a standalone index on `updated_at`. The table is added to the M27 PLATFORM participant list and to the purge data map before launch, and `booking.onboarding_applications` gets a BOOKING row there too.

## How a manager moves through it

1. **Landing.** `apps/web/app/dashboard/page.tsx` today only redirects to the bookings page. The first-run check goes there. It is the only place that sees a post-login landing and never a deep link (`auth-staff-login.flow.ts` always sends the manager to `/dashboard`). `dashboard/layout.tsx` exists but only holds the dismissed-banners provider: each section has its own shell, so there is no shared shell, and a banner elsewhere would have to be repeated in each section layout. The new routes `/dashboard/onboarding` and `/dashboard/how-to` also need entries in the feature registry, whose spec fails on an unmapped page.
2. **Business.** `POST /onboarding/drafts` (idempotent: returns the existing draft). The catalogue is read once for the locale and searched in the browser. A search with no match calls the demand command.
3. **Services.** Edits save to the draft on step change and on page close. The team list comes from the staff read. Invitations are not offered here.
4. **Hours.** The settings schema checks only the HH:MM format of each day. `close` after `open` is enforced by the domain validator, so the wizard validates it in the browser too, or the manager would get a 422 instead of a field message. On Continue the step calls the existing settings update with `businessHours`, `booking.autoApproveEnabled` and `booking.serviceBufferMinutes`. Hours must be saved before any resource carrying working hours is created, because `Resource.assertValid` checks a resource's hours against the tenant's.
5. **Contact.** On Continue the step calls the same update with `businessInfo`. The CEP lookup is the existing one. It is network I/O and stays outside any transaction.
6. **Site.** The description first, then the optional website text from the model, then the optional template strip (applied locally, saved with the normal hotsite save), then logo and color. Skipping leaves the layout the tenant already has.
7. **Live.** One action applies the Booking graph (A07) and then saves and publishes the site. "Salvar sem publicar" applies the Booking graph and leaves the site unpublished. A failure after a successful apply keeps the applied setup, shows what was saved and offers retry.

A new tenant's site starts with an empty layout and publishing fails until a module is enabled, so step 6 must always save a layout before step 7 publishes.

## The Booking apply

The one place that needs a real transaction. It is a new Booking use case, not a controller loop over existing endpoints, because creating a service and setting its requirements are separate calls today and the requirements need the resources to exist first.

- **Input.** The BFF reads the draft from Platform and sends the plan with `requestId`, `draftId`, `draftRevision`. The backend never trusts the plan: it re-validates every rule through the domain aggregates and re-reads the current tenant state.
- **One `txManager.run`.** Create room and equipment resources, create the staff resources for the people the manager marked, create the services, set requirements, legs and booking policy, write the receipt. No `save()` outside the callback (the `transactional-save` detector requires it to be textually inside).
- **Locks.** A STAFF resource takes the tenant-staff lock (A2, level L1 in `docs/LOCK_CATALOG.md`), one staff id per call. The catalogue says L1 entity keys are "never combined with each other in one transaction today", so locking several staff in one apply is a first and needs a catalogue **rule** (a single batched lock in deterministic order), not only a new entry (the `lock-catalog-coverage` detector). The resource-level lock A3 (`lockResources`, L3) must not be taken before A2. The advisory key is new, so it can be namespaced freely.
- **After commit.** Page revalidation (`revalidatePublicPages`) and any storage call run outside the transaction. Nothing crosses a service boundary inside it.
- **Replay.** The same `requestId` and digest returns the original ids. A different digest with the same `requestId`, or a second apply of the same `(draft, revision)`, conflicts. If the manager's connection dropped, the client reads the receipt before repeating.
- **Already configured.** If the tenant has any non-location resource or active service, the apply refuses and the manager is sent to the normal editors. It never replays initial creation against a live business.
- **No event.** Decision 6. State is derived from data.
- **Access.** The apply is **manager only**, like `POST /resources` (not staff-or-manager like `POST /services`), and the BFF route is `@Roles('MANAGER')`. `@RequiresFeature('BOOKING')` for the apply and `@RequiresFeature('HOTSITE')` for settings and site, each with an explicit `@SuspensionAccess` (the `tenant-access-route-metadata` detector). Settings and site writes fail for a plan without `HOTSITE`, the Booking apply for a plan without `BOOKING`, so a locked step must say so instead of failing at the end. A trialing tenant has every feature.

The unresolved shape of a staff resource for a person not yet invited is moot under decision 3: only people who already exist are referenced, and a pending invitation already counts (`BookingStaffAdapter.findActiveById` checks `isActive` only).

## First-run entry

Hours always exist on a new tenant (Monday to Friday 09:00–18:00 by default), so hours cannot signal "nothing configured". Proposed rule, composed in the BFF because services and the hotsite live in different contexts: the manager lands on `/dashboard`, **and** the tenant has no active service, **and** no non-location resource, **and** the hotsite is unpublished, **and** no draft with status `DEFERRED` or `FINISHED` exists. A manager who dismisses it creates or keeps a `DEFERRED` draft, so a dismissal survives logins and devices. Existing tenants that already have a service never see it. A future "reopen" lives in Configurações and uses the compare-and-update path, never the initial apply.

## Website text drafting

A new Platform use case over the existing `ILlmProvider.complete({ systemPrompt, history: [], userMessage, maxOutputTokens, model? })`. It is chat-shaped but works for one turn. What must change or be added:

- The adapter's timeout is fixed at 8 s and the chatbot's default output is 300 tokens, both tuned for chat. Three site sections need more. A per-call timeout and token option is needed, and the BFF timeout stays above the backend's.
- Its own small daily counter per tenant (a new table or a settings key), so drafting cannot drain the chatbot's caps. `ChatbotProviderBalance` is a per-provider health row, not a per-tenant budget.
- Do **not** copy the failure handling of `send-chat-message.use-case.ts`: on a provider error it writes a FAILURE row to `ChatbotProviderBalance`, a per-provider health row shared by every tenant and the chatbot's only failure signal. Drafting failures must never reach it, or they could degrade the chatbot for everyone. Drafting has its own outcome record and its own fallback to the category's default copy, which is new work (the chatbot has no fallback). Failure never blocks setup, and the response says the text is a default.
- The undici retry, provider-selection and per-attempt-timeout rules of `docs/ENGINEERING_RULES_BACKEND.md` § OpenRouter chatbot apply.
- Input: category, business name, service names, the description. No contacts, prices or customer data. The description is never logged. Output is a suggestion, never saved by this call. "Escrever de novo para este modelo" is a manager click and sends the chosen template's section list.

## Como fazer is a separate feature

Content and presentation in the web app, nothing in the draft. It needs stable `data-tour` anchors on the live screens (none exist today, and a tour library is not installed), a lesson player, and a decision on where "finished lesson" is stored: device storage needs no server, a per-user preference works across devices, a tenant-and-user table is the heaviest. Recommended for the first release: device storage. First lesson: "Do pedido ao atendimento". It is a second milestone, planned after the onboarding ships.

## Proposed story cut (before promotion)

Counts are scope estimates, each with its unit, integration, UI, accessibility, locale and E2E obligations.

| Wave | Stories |
| ---- | ------- |
| 0 Spikes and contracts | Atomic Booking apply with a batched staff lock · first-run composition rule and dismissal · single-turn drafting through the model port, own budget and timeout · purge participant and retention for the draft table |
| 1 Backend foundation | Catalogue package and read port (13 types plus Outro, both locales, key parity test) · draft aggregate, table, repository, optimistic revision and conflict · draft use cases (create or resume, save step, defer, finish) · Booking apply use case, receipt, lock entry, audit coverage · website-text use case with fallback and counter · demand command |
| 2 BFF | Onboarding controller and schemas (read, draft, apply, text, demand) · first-run read composition · actor-header forwarding and access declarations |
| 3 Web | Entry, welcome and resume · wizard shell (tabs, action pane, autosave on step change and page close, conflict and save-failure states) · Business step with search and demand · Services step (team references, space and equipment questions, capacity box, stages) · Hours step · Contact step · Site step (description and text, template strip with undo and sample-testimonial warning, logo and color) · Live step (apply, publish, retry, partial state) |
| 4 Close | End-to-end suite on a new tenant for solo and team · accessibility and keyboard audit · i18n parity · feature flag and staged rollout · funnel observations that never log names, drafts or prices |

About 22–26 stories, which sits at the lower edge of the earlier pilot range because the operator surface and the rehearsal are gone. Como fazer is estimated separately (about 8 stories: anchors, player, lesson content, progress, tests).

## Test and evidence plan

- **Isolation.** A different tenant's draft is unreachable even for a person who manages both. Every query filters by tenant. The catalogue is tenant-neutral.
- **Concurrency.** Two managers start together (one draft), edit the same revision (one wins, the other sees a conflict and keeps unsent edits), apply twice with the same request id (one set of records), apply twice with two ids (the second refuses as configured).
- **Atomicity.** A failure at any point of the Booking apply leaves nothing created. A failed publish after a successful apply keeps the applied setup.
- **Entry.** A deep link never triggers the wizard. An existing tenant never sees it. A dismissed manager is not prompted on the next login.
- **Plan limits.** A tenant lacking `HOTSITE` or `BOOKING` sees the locked step, never a 403 at the end.
- **Drafting.** Provider failure, timeout and exhausted budget all return the default copy and setup continues.

## Verify at story discovery

Things the review could not settle from the code. None changes the direction, each changes a story.

1. Whether narrowing tenant hours revalidates existing resources. (`close > open` is answered: only the domain validator enforces it.)
2. Whether a schema-completeness guard covers the `platform` schema for the M27 purge, or only the schemas that already have one.
3. Whether `StaffInvited` mails at once (only relevant to the Equipe handoff copy).
4. The buffer: a new tenant's `serviceBufferMinutes` defaults to 60, long for most businesses. The wizard writes the category's suggestion, and the Hours step must show it as a choice.
5. Whether a single apply can carry the loyalty points value that `create-service` requires (an integer, required).
6. The per-tenant drafting counter's home and its daily limit.
7. How the demand terms are reviewed (free text can hold anything) and who reads them.
