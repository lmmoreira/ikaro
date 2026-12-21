# Candidate use cases

[Discovery](smart-onboarding.md) · Review identifiers only, updated 2026-12-18. **What this answers:** which use cases the guided setup needs, their flows and acceptance criteria. **When to read it:** before writing or promoting a story; the contracts are in [API](smart-onboarding_API.md) and the storage in [Data model](smart-onboarding_DATA_MODEL.md). Map existing UC-075 and UC-129 before allocating canonical numbers. API references H01 (save the site and templates), H02 (publish), H03 (update tenant settings), H04 (stage a logo) and H05 (rename the business) are existing operations. CAND-18, CAND-19, CAND-21 and CAND-22 are presentation and drafting layers over the same shared draft, not a second setup model. **CAND-20 (Como fazer) is a separate feature with no draft.**

Items marked "recommended" are the main agent's recommendations after an external review (confirm at story discovery). Items marked "owner decision" were decided by the owner.

## Status of every candidate

| ID | Title | Status |
| -- | ----- | ------ |
| CAND-01 | Enter guided setup | Active (first-run rule extended, see CAND-28) |
| CAND-02 | Choose a starting point | Active (16 catalogue keys; the JSON is an unreviewed draft) |
| CAND-03 | Resolve relevant questions | Active (three-option who question, see CAND-04/05) |
| CAND-04 | Build a service catalog | Active (rewritten) |
| CAND-05 | Resolve people and facilities | Active (rewritten, resource-only added, rooms and equip pages) |
| CAND-06 | Configure compatibility and stages | Active (rewritten, per-stage needs, catalogue variants) |
| CAND-07 | Set hours and booking policies | Active |
| CAND-08 | Save, defer and resume | Active (autosave honesty) |
| CAND-09 | Review and apply initial scheduling | Active |
| CAND-10 | Check readiness | Active (seven outcome states) |
| CAND-11 | Create an optional website draft | Active |
| CAND-12 | Rehearse as customer and manager | Dropped |
| CAND-13 | Publish and finish | Active |
| CAND-14 | Reconfigure an operating business | **Out of scope** (future Guided Reconfiguration discovery) |
| CAND-15 to CAND-17 | Operator catalogue authoring | Dropped |
| CAND-18 | Run the golden path | Active (includes readiness) |
| CAND-19 | Draft website text from a description | Active |
| CAND-20 | Learn by doing in Como fazer | Active, separate feature |
| CAND-21 | Share contact details | Active |
| CAND-22 | Record a category search with no match | Active (counts only, recommended) |
| CAND-23 | Resume an applied draft after a failed publication | Active (new, recommended) |
| CAND-24 | Hand off to Equipe for team invitations | Active (new, recommended) |
| CAND-25 | Rename the business in step 1 | Active (new, recommended) |
| CAND-26 | Publish a default site without a template | Active (new, recommended) |
| CAND-27 | Block publishing sample testimonials | Active (new, recommended) |
| CAND-28 | First-run eligibility, rollout marker and dismissal | Active (new, recommended) |

### **CAND-01: Enter guided setup**

- **Actor:** Manager
- **Preconditions:** New business has an eligible authenticated manager.
- **Trigger:** First dashboard entry.
- **Main Flow:**
  1. Check role, tenant access, onboarding status and existing configuration under the first-run rule of CAND-28.
  2. Offer a personalized start, skip or resume action.
  3. Create or reuse the shared draft on start.
- **Alternative Flows:**
  - **A1:** Existing setup opens normal dashboard with a Settings action. Missing provisioning data offers retry. Concurrent starts return one draft.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Manager reaches the appropriate entry without repeating signup.
- **Events Triggered:** None.
- **Contract reference:** A01/A03
- **Acceptance criteria:** the welcome promises the outcome (services and prices, hours, a site with its own link), never a number of minutes (recommended). "Você pode parar e continuar depois." is shown. The returning welcome reads "Você já configurou N de 6 etapas. Seus serviços e horários estão salvos." with a Continuar button.

### **CAND-02: Choose a starting point**

- **Actor:** Manager
- **Preconditions:** An editable shared draft exists.
- **Trigger:** Manager searches for or picks a business category.
- **Main Flow:**
  1. Search the catalogue types (15 plus Outro, see [PRESETS](smart-onboarding_PRESETS.md)) by name and synonym in the browser (accent-insensitive, no model call). One category only.
  2. Preview the suggestions and select a type or Outro. The category's examples for the generic sala and equipment questions come with it.
  3. Store the **resolved** suggestions (service names, minutes, copy) and the catalogue version in the draft, so a later package release never changes an existing draft (D18, recommended). Retain compatible confirmed answers.
- **Alternative Flows:**
  - **A1:** A search with no match offers “Usar Outro” and counts the unmatched search (CAND-22). Switching categories clears incompatible values at once and offers "Desfazer" (no dialog). Choosing the already selected category changes nothing.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** An editable starting point exists with all new prices blank.
- **Events Triggered:** None.
- **Contract reference:** A02/A05/A13
- **Acceptance criteria:** the suggestions come from the reviewed-suggestions file ([CATALOGUE.json](smart-onboarding_CATALOGUE.json): services, `uses`, stages, sources and a ✓/~ confidence mark). **No entry is owner-reviewed yet.** `barber` and `dentist` are separate from `salon` and `clinic`: "Limpeza" and "Raio-X" appear only for dentists.

### **CAND-03: Resolve relevant questions**

- **Actor:** Manager
- **Preconditions:** Category or generic entry selected.
- **Trigger:** Manager describes capacity, people, equipment and stages.
- **Main Flow:**
  1. Ask who serves the client: *Só eu*, *Uma equipe* or *Só a sala ou equipamento* (owner decision, see CAND-04). Then ask what limits concurrent work.
  2. Resolve the next blocks from actual answers and entitled capabilities.
  3. Explain defaults and show exceptions.
- **Alternative Flows:**
  - **A1:** No extra constraints skips specialty blocks. Contradictory answers stop review. Changing an earlier answer excludes hidden values and flags affected sections.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** The journey reflects the business rather than a fixed industry classification.
- **Events Triggered:** None.
- **Contract reference:** A05

### **CAND-04: Build a service catalog**

- **Actor:** Manager
- **Preconditions:** Manager has a draft.
- **Trigger:** Manager selects suggested or custom appointments in the Serviços step.
- **Main Flow:**
  1. Answer the first question, "Como funciona o seu atendimento?" (**owner decision D1**): *Só eu*, *Uma equipe* or *Só a sala ou equipamento* ("O cliente reserva uma sala ou equipamento, sem escolher um profissional"). The categories "Aluguel de espaço ou quadra" and "Coworking e salas" preselect the third option. Any category may pick it.
  2. Choose services from the catalogue entry's suggestions or add custom ones. Enter name, price (BRL, greater than zero) and duration (a positive whole number of minutes, no maximum: an all-day rental needs 1440). Loyalty points default to 0 (recommended).
  3. Who or what the services use is confirmed once, on the rooms and equip pages (CAND-05), and shown on each service ("Usa, além do profissional: X e Y" or "Usa só o profissional"); "Mais opções" changes it for one service and holds the stages question (CAND-06). A staged service shows its total duration computed from its stages, never typed.
  4. Preview service cards and save incomplete work.
- **Alternative Flows:**
  - **A1:** No selection blocks apply. Reject invalid prices, duration or missing service names. Changing a referenced service marks its assignments for review.
  - **A2:** Lost manager access stops the operation. Never load another tenant's draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Selected services have stable draft identifiers. The answers document holds `who` (`solo`, `team` or `space`) and the resolved suggestions (see the [data model](smart-onboarding_DATA_MODEL.md#what-the-draft-holds-and-what-it-does-not)).
- **Events Triggered:** None.
- **Contract reference:** A05
- **Acceptance criteria:** every input has an associated label and repeated inputs name their service (D23, recommended). Validation moves focus to the first invalid field. Scenarios: solo car wash, barbershop, unknown category through Outro, court rental ([scenarios](smart-onboarding_SCENARIOS.md), D25 recommended).

### **CAND-05: Resolve people and facilities**

- **Actor:** Manager
- **Preconditions:** At least one appointment needs resources.
- **Trigger:** Manager opens the relevant resource blocks.
- **Main Flow:**
  1. Read existing same-tenant resources and active staff.
  2. By the `who` answer. *Só eu*: the manager is the only professional, and the Serviços step goes who → services. *Uma equipe*: select existing members (and invite, CAND-24), answer once "Seu cliente escolhe o profissional?" for every service, then the rooms page ("Alguma sala limita a agenda?") and the equip page ("Algum equipamento limita a agenda?"): each is Não/Sim with nothing preselected, says to fill it only if it limits appointments and to answer Não if each professional has their own. Sim reveals the category's kinds as chips with unit counts and "Ou digite outro". The page order is who → rooms → equip → services. *Só a sala ou equipamento* (**owner decision D1**): the page order is who → limits ("O que o cliente reserva?") → services; at least one sala is required, equipment is optional.
  3. Per service, "Mais opções" shows per-kind checkboxes with unit counts, always for rooms and equipment (eligibility by kind, not by unit); only staff keeps "Todos, por padrão / Escolher quais". A kind no service uses raises an "Atenção" warning. For a resource-only business ask "Quem escolhe a sala?" (and the equipment) per service: the customer chooses, or the system assigns; this radio exists only in resource-only mode. Rooms go to every service and equipment to none by default. Apply writes only ROOM (and optional EQUIPMENT) requirements and **no STAFF requirement**. A service with no sala in its `uses` is valid. Capacity is the number of eligible sala units. Tenant hours apply. The wording is "sala" everywhere (the product's ROOM type; "Local" is the LOCATION type, owner decision 2026-12-18).
  4. Show how many clients can be served at once and what limits it. The last-step review lists, per service, what it uses and its stages, and says "O cliente reserva a sala" for a resource-only business. Review shared hours and exceptions.
- **Alternative Flows:**
  - **A1:** No active match keeps the draft incomplete. Offer existing member selection and the inline invite (CAND-24). A person invited but not yet logged in is already selectable. Concurrent deactivation or duplicate wrapping forces a refresh.
  - **A2:** Lost manager access stops the operation. Never load another tenant's draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
  - **A4:** Resource-only with no sala blocks the limits page ("Adicione pelo menos uma sala que o cliente reserva."). Out of scope: open desks serving several people at once (`maxCapacity`).
- **Postconditions:** Each applied staff reference resolves once. Invitations are sent only by the explicit invite button (CAND-24), never by saving the draft.
- **Events Triggered:** None. Invitations are Equipe's.
- **Contract reference:** A04/A05/A06
- **Acceptance criteria:** the court-rental scenario completes with no professional (D25); the page orders above and the Não/Sim rules are covered by [SCENARIOS](smart-onboarding_SCENARIOS.md) S2, S3, S6, S17 and S18. A booking of a service with no STAFF requirement completes end to end: **verify in the Wave 0 spike** (the only evidence so far is that `assertResourceRequirementsAvailable` does not require a STAFF type).

### **CAND-06: Configure compatibility and stages**

- **Actor:** Manager
- **Preconditions:** A service and eligible resources exist.
- **Trigger:** The per-service question "Esse serviço tem etapas, como <example for the category>?" (**owner decision D2**).
- **Main Flow:**
  1. Answer *Não, uma etapa só* (default) or *Sim, tem etapas*. The help text gives one example for the category.
  2. For a staged service define at least 2 stages (`Service.setLegs` throws below 2), each with a name, a duration and the transition to the next. Total duration is the sum of stages and transitions, computed.
  3. **Every stage has its own who/what**, always shown (no inheritance; pre-filled once, from the service or from the catalogue stage). Each stage shows the toggles *Usa profissional / Usa sala / Usa equipamento* ("usa nesta etapa") and the eligible chips for each, the same control as at service level.
  4. Review the span and check selections against active resources. The capacity meter honours the tightest stage.
  5. The catalogue supplies staged variants for `salon` Coloração (3 stages), `pet` Banho e tosa (2) and `spa` Tratamento completo (3), marked "Sugestão do segmento". A variant applies only for a team that has a sala or equipment kind one of its stages uses (a stage needs at least one requirement); a solo manager or a team with Não/Não sees one block; a manual change of the structure is never overridden.
- **Alternative Flows:**
  - **A1:** Zero eligible people never becomes an unrestricted pool. A stage may carry several requirements of one resource type (TD72 Story 4: up to 4 per type, each labelled). "Two people at the same time in one stage" is a quantity on the STAFF requirement and is **not** in the wizard.
  - **A2:** A staged service has no service-level buffer (stages' transitions replace it) and cannot use the customer-selected duration policy (onboarding uses fixed duration only).
  - **A3:** A staged service is assigned by the system (AUTO). Continuity ("the same therapist follows the guest"), customer choice per stage and pools beyond the toggles are handed off to Serviços → Recursos, and the UI copy says so.
  - **A4:** Lost manager access stops the operation. Never load another tenant's draft.
  - **A5:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** A reviewable service plan describes valid allocations or identifies missing support. Apply writes stages through the existing legs operation (`PUT` legs) and flat services through the existing requirements operation, both in one Booking transaction.
- **Events Triggered:** None.
- **Contract reference:** A05/A06
- **Acceptance criteria:** the spa scenario is an executable acceptance test: starting from the pre-filled 3-stage variant, the manager edits it by hand to Preparação (assistente + sala), Tratamento (terapeuta + sala), Descanso (sala), Finalização (terapeuta + sala) ([scenarios](smart-onboarding_SCENARIOS.md) S5, S15). Tabs and advanced sections are keyboard operable (D23).

### **CAND-07: Set hours and booking policies**

- **Actor:** Manager
- **Preconditions:** Service choices are available.
- **Trigger:** Manager sets the working week.
- **Main Flow:**
  1. Copy common hours to selected days.
  2. Review overrides, preparation time, advance rules and confirmation. The buffer is explained with a timeline example and quick options 0, 5, 10, 15 and Outro. Approval mode is two choices from the customer's perspective: *Confirmar automaticamente* (o cliente escolhe um horário livre e recebe a confirmação na hora) and *Analisar cada pedido* (você recebe o pedido e decide) (D14, recommended).
  3. Save hours, approval mode and buffer through the settings update (H03) when the step is finished, before any resource is created. Check resource hours within tenant hours and show a labeled example. The buffer starts from the category's suggestion because a new tenant's default is 60 minutes.
- **Alternative Flows:**
  - **A1:** No valid interval blocks apply. Conflicting existing commitments route to impact review. A concurrent settings edit requires comparison.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Scheduling assumptions are visible and the business settings hold them.
- **Events Triggered:** None.
- **Contract reference:** H03 (A06 only reads the plan)
- **Open item:** the tenant hours hold one open/close pair per weekday, so a lunch break is not representable. The step says so honestly. Where a manager sets a break is open. Individual staff hours are not in the wizard.

### **CAND-08: Save, defer and resume**

- **Actor:** Manager
- **Preconditions:** An authorized manager belongs to the business.
- **Trigger:** Manager finishes a step, closes the page, skips or opens the dashboard checklist.
- **Main Flow:**
  1. Autosave about one second after the last edit (debounced) and immediately on every step change, at the expected revision, with a visible indicator (*Salvando…*, *Rascunho salvo*, *Não salvamos. Tentar de novo*). A keep-alive save on page close is best effort, not a guarantee (D12, recommended).
  2. Show acknowledgment and the next relevant section. On return, resume at the saved step with a note (“Continuamos de onde você parou”).
  3. Allow any active manager of this tenant to resume on another device.
- **Alternative Flows:**
  - **A1:** No draft offers start. A stale save shows differences and preserves unsent edits. A save that conflicts keeps the unsent edits on screen for comparison, and a close-time save that conflicts is dropped, never applied silently. What can still be lost: the browser dying and the network failing together. A removed manager loses access.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** A failed save says so, keeps the answers on screen and retries on the next step. It never reports a save that did not happen.
- **Postconditions:** A single current draft is recoverable without overwriting a colleague. Skipping stores a deferred draft so the wizard is not offered at every login.
- **Events Triggered:** None.
- **Contract reference:** A03–A05
- **Open item for the owner:** no "Salvar e sair" action (the owner's earlier decision stands). An external reviewer disagreed.

### **CAND-09: Review and apply initial scheduling**

- **Actor:** Manager
- **Preconditions:** New business has a valid reviewed draft.
- **Trigger:** Manager confirms the scheduling plan.
- **Main Flow:**
  1. Recheck access, source versions, resource identity and prerequisites.
  2. Apply the approved Booking graph (resources, services, requirements, legs, policy) and the durable receipt in one transaction. Hours and contact are already saved.
  3. Return created IDs and refresh the checklist.
- **Alternative Flows:**
  - **A1:** Invalid answers link to their fields. Already configured routes to edits. Roll back scheduling on failure. A timed-out retry reads the prior receipt.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Exactly one configuration exists for this request.
- **Events Triggered:** None for the MVP. UC-075's `TenantSchedulingBootstrapped` has no consumer and is not built, so it is dropped at promotion.
- **Contract reference:** A06/A07

### **CAND-10: Check readiness**

- **Actor:** Manager
- **Preconditions:** Scheduling has been applied.
- **Trigger:** Manager requests "Verificar agenda".
- **Main Flow:**
  1. Read real service availability through the availability engine (A08) and the website state. Return the first available slot. Before the apply any time shown is labelled "estimativa".
  2. Separate invalid configuration from occupied or out-of-window dates.
  3. Link each blocker to its owning screen.
- **Outcome states (D11, recommended):**

| # | State | What the manager sees |
| - | ----- | --------------------- |
| 1 | Configuration valid and available | First available slot |
| 2 | Valid but fully booked | Offer another date |
| 3 | Invalid configuration | Name the problem and link the screen |
| 4 | Availability temporarily unavailable | Retry (never reported as ready) |
| 5 | Scheduling applied but publication failed | Retry only the website |
| 6 | Website published but verification failed | Explain, retry verification |
| 7 | Saved without publishing | How to publish later |

- **Alternative Flows:**
  - **A1:** A failed read is unknown, never ready. Recheck after another manager edits the service.
  - **A2:** Lost manager access stops the operation. Never load another tenant's draft.
  - **A3:** On read failure show retry without generating an outcome.
- **Postconditions:** Booking and website status are independently visible.
- **Events Triggered:** None.
- **Contract reference:** A08

### **CAND-11: Create an optional website draft**

- **Actor:** Manager
- **Preconditions:** Website capability is available (`HOTSITE`). The manager may already have described the business (CAND-19).
- **Trigger:** The Site step.
- **Main Flow:**
  1. Ask for the description first, then offer the drafted text (CAND-19).
  2. Offer an optional strip of the six real templates plus “Sem modelo”, which is the default and a normal choice. The recommended template shows only as a badge. The screen says a template is a starting point: applying it replaces layout, texts, section images, palette and fonts, and keeps name, logo, tagline, SEO, services, contact data, gallery photos, testimonials, lead form and chatbot data. Confirm before replacing text the manager wrote. A template apply persists nothing: it returns a draft that the normal save stores, and one undo is offered.
  3. Choose logo (staged upload) and color, then inspect the preview with the real services.
  4. Persist the reviewed draft with the existing save. Publication stays explicit (CAND-13).
- **Alternative Flows:**
  - **A1:** A template with sample testimonials turns the Depoimentos module off by default and flags it here and in the final review, because publishing them is a defect (CAND-27). Choosing “Sem modelo” afterwards turns the module off again. A failed image upload preserves previous content. Concurrent edits block replacement. Skip keeps the scheduling setup and builds the default "Sem modelo" layout (CAND-26).
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. A failed template apply offers retry.
- **Postconditions:** An unpublished preview or unchanged existing website remains. A new tenant's layout starts empty, so a layout is always saved before publishing.
- **Events Triggered:** Only those of explicitly invoked existing domain operations. No new onboarding event.
- **Contract reference:** H01/H04

### **CAND-12: Rehearse as customer and manager** — dropped

Dropped on 2026-12-16. Teaching the booking flow is the job of Como fazer (CAND-20), which uses the real flow. No simulated customer or manager view, side-effect-free decision API or A09 is proposed.

### **CAND-13: Publish and finish**

- **Actor:** Manager
- **Preconditions:** Manager reviewed the draft or skipped the site.
- **Trigger:** Manager chooses whether to publish.
- **Main Flow:**
  1. Check permissions, sample testimonials (a blocker, CAND-27) and current website revision.
  2. Publish only on explicit confirmation and expose the verified link.
  3. Finish with optional tasks and the dashboard.
- **Alternative Flows:**
  - **A1:** Unpublished sites have no share link. Failure leaves scheduling intact. Lost response requires status read before retry. Skipping publication is allowed.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Completion, publication and first real booking remain separate outcomes.
- **Events Triggered:** Only those of explicitly invoked existing domain operations. No new onboarding event.
- **Contract reference:** H02/A11

### **CAND-14: Reconfigure an operating business** — out of scope

**Out of scope — future Guided Reconfiguration discovery (owner decision D3).** After the draft is FINISHED the wizard is never reopened. The manager changes anything later in the existing screens (Serviços, Recursos, Horários/Configurações, Hotsite). The draft `mode` column and API A10 are dropped. In the prototype, going back to an earlier step after publishing shows "Configuração guiada concluída" with links to the real screens. A later Guided Reconfiguration would be its own discovery. The text below is kept as history only.

<details><summary>History (superseded)</summary>

- **Actor:** Manager
- **Preconditions:** Active configuration exists.
- **Trigger:** Manager opens guided setup in Settings.
- **Main Flow:**
  1. Choose area and read current values.
  2. Generate a difference and future-commitment review.
  3. Apply confirmed allowed operations and read back results.
- **Alternative Flows:**
  - **A1:** No changes exits cleanly. If another edit wins, refresh affected areas. Surface existing blocking or worklist policy per command. Resume only failed areas.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Unselected data and existing reservations are preserved.
- **Events Triggered:** Only those of explicitly invoked existing domain operations. No new onboarding event.
- **Contract reference:** A03/A06/A10

</details>

### **CAND-15: Operator catalogue authoring** — dropped

Dropped on 2026-12-16 with the decision to ship the catalogue as a versioned package. Adding, editing or retiring a business type is a reviewed change plus a deploy. P01–P07 are removed.

### **CAND-16: Operator catalogue authoring (continued)** — dropped

See CAND-15.

### **CAND-17: Operator catalogue authoring (continued)** — dropped

See CAND-15.

### **CAND-18: Run the golden path**

- **Actor:** Manager
- **Preconditions:** CAND-28 resolved a new business (or an APPLIED/APPLYING draft) under the first-run rule. [Golden-path prototype](prototype/manager-02-quick-start.html) is the reference.
- **Trigger:** First dashboard landing after login, choosing "Vamos começar" (or Continuar on the returning welcome).
- **Main Flow:**
  1. Show six steps inside the dashboard: business (with the rename of CAND-25), services, hours, contact, website, live. Services and the website answers are saved to the shared draft (A05) by autosave and on every step change (CAND-08). Hours, approval mode and buffer, and the contact fields, are **live settings**, saved to the business settings (H03) when their step is finished, hours first. They are not draft data.
  2. In services, ask who serves (three options, CAND-04). The step has sub-pages: solo is who → services; a team is who → rooms → equip → services; resource-only is who → limits → services (CAND-05). Per-service eligibility, resources and stages are in "Mais opções" (CAND-06). The team list shows people who already exist and links to Equipe for the rest (CAND-24).
  3. Compute a first free slot and a preview from the answers so far. Mark both as "estimativa".
  4. At the last step review the plan (A06) and **verify readiness (CAND-10)**. One explicit "Colocar no ar" applies the Booking graph once (A07), saves the site and publishes it (H01, H02), then "Verificar agenda" returns one of the seven outcome states. "Salvar sem publicar" applies the Booking graph and leaves publication for the Hotsite page.
- **Alternative Flows:**
  - **A1:** Missing price, duration (a positive whole number of minutes, no maximum), eligible resource or stage name, a buffer outside 0 to 120, or an invalid phone, WhatsApp, CEP or Instagram handle blocks the step with one summary and field messages. An empty eligible list never means unrestricted.
  - **A2:** An apply failure keeps every answer and offers retry. A publish failure after a successful apply keeps the applied setup and offers retry of the website only, or leaving the site unpublished (resume: CAND-23).
  - **A3:** Existing configuration or a business shape the golden path cannot represent opens the normal dashboard and the existing editors, never a silent simplification. A step whose feature the plan lacks is shown as locked.
  - **A4:** Lost manager access stops the operation. Never load another tenant's draft.
  - **A5:** A failed autosave, a CEP that is not found and a conflict with another manager each have their own message and keep what the manager typed.
  - **A6:** After publishing, going back to an earlier step shows "Configuração guiada concluída" with links to Serviços, Recursos, Horários, Configurações and Hotsite (CAND-14 is out of scope).
- **Postconditions:** A bookable service exists. The link is shared only after publication. The last screen offers the first Como fazer lesson and the Equipe invitation reminder.
- **Events Triggered:** Only those of the invoked existing domain operations. No new onboarding event.
- **Contract reference:** A01/A03/A05/A06/A07/A08/H01–H03/H05
- **Acceptance criteria:** the representative scenarios run as end-to-end acceptance tests (D25, recommended): solo car wash; car wash with two bays and three workers; barbershop with several professionals; newly created team with no invited workers; spa with stages; court rental (resource-only); clinic with rooms and specialties; unknown category through Outro; tenant with partial configuration; two managers at once; AI unavailable; website publication failure after apply. On mobile the action bar never hides an invalid field (D23). Analytics (D24, recommended, no personal data, service names, prices or contact data): welcome accepted, step completed, time to first service, time to first verified availability, time to publication, link copied or shared, first real booking, return after "Fazer depois".

### **CAND-19: Draft website text from a description**

- **Actor:** Manager
- **Preconditions:** Website capability is available. Manager entered a short description of the business. It is asked first, before any template.
- **Trigger:** Manager asks for suggested text.
- **Main Flow:**
  1. Send the category, name, service names, selected sections and the manager's description to the drafting operation (A12).
  2. Return one text per supported field (hero, about, how it works), each marked as an automatic suggestion.
  3. Show the text in the preview. The manager edits, regenerates or resets a field to the category's default copy. Edited fields are marked as the manager's own.
  4. Persist only accepted text into the draft and the website draft. Nothing is published by this use case. Applying a template afterwards replaces the text, so the manager is asked first, and “Escrever de novo para este modelo” is a manager click, never an automatic second call.
- **Alternative Flows:**
  - **A1:** Provider failure, timeout or budget exhaustion returns a non-blocking "unavailable" result and the category default copy stays. Setup continues.
  - **A2:** Text containing prices, addresses, years, certifications or other facts not in the manager's input is a defect of the draft. The manager reviews every field before publication.
  - **A3:** No description entered keeps the category default copy and does not call the provider.
  - **A4:** Lost manager access stops the operation. Never load another tenant's draft.
- **Postconditions:** Website draft holds default, suggested or edited text. Provenance of each field is visible to the manager.
- **Events Triggered:** Only a usage record for the existing model-use accounting. No onboarding event.
- **Contract reference:** A12/H01

### **CAND-20: Learn by doing in Como fazer**

- **Actor:** Any signed-in manager or staff member
- **Preconditions:** The person is signed in to the dashboard. The tenant has a bookable service for lessons that need a booking. A lesson about deciding a request needs a pending request, which the customer flow creates. A booking staff create for a customer (UC-108) is approved at once.
- **Trigger:** Opens “Como fazer” from the menu, or follows a next step from the published screen.
- **Main Flow:**
  1. List lessons and next steps for the person's role, marking finished lessons. Como fazer is separate from onboarding: setup never shows a lesson overlay and only offers the first lesson on its last screen.
  2. Open a lesson. Show each step as a spotlight and coach card over the live screen of the person's own business, with a short explanation. Where the step is an action, advance when the person does it; “Próximo” is the fallback and covers observe-only steps.
  3. For a lesson that needs data (for example a pending request), begin with a step that creates it through the normal customer flow, then continue on the staff screens. The first lesson, “Do pedido ao atendimento”, follows one booking from the customer's request through the decision and completion ([mission](smart-onboarding_UX.md#first-mission-from-request-to-completed-appointment)). Wording uses the category's examples.
  4. Mark the lesson finished and return to the list.
- **Alternative Flows:**
  - **A1:** The screen or the data a step needs does not exist yet. Show the step as unavailable with the reason, or start the lesson when the first real request arrives. Never fall back to invented sample data.
  - **A2:** A step's target is not found on the live screen. Show the explanation without the highlight and let the person continue.
  - **A3:** A role without access to a screen sees only the lessons it can follow.
  - **A4:** Leaving a lesson never changes business data. The lesson only observes.
- **Postconditions:** Only the person's lesson progress changes. A booking created by the first step is a real booking and the lesson offers to cancel it.
- **Events Triggered:** Only those of the ordinary operations the person performs (a booking, a cancellation). No lesson event.
- **Contract reference:** None proposed. Lessons are content in the web app (route `/dashboard/how-to`, `data-tour` anchors in English). Separate feature and, later, separate milestone. See the API and data model notes.

### **CAND-21: Share contact details**

- **Actor:** Manager
- **Preconditions:** The manager finished the hours step. Settings are editable (`HOTSITE`).
- **Trigger:** The Contato step of the golden path.
- **Main Flow:**
  1. Show the same fields as Configurações → Contato: phone, e-mail (also the Reply-To of every tenant e-mail), WhatsApp, CEP with the existing lookup that fills street, district, city and estado, number, complemento, Instagram and Facebook. Everything is optional, but a filled address needs its estado (the backend requires it).
  2. Validate the filled fields (phone and WhatsApp with area code, a valid e-mail, a CEP of 8 digits, an estado with any address, an Instagram handle).
  3. Save through the settings update (H03) when the step is finished. The site's Contato module reads these values and is enabled when any exists, unless the manager already decided about it.
- **Alternative Flows:**
  - **A1:** An empty step is valid and the site shows no contact line.
  - **A2:** A CEP that is not found, or a lookup failure, keeps the typed address and lets the manager fill it by hand.
  - **A3:** Lost manager access or a plan without `HOTSITE` stops the step, which is shown locked.
- **Postconditions:** The business settings hold the contact data. The draft holds none of it.
- **Events Triggered:** None.
- **Contract reference:** H03

### **CAND-22: Record a category search with no match**

- **Actor:** Manager
- **Preconditions:** An editable draft exists.
- **Trigger:** A category search matches nothing and the manager continues with Outro.
- **Main Flow:**
  1. Normalize the term (lower case, accents folded, bounded length).
  2. Send it to the demand command, which only counts matched versus unmatched searches with no user identity (recommended, D18). No free-text term is stored until a review process and a retention policy exist.
  3. Continue with Outro and no suggestions.
- **Alternative Flows:**
  - **A1:** A failed or rate-limited call is ignored. It never blocks the step.
  - **A2:** Open: if free-text terms are ever stored, who reviews them and for how long.
- **Postconditions:** Demand for a missing business type is measurable. Nothing identifies the manager.
- **Events Triggered:** None.
- **Contract reference:** A13

### **CAND-23: Resume an applied draft after a failed publication** (recommended, D4)

- **Actor:** Manager
- **Preconditions:** A draft is APPLIED (or APPLYING after a crash): the Booking graph exists but the website was not published or the flow was interrupted.
- **Trigger:** Next dashboard landing after login.
- **Main Flow:**
  1. The first-run rule includes "an APPLIED/APPLYING draft exists" even though the tenant already has services (CAND-28).
  2. Resume at step 6 (No ar). The website part is derived from the hotsite's `isPublished`, not from an extra status.
  3. Offer "Publicar site" (retry only the website) or "Deixar sem publicar". The Booking apply is never replayed: a retry reads the receipt.
  4. After publication the draft becomes FINISHED.
- **Alternative Flows:**
  - **A1:** An APPLYING draft (a crash between the compare-and-set and the receipt) resumes safely because the Booking apply is idempotent by receipt (D5).
  - **A2:** The manager deleted a created service meanwhile: readiness reports an invalid configuration (CAND-10).
- **Postconditions:** No duplicate services or resources. The draft ends FINISHED.
- **Events Triggered:** None new.
- **Contract reference:** A01/A07/A08/A11/H02

### **CAND-24: Hand off to Equipe for team invitations** (recommended, D16)

- **Actor:** Manager
- **Preconditions:** The Serviços step with *Uma equipe*.
- **Trigger:** The manager needs someone who does not exist yet.
- **Main Flow:**
  1. Under "Uma equipe" a mini form asks for name, surname and e-mail, and a button "Convidar e adicionar".
  2. The BFF calls the existing invite endpoint with role STAFF. The person appears in the roster as "Convite pendente", is switched on, and is added to every service's eligible list (the manager can narrow it later).
  3. A banner confirms "Convite enviado para <e-mail>". A person invited but not yet logged in can already be scheduled.
- **Alternative Flows:**
  - **A1:** Invalid e-mail, missing surname or an e-mail already in the list: a field message, nothing is sent.
  - **A2:** The invite call fails: the message says nothing was sent and the form keeps what was typed.
  - **A3:** "Uma equipe" chosen and only the manager exists: say what that means for capacity (one worker at a time) and let the manager continue.
  - **A4:** The plan lacks `HOTSITE`: the staff routes require it (D19), so the roster read and the invite return 403 and the step explains it instead of failing.
- **Postconditions:** One STAFF invitation per explicit click, sent immediately; the draft only stores who is selected.
- **Events Triggered:** None (invitations are Equipe's).
- **Contract reference:** `GET /staff` (existing)

### **CAND-25: Rename the business in step 1** (recommended, D8)

- **Actor:** Manager
- **Preconditions:** Step 1 of the wizard.
- **Trigger:** The manager edits the business name.
- **Main Flow:**
  1. Save through the existing rename (`PATCH /tenants`, H05).
  2. The slug is read from the tenant, shown read-only and never recomputed in the browser. The shared link uses the real slug.
- **Alternative Flows:**
  - **A1:** An invalid or duplicate name returns the existing validation message.
  - **A2:** A plan or role that cannot rename: verify at story discovery (D19).
- **Postconditions:** Name changed, slug unchanged.
- **Events Triggered:** Only those of the existing rename operation.
- **Contract reference:** H05

### **CAND-26: Publish a default site without a template** (recommended, D10)

- **Actor:** Manager
- **Preconditions:** `HOTSITE` available. "Sem modelo" is the default.
- **Trigger:** "Colocar no ar" with no template and possibly no AI answer.
- **Main Flow:**
  1. Build the layout from the category's default copy with Sobre, Como funciona, Serviços (from the saved services), Contato (only when any contact field is filled) and the booking action.
  2. No Depoimentos, Galeria or contact form by default. A missing optional field omits its section.
  3. Save the layout before publishing: a new tenant's layout is `[]` and publishing fails (`HotsiteNoEnabledModulesError`) until a module is enabled.
- **Alternative Flows:**
  - **A1:** AI unavailable: publishing still succeeds with the category default copy.
- **Postconditions:** A published site with real content only.
- **Events Triggered:** Those of H01/H02.
- **Contract reference:** H01/H02

### **CAND-27: Block publishing sample testimonials** (recommended, D9)

- **Actor:** Manager
- **Preconditions:** A template with sample testimonials was applied.
- **Trigger:** Template apply, review or publish.
- **Main Flow:**
  1. Applying a template with sample content turns the Depoimentos module off by default.
  2. The review plan (A06) and the publish action treat "sample testimonials enabled" as a blocker until the manager replaces them or switches the module off.
- **Alternative Flows:**
  - **A1:** The rule is enforced in the BFF/Platform draft validation, not only in the UI. The hotsite domain behavior is unchanged.
- **Postconditions:** No sample testimonial is ever published by the wizard.
- **Events Triggered:** None.
- **Contract reference:** A06/H01/H02

### **CAND-28: First-run eligibility, rollout marker and dismissal** (recommended, D17, D4)

- **Actor:** Manager
- **Preconditions:** Authenticated manager.
- **Trigger:** Dashboard landing after login.
- **Main Flow:**
  1. The wizard is offered when: landing is the dashboard, there is no active service, no non-LOCATION resource, the site is unpublished and no DEFERRED or FINISHED draft exists, **or** an APPLIED/APPLYING draft exists (CAND-23).
  2. A rollout marker keeps older empty tenants from being enrolled automatically. They get a "Configuração guiada" card instead.
  3. "Fazer depois" stores a DEFERRED draft. It is **per tenant** (one draft per tenant), so it hides the welcome for every manager of that tenant. The welcome says so.
- **Alternative Flows:**
  - **A1:** Tenants that already have a service never see the welcome (except the APPLIED/APPLYING clause).
  - **A2:** The marker's storage and the ordering of reads are decided at story discovery (Wave 0 spike).
- **Postconditions:** One consistent decision per login.
- **Events Triggered:** None.
- **Contract reference:** A01/A03
