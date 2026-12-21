# Dev Notes — Manager and sample customer: Smart onboarding

## Overview

Open [index.html](index.html) from this checkout. Each example uses one local HTML shell to carry a fictional business through both perspectives. The 34-screen renderer (`manager-01-setup.html`) is the **earlier deep path, superseded by the golden path on 2026-12-16**: its operator catalogue screens (28–34), rehearsal screens (16–21), reconfiguration screens (25–27) and invite screen (5b) describe dropped scope and are kept only as reference. No HTTP server, external API, build or real authentication is needed. No canonical story has been assigned.

**Draft and naming (2026-12-18).** Everything in the catalogue (categories, suggested services, what each uses, stages, buffers, copy) is a draft; nothing is owner-reviewed. Naming is decided: the wizard says “sala” everywhere (the product's ROOM type label in Recursos), including resource-only mode; “Local” is the LOCATION type and is never used for rooms.

## File map

| File                                                       | Status    | Action                                                                                                                     |
| ---------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| index.html                                                 | Discovery | Select a profile, deep link or failure state                                                                               |
| manager-01-setup.html                                      | Discovery | Shared screen renderer keyed by page, case and state. Superseded deep path (reference only) |
| manager-02-quick-start.html, quick.css | Discovery | Golden path (see below) |
| catalogue.js (and ../smart-onboarding_CATALOGUE.json) | Discovery | `catalogue.js` mirrors the JSON catalogue (16 categories, 64 suggested services, each with `uses` {room[], equip[]} and optionally `stages`); loaded by manager-02. Draft, nothing owner-reviewed |
| manager-03-how-to.html, howto.css | Discovery | “Como fazer” menu page and lesson player over real screens (see below) |
| setup.css                                                  | Discovery | Imports [shared tokens](../../../../journeys/shared/tokens.css) and adapts the guided layout                               |
| apps/web/app/dashboard/onboarding/page.tsx                 | GAP       | Proposed manager entry. Keep route thin                                                                                    |
| apps/web/features/platform/components/onboarding/          | GAP       | The wizard, in the Platform slice (see the implementation design). Validate slice boundaries at promotion                |

## Screen patterns and deliberate differences

The navigation hub uses index.css and the [settings hub](../../../../journeys/manager/prototypes/configuracoes/index.html) layout. The hub is a reviewer tool. It has no application route.

| Context                                               | Approved reference                                                                              | Reused behavior                                                                                                                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manager questions, review, return and simulated inbox | [Settings](../../../../journeys/manager/prototypes/configuracoes/01-settings-form.html)         | Cloned topbar, sidebar, tenant identity, bottom navigation and Mais sheet. Configuration entry stays under Settings.                                                                    |
| Manager forms (the operator forms are dropped)                            | [Action pane](../../../../journeys/manager/prototypes/feedback-pane/01-servico-politicas.html)  | Shared feedback-pane.css, aligned sticky desktop controls and feedback below actions. Fixed mobile bar above navigation with feedback first.                                            |
| Operator (dropped 2026-12-16)                                              | [Prices](../../../../journeys/platform/prototypes/prices/01-prices-list.html)                   | Owner shell and Somente Ikaro navigation. Segment list has in-card chips, initials, badges, text actions, pagination, topbar create and mobile plus.                                    |
| Rehearsal (dropped 2026-12-16)                                             | [Guest booking](../../../../journeys/guest/prototypes/book-a-service/01-service-selection.html) | Brand and identity bar, step container, service selection and price summary. A single radio choice narrows the rehearsal to one service. The test identity stays inside the simulation. |

The guided content adds an optional preview below desktop controls or below the form on mobile. The footer state selector and return-to-index links are reviewer tools only. Copied shell links open the existing journey examples and do not switch real sessions.

## Shared behavior

[API table](../smart-onboarding_API.md) defines each BFF reference, including H01 (existing template/read/save) and H02 (publication). Props and messages below are proposed contracts. Existing files are pattern references. Every guided screen is a gap even where a reusable component exists.

The global state selector can demonstrate loading, read failure, empty, invalid, submitting, submission failure, success, conflict, denied and partial outcomes. Index links select the variant without duplicating HTML. Read failure uses “Não foi possível carregar esta etapa.” Save failure uses “Não foi possível salvar. Suas edições continuam aqui.” Access denial uses “Seu perfil não tem acesso a esta etapa.” The selector is for review only. Production should expose only applicable states.

Start with the golden path (`manager-02-quick-start.html`, see the deep links in the Golden path section): a solo wash, a team with spaces and stages (`?category=spa&step=2&team=yes&rooms=yes&split=yes`), a stage with its own needs (`&adjust=yes`) and a resource-only rental (`?category=rental&step=2`). Open a sub-page with `&sub=who|rooms|equip|limits|services`. The older four-stage Casa Íris spa is now a manual-edit case (the catalogue's three-stage Tratamento completo stands). The sample flow below (BeloAuto, Casa Íris, “Configurar em uma tela”) belongs to the superseded 34-screen path. The browser cache is a convenience for this prototype, never the production source of truth.

## Golden path (`manager-02-quick-start.html`)

Standalone page, `quick.css` on top of `setup.css`. The dashboard shell is cloned from the `manager-shell` template of `manager-01-setup.html`, so topbar, dark sidebar (Configurações active), bottom navigation and the "Mais" sheet are identical to every manager prototype. It does not use the 34-screen renderer, so both paths can be compared. Answers are autosaved: a debounced save about one second after the last edit, an immediate save at every step change and a best-effort save when the page closes. A visible state next to “Etapa N de 6” reads Salvando… / ✓ Rascunho salvo / Não salvamos, with “Tentar de novo”; on a returning visit the action pane says “Você já configurou N de 6 etapas. Seus serviços e horários estão salvos. Continue de onde parou.” The prototype uses `sessionStorage` (key `ikaro-quickstart-draft-v3`, `v: 3`) as a stand-in; in production the source of truth is the server draft. A deep link with `?category=` or `?fresh=yes` neither restores nor saves; “Reiniciar” in the footer clears the draft. There is no manual “Salvar e sair”. The welcome promises the outcome (“Ao final você terá …”) and no minute count; no step shows a time estimate.

**Category step (built in the prototype).** A search box (`type=search`, `data-in=find`) filters the cards by name and the catalogue synonyms of `SYN`, accent-insensitive, no model call (“manicure” finds Unhas e sobrancelha, “tatuador” finds Tatuagem e piercing, “coworking” finds Coworking e salas). Known limit: a coworking's open desks serve several people at once (a room's `maxCapacity`), which the one-client-at-a-time question and the capacity box cannot represent, so the cowork category offers salas only (no open desk, no call booth). The list holds 15 types plus Outro (16 categories: wash, salon, barber, pet, clinic (Clínica médica), dentist, spa, law, nails, tattoo, photo, cowork, rental, garage, vet, other) and 64 suggested services in total, loaded from `catalogue.js`, a mirror of `smart-onboarding_CATALOGUE.json`. Each service carries a `uses` {room[], equip[]} (its salas are alternatives) and optionally `stages`; the category adds a buffer, a stage example and website copy. Prices are never suggested. A term with no match shows “Não encontramos …” with “Usar Outro” and says only the number of unmatched searches is counted; the typed text is not stored (D18). `.model-card.soon` (dashed, full width) is the only new class, for the no-match card, which is not selectable as a whole.

**Deep links.** `?category=<wash|salon|barber|pet|clinic|dentist|spa|law|nails|tattoo|photo|rental|garage|vet|cowork|other>&step=<1-6>` (`?step=` alone also works: it keeps the saved draft’s category, or uses Lava-rápido when there is none), optional `fresh=yes` (ignore the saved draft; `published=yes` only applies together with `step=6`; `team=yes` and `who=space` are exclusive and `who=space` wins), optional `team=yes`, `rooms=yes`, `equipment=yes`, `split=yes`, `adjust=yes` (the second stage of the first service gets its own needs), `who=space` (resource-only; the rental and coworking categories start there), `sub=who|limits|rooms|equip|services` (default `services`; an old `limits` on a team opens `rooms`), `desc=`, `published=yes`, `state=aiDown`.

**Layout.** Steps are tabs (the `f-tabs` pattern of the service and hotsite editors; completed tabs are clickable). Content sits on the page background like the service and resource create forms, with the `fb-layout` action pane on the right (primary, secondary, hint) and no side preview in any step except the site canvas of step 5 (the review and the published screen use text and links, “Ver como cliente” opens the real site): a half-built site beside a services form read as part of the form. Step 5 copies the real visual editor (`VisualHotsiteEditorView`, `VisualModuleInspector`): the site is the canvas (`HotsitePreviewCanvas` model), a click or Enter on a section selects it, the status line reads “Rascunho — selecione uma seção da prévia” or “Rascunho — selecionado: Hero”, and the inspector card under the action pane shows “Estrutura da página” (Hero, Lista de serviços, Sobre, Bloco de conteúdo, Galeria, Depoimentos, Contato, Formulário de leads, with switches; Chamada para agendamento and Rodapé always included) or the selected section's core fields (Hero: Título, Subtítulo; Sobre: Texto; Bloco de conteúdo: Etapas; Contato: only points to step 4). Everything beyond these core fields (layout, buttons, images, advanced branding, sharing) stays in the Hotsite editor via a link. On mobile the inspector sits below the site and a tap on a section scrolls to it. Below 1024 px the preview moves under the form and the buttons move to the `fb-mobile-bar`. “Fazer depois”, “Salvar sem publicar” and “Começar a usar o Ikaro” (a secondary button after going live) are links (there is no “Salvar e sair” in the steps) to `journeys/staff/prototypes/agenda/00-agenda.html`, the dashboard's first page. Validation shows one summary in the pane (`.fb-error`, `role="alert"`) and a field message without a role under each field.

**Follow-up questions are inline.** Nothing about people, spaces or stages is a "later" step. The answer that needs it reveals it inside the same step (`.reveal`):
- **Serviços is two to four sub-pages (2026-12-16, revised 2026-12-18; owner):** solo *who* → *services*; team *who* → *rooms* (“Alguma sala limita a agenda?”) → *equip* (“Algum equipamento limita a agenda?”) → *services*; resource-only *who* → *limits* (“O que o cliente reserva?”) → *services*. State key `sub` is `who|limits|rooms|equip|services`; an old `sub=limits` on a team opens `rooms`. The old combined page “Você precisa de salas ou equipamentos?” and the “do you share?” gate no longer exist. *who*: three cards; “Uma equipe” adds the roster, the invite form and, once, “Seu cliente escolhe o profissional?” (tenant-wide `pickStaff` CUSTOMER|AUTO; the per-service staff radios are gone). *rooms*/*equip*: the answer per kind is asked once per page, nothing preselected. *services*: name, price, duration and one inline “Mais opções” block per service with the same three switches at service and stage level (“Usa profissional” with “Todos, por padrão”, “Usa sala”, “Usa equipamento”; a switch appears once that kind exists). Under sala and equipment there is always one checkbox per kind with its unit count, even with one kind, and the hint “Desmarque o que este serviço não usa. Qualquer unidade do tipo marcado serve.”; eligibility is by kind, never by unit. The stage question comes first and, with Sim, the switches move into each stage; the summary reads “Mais opções · usa sala, equipamento”. Who chooses the sala (“Quem escolhe a sala?”, Cliente escolhe / Sistema atribui) is shown only in resource-only mode. A kind the manager adds goes to every service, narrowed by the catalogue `uses` where it lists the kind for specific services (garage: Troca de óleo→Elevador, Alinhamento→Elevador+Alinhador, Balanceamento→Balanceadora only; tattoo session→Cabine de tatuagem or Maca, + Máquina de tatuagem); resource-only gives salas to every service and equipment to none. `needs.room/equip` are derived from the lists (`syncNeeds`). A service row reads “Usa, além do profissional: X e Y” or “Usa só o profissional” (sala kinds are alternatives: “Cabine de tatuagem ou Maca”; equipment kinds are joined with “e”). A kind used by no service shows an “Atenção” warning on the services page. Resource-only: the limits page requires only one sala; the per-service “Marque a sala em que X acontece” check lives on the services page, and a service whose catalogue `uses` lists no sala (pet Banho, law Consulta online, garage Balanceamento) is valid as it is. Deep links default to `services`; `rooms=yes` and `equipment=yes` follow the catalogue `uses` (a kind goes only to the services that use it; a category with no equipment kind creates none).
- “Quem atende?” has **three** options (changed 2026-12-16): *Só eu*, *Uma equipe* and *Só a sala ou equipamento* (resource-only: the customer reserves a quadra, sala or equipment and nobody is chosen). *Uma equipe* reveals the member list of people who already exist (the manager and any registered staff, including someone invited who has not logged in yet). **The wizard invites through one small form** (see “Invite” below): name and surname plus e-mail, always STAFF, sent at once. Roles and resend stay in Equipe.
- **Generic questions, nothing presumed.** Only for a team (resource-only businesses always have the sala question on their limits page; a solo person serves one client at a time, so a sala cannot limit anything; a solo manager sees neither page). Two pages, one per kind (revised 2026-12-18): “Alguma sala limita a agenda?” and “Algum equipamento limita a agenda?”, each with Não/Sim cards and nothing preselected. The page says to fill it in only if it limits appointments, gives the category's own example of when it does and says “Responda Não se cada profissional tem o seu”. The category contributes only examples, never a prefilled answer (not every barbershop has a basin). *Não* creates nothing, asks nothing more and clears an earlier list with “Desfazer”. *Sim* reveals tap-to-add chips from the catalogue with a count and “Ou digite outro”; each unit becomes a named resource (Cadeira 1, Cadeira 2) of the real Sala or Equipamento type, and “× Remover” drops the whole kind. Validation: “Escolha uma das opções para continuar.”; *Sim* with nothing listed is blocked (“Adicione pelo menos uma sala, ou escolha “Não”.” / “… um equipamento …”). The same idea gives each category its own example for “Esse serviço tem etapas, como lavar e depois cortar?” and for the buffer (“Por exemplo, varrer e higienizar a cadeira”). The earlier combined single-page question is superseded.
- **Capacity box** (“Quantos clientes ao mesmo tempo”), live in the same step: per service, the smallest of professionals, rooms and equipment it uses. When one space or equipment is the only limit it says so and what one more unit would give (“Experimentar mais uma unidade de X”: “a capacidade passaria de N para M”). It is a teaching aid computed from the answers, not a scheduling rule: the real engine is the occupancy exclusivity of M22.
- Everything suggested from the category can be removed: room and equipment names, eligible chips and each suggested service (“× Remover” in the service header). Removing the last service, room or equipment blocks the step with “Adicione pelo menos um serviço.” or the matching message. Existing team members are not removable here (they are real staff); only their checkbox changes who can receive appointments.
- Each service shows, inside its “Mais opções”, the three switches **Usa profissional / Usa sala / Usa equipamento** (the stage question first; with *Sim* the switches move into each stage). Only professional keeps “Quem pode atender: Ana e Bia · Todos, por padrão” and “Escolher quais” (chips with ×, “+ Adicionar à lista…”, tagged “Escolhido por você”, and “Voltar para todos”). **Recommended, confirm at story discovery:** “Todos, por padrão” is stored as an unrestricted pool (null = any, so new staff join automatically); a chosen list is explicit and emptying it blocks the step. Sala and equipment show one checkbox per kind with its unit count (always, even with one kind) and the hint “Desmarque o que este serviço não usa. Qualquer unidade do tipo marcado serve.” The per-service “Como é escolhido dentro do grupo elegível?” is gone: who chooses the professional is asked once on the team page.
- **Invite (2026-12-16, second revision):** under “Uma equipe”, a mini form (three boxes on one row: Nome, Sobrenome, E-mail, and a primary “Convidar e adicionar” button as tall as the boxes, like the real invite form’s first and last name) simulates `POST /staff/invite` with role STAFF. The person joins the roster as “Convite pendente”, switched on, and is added to every service's eligible list; a banner says the invitation was sent. Errors: missing name or surname, invalid e-mail, e-mail already in the list, and the footer toggle “Simular: falha ao enviar convite”.
- **No browser dialogs:** every former `confirm()` is now act-then-“Desfazer” in the action pane (business type, who, back to one stage, edited texts; the template keeps its own undo).
- **Stages** (changed 2026-12-16): inside each service, “Esse serviço tem etapas, como <example>?” is a *Não* / *Sim* pair (default Não, unless the catalogue suggests stages) with one line saying what a stage is. *Sim* opens the stage list (at least two; name, duration, time until the next). Duration becomes read-only and calculated. **Every stage owns its who and what** (changed 2026-12-16): each stage always shows the same switches as a service (Usa profissional, Usa espaço, Usa equipamento, with the kind checkboxes). It is pre-filled from the service once (`p.init`, in `syncNeeds`) and then independent; the old “Mesmo do serviço” / “Ajustar esta etapa” / “Usar o mesmo” controls are gone. A stage object has its own id and behaves like a service for eligibility (`holder(id)`, `eachHolder`). A staged service is always assigned by the system, and the capacity box names the tightest stage (“Limitada pela etapa …”). The same person in every stage, two people at once and customer choice per stage are not asked: a line points to Serviços → Recursos. Going back to *Não* discards the stages at once and offers “Desfazer”. “Always system-assigned” is a deliberate simplification of this wizard, not a code fact: the real per-stage panel offers NONE, CUSTOMER_CHOICE and AUTO for each resource type, and a service holds at most 20 stages.
- **Catalogue-supplied stages (2026-12-18):** three variants are wired: Coloração (Aplicação 30 / Pausa 40, no professional / Lavagem e finalização 30), Banho e tosa (Banho 45 / Tosa 45) and Tratamento completo (Esfoliação 30 / Envoltório e descanso 20, no professional / Massagem 60 = 110 min). Shown as “Etapas: A → B → C · Sugestão do segmento”. Applied only for a team with at least one sala or equipment kind a stage uses (ServiceLeg requires every stage to have a resource requirement); otherwise the service is one block. A manual structure change (Sim/Não, add or remove a stage) is never overridden. The older four-stage Casa Íris spa is now a manual-edit case.

| Step | Real screen it condenses | Real prototype copied | BFF / status |
| ---- | ------------------------ | --------------------- | ------------ |
| Welcome | First-run entry after login | [AccountCreatedPage](../../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) | GAP. Resolve first-run state after tenant and role |
| 1 Negócio | Settings → Geral (name, read-only slug) | `journeys/manager/prototypes/configuracoes/01-settings-form.html` | GAP. Category catalogue shipped as a versioned package (decision 2026-12-16) |
| 2 Serviços | `ServiceCreatePage` + `ServiceFormFields` + `ServicePriceDurationFields`, Recursos tab (`ServiceResourceRequirementsPanel`, `EligiblePoolPicker`, `ServiceLegsPanel`), `ResourceCreateForm`, team list (roster plus one invite form) | `journeys/staff/prototypes/servicos/02-service-create.html`, `03-service-edit.html` (Recursos), `journeys/manager/prototypes/resources/02-criar-recurso.html`, `journeys/manager/prototypes/equipe/02-invite-form.html` | GAP. One orchestrated apply over Booking (services, resources, requirements, legs) and the Equipe team list (the wizard invites STAFF by name and e-mail only; roles and resend stay in Equipe) |
| 3 Horários | Settings → Horário de funcionamento, Agendamento (Aprovação automática, Buffer); per-person schedules are deferred to Recursos | `configuracoes/01-settings-form.html` | GAP. Tenant settings (Platform). The free-slot line is an illustrative projection of the availability read |
| 4 Contato | Settings → Contato (telefone, WhatsApp, endereço estruturado com busca de CEP, Instagram, Facebook), all optional | `journeys/manager/prototypes/configuracoes/01-settings-form.html` | EXISTS in Configurações (ViaCEP lookup, social links). Onboarding writes the same tenant fields. The CEP lookup is simulated with one fictional address |
| 5 Site | Hotsite module list, [HotsiteEditor](../../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx) as handoff | `journeys/manager/prototypes/hotsite/01-hotsite-editor.html` | GAP. Text drafting behind the Platform LLM port with category default copy as fallback |
| 6 No ar | One explicit action applies the setup and publishes the Hotsite; “Salvar sem publicar” defers publication to the Hotsite page; share | n/a | GAP. Existing publish operation after the one-time apply |

**Review (last step, 2026-12-18).** The review shows per service what it uses and its stages; “Editar” on Serviços opens its first sub-page; a resource-only business shows “O cliente reserva a sala” instead of “Só você”.

**Contact step (added 2026-12-16).** After Horários and before Site, with the same fields as Configurações → Contato: Telefone, E-mail (also the Reply-To of every tenant e-mail), WhatsApp, CEP with “Buscar CEP” (simulated, fills Rua, Bairro, Cidade and Estado), Número, Complemento, Estado (required when there is an address, 2 letters), Instagram and Facebook. Everything is optional; an empty field does not appear on the site. Invalid phone, WhatsApp, CEP or Instagram handle blocks the step with one summary. Entering any contact data switches the Contato section of the site on (unless the manager already toggled it); the Contato inspector points back to this step, and the review lists the contact line. WhatsApp is also the number the share message and the future site button use.

**Site step: templates, logo and color (added 2026-12-16).** Order: the description and “Escrever os textos para mim” first (the manager's own words are the input to everything else), then the “Ponto de partida (opcional)” strip, “Logo e cor” and the preview canvas. Choosing a template after text was written replaces it and, when a description exists, offers “Escrever de novo para este modelo” (a manager action, never an automatic second model call). The strip holds “Sem modelo” (selected by default) and the six real templates as small cards; the one suggested for the category (`TPL_FOR`) carries a “Combina com …” badge and is never preselected. The text under the title says the models are only a starting point, that there are six, what a template replaces (texts, photos, colors, fonts) and what stays the manager's (name, logo, services, prices, contact), and that it can be undone. Choosing one tints the preview (Casa47 is dark), shows “Desfazer”, and for templates with sample testimonials shows an error-style notice (“depoimentos de exemplo”), a placeholder in the preview and another warning in the final review. Logo is a simulated upload (the real one is the Branding editor's `LogoUpload`); the logo does not change with the template. Six swatches set the main color; choosing a template again resets color and text, as in the product. Known limits: the template previews are color studies, not the real renderer (so the preview text does not change per template), and the product does not remember which template was applied after a reload.

**What the real inline editor can and cannot do** (checked 2026-12-16 against `HotsiteEditorMainView`, `VisualHotsiteEditorView`, `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` §3–4, §12 and `docs/BUSINESS_LOGIC_REFERENCE.md` § Hotsite template application):
- Select a section on a live preview and edit it in a side panel. There is **no typing directly on the page** (no `contentEditable` in the editor).
- Command bar: Templates, Branding e estilo, Organizar módulos, Compartilhamento, Editar em detalhes, Publicar, Ver site publicado.
- Six templates; apply is also preview, nothing is published, one undo step; the applied template is not stored.
- Branding has 21 controls; 12 modules (13 for the platform owner) with several layouts each, section backgrounds, overlays and spacing.
- Contato module: show address, phone, WhatsApp (with button label), e-mail, **map**, Instagram, Facebook, list or icon cards. Data comes from Configurações.
- Service cards can link to the booking or to a service page; the gallery can feature real before/after booking photos; Compartilhamento previews Google and the WhatsApp card.
- Does **not** exist as site features: “aberto agora”, “próximo horário livre”. The booking section's date-picker settings belong to the booking page.

**Hours step.** The hours are the business's (tenant) opening hours and the step says so; one opening and one closing per weekday, and a line says pauses such as lunch do not fit here yet. For a team a line points to Recursos for per-person schedules, which onboarding never rebuilds. Two business-language questions follow: “Como os pedidos entram?” (*Confirmar automaticamente*, “o cliente escolhe um horário livre e recebe a confirmação na hora”, or *Analisar cada pedido*, “você recebe o pedido e decide se pode atender” = Aprovação automática) and “Precisa de um tempo entre um cliente e outro?” (chips Não precisa, 5, 10, 15 min plus the field = tenant-wide Buffer entre agendamentos; “Um dia na sua agenda” shows atendimento, intervalo and the next atendimento as a worked example).

**Vocabulary comes from the product (naming decided 2026-12-18: “sala” everywhere, including resource-only; “Local” is the LOCATION type and never labels a room).** Profissional, Sala, Equipamento, Elegíveis, Quantidade (not asked: one unit), Jornada com múltiplas etapas, Aprovação automática, Buffer entre agendamentos, Fuso horário (read-only). Staff is never a free-text name: a professional is a registered member, as in `ResourceCreateForm` (“Qual membro da equipe?”).

**States demonstrated.** Validation per step (price, duration in whole minutes above zero (no maximum), eligible empty, stage names, closing before opening, buffer 0–120, phone/WhatsApp/CEP/Instagram), text drafting loading and unavailable (footer toggle), publish failure (footer toggle), **draft-save failure (footer toggle “falha ao salvar o rascunho”, with the visible save state and “Tentar de novo”)**, **agenda check failure after publishing (footer toggle “falha ao conferir a agenda”, with “Conferir de novo”)**, the resource-only branch, the rooms and equip answers (“Escolha uma das opções para continuar.”), the “Atenção” warning for a kind no service uses, catalogue stages and manual stages with and without an adjusted stage, publishing blocked while sample testimonials are on, the concluded screen after publishing, **CEP not found (footer toggle)**, the “continuamos de onde você parou” note after a resume, the template-applied and template-removed notices with sample-testimonial warnings, the act-then-“Desfazer” notices when replacing a category or applying a template over written text, mobile bar and the site canvas placement.

**Behavior fixed on 2026-12-16 after the review.** The saved-draft key is `ikaro-quickstart-draft-v3` and a restored draft is rejected unless it has `v: 3`, a step 1–6, a known category and a services list; `undo` is never restored. Re-clicking the selected category does nothing. Choosing “Sem modelo” after a sample-testimonial template switches the Depoimentos module off again. “Usar o texto padrão da categoria” stays on the Site step and asks first when the manager edited a text. Contato is enabled on the site when the manager leaves step 4 with any contact data, from Continue or from a tab (`contactTouched` stops it once the manager decided). Form groups link label and input (`for`/`id`, `aria-invalid`, `aria-describedby`) and keyboard focus survives a re-render. Step functions and `STEPS` keys are English (`stepBusiness`, `stepServices`, `stepHours`, `stepContact`, `stepLive`).

**Still not demonstrated.** A conflict between two managers editing one draft (the prototype keeps the draft per browser tab), an apply failure with partial state and a retry button (the receipt and the APPLYING recovery), the “this does not fit the guided setup” message for unsupported shapes, template-apply failure, the ViaCEP loading and error states beyond one simulated lookup, the 403 of a plan without the Hotsite feature on the team list, a real availability check (the free-slot line is a simplified projection, labelled “estimativa” before publishing and “conferida” after), (deselecting a suggested service is demonstrated: its checkbox switches it off without deleting it), the returning-welcome screen with “Continuar” and “Fazer depois” (a restored draft opens its saved step directly), the saved-without-publishing and publication-failed states of the review, and a full keyboard/focus audit of the canvas sections.

**Customer-side links (step 6, after going live).** “Ver como cliente” opens the logged-out site (`journeys/customer/prototypes/login/00-hotsite.html`, built `/{tenantSlug}`). The golden path's published screen does not link to the customer login. “Entrar como cliente” (`.../login/00-login.html`, built `/{tenantSlug}/login`, UC-021) is a card of the Como fazer menu. No impersonation exists or is proposed: it is the ordinary Google login, so the same person gets a Customer row in their own tenant next to their staff identity. Open spike: whether a customer login replaces the manager's session cookie in the same browser.

**Deliberate limits.** Generated text is canned and deterministic (name, description, service names): it demonstrates the contract, not model quality. Photos and testimonials are placeholders. There is no QR code in the prototype (it cluttered the screen); “Enviar no WhatsApp” and “Copiar link” live in the action pane. The link domain is non-routable and the WhatsApp button only opens a prefilled message link. No invitation is sent.

**Known gaps to resolve before promotion.** The simultaneous-capacity count of the discovery (`maxCapacity` of a Sala or Equipamento) is not asked: the first release assumes one unit per name, so open desks are out. Stage handling covers per-stage eligibility of professional, space and equipment, always system-assigned; quantity per stage, continuity and customer choice per stage stay in the service Recursos tab. Lunch breaks cannot be expressed in the tenant hours. Open spike: can the visual editor be hosted in the wizard, or is the handoff enough?

### Golden path reference: states, calls and state shape

**States per step** (every row is reachable in `manager-02-quick-start.html`; footer toggles and deep links in the table above):

| Step | Happy | Empty / first | Validation | Failure and recovery |
| ---- | ----- | ------------- | ---------- | -------------------- |
| Welcome | Outcomes list, steps list, “Vamos começar” | Fresh draft | n/a | n/a |
| 1 Negócio | Category chosen, name editable, slug read-only | No category | Category and name required | “Não encontramos …” leads to Outro |
| 2 Serviços | Who picked, services priced, capacity box | Resource-only without a sala; rooms/equip page unanswered or Sim with nothing listed | Price above zero, whole-minute duration, eligible list not empty, stage names and minutes, per-stage eligibility | Save failure shows the visible state and “Tentar de novo” |
| 3 Horários | Weekdays, approval choice, buffer, day plan | All days closed | Close after open, buffer 0–120, at least one service fits | n/a |
| 4 Contato | Twelve optional fields, summary of what appears on the site | Nothing filled | E-mail, phone, WhatsApp, CEP, estado, Instagram | CEP not found toggle; “Pular por enquanto” |
| 5 Site | Description, text, template or none, logo, color, canvas | Default category copy | Sample testimonials on blocks publishing later | Text drafting unavailable toggle |
| 6 No ar | Estimate, one action, link, agenda checked | n/a | Sample testimonials blocker | Publish failure toggle; agenda check failure toggle |
| After publishing | “Configuração guiada concluída” with links to the real screens | n/a | n/a | n/a |

**BFF calls** (proposed operations of [smart-onboarding_API.md](../smart-onboarding_API.md); the prototype calls nothing):

| Moment | Operation | Owner |
| ------ | --------- | ----- |
| Dashboard landing | A01 eligibility | Platform, composed in the BFF |
| Category step | A02 catalogue, A13 matched or unmatched count | Platform |
| Open or resume | A03 create or read the current draft, A04 read | Platform |
| Each edit or step change | A05 save with the expected revision | Platform |
| Name change in step 1 | H05 `PATCH /tenants` (existing rename) | Platform |
| Hours and contact | H03 `PATCH /tenants/settings` (live, not in the draft) | Platform |
| Review | A06 plan and digest | BFF |
| Colocar no ar | Draft to APPLYING, then A07 Booking apply with the digest, then A08 readiness, then H01, H02 and H04 site save and publish | Booking and Platform |
| Connection lost during apply | A07b receipt lookup | Booking |
| Text drafting | A12 | Platform |

**State shape** (the `s` object, version 3): `v`, `step`, `sub`, `name`, `slug` (fixed at signup), `cat`, `team`, `pickStaff` (tenant-wide CUSTOMER|AUTO), `space`, `roster[]` (existing people, never created here), `useRoom`, `useEquip`, `rooms[]`, `equip[]` (one entry per unit, named `<kind> <n>`), `addRoom`, `addEquip` (the text boxes), `services[]` (`id`, `name`, `min`, `price`, `on`, `staff[]`, `room[]`, `equip[]`, `needs`, `mode`, `split`, `parts[]`), where each part has `id`, `n`, `m`, `g`, `own`, `needs`, `staff[]`, `room[]`, `equip[]`; then `hours[7]`, `auto`, `buffer`, `modules`, the twelve contact fields (`phone`, `email`, `whatsapp`, `zipCode`, `street`, `number`, `complement`, `neighborhood`, `city`, `state`, `instagram`, `facebook`, named like the tenant settings fields), `contactTouched`, `template`, `sampleTestimonials`, `brandColor`, `logo`, `undo` (never restored), `desc`, `texts` (`{ v, st, i }` per field), `generated`, `published`. `contactSkipped` and `verified` are added at run time. The draft in production holds everything except hours and contact, which are live tenant settings.

## Como fazer (`manager-03-how-to.html`)

A menu item for every role (sidebar and the mobile “Mais” sheet), not only the manager. It holds guided lessons and the “Próximos passos” that used to fill the published screen. The published screen of the golden path keeps three of them (Personalizar o site, Ver como cliente and the lesson) and links to “Ver todos os passos em Como fazer”.

**Deep links.** `manager-03-how-to.html` (index), `?lesson=today` (opens the lesson), `&step=<1-13>`, `?category=<wash|salon|pet|clinic|spa|law|nails|tattoo|photo|rental|garage|vet|cowork>` (the example service named in the wording, e.g. “Corte”; the steps are the same for every business), `?done=today` (marks the lesson as done).

**The lesson shows the real screens, unchanged.** Each step is one real prototype page in a frame, with one highlighted area and a short tag pointing at what to look at, plus a helper card above it (part, step count, title, text, points, dots, Voltar / Próximo / Sair da lição, arrow keys). The frame is not interactive: the lesson only observes. On mobile the frame shows the real mobile layout without highlights, and the buttons move to the bottom bar.

| Step | Real screen shown | Pointed at |
| ---- | ----------------- | ---------- |
| 1-3 Como cliente | `customer/prototypes/book-a-service/01-service-selection`, `02-calendar-slot`, `03-review-confirm` | Service list, day and time, order summary. Step 1 has “Abrir meu site” and a note that the booking is real |
| 4-5 | `staff/prototypes/agenda/00-agenda` | “Precisa de ação”, then a pending card |
| 6-7 | `staff/prototypes/agenda/01-booking-detail` | Cliente e Data e horário, Serviços e Recursos reservados |
| 8 **Ação** | `01-booking-detail` | “Sua vez: Clique em Aprovar agendamento”. The three possible decisions |
| 9 | `02-approve-success` | The approval banner |
| 10 Como cliente de novo | `customer/prototypes/minha-conta/02-agendamento-detail` | The customer sees Aprovado (rejected and info-requested variants exist in the same folder) |
| 11 | `03-booking-detail-approved` | Cancelar agendamento, for a test booking (“É um pedido real, seguir”) |
| 12 **Ação** | `03-booking-detail-approved` | “Sua vez: Clique em Marcar concluído”. No-show is mentioned (only after the end time, UC-074) |
| 13 | `03h-booking-detail-completed` | Concluído, somente leitura, pontos de fidelidade concedidos |

**Lesson: “Do pedido ao atendimento” (2026-12-16).** The first lesson follows one booking through its whole lifecycle: customer request, decision, the customer's view of the result, test cancellation, completion and loyalty points.

**Action steps.** Steps marked **Ação** show a “Sua vez” line and make the highlighted control clickable (`.hot`, a real button over the frame, keyboard-focusable); the click advances the lesson, simulating the product's behavior of advancing when the manager really does the action. The ordinary button becomes the fallback (“Já aprovei”, “Já marquei”). Observe-only steps keep “Próximo”. In the product the guide would detect the real action (a booking status change) instead of a click on a frame. The mobile layout shows the real mobile screen without highlights and keeps the buttons.

**Category wording.** `{svc}` in titles and texts becomes the category's example service (Lavagem completa, Corte, Banho e tosa, Consulta, Massagem, Consulta inicial), or “um serviço seu”. The screens inside the frames are still the prototypes' own sample data (João Silva, Sala + projetor + técnico), not the manager's business.

**Booking goes first.** The data the lesson needs does not exist in a new business, so part 1 has the manager make a real booking on their own site (their own Google account as the customer), and part 2 walks the staff side with it. Known cost: a real booking occupies the slot, sends the real e-mails and can show in reports, so the last step offers to cancel it. A “practice” flag that avoids this would touch booking, notifications, loyalty and reporting and is a spike, not a prototype detail. The alternative that needs nothing new is starting the lesson when the first real booking arrives.

**Prototype limits.** The pointing is drawn over the frame at fixed coordinates of the 1280px desktop layout, because a `file://` page cannot read or draw inside another page. In the product the tour layer would sit on the live screen and find its targets by stable anchors (`data-tour`), which no screen has today. The screens shown are the prototypes' own sample data (Sala + projetor + técnico, João Silva), not the manager's business. The steps' wording is draft copy for review, including when to approve or reject: it states only what the real screens offer.

## Screen 1 — Boas-vindas (`welcome`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=welcome) · [Failure example](manager-01-setup.html?case=spa&page=welcome&state=failure)

**File:** GAP for guided screen. EXISTS [AccountCreatedPage](../../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) as reference.

**Props:** `tenantName: string, canStart: boolean`

**Simplified 2026-12-15 (superseded: no minute estimate is shown, see the golden path):** one sentence (“em cerca de 4 minutos”), three short lines (Serviços, Horários, Seu site), “Vamos começar” and “Fazer depois”. No step counter, no “Salvar e sair” and no site preview on this screen.

**BFF call:** A01/A03

| Field or transition | Rule                                                  | Error message                         |
| ------------------- | ----------------------------------------------------- | ------------------------------------- |
| welcome             | Check authenticated manager and first-run eligibility | O negócio ainda está sendo preparado. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 2 — Seu segmento (`category`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=category) · [Failure example](manager-01-setup.html?case=spa&page=category&state=failure)

**File:** GAP for guided screen. EXISTS [ChoiceCard](../../../../apps/web/shared/components/ui/choice-card.tsx) as reference.

**Props:** `categories: Category[], selectedId: string`

**BFF call:** A02/A05

| Field or transition | Rule                                     | Error message         |
| ------------------- | ---------------------------------------- | --------------------- |
| category            | A known category or the explicit generic label | Informe seu segmento. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 3 — Como você atende? (`model`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=model) · [Failure example](manager-01-setup.html?case=spa&page=model&state=failure)

**File:** GAP for guided screen. EXISTS [ChoiceCard](../../../../apps/web/shared/components/ui/choice-card.tsx) as reference.

**Props:** `capacity: number, traits: Traits`

**BFF call:** A05

| Field or transition | Rule                                                                             | Error message                      |
| ------------------- | -------------------------------------------------------------------------------- | ---------------------------------- |
| model               | Positive integer. Offer solo only at one, no team, no stages or specialist units | Informe pelo menos um atendimento. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 4 — Seus serviços (`services`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=services) · [Failure example](manager-01-setup.html?case=spa&page=services&state=failure)

**File:** GAP for guided screen. EXISTS [ServiceFormFields](../../../../apps/web/features/booking/components/dashboard/services/ServiceFormFields.tsx) as reference.

**Props:** `items: DraftService[], currency: string`

“Dividir o atendimento em partes” suggests two editable durations that sum to the original. Show the live sum including waits alongside one price for the entire service. “Usar duração única” carries the sum back. Reopening restores the parts if the duration still matches. Screen 8 collects assignments only.

**BFF call:** A05

| Field or transition | Rule                                                                                                                                    | Error message                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| services            | Name 1–100, positive price supplied by manager, positive whole duration or valid legs. Solo path also validates working week and buffer | Selecione um serviço com nome, duração e preço válidos. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 5 — Quem atende? (`team`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=team) · [Failure example](manager-01-setup.html?case=spa&page=team&state=failure)

**File:** GAP for guided screen. EXISTS [ResourceCreateForm](../../../../apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx) as reference.

**Props:** `people: StaffReference[], allowChoice: boolean`

**BFF call:** A04/A05

| Field or transition | Rule                                                                     | Error message                         |
| ------------------- | ------------------------------------------------------------------------ | ------------------------------------- |
| team                | Existing active staff for application. Only existing people are referenced; an unlinked name is not accepted (the wizard invites STAFF by name and e-mail, see Invite; the earlier “never invites” is superseded) | Selecione pelo menos um profissional. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Use stacked cards with visible labels and individually reachable controls. Preserve selection when moving between groups.

## Screen 5a — Selecionar da equipe (`members`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open picker](manager-01-setup.html?case=salon&page=members) · [Approved list](../../../../journeys/manager/prototypes/equipe/01-team-list.html)

**File:** GAP for onboarding selection. EXISTS [MemberRow](../../../../apps/web/features/staff/components/team/MemberRow.tsx) and [ResourceIdentityFields](../../../../apps/web/features/booking/components/dashboard/resources/ResourceIdentityFields.tsx). Keep the status labels and role text. Replace team-management actions with selection inside the picker.

**Props:** `members: StaffListItem[], selectedStaffIds: string[], linkedResources: ResourceReference[]`.

**BFF call:** GET /staff with pagination, existing resource options and A05. Use active tenant staff even if first login is pending. Resolve already-wrapped members to their existing resource. Never create another wrapper or change login access when toggling a scheduling selection.

| Field            | Rule                                                     | Error message                         |
| ---------------- | -------------------------------------------------------- | ------------------------------------- |
| selectedStaffIds | At least one current active member. Revalidate on apply. | Selecione pelo menos um profissional. |

**States:** load → filtered list / empty / retry → select → use selection or cancel. Cancel restores the previous selection. Removing a selection does not deactivate the person.

**Mobile notes:** Wrap status chips and actions below identity. Keep filters within the list card and actions above the manager navigation.

## Screen 5b — Convidar membro (`invite`)

> **Dropped on 2026-12-16 — reference only:** this screen's invite step was replaced by the inline name-and-e-mail form of the golden path. Do not build from this screen.

[Open invite](manager-01-setup.html?case=salon&page=invite) · [Approved form](../../../../journeys/manager/prototypes/equipe/02-invite-form.html) · [Error reference](../../../../journeys/manager/prototypes/equipe/02b-invite-error.html)

**File:** GAP for returning to setup. EXISTS [InviteForm](../../../../apps/web/features/staff/components/team/InviteForm.tsx), [RoleSelectorField](../../../../apps/web/features/staff/components/team/RoleSelectorField.tsx) and [validation](../../../../apps/web/features/staff/invite-form.ts). Reuse the same labels, default Equipe, and explicit role choice. In production the ordinary team form redirects to the team page. The proposed onboarding host returns to the draft instead.

**Props:** `draftId: string, returnStep: 'team', revision: number`. The example stores fictional identities in the current browser only.

**BFF call:** POST /staff/invite on explicit submit only. Send firstName, lastName, email, role. On success, link the returned staffId via A05 once. Never resend on autosave or on returning from Settings.

| Field            | Rule                                                                   | Error message                                            |
| ---------------- | ---------------------------------------------------------------------- | -------------------------------------------------------- |
| firstName        | Nonempty after trimming                                                | Informe o nome.                                          |
| lastName         | Nonempty after trimming                                                | Informe o sobrenome.                                     |
| email            | Valid email, check existing membership before inviting                 | E-mail inválido.                                         |
| Existing address | Offer the team picker instead of automatically reissuing an invitation | Este e-mail já está na equipe. Use Selecionar da equipe. |

**States:** initial → edit → explicit submit → validation / retry / pending member selected. On ambiguous delivery read the roster before retrying. A stale draft after a successful invite requires reconciliation, never a second invite. Leaving the onboarding draft cannot recall an invitation.

**Mobile notes:** First and last name stack below the small-screen breakpoint, role options stack, and Cancelar / Enviar convite remain in the action bar. The prototype uses a native confirmation for unsaved edits. Production reuses the existing unsaved-changes dialog.

## Screen 6 — Espaços e equipamentos (`rooms`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=rooms) · [Failure example](manager-01-setup.html?case=spa&page=rooms&state=failure)

**File:** GAP for guided screen. EXISTS [ResourceCreateForm](../../../../apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx) as reference.

**Props:** `units: UnitDraft[]`

**BFF call:** A05

| Field or transition | Rule                                                                | Error message                     |
| ------------------- | ------------------------------------------------------------------- | --------------------------------- |
| rooms               | Stable unit identities. No anonymous duplicate units on application | Informe um espaço ou equipamento. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Use stacked cards with visible labels and individually reachable controls. Preserve selection when moving between groups.

## Screen 7 — Quem pode fazer o quê? (`match`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=match) · [Failure example](manager-01-setup.html?case=spa&page=match&state=failure)

**File:** GAP for guided screen. EXISTS [ServiceResourceRequirementsPanel](../../../../apps/web/features/booking/components/dashboard/services/ServiceResourceRequirementsPanel.tsx) as reference.

**Props:** `eligibleByService: Assignment[]`

**BFF call:** A05/A06

| Field or transition | Rule                                                                  | Error message                                   |
| ------------------- | --------------------------------------------------------------------- | ----------------------------------------------- |
| match               | Preserve at least one eligible resource for each declared requirement | Escolha pelo menos um profissional por serviço. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Use stacked cards with visible labels and individually reachable controls. Preserve selection when moving between groups.

## Screen 8 — Quem atende em cada parte? (`stages`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=stages) · [Failure example](manager-01-setup.html?case=spa&page=stages&state=failure)

**File:** GAP for guided screen. EXISTS [ServiceLegsPanel](../../../../apps/web/features/booking/components/dashboard/services/ServiceLegsPanel.tsx) as reference.

**Props:** `legs: LegDraft[]`

**BFF call:** A05/A06

| Field or transition | Rule                                                                                           | Error message                                            |
| ------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| stages              | Two or more ordered legs, positive lengths, nonnegative transition gaps, resolved requirements | Indique quem atende ou o que é necessário em cada parte. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Use stacked cards with visible labels and individually reachable controls. Preserve selection when moving between groups.

## Screen 9 — Sua semana (`hours`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=hours) · [Failure example](manager-01-setup.html?case=spa&page=hours&state=failure)

**File:** GAP for guided screen. EXISTS [ResourceWorkingHoursEditor](../../../../apps/web/features/booking/components/dashboard/resources/ResourceWorkingHoursEditor.tsx) as reference.

**Props:** `week: WorkingHours, timezone: string`

**BFF call:** A05

| Field or transition | Rule                                                           | Error message                                        |
| ------------------- | -------------------------------------------------------------- | ---------------------------------------------------- |
| hours               | One working interval minimum. Check overrides fit tenant hours | Escolha dias e um horário final posterior ao início. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 10 — Regras da agenda (`policy`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=policy) · [Failure example](manager-01-setup.html?case=spa&page=policy&state=failure)

**File:** GAP for guided screen. EXISTS [ServiceBookingPolicyPanel](../../../../apps/web/features/booking/components/dashboard/services/ServiceBookingPolicyPanel.tsx) as reference.

**Props:** `confirmation: ConfirmationMode, buffer: number`

**BFF call:** A05

| Field or transition | Rule                                              | Error message                      |
| ------------------- | ------------------------------------------------- | ---------------------------------- |
| policy              | Require a supported policy and nonnegative buffer | O intervalo não pode ser negativo. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 11 — Confira antes de aplicar (`review`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=review) · [Failure example](manager-01-setup.html?case=spa&page=review&state=failure)

**File:** GAP for guided screen. EXISTS [ServiceEditPage](../../../../apps/web/features/booking/components/dashboard/services/ServiceEditPage.tsx) as reference.

**Props:** `plan: Plan, revision: number`

**BFF call:** A06/A07

| Field or transition | Rule                                                                              | Error message                             |
| ------------------- | --------------------------------------------------------------------------------- | ----------------------------------------- |
| review              | Revalidate all components, identity links, source versions and tenant eligibility | Revise as informações antes de continuar. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 12 — Agenda preparada (`ready`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=ready) · [Failure example](manager-01-setup.html?case=spa&page=ready&state=failure)

**File:** GAP for guided screen. EXISTS [SettingsForm](../../../../apps/web/features/platform/components/settings/SettingsForm.tsx) as reference.

**Props:** `checks: ReadinessCheck[]`

**BFF call:** A08

| Field or transition | Rule                                   | Error message                          |
| ------------------- | -------------------------------------- | -------------------------------------- |
| ready               | Separate full diary from invalid setup | Não foi possível verificar sua agenda. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 13 — Escolha um estilo (`style`)

> **Superseded 2026-12-16 by the golden path:** the style choice and the brand screen are replaced by the optional template strip, logo and color in the Site step (`manager-02-quick-start.html`). Kept only as a deep-path reference.

[Open screen](manager-01-setup.html?case=spa&page=style) · [Failure example](manager-01-setup.html?case=spa&page=style&state=failure)

**File:** GAP for guided screen. EXISTS [HotsiteTemplateGallery](../../../../apps/web/features/platform/components/hotsite/HotsiteTemplateGallery.tsx) as reference.

**Props:** `styles: Template[], selectedId: string`

**BFF call:** H01

| Field or transition | Rule                                                        | Error message                    |
| ------------------- | ----------------------------------------------------------- | -------------------------------- |
| style               | Use currently available template. Preserve existing content | Este estilo não está disponível. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 14 — Sua identidade (`brand`)

> **Superseded 2026-12-16 by the golden path:** the style choice and the brand screen are replaced by the optional template strip, logo and color in the Site step (`manager-02-quick-start.html`). Kept only as a deep-path reference.

[Open screen](manager-01-setup.html?case=spa&page=brand) · [Failure example](manager-01-setup.html?case=spa&page=brand&state=failure)

**File:** GAP for guided screen. EXISTS [HotsiteEditor](../../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx) as reference.

**Props:** `title: string, logo: StorageReference`

**BFF call:** H01

| Field or transition | Rule                                                            | Error message                  |
| ------------------- | --------------------------------------------------------------- | ------------------------------ |
| brand               | Title present, owned image references and supported upload type | Informe um título para o site. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 15 — Confira seu site (`site`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=site) · [Failure example](manager-01-setup.html?case=spa&page=site&state=failure)

**File:** GAP for guided screen. EXISTS [HotsiteEditor](../../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx) as reference.

**Props:** `draft: HotsiteDraft, sourceVersion: string`

**BFF call:** H01

| Field or transition | Rule                                                                  | Error message                         |
| ------------------- | --------------------------------------------------------------------- | ------------------------------------- |
| site                | Confirm replacement, inspect sample content and validate latest draft | Revise os exemplos antes de publicar. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 16 — Agora é sua vez de ser cliente (`try`)

> **Dropped on 2026-12-16 — reference only:** the rehearsal is dropped; Como fazer teaches the real booking flow. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=try) · [Failure example](manager-01-setup.html?case=spa&page=try&state=failure)

**File:** GAP for guided screen. EXISTS [BookingForm](../../../../apps/web/features/booking/components/public/BookingForm.tsx) as reference.

**Props:** `canRehearse: boolean`

**BFF call:** A08

| Field or transition | Rule                                                  | Error message                          |
| ------------------- | ----------------------------------------------------- | -------------------------------------- |
| try                 | Require a configured service to start. Allow skipping | Adicione um serviço para experimentar. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 17 — Escolha um serviço (`shop`)

> **Dropped on 2026-12-16 — reference only:** the rehearsal is dropped; Como fazer teaches the real booking flow. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=shop) · [Failure example](manager-01-setup.html?case=spa&page=shop&state=failure)

**File:** GAP for guided screen. EXISTS [ServiceSelectionStep](../../../../apps/web/features/booking/components/public/ServiceSelectionStep.tsx) as reference.

**Props:** `services: Service[], selection: ResourceSelection`

**BFF call:** A09

| Field or transition | Rule                                                    | Error message                  |
| ------------------- | ------------------------------------------------------- | ------------------------------ |
| shop                | Eligible active service and valid optional staff choice | Escolha um serviço disponível. |

**States:** select → query → available / unavailable / stale / failed → retry or exit. No booking submit.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 18 — Escolha um horário (`slot`)

> **Dropped on 2026-12-16 — reference only:** the rehearsal is dropped; Como fazer teaches the real booking flow. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=slot) · [Failure example](manager-01-setup.html?case=spa&page=slot&state=failure)

**File:** GAP for guided screen. EXISTS [SlotPicker](../../../../apps/web/features/booking/components/public/SlotPicker.tsx) as reference.

**Props:** `date: LocalDate, slots: Slot[]`

**BFF call:** A09

| Field or transition | Rule                                                   | Error message                        |
| ------------------- | ------------------------------------------------------ | ------------------------------------ |
| slot                | Recheck selection when service, person or date changes | Selecione dia e horário disponíveis. |

**States:** select → query → available / unavailable / stale / failed → retry or exit. No booking submit.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 19 — Revisar pedido (`confirm`)

> **Dropped on 2026-12-16 — reference only:** the rehearsal is dropped; Como fazer teaches the real booking flow. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=confirm) · [Failure example](manager-01-setup.html?case=spa&page=confirm&state=failure)

**File:** GAP for guided screen. EXISTS [BookingSummaryCard](../../../../apps/web/features/booking/components/public/BookingSummaryCard.tsx) as reference.

**Props:** `summary: RehearsalSummary`

**BFF call:** A09

| Field or transition | Rule                                                  | Error message                      |
| ------------------- | ----------------------------------------------------- | ---------------------------------- |
| confirm             | Illustrative identity only. Prevent any live mutation | Este horário mudou. Escolha outro. |

**States:** select → query → available / unavailable / stale / failed → retry or exit. No booking submit.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 20 — Visão do cliente (`receipt`)

> **Dropped on 2026-12-16 — reference only:** the rehearsal is dropped; Como fazer teaches the real booking flow. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=receipt) · [Failure example](manager-01-setup.html?case=spa&page=receipt&state=failure)

**File:** GAP for guided screen. EXISTS [BookingSubmittedDetails](../../../../apps/web/features/booking/components/public/BookingSubmittedDetails.tsx) as reference.

**Props:** `expectedStatus: BookingStatus`

**BFF call:** None

| Field or transition | Rule                                           | Error message                           |
| ------------------- | ---------------------------------------------- | --------------------------------------- |
| receipt             | Only show outcomes supported by current policy | Resultado indisponível para esta regra. |

**States:** illustration → local interaction → return or exit. No mutation.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 21 — Visão do gerente (`inbox`)

> **Dropped on 2026-12-16 — reference only:** the rehearsal is dropped; Como fazer teaches the real booking flow. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=inbox) · [Failure example](manager-01-setup.html?case=spa&page=inbox&state=failure)

**File:** GAP for guided screen. EXISTS [BookingQueuePage](../../../../apps/web/features/booking/components/dashboard/bookings/queue/BookingQueuePage.tsx) as reference.

**Props:** `sample: RehearsalSummary`

**BFF call:** None

| Field or transition | Rule                                               | Error message                       |
| ------------------- | -------------------------------------------------- | ----------------------------------- |
| inbox               | Isolate sample status from real queue and commands | Não foi possível mostrar o exemplo. |

**States:** illustration → local interaction → return or exit. No mutation.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 22 — Tudo pronto para começar (`finish`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=finish) · [Failure example](manager-01-setup.html?case=spa&page=finish&state=failure)

**File:** GAP for guided screen. EXISTS [HotsiteEditor](../../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx) as reference.

**Props:** `canPublish: boolean, deferred: Section[]`

**BFF call:** H02/A11

| Field or transition | Rule                                               | Error message                    |
| ------------------- | -------------------------------------------------- | -------------------------------- |
| finish              | Confirm publish independently. Allow deferred site | Revise o site antes de publicar. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 23 — Compartilhe seu site (`share`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=share) · [Failure example](manager-01-setup.html?case=spa&page=share&state=failure)

**File:** GAP for guided screen. EXISTS [HotsiteEditor](../../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx) as reference.

**Props:** `publishedUrl: string`

**BFF call:** H02 readback

| Field or transition | Rule                             | Error message                      |
| ------------------- | -------------------------------- | ---------------------------------- |
| share               | Only share a verified public URL | Seu site ainda não está publicado. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 24 — Configuração do negócio (`dashboard`)

> **Superseded deep path (reference only):** describes `manager-01-setup.html`; the golden path (`manager-02-quick-start.html`) wins wherever they differ. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=dashboard) · [Failure example](manager-01-setup.html?case=spa&page=dashboard&state=failure)

**File:** GAP for guided screen. EXISTS [BookingQueuePage](../../../../apps/web/features/booking/components/dashboard/bookings/queue/BookingQueuePage.tsx) as reference.

**Props:** `progress: Progress, pending: Task[]`

**BFF call:** A01/A04

| Field or transition | Rule                                          | Error message             |
| ------------------- | --------------------------------------------- | ------------------------- |
| dashboard           | Load shared revision and applicable next task | Não foi possível retomar. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 25 — Configuração guiada (`settings`)

> **Dropped on 2026-12-16 — reference only:** reconfiguration through the wizard is out of scope; after finishing, the manager edits in the everyday screens (Serviços, Recursos, Configurações, Hotsite). Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=settings) · [Failure example](manager-01-setup.html?case=spa&page=settings&state=failure)

**File:** GAP for guided screen. EXISTS [SettingsForm](../../../../apps/web/features/platform/components/settings/SettingsForm.tsx) as reference.

**Props:** `areas: Area[], current: CurrentState`

**BFF call:** A03/A05

| Field or transition | Rule                                       | Error message        |
| ------------------- | ------------------------------------------ | -------------------- |
| settings            | Reject empty title or invalid closing time | Revise o novo valor. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 26 — Impacto das alterações (`impact`)

> **Dropped on 2026-12-16 — reference only:** reconfiguration through the wizard is out of scope; after finishing, the manager edits in the everyday screens (Serviços, Recursos, Configurações, Hotsite). Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=impact) · [Failure example](manager-01-setup.html?case=spa&page=impact&state=failure)

**File:** GAP for guided screen. EXISTS [SettingsForm](../../../../apps/web/features/platform/components/settings/SettingsForm.tsx) as reference.

**Props:** `changes: Change[], impacts: Impact[]`

**BFF call:** A06/A10

| Field or transition | Rule                                                | Error message                          |
| ------------------- | --------------------------------------------------- | -------------------------------------- |
| impact              | Require review of changed fields and booking impact | Resolva o conflito antes de continuar. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 27 — Configuração atualizada (`changed`)

> **Dropped on 2026-12-16 — reference only:** reconfiguration through the wizard is out of scope; after finishing, the manager edits in the everyday screens (Serviços, Recursos, Configurações, Hotsite). Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=changed) · [Failure example](manager-01-setup.html?case=spa&page=changed&state=failure)

**File:** GAP for guided screen. EXISTS [SettingsForm](../../../../apps/web/features/platform/components/settings/SettingsForm.tsx) as reference.

**Props:** `result: ApplyResult`

**BFF call:** A08

| Field or transition | Rule                               | Error message                                                    |
| ------------------- | ---------------------------------- | ---------------------------------------------------------------- |
| changed             | Show partial completion separately | Uma parte foi salva. Revise a etapa pendente antes de continuar. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 28 — Segmentos de negócio (`catalog`)

> **Dropped on 2026-12-16 — reference only:** the catalogue is a package, so there is no operator surface. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=catalog) · [Failure example](manager-01-setup.html?case=spa&page=catalog&state=failure)

**File:** GAP for guided screen. EXISTS [PlatformPricesPage](../../../../apps/web/features/billing/components/operator/prices/PlatformPricesPage.tsx) as reference.

**Props:** `items: PresetSummary[]`

**BFF call:** P01/P02

| Field or transition | Rule                                               | Error message            |
| ------------------- | -------------------------------------------------- | ------------------------ |
| catalog             | Backend owner check. Prevent duplicate stable keys | Este segmento já existe. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Screen 29 — Editar segmento (`edit`)

> **Dropped on 2026-12-16 — reference only:** the catalogue is a package, so there is no operator surface. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=edit) · [Failure example](manager-01-setup.html?case=spa&page=edit&state=failure)

**File:** GAP for guided screen. EXISTS [PriceCreateForm](../../../../apps/web/features/billing/components/operator/prices/PriceCreateForm.tsx) as reference.

**Props:** `labels: LocalizedText, aliases: string[]`

**BFF call:** P03/P04

| Field or transition | Rule                             | Error message                       |
| ------------------- | -------------------------------- | ----------------------------------- |
| edit                | Both locales required to publish | Preencha os nomes nos dois idiomas. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Screen 30 — Sugestões de serviços (`suggest`)

> **Dropped on 2026-12-16 — reference only:** the catalogue is a package, so there is no operator surface. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=suggest) · [Failure example](manager-01-setup.html?case=spa&page=suggest&state=failure)

**File:** GAP for guided screen. EXISTS [PriceCreateForm](../../../../apps/web/features/billing/components/operator/prices/PriceCreateForm.tsx) as reference.

**Props:** `suggestions: Suggestion[]`

**BFF call:** P04

| Field or transition | Rule                              | Error message                  |
| ------------------- | --------------------------------- | ------------------------------ |
| suggest             | Positive whole minutes. No prices | Informe o serviço e a duração. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Screen 31 — Montar jornada (`blocks`)

> **Dropped on 2026-12-16 — reference only:** the catalogue is a package, so there is no operator surface. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=blocks) · [Failure example](manager-01-setup.html?case=spa&page=blocks&state=failure)

**File:** GAP for guided screen. EXISTS [ChoiceCard](../../../../apps/web/shared/components/ui/choice-card.tsx) as reference.

**Props:** `blocks: Block[], style: TemplateId`

**BFF call:** P04

| Field or transition | Rule                                       | Error message               |
| ------------------- | ------------------------------------------ | --------------------------- |
| blocks              | Only known dependencies and valid template | Selecione um estilo válido. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Screen 32 — Testar modelo (`preview`)

> **Dropped on 2026-12-16 — reference only:** the catalogue is a package, so there is no operator surface. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=preview) · [Failure example](manager-01-setup.html?case=spa&page=preview&state=failure)

**File:** GAP for guided screen. EXISTS [ChoiceCard](../../../../apps/web/shared/components/ui/choice-card.tsx) as reference.

**Props:** `examples: Answers[], routes: Branch[]`

**BFF call:** P05

| Field or transition | Rule                                                 | Error message                            |
| ------------------- | ---------------------------------------------------- | ---------------------------------------- |
| preview             | Validate fallback, required answers and reachability | Uma etapa obrigatória ficou inacessível. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Screen 33 — Publicar versão (`publish`)

> **Dropped on 2026-12-16 — reference only:** the catalogue is a package, so there is no operator surface. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=publish) · [Failure example](manager-01-setup.html?case=spa&page=publish&state=failure)

**File:** GAP for guided screen. EXISTS [PlatformPricesPage](../../../../apps/web/features/billing/components/operator/prices/PlatformPricesPage.tsx) as reference.

**Props:** `revision: number, report: Check[]`

**BFF call:** P06

| Field or transition | Rule                                                | Error message                          |
| ------------------- | --------------------------------------------------- | -------------------------------------- |
| publish             | No stale draft, missing locale or invalid reference | O modelo mudou. Confira a nova versão. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Screen 34 — Histórico de versões (`history`)

> **Dropped on 2026-12-16 — reference only:** the catalogue is a package, so there is no operator surface. Do not build from this screen.

[Open screen](manager-01-setup.html?case=spa&page=history) · [Failure example](manager-01-setup.html?case=spa&page=history&state=failure)

**File:** GAP for guided screen. EXISTS [PlatformPricesPage](../../../../apps/web/features/billing/components/operator/prices/PlatformPricesPage.tsx) as reference.

**Props:** `versions: Release[]`

**BFF call:** P03/P07

| Field or transition | Rule                                                        | Error message                |
| ------------------- | ----------------------------------------------------------- | ---------------------------- |
| history             | Only retire active version. Keep pinned references readable | Esta versão já foi retirada. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Prototype status of the 2026-12-16 proposals

- Built on 2026-12-16 in the golden path: category search, autosave with resume (debounced, with a visible state), no minute estimate, the resource-only branch, per-stage needs, the testimonial blocker and the concluded screen (see the Golden path section above). Still only illustrative: synonyms are a small fixed list, unmatched searches are not recorded anywhere, and the draft lives in the browser tab.
- Built on 2026-12-16 in Como fazer (`manager-03-how-to.html`): the 13-step lifecycle lesson, action steps that advance on a click of the highlighted control, and category wording. Still a frame over sample screens with fixed-coordinate highlights; a live overlay needs stable anchors in the product. Open: the practice-booking cost, the same-browser session spike and whether a booking can be completed before its time. See [First mission](../smart-onboarding_UX.md#first-mission-from-request-to-completed-appointment).
- Onboarding and Como fazer are separate features. The golden path must not gain an overlay.

## Known limitations (of the superseded 34-screen path)

The bullets below describe `manager-01-setup.html`, which is reference only. The golden path's own limits are in “Still not demonstrated”, “Deliberate limits” and “Known gaps to resolve before promotion” above.

- One shared HTML file with query-string variants replaces separate per-actor fixture files. Keep the discovery directory and relative path to shared tokens intact. Local storage behavior for file URLs depends on browser. A saved example can be replaced when another sample starts. Use fictional data only.
- ⚠ [Conflict](manager-01-setup.html?page=impact&state=conflict) demonstrates a stale edit with illustrative comparison values. It does not implement production merging, locking or role authorization.
- ⚠ [No slot](manager-01-setup.html?page=slot&state=empty) illustrates recovery. The demo calculates a few simple times from the example window. There is no real capacity, calendar date, holiday, policy, eligibility or stage solver. Real rehearsal must query the authoritative engine.
- ⚠ [Partial save](manager-01-setup.html?page=site&state=partial) illustrates a pending site after scheduling succeeds. The logo stays in the current tab. Template previews use color studies rather than the production renderer.
- Name lists and stage resources are illustrative. Production needs typed stable IDs, separate eligibility and quantity, a real staff picker, and commitment checks. The catalog demonstrates one suggestion and a supported subset of conditional choices. It does not actually distribute releases to the sample businesses.
- The simulated client has a fictional identity. No real intake, OAuth, uploads, production approval, publishing or sharing occurs. The simulated conflict cutoff at 18:00 is a fixture, not a domain rule.
- Direct links after the service screen represent a manager who has already entered prices. New journeys leave them blank. Full configuration review in this prototype shows a summary. Real application requires a complete per-field difference view and confirmed business impact.
