# Guided setup

[Smart onboarding](smart-onboarding.md) · Experience proposal · updated 2026-12-16

**What this answers.** What the manager sees and does in the guided first run, step by step, with the exact pt-BR copy, the states each step can be in and the acceptance criteria for accessibility. **Read it when** you build or review a screen of the wizard, or need to know which behavior the [prototype](prototype/manager-02-quick-start.html) is meant to show. Data and API are in [DATA_MODEL](smart-onboarding_DATA_MODEL.md) and [API](smart-onboarding_API.md); the category content is in [PRESETS](smart-onboarding_PRESETS.md); acceptance tests per business are in [SCENARIOS](smart-onboarding_SCENARIOS.md).

**Labels used in this file.** "Owner decision" = decided by the owner on 2026-12-16 (D1 resource-only, D2 multi-stage services, D3 no reconfiguration through the wizard). "Recommended — confirm at story discovery" = a proposal after external review, not yet an owner decision. Text marked "superseded" is kept only as decision history.

## Contents

- [Entry and return](#entry-and-return)
- [Golden path: the default first run](#golden-path-the-default-first-run)
- [Step 2 · Serviços: who, what, limits, stages](#step-2--serviços-who-what-limits-stages)
- [Step 3 · Horários](#step-3--horários)
- [Step 4 · Contato](#step-4--contato)
- [Step 5 · Site](#step-5--site)
- [Step 6 · No ar: readiness states](#step-6--no-ar-readiness-states)
- [Autosave](#autosave)
- [After publishing: Configuração guiada concluída](#after-publishing-configuração-guiada-concluída)
- [Accessibility acceptance criteria](#accessibility-acceptance-criteria)
- [Chapters of the deep path (reference, superseded)](#chapters-of-the-deep-path-reference-superseded)
- [Interaction design](#interaction-design)
- [Recovery and pilot evidence](#recovery-and-pilot-evidence)
- [Ask about constraints, not about equipment](#ask-about-constraints-not-about-equipment)
- [Choosing the category](#choosing-the-category)
- [Como fazer: lessons on the real screens](#como-fazer-lessons-on-the-real-screens)

## Entry and return

Today the [dashboard root](../../../apps/web/app/dashboard/page.tsx) redirects to bookings. Keep [account activation](../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) intact. Offer the guided journey automatically at the first eligible manager login of a new business. Never interrupt staff, existing configured businesses or later logins after "Fazer depois".

Eligibility (recommended — confirm at story discovery, see D17): dashboard landing after login, no active service, no non-LOCATION resource, site unpublished, no DEFERRED or FINISHED draft, **or** an APPLYING/APPLIED draft exists (so a manager who closed the page after the apply resumes at step 6). A rollout marker keeps older empty tenants out of the automatic offer; they see a "Configuração guiada" card instead. "Fazer depois" belongs to the tenant (one draft per tenant), so it hides the welcome for every manager of that tenant. The returning welcome of any manager of the tenant shows the same saved progress.

**Welcome (owner-visible outcome, no minute promise; recommended, D13).**

> Vamos colocar o Studio Bella no ar?
>
> Ao final você terá: serviços e preços · horários · um site com link próprio.
>
> Você pode parar e continuar depois.
>
> Vamos começar · Fazer depois

No minute estimate is promised anywhere in the copy until the pilot measures "time to publication" (see [Recovery and pilot evidence](#recovery-and-pilot-evidence)). Any earlier "about 3 or 4 minutes" figure is an unvalidated internal hypothesis, not a promise, and no screen may show it.

**Returning welcome** (a draft exists in EDITING):

> Você já configurou 3 de 6 etapas. Seus serviços e horários estão salvos.
>
> Continuar · Fazer depois

"Continuar" opens the last relevant step. After leaving, a compact dashboard checklist keeps "Continuar configuração".

**No reconfiguration through the wizard (owner decision, D3).** Once the draft is FINISHED the wizard is never reopened. The earlier idea that Configurações → "Configuração guiada" reopens the wizard with "review everything or change one area" is **superseded**: a later "Guided Reconfiguration" would be its own discovery. To change anything afterwards the manager uses the existing screens (Serviços, Recursos, Horários or Configurações, Hotsite). See [After publishing](#after-publishing-configuração-guiada-concluída).

## Golden path: the default first run

[Open the prototype](prototype/manager-02-quick-start.html). The default entry. It lives inside the dashboard at its own route (`/dashboard/onboarding`, not under Configurações), and every field, label and control is the one the manager will meet later in Serviços, Recursos, Equipe and Configurações, so setup teaches the product instead of hiding it.

| Step (tab) | What the manager does | Immediate feedback |
| ---------- | --------------------- | ------------------ |
| Welcome | Reads the three outcomes and the line "Você pode parar e continuar depois."; "Vamos começar" or "Fazer depois". No step counter, preview or save action on this screen | Name from signup |
| 1 · Negócio | Searches or picks a category, confirms the name. The name edit renames the business only: the slug (the web address) is fixed at signup, read from the tenant, shown read-only and never recomputed in the browser (D8) | Nothing to preview yet: the site is shown only in step 5 |
| 2 · Serviços | Up to three short pages: "Como funciona o seu atendimento?" (three options), whether spaces or equipment are needed, then the services, where each service says whether it has stages and what it uses (professional, space, equipment) ([details](#step-2--serviços-who-what-limits-stages)) | A live "how many clients at once" box. Prices appear in the website preview in step 5 |
| 3 · Horários | Taps a quick option or edits the week (open, close, Fechado), chooses the buffer and how requests are approved ([details](#step-3--horários)) | First free slot computed from those answers, labelled "estimativa" until the apply |
| 4 · Contato | The same 12 fields as Configurações → Contato, all optional, with "Pular por enquanto" ([details](#step-4--contato)) | No preview. An empty field simply does not appear on the site |
| 5 · Site | Describes the business, taps "Escrever os textos para mim", optionally picks a template, then logo and color ([details](#step-5--site)) | The site is the canvas and the preview at once |
| 6 · No ar | Reviews what going live does, taps "Colocar no ar" (one explicit action) ([details](#step-6--no-ar-readiness-states)) | The real first available slot, the link and share actions |

**Follow-ups appear where the answer needs them.** The manager is never sent elsewhere to finish a decision they just made. The only deliberate exit is the team handoff below.

**Rules this path demonstrates.**
- Prices are never suggested. Price is the only required value per service that has no default.
- Service field rules (recommended, D21): the duration is a positive whole number of minutes with **no maximum** (an all-day rental needs 1440; the earlier 720 cap was invented and is removed); loyalty points default to 0, as in the service creation form; the price is in BRL and greater than zero.
- The conservative default is one client at a time; capacity only grows when the manager adds eligible people, spaces or equipment.
- An empty eligible list blocks the step. It never silently means "anyone".
- A failure in an optional step (text suggestions, publish) keeps every earlier answer and offers retry or skip.
- Errors appear once in the action pane and under the field; on mobile the pane is the bottom bar and the website preview moves under the form. In the Site step there is no separate preview: the site is the canvas, a section click selects it and the inspector shows "Estrutura da página" (module list with switches) or the selected section's fields, copying `VisualHotsiteEditorView`; on mobile the inspector sits below the site. Steps 1 to 4 and No ar have no site view: the review lists what goes live, and the published screen offers "Ver como cliente".
- There is no "Salvar e sair" (earlier owner decision stands; see [Autosave](#autosave) for the open item). "Fazer depois" (welcome), "Salvar sem publicar" and "Começar a usar o Ikaro" (after going live) leave for the dashboard's first page (the agenda).
- **Hours and contact are live settings, not draft data.** They are written to the business settings as each step is finished (`PATCH /tenants/settings`), so they take effect immediately, even if the manager never publishes. The draft holds the services, requirements and site choices; it never holds hours or contact (recommended, D15 and D7).

**After the link works.** The published screen keeps four next steps (personalize the site in the existing editor, invite the team in Equipe, see the site as a customer, the first lesson). The rest lives in [Como fazer](#como-fazer-lessons-on-the-real-screens): sign in to the customer area (Minha conta) through the real customer login, and the lessons. There is no impersonation.

**Observe in the pilot.** See [Recovery and pilot evidence](#recovery-and-pilot-evidence).

## Step 2 · Serviços: who, what, limits, stages

**Revised 2026-12-16 (owner): Serviços is split into short sub-pages inside the same step.** The step bar still has six steps; the sub-header reads "Etapa 2 de 6 · Serviços · parte 2 de 3". The pages appear only when they apply:

| Sub-page | Title | Shown for | Content |
| -------- | ----- | --------- | ------- |
| 1 · who | "Como funciona o seu atendimento?" | everyone | the three cards; "Uma equipe" adds the roster and the invite form |
| 2 · limits | "Você precisa de salas ou equipamentos?" (resource-only: "O que o cliente reserva?") | team and resource-only | the spaces and equipment question; after "Sim", the kinds and quantities (what each service uses is set later, per service) |
| 3 · services | "Quais serviços você oferece?" | everyone | name, price, duration per service and one inline "Mais opções" block per service (closed by default; its summary names only what the service uses, such as "· usa espaço, equipamento"): the **same three switches at every level**, service and stage: "Usa profissional", "Usa espaço", "Usa equipamento" (a switch appears only when that kind exists). The stage question comes first: with "Não" the three switches follow; with "Sim" they move into each stage. Under "Usa profissional" the list stays behind "Todos, por padrão" and "Escolher quais"; under "Usa espaço" and "Usa equipamento" there is **one checkbox per kind** (Elevador, Box de serviço; shown when more than one kind exists), so a service can drop or add a kind. **Who chooses is set per type**, as in the real panel: for people, for spaces and for equipment the manager picks "Cliente escolhe entre …" or "Sistema atribui automaticamente" (shown when more than one unit is selected; staged services are always system-assigned in the wizard), then the stage question and the stage editor |

**Order (final, 2026-12-16): who → limits → services.** The manager first says what the business has (2 elevators, an aligner), then marks what each service uses. Page titles: "Como funciona o seu atendimento?" (who), "Você precisa de salas ou equipamentos?" (limits; answers "Não, só de profissionais" / "Sim, de sala ou equipamento"), "Quais serviços você oferece?". The "Quantos clientes ao mesmo tempo" meter appears **only on the services page**, never on the limits page, because the services it lists have not been seen yet. The limits page only **defines** the kinds and their quantity and shows the unit names ("Elevador 1, Elevador 2"); it does not assign them to services, because at that point the manager has not looked at the services yet and stages do not exist. **What each service uses is set in that service's "Mais opções"** (same three switches, one checkbox per kind). Defaults: a new **space** kind is used by every service; a new **equipment** kind by none, so the manager ticks the services that need it (an alignment machine is not part of an oil change). The limits page says so under each section. Eligibility is by kind, never by unit. A resource-only service must use a space ("Marque o espaço em que "<serviço>" acontece"). **Resource-only reads as a reservation:** the services page says "Cada serviço é uma reserva" (name, price, duration such as 1 hora de quadra), has no professional switch, and shows "Usa espaço" with the kind checkboxes and "Quem escolhe o espaço?" (default: the customer). The words are "usa espaço" and "usa equipamento".

Solo sees two short pages and a team three; the extra options are inline. "Voltar" moves between sub-pages; leaving step 3 backwards lands on the services page.  Validation runs per sub-page (a team needs a person; a resource-only business needs a space; each service needs price and duration; detail errors are summarised on the services page with the service's name).

**The sections below (A–D) describe what the sub-pages contain**, not separate screens.

| Section | Question (pt-BR) | What it does |
| ------- | ---------------- | ------------ |
| A · O que você oferece | "O que você oferece?" | Shows the category's suggested services (name and duration, never a price). The manager can deselect a suggestion without deleting it (it stays in the list, switched off, and can be switched back), edit it, or add "Outro serviço". Each selected service needs a name, a price and a duration |
| B · Quem ou o quê realiza | "Quem atende?" (three options), then per service the eligible chips | Who or what is reserved for the service |
| C · O que limita atendimentos ao mesmo tempo | The generic space and equipment questions, **only where relevant** | Defines spaces and equipment that serve one client at a time |
| D · Algum serviço funciona diferente | "Esse serviço tem etapas, como <exemplo da categoria>?" | Optional stages per service |

### B · "Quem atende?" (owner decision, D1)

| Option | Copy | Meaning |
| ------ | ---- | ------- |
| "Só eu" | "Só eu" | One professional (the manager). Capacity one client at a time |
| "Uma equipe" | "Uma equipe" | Lists the people who already exist; each service picks its eligible professionals |
| "Só o espaço ou equipamento" | "O cliente reserva um espaço ou equipamento, sem escolher um profissional" | **Resource-only.** No professional is reserved |

"Aluguel de espaço ou quadra" and "Coworking e salas" preselect "Só o espaço ou equipamento"; any other category may choose it too ([PRESETS](smart-onboarding_PRESETS.md#the-who-default-per-category)). Changing the option clears the pools that no longer apply, at once, with a "Desfazer" button (no dialog).

**Resource-only mode.**
- At least one space unit is required (equipment is optional); the step is blocked with "Adicione pelo menos um espaço que o cliente reserva." until there is one. Units are named "<kind> <n>" with − / + and "× Remover", with the category's suggestions.
- Each service shows its eligible spaces (and equipment) as chips, and asks "Quem escolhe o espaço?" with two answers: "O cliente escolhe" or "O sistema atribui automaticamente".
- The apply writes only space (and optional equipment) requirements. No professional requirement exists. Capacity equals the number of eligible space units. The tenant hours apply.
- Out of scope: open desks serving several people at once (a room's `maxCapacity`).
- Verify at story discovery (Wave 0 spike): a booking of a service with no professional requirement completes end to end. The only domain evidence so far is that `assertResourceRequirementsAvailable` ([resource-requirement-availability.ts](../../../apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts)) does not require a STAFF type.

### Team: roster and handoff (recommended, D16)

"Uma equipe" lists the people who already exist, each with a switch, and below them a small invite form: "Convidar alguém da equipe" with three boxes on one row, *Nome*, *Sobrenome* and *E-mail*, and the primary button "Convidar e adicionar" at the end, as tall as the boxes (it wraps below on a phone). The invitation goes out right away as a STAFF invitation (say so in the line above the form); the person appears as "Convite pendente", is switched on and is added to every service's eligible list. Roles and resend stay in Equipe (a link, not the only way). A person with a pending invitation can already be scheduled.

If "Uma equipe" is chosen and only the manager exists, the capacity box says so: "Por enquanto só você atende, então cabe um cliente por vez. Convide sua equipe para atender mais clientes juntos." The team list needs the HOTSITE feature (the staff controller requires it); on a plan without it the list shows the 403 as "Sua assinatura não inclui a lista da equipe" and the manager can continue with "Só eu" (D19, verify the exact copy at story discovery).

### C · What limits simultaneous appointments

**Sub-page 2, the hardest abstraction for the manager (revised 2026-12-16).** A coworking must list its rooms; a car wash often has nothing to list. So the page starts with a plain question and an example from the manager's own business, and the lists stay hidden until the manager says yes:
- **Question (revised 2026-12-16):** "Se dois clientes chegarem juntos, além do profissional, precisa de mais alguma coisa livre?" under the page title "Você precisa de salas ou equipamentos?", with one hint line: "Pense em salas, boxes, cadeiras, máquinas ou aparelhos que só um cliente usa por vez."
- **Example in their business** (a scenario with numbers, no tag): garage, "Você tem 3 mecânicos, mas só 1 elevador: só um carro sobe por vez, então o elevador limita"; salon, three hairdressers and one shampoo basin; spa, three therapists and two massage rooms; coworking, "se há 2 salas, só 2 reservas ao mesmo tempo". Each example also says when it does *not* apply.
- **Two centered answers, nothing pre-selected:** "Não, só de profissionais" and "Sim, de sala ou equipamento". Continuing without answering is blocked ("Escolha uma das opções"). "Sim" with nothing listed is blocked. "Não" after listing things clears them and offers "Desfazer".
- **After "Sim":** Espaços and Equipamentos, each with the category's own examples ("Salas, boxes, cadeiras… Em oficina e auto center: Elevador, Box de serviço"), tap-to-add chips, a quantity stepper per kind and "Ou digite outro". There is **no capacity meter on this page**: it would list services the manager has not seen yet; the meter lives on the services page.
- **Resource-only** (revised 2026-12-16) has no question and its own wording, because nobody is booked: title "O que o cliente reserva?", intro "O cliente escolhe um espaço e um horário, sem escolher um profissional. O que ele pode reservar, e quantos você tem?", the line "Cada unidade vira uma opção na agenda", and one example per category about what the customer books (court, room, booth, box) and how to count it ("Se há 2 quadras e 1 salão, informe Quadra 2 e Salão de festas 1"). Espaços is "Espaços que o cliente reserva" (required); Equipamentos is "(opcional)" and only for things the customer reserves together with the space. Known polish left: the generic "why" hints of the category still appear under each section and read team-oriented.

Only where relevant (a team with shared spaces, or resource-only mode). The generic question model is in [Ask about constraints, not about equipment](#ask-about-constraints-not-about-equipment): "Algum atendimento ocupa um espaço que só cabe um cliente por vez?" and "Algum atendimento usa um equipamento que só serve um cliente por vez?", each Não (default) or Sim; Sim reveals the units. A solo manager is not asked. Resource-only mode asks the space question implicitly (the space is the product).

**Capacity meter.** A box says how many clients can be served at once, names what limits it and what one more unit would change. Staff, space and equipment each count and the smallest sets the number. **For a staged service the meter honours the tightest stage** (the stage with the smallest eligible pool for any of its needs), because the appointment is only possible when every stage can be staffed and housed. The meter is a teaching aid; the booking engine (`resource_occupancy`) stays the authority.

### D · Stages (owner decision, D2)

Per service, one plain question with one example from the category:

> Esse serviço tem etapas, como "preparar, tratar e finalizar"?
>
> ( ) Não · Uma etapa só   (•) Sim · Dividir em etapas

"Não, uma etapa só" is the default. The manager knows which services have stages; the help text only gives the example. Examples by category are in [PRESETS](smart-onboarding_PRESETS.md#staged-services-by-category).

**Stage editor (opens inline when "Sim" is chosen).**

| Field | Rule |
| ----- | ---- |
| Name | Required, per stage |
| Duration | Required, positive whole minutes |
| Transition to the next stage | Minutes between this stage and the next (0 allowed; none after the last) |
| Number of stages | **At least 2** (`Service.setLegs` throws below 2); the editor offers "Adicionar etapa" and blocks "Remover" at 2 |
| Total | **Computed**, never typed: sum of the stages plus the transitions. Shown as "Duração total: N min" |

**Every stage has its own who and what**, always visible; there is no "same as the service" mode, since stages use different rooms and equipment. A new stage is pre-filled from the service once. Each stage shows the same control used at service level: three toggles "Profissional", "Espaço", "Equipamento" ("usa nesta etapa") and, for each toggle that is on, the eligible chips.

Domain limits the screen respects (source: [service.aggregate.ts](../../../apps/backend/src/contexts/booking/domain/service.aggregate.ts) `setLegs` and the requirement checks):
- A stage carries **at most one requirement per resource type**. "Two people at the same time in one stage" is a quantity on the professional requirement and is **not** in the wizard.
- Saving stages clears the service's flat requirements and its buffer override: a staged service has no service-level buffer; the transitions replace it. The screen does not show a buffer field for it.
- A staged service never has customer-selected duration (the wizard only writes fixed duration anyway).
- Staged services are always "O sistema atribui automaticamente". These are handed off to Serviços → Recursos and the copy says so: "O mesmo profissional em todas as etapas, escolha do cliente por etapa e grupos de recursos mais avançados ficam em Serviços → Recursos."

**Order of progressive disclosure (the actual page order).** B (who or what) → C (limits, if relevant) → A (offer, with D stages and the usage switches inside each service's "Mais opções"). A solo manager sees only B and A.

## Step 3 · Horários

The step states these are the business's hours; with a team it points to Recursos for each person's own schedule. Individual staff hours are **not** in the wizard.

- **Quick options:** three quick schedules (Seg a Sex, Seg a Sáb, Todos os dias); "Copiar para todos os dias" is proposed and not built in the prototype. Each day: open, close, or "Fechado".
- **Lunch breaks (honest, recommended, D14).** The business hours hold one open and one close time per weekday, so a pause in the middle of the day cannot be represented here. The step says: "Os horários do negócio têm uma abertura e um fechamento por dia. Pausas, como o almoço, não cabem aqui." Open item: where a manager sets a break (a resource or staff schedule, or a later story).
- **Buffer between clients.** Explained with a timeline, not a number alone:

> Intervalo entre clientes: o tempo que você precisa para preparar o próximo atendimento.
>
> 09:00 ▇▇▇▇▇ Lavagem simples (30 min) · 09:30 ░░ intervalo de 10 min · 09:40 ▇▇▇▇▇ próximo cliente

Quick options "0 · 5 · 10 · 15 · Outro" (minutes). The default comes from the category's catalogue entry; the backend default when a category has none is 60. The hint gives an example from the category ("varrer e higienizar a cadeira"). The setting is tenant-wide ("Buffer entre agendamentos").
- **How requests are approved** (two choices, written from the customer's perspective):

| Choice | Copy |
| ------ | ---- |
| "Confirmar automaticamente" | "O cliente escolhe um horário livre e recebe a confirmação na hora." |
| "Analisar cada pedido" | "Você recebe o pedido e decide se aceita." |

- Before the apply, any "first free slot" shown is labelled "estimativa".

## Step 4 · Contato

The same 12 fields as Configurações → Contato, in this order: telefone, e-mail, WhatsApp, CEP, rua, número, complemento, bairro, cidade, estado, Instagram, Facebook. Everything is optional. A CEP lookup fills rua, bairro, cidade and estado. Local Brazilian phone numbers are converted to the international format with the existing parsers (recommended, D15). The e-mail is also the Reply-To of every message the business sends, and the step says so.

> Estas informações serão salvas nas configurações do seu negócio. Você pode alterá-las depois.

Actions: "Continuar" (saves the filled fields) and **"Pular por enquanto"** (saves nothing, goes on). The values are live settings written when the step is finished, not draft data. An empty field does not appear on the site.

## Step 5 · Site

Two levels, so the default stays short.

**Default level (everything most managers do):**

1. Describe the business in a sentence or two and tap "Escrever os textos para mim" (text drafting; optional).
2. Optionally pick a template from a strip of the six real ones plus "Sem modelo" (the default), or none.
3. Choose logo and color.
4. See the site as the canvas and the preview at once ("Rascunho — selecionado: Hero").

**Optional level: "Personalizar seções do site".** A link that expands the section inspector ("Estrutura da página" with the module list and switches, and each selected section's core fields), copying `VisualHotsiteEditorView`. A manager who never opens it still publishes a complete site.

**"Sem modelo" is the default (recommended, D10).** The site is built from the category's default copy with these modules: Sobre, Como funciona, Serviços (from the saved services), Contato (only when any contact field is filled) and the booking action. No Depoimentos, Galeria or contact form by default. Publishing works with no AI answer and no template. A missing optional field omits its section. A new tenant's layout is empty and publishing fails until a module is enabled (`HotsiteNoEnabledModulesError`), so the wizard saves this layout before publishing. Do not claim any module beyond those the existing hotsite already offers.

**Template with sample content.** The screen says a template is only a starting point, that it replaces texts, section images, colors and fonts, and that name, logo, services, prices, contact, gallery photos, testimonials and forms stay the manager's.

**Sample testimonials are never published (recommended, D9).** Applying a template with sample content turns the Depoimentos module **off** by default. If the manager switches it on while the sample texts are still there:

> Os depoimentos deste modelo são exemplos e não podem ser publicados. Troque pelos depoimentos dos seus clientes ou desative a seção.

The review and "Colocar no ar" treat this as a blocker until the texts are replaced or the module is switched off. The rule is enforced in the BFF and Platform draft validation, not only in the screen.

## Step 6 · No ar: readiness states

A short summary lists what going live does (services, hours and rules active, site published, customers can book), then one explicit action, "Colocar no ar". "Salvar sem publicar" leaves the site for the Hotsite screen.

After the Booking apply, "Verificar agenda" runs the real availability engine and returns the first available slot; the time shown **before** the apply is always labelled "estimativa" (recommended, D11). Outcome states:

| State | What the manager sees | Action |
| ----- | --------------------- | ------ |
| Valid and available | "Tudo certo. Seu primeiro horário livre é terça, 09:00." (real slot) | "Colocar no ar" / link and share actions |
| Valid but fully booked | "Sua agenda está certa, mas não há horário livre nesta semana." | Offer another date; a full diary is not an invalid setup |
| Invalid configuration | Names the problem: "Falta um espaço para o serviço Quadra." | Link back to the step |
| Availability temporarily unavailable | "Não conseguimos verificar a agenda agora." | "Tentar de novo" |
| Scheduling applied, publication failed | "Sua agenda já está ativa, mas o site não foi publicado." | "Tentar publicar o site" (retries only the website; the Booking apply is never replayed) |
| Website published, verification failed | "Seu site está no ar. Não conseguimos confirmar um horário livre agora." | Explains and offers "Verificar agenda" again |
| Saved without publishing | "Tudo salvo. Seu site ainda não está no ar." | Explains how to publish later in Hotsite |

Published screen: "Enviar no WhatsApp", "Copiar link" and "Começar a usar o Ikaro" (opens the agenda), an Instagram tip and four next steps (personalize the site, see it as a customer, the first Como fazer lesson). The shared link uses the real slug.

## Autosave

(recommended, D12) The draft is saved without a "Salvar" button, and the screen says what is happening.

| State | Indicator in the step bar | Behavior |
| ----- | ------------------------- | -------- |
| Saving | "Salvando…" | Debounced about one second after the last edit; an immediate save on every step change |
| Saved | "Rascunho salvo" | Nothing to do |
| Failed | "Não salvamos. Tentar de novo" | A visible retry; unsent edits stay in the form |
| Conflict (another manager saved first) | "Outra pessoa alterou este rascunho" with the newer values beside the unsent ones | Unsent edits are kept; the manager reconciles deliberately; dependencies are revalidated |

The save when the page is closed is **best effort, not a guarantee**: it can still be lost when the browser dies and the network fails at the same moment. Hours and contact are live settings written when each step finishes, so they are not part of the draft and are not lost this way.

Open item for the owner: there is still no "Salvar e sair" (the owner's earlier decision stands), but an external reviewer recommended one. Decide before the story cut.

## After publishing: Configuração guiada concluída

(owner decision, D3) When the draft is FINISHED the wizard is never reopened. Going back to an earlier step, or opening the guided setup again, shows:

> **Configuração guiada concluída**
>
> Para mudar qualquer coisa, use as telas do dia a dia:
> Serviços · Recursos · Equipe · Configurações · Hotsite

Each name is a link to the real screen (Serviços and Recursos for services, people, spaces and equipment; Configurações for hours and contact; Hotsite for the site). No step of the wizard is editable, no "review everything or change one area" flow exists, and the draft has no initial/reconfigure mode.

## Accessibility acceptance criteria

(recommended, D23) Each criterion is checked per step by an automated axe test and, for the starred ones, by a manual keyboard pass.

- [ ] Every input has an associated label; no input relies on a placeholder alone. Price and duration inputs carry labels.
- [ ] Repeated inputs name their service: "Preço de Lavagem simples", "Duração de Lavagem simples".
- [ ] On a failed validation, focus moves to the first invalid field.
- [ ] Each error is linked to its field with `aria-describedby`.
- [ ] Tabs, the stage editor ("Sim") and "Personalizar seções do site" are keyboard operable (Enter and Space to open, visible focus). *
- [ ] On mobile the bottom action bar never hides an invalid field (the field is scrolled into view above the bar). *
- [ ] The autosave indicator is announced politely (`role="status"` through `FeedbackMessage`) and never steals focus.
- [ ] Reduced motion is respected; focus order follows the visual order.

## Chapters of the deep path (reference, superseded)

**Superseded by the [golden path](#golden-path-the-default-first-run) wherever they differ.** Kept as the original structure of a longer journey; one responsive journey was always the intent. Where this table disagrees (for example "adjust exceptions", "confirm approval rules" as a separate chapter, or review-everything reopening), the golden path wins.

| Chapter | Example interaction | Immediate feedback | Status |
| ------- | ------------------- | ------------------ | ------ |
| Seu negócio | "O que você faz?" Search categories or choose Outro | Show the signup name and relevant examples | Kept as step 1 |
| Serviços | Select services, edit duration and price, identify people and spaces only as needed | Update a customer-facing service card | Kept as step 2, now with resource-only and stages |
| Agenda | Copy common hours, adjust exceptions and confirm approval rules | Show a sample day and explain the next possible appointment | Superseded: step 3, no exceptions or per-person hours in the wizard |
| Contato | Fill phone, address and social links, all optional | The same fields as Configurações | Kept as step 4 |
| Seu site | Optionally pick a template, adjust logo and colors or skip | Show actual services in a preview and keep the manager's own data when comparing templates | Kept as step 5 |

Use chapter names instead of a changing question count. Offer a short summary such as "Você atende uma pessoa por vez. Todos os serviços seguem seu horário." and let the owner accept or adjust. Keep the path to a working business visible. Move elective enhancements such as loyalty or extra imagery to a checklist. Never hide a required service constraint behind an optional task. If a specialist editor is necessary, save progress, explain why and provide a return path (Serviços → Recursos).

## Interaction design

Reuse [choice cards](../../../apps/web/shared/components/ui/choice-card.tsx), section cards, the existing action pane and the [visual hotsite editor](../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx). Keep dashboard controls in dashboard styling and tenant branding inside the website preview.

| Desktop | Mobile |
| ------- | ------ |
| Questions beside a live preview | Expand preview without losing answers or scroll position |
| Service-by-professional matrix | Expand one service and select eligible people |
| Side-by-side style comparison | Switch styles with an undo action |
| Stage timeline with room for details | Vertical stage cards with editable time ranges |

Show changes as they happen. Use a subtle checkmark on step completion, respect reduced motion and provide keyboard access and visible focus. Preserve the same decisions and validation on both devices. Label example slots "estimativa" until real availability is verified.

## Rehearsal (dropped on 2026-12-16)

The simulated first booking, with a customer view and a manager view that changed nothing, is no longer part of the proposal. Teaching the booking flow is the job of Como fazer, which uses the real flow on the real screens (see below). Setup ends with a live link and an offer to start that lesson. No simulation label, side-effect-free decision API or rehearsal screen is needed.

## Recovery and pilot evidence

| Situation | Expected response |
| --------- | ----------------- |
| No slots in the selected week | Offer another date and explain known constraints. Distinguish a full diary from invalid setup (see the [readiness states](#step-6--no-ar-readiness-states)) |
| Save failed | Retain local edits, indicate "Não salvamos. Tentar de novo" and offer retry |
| Draft changed by another manager | Show the newer version beside the unsent edits and request review before continuing |
| Hours or contact changed elsewhere | Settings are live and last writer wins on the sections a step owns (recommended, D7); a first-run business has no resources yet to invalidate |
| Optional feature unavailable | Preserve unrelated work and explain which action is unavailable |
| Manager skips the website | Continue without claiming a public link exists ("Salvar sem publicar") |

**Metrics (no personal data, no service names, prices or contact data; recommended, D24):** welcome accepted · step completed · time to first service · time to first verified availability · **time to publication** · link copied or shared · first real booking · return after "Fazer depois". Observe a solo owner and a spa manager independently on both device sizes; compare abandonment by step, which follow-ups solo and team managers open, whether managers accept, edit or discard drafted text, and what a manager believes a customer can book. Track real bookings separately.

**Short-path experiment.** For a one-person business with no special equipment or multi-stage work, offer a combined service, hours, policy and optional style card, with no prices prefilled and a way to expand into the detailed path without clearing entries. Compare time, edits and understanding with the standard sequence; fewer screens alone do not prove lower effort.

When a manager returns from another device, show the last acknowledged step and who updated it. Another authorized manager of the tenant can continue; conflicts follow the autosave table above.

## Ask about constraints, not about equipment

The manager does not know what to type, and not every business has the same things (not every barbershop has a washbasin). So the product guides with rules: short questions about **what limits how many clients are served at once**, generic in form and specific only in their examples.

| Rule | In the golden path |
| ---- | ------------------ |
| Ask only where the answer can limit capacity | Nothing about spaces or equipment for a solo manager. With a team, two questions: a space that serves one client at a time, equipment that serves one client at a time. Resource-only mode asks for the spaces directly |
| Stay generic, presume nothing | The question never names a washbasin or a chair. Answering Não is always allowed and is the default for "there is enough for everyone" |
| Give examples of the chosen business type | The hint under each question shows examples from the category (salon: Cadeira, Sala de coloração, Lavatório, Secador). A category with none (Outro) shows no suggestions and keeps the question generic |
| Show the consequence | The capacity box says how many clients can be served at once, names what limits it and what one more unit would change. Staff, space and equipment each count; the smallest sets the number (for staged services, the tightest stage) |
| Reveal more only when an answer needs it | A service asks about stages with an example from the category ("lavar e depois cortar"). The buffer hint gives an example ("varrer e higienizar a cadeira") |
| Never block on a guess | Empty pools are rejected with a message; a Não answer clears the pool. Changing category, or choosing "Só eu", clears pools |

The box is a teaching aid built from the answers. The booking engine (`resource_occupancy`) remains the authority. Known cases the box cannot represent: a room's `maxCapacity` (several clients in one room, used by class sessions), two people at once in one stage, continuity of the same professional across stages, and a solo person sharing a space with someone outside Ikaro. Each is handled later in Serviços → Recursos.

Unit names follow the product's own vocabulary: Sala (room), Equipamento (equipment), Profissional (staff), "Aprovação automática", "Buffer entre agendamentos" (tenant-wide) and "Jornada com múltiplas etapas".

## Choosing the category

Applies to step 1 of the golden path. Proposal, 2026-12-16.

- **Search, not a fixed list.** The manager types ("manicure", "tatuador", "quadra") and the list filters on the catalogue name and synonyms in both locales. No model call. The existing shortcuts stay as a starting list.
- **One category only.** A second category was tried and dropped (2026-12-16): the label did not explain itself and it added a merge mechanism to a quick step. A business that fits two types picks the closest, or "Outro", and adds or removes services in the next step.
- **No match.** "Outro" keeps the generic questions with no suggestions. Demand is counted as matched versus unmatched searches only; **no free-text search term is stored** until a review process and a retention policy exist (recommended, D18). The earlier idea of recording the searched text is superseded.
- **Observe.** How often search finds a catalogue entry, how often "Outro" is chosen.

## Como fazer: lessons on the real screens

[Open the prototype](prototype/manager-03-how-to.html). A menu item for every role (sidebar and the mobile "Mais" sheet), not only the manager. It holds guided lessons and the next steps that would otherwise crowd the published screen.

- **Real screens, unchanged.** Each lesson step shows one real screen with one highlighted area and a short tag pointing at what to look at, plus a helper card (part, step, title, text, points, dots, Voltar and Próximo). The manager only observes in the lesson. A desktop frame keeps the real layout; on mobile the real mobile layout is shown, with the text carrying the pointing and the buttons in the bottom bar.
- **The manager's own business, no temporary tenant.** Every tenant meets this during onboarding, so lessons must use the tenant's real data.
- **Booking goes first.** The first lesson, "Do pedido ao atendimento", has nothing to decide in a new business, so it begins with the manager requesting a service on their own site and then follows that booking through the agenda, the decision, what the customer sees, an optional test cancellation and completion with loyalty points (13 steps, see [the mission](#first-mission-from-request-to-completed-appointment)). The wording only describes what the real screens offer. It states no approval policy.
- **Why not "+ Novo → Agendamento".** Staff can already create a booking for a customer (UC-108), but it is created directly as approved, so there is nothing to decide. That path is a good second lesson ("Agendar para um cliente") and needs no customer login.
- **Cost of a real booking.** It occupies the slot, sends real e-mails and may count in reports. A practice flag would avoid that but touches booking, notifications, loyalty and reporting, so it is a spike. The alternative needing nothing new is starting the lesson when the first real booking arrives.
- **Prototype limit.** The pointing is drawn over the frame at fixed coordinates because a local page cannot read another. In the product the layer sits on the live screen and finds its targets by stable anchors.

### Not part of onboarding

Como fazer and onboarding are different features (decision 2026-12-16). Onboarding collects information through forms and never shows an overlay. Como fazer teaches the product once real screens and real data exist. The published screen only offers the first lesson; the same lessons stay in the menu for every role.

### Format: an overlay that follows the manager's actions

- A spotlight on one area and a small coach card over the **live** screen, using the manager's own services and prices. No images or video: they go stale with each UI change, need both locales and show someone else's business.
- A step advances when the manager really does the action (clicks Aprovar), not only on "Próximo". "Próximo" remains as a fallback and for observe-only steps.
- Needs stable anchors on each screen and a way to know the lesson's state (booking created, approved, completed). Adding anchors must not change layout or accessibility. The pilot may start with "Próximo" only and add detection later.
- Keyboard and screen-reader access, reduced motion, and "Sair da lição" at any time.

### First mission: from request to completed appointment

"Do pedido ao atendimento" follows one booking through its lifecycle:

1. **Customer books** on the manager's own site: service, time, confirmation.
2. **Request arrives** on the agenda under "Precisa de ação", as a pending card.
3. **Decision**: approve, reject or ask for more information, and what each does to the customer.
4. **Customer sees the result** in Minha conta (confirmed or declined).
5. **After the appointment**: mark it Concluído. No-show exists only after the end time (UC-074).
6. **Payoff**: loyalty points on completion, if the current flow awards them. Verify before writing this step.

Lesson wording uses the category's own examples ("Lavagem completa", "Banho e tosa"); the steps are the same for every business.

**Open problems.**
- A new business has no booking. Options: the manager books on their own site and cancels at the end; or the mission starts when the first real booking arrives; or a practice flag (touches booking, notifications, loyalty and reporting, so a spike).
- Manager and customer in one browser: unverified whether a customer login replaces the manager's session. Spike first; the fallback is a private window.
- Whether a booking can be completed before its time passes. Verify against the state machine and UC rules.
- **Shorter first version:** "Agendar para um cliente" (UC-108, "+ Novo → Agendamento") creates an approved booking, so it teaches steps 2 to 5 with no customer login, but skips the pending decision.

## Ask about work in everyday language

Ask "Quem atende?" and offer the three options ("Só eu", "Uma equipe", "Só o espaço ou equipamento"; the original two-option wording is superseded). Ask for actual simultaneous appointments in familiar units, such as cars. Then test whether something needs reserving, with a question that is the same for every business and examples that come from the chosen category (see [the question model](#ask-about-constraints-not-about-equipment)). A salon's examples may include a washbasin and a practice's a consultation room, but neither is assumed. Give an example and let the manager correct the suggestion.

Stages are decided per service card with the plain question "Esse serviço tem etapas, como ...?" ([section D](#d--stages-owner-decision-d2)); the earlier button "Dividir o atendimento em partes" is **superseded**. A pet shop can have a combined service with stages while a separate checkup keeps a single duration. Each service's timing stays independent when it is reordered or disabled. Never copy the spa's stage names to another category.

## Who checks availability and who receives access?

Make the subject explicit. "Sim" on the equipment question tells Ikaro to check that equipment's availability. "Não" means the person's calendar is sufficient. The object is named by the manager, with category examples as suggestions. Never imply a manual check by the manager.

On "Quem atende?", let the manager pick a registered person, including themselves and people whose invitation is still pending (they can already be scheduled), or invite someone with name and e-mail without leaving the page ([team roster and invite](#team-roster-and-handoff-recommended-d16)). Show "Convite pendente" separately from scheduling eligibility. Removing somebody from setup does not remove dashboard access. The prototype uses fictional member records and never contacts an e-mail provider.

## No browser dialogs

The wizard never uses `confirm`, `alert` or `prompt`. A reversible change is made at once and the action pane shows what happened with a "Desfazer" button that restores the previous state (changing the business type, "Quem atende?", going back to one stage, discarding edited texts; a template already had its own undo). A change that cannot be undone and loses real data would use the shared `ui/alert-dialog` (confirmation) or `ui/dialog`, never the browser's; none is needed today. Undo is available until the next action or step change.

## Eligible lists: show the default, narrow on demand

Each service starts with **everyone** eligible (all people, all rooms of the kinds it uses, all equipment). The step shows one line, "Quem pode atender: Ana e Bia · *Todos, por padrão*" with "Escolher quais". With a single unit it shows only "Pode usar: Polidora 1" and no control. Opening the list shows the chips and "Adicionar à lista" with the tag "*Escolhido por você*" and "Voltar para todos". So the manager always knows what the wizard filled in and what they chose.


## Quantity versus "Capacidade máxima"

The number the wizard asks for ("2 elevadores") is **how many separate resources to create**: each unit becomes its own Resource ("Elevador 1", "Elevador 2"), one client at a time each. It is **not** the real `maxCapacity`, an optional ceiling of how many clients share *one* resource at once (labelled "Capacidade máxima" in Recursos, used by class sessions in M24). The wizard never sets `maxCapacity`; a room that holds several clients at once (open coworking desks) is adjusted later in Recursos. The copy must say "quantos você tem", never "capacidade".
