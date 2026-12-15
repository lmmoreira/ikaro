# Dev Notes — Manager, sample customer and operator: Smart onboarding

## Overview

Open [index.html](index.html) from this checkout. Each example uses one local HTML shell to carry a fictional business through both perspectives. The catalog is an operator exercise. No HTTP server, external API, build or real authentication is needed. No canonical story has been assigned.

## File map

| File                                                       | Status    | Action                                                                                                                     |
| ---------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| index.html                                                 | Discovery | Select a profile, deep link or failure state                                                                               |
| manager-01-setup.html                                      | Discovery | Shared screen renderer keyed by page, case and state. Keep rehearsal in this shell to avoid engaging the real booking form |
| manager-02-quick-start.html, quick.css | Discovery | Golden path (see below) |
| manager-03-how-to.html, howto.css | Discovery | “Como fazer” menu page and lesson player over real screens (see below) |
| setup.css                                                  | Discovery | Imports [shared tokens](../../../../journeys/shared/tokens.css) and adapts the guided layout                               |
| apps/web/app/dashboard/onboarding/page.tsx                 | GAP       | Proposed manager entry. Keep route thin                                                                                    |
| apps/web/app/dashboard/platform/onboarding/page.tsx        | GAP       | Proposed operator entry under owner guard                                                                                  |
| apps/web/features/booking/components/dashboard/onboarding/ | GAP       | Scheduling questions and review controls                                                                                   |
| apps/web/features/platform/components/onboarding/          | GAP       | Proposed cross-screen composition, appearance and operator controls. Validate slice boundaries at promotion                |

## Screen patterns and deliberate differences

The navigation hub uses index.css and the [settings hub](../../../../journeys/manager/prototypes/configuracoes/index.html) layout. The hub is a reviewer tool. It has no application route.

| Context                                               | Approved reference                                                                              | Reused behavior                                                                                                                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manager questions, review, return and simulated inbox | [Settings](../../../../journeys/manager/prototypes/configuracoes/01-settings-form.html)         | Cloned topbar, sidebar, tenant identity, bottom navigation and Mais sheet. Configuration entry stays under Settings.                                                                    |
| Manager and operator forms                            | [Action pane](../../../../journeys/manager/prototypes/feedback-pane/01-servico-politicas.html)  | Shared feedback-pane.css, aligned sticky desktop controls and feedback below actions. Fixed mobile bar above navigation with feedback first.                                            |
| Operator                                              | [Prices](../../../../journeys/platform/prototypes/prices/01-prices-list.html)                   | Owner shell and Somente Ikaro navigation. Segment list has in-card chips, initials, badges, text actions, pagination, topbar create and mobile plus.                                    |
| Rehearsal                                             | [Guest booking](../../../../journeys/guest/prototypes/book-a-service/01-service-selection.html) | Brand and identity bar, step container, service selection and price summary. A single radio choice narrows the rehearsal to one service. The test identity stays inside the simulation. |

The guided content adds an optional preview below desktop controls or below the form on mobile. The footer state selector and return-to-index links are reviewer tools only. Copied shell links open the existing journey examples and do not switch real sessions.

## Shared behavior

[API table](../smart-onboarding_API.md) defines each BFF reference, including H01 (existing template/read/save) and H02 (publication). Props and messages below are proposed contracts. Existing files are pattern references. Every guided screen is a gap even where a reusable component exists.

The global state selector can demonstrate loading, read failure, empty, invalid, submitting, submission failure, success, conflict, denied and partial outcomes. Index links select the variant without duplicating HTML. Read failure uses “Não foi possível carregar esta etapa.” Save failure uses “Não foi possível salvar. Suas edições continuam aqui.” Access denial uses “Seu perfil não tem acesso a esta etapa.” The selector is for review only. Production should expose only applicable states.

For initial solo setup choose BeloAuto, continue through category, select “Configurar em uma tela” and enter prices. For a deeper exercise choose Casa Íris, keep team, spaces and stages, then inspect the timeline. In a second tab use the resume link and edit the same sample. The browser cache is a convenience for this prototype, never the production source of truth.

## Golden path (`manager-02-quick-start.html`)

Standalone page, `quick.css` on top of `setup.css`. The dashboard shell is cloned from the `manager-shell` template of `manager-01-setup.html`, so topbar, dark sidebar (Configurações active), bottom navigation and the "Mais" sheet are identical to every manager prototype. It does not use the 34-screen renderer, so both paths can be compared. Nothing is saved between visits: there is no save, pause or resume in the golden path. In production the source of truth is the server.

**Deep links.** `?category=<wash|salon|pet|clinic|spa|law|other>&step=<1-5>`, optional `team=yes`, `rooms=yes`, `equipment=yes`, `split=yes`, `desc=`, `published=yes`, `state=aiDown`.

**Layout.** Steps are tabs (the `f-tabs` pattern of the service and hotsite editors; completed tabs are clickable). Content sits on the page background like the service and resource create forms, with the `fb-layout` action pane on the right (primary, secondary, hint) and no side preview in any step except the site canvas of step 4 (the review and the published screen use text and links, “Ver como cliente” opens the real site): a half-built site beside a services form read as part of the form. Step 4 copies the real visual editor (`VisualHotsiteEditorView`, `VisualModuleInspector`): the site is the canvas (`HotsitePreviewCanvas` model), a click or Enter on a section selects it, the status line reads “Rascunho — selecione uma seção da prévia” or “Rascunho — selecionado: Hero”, and the inspector card under the action pane shows “Estrutura da página” (Hero, Lista de serviços, Sobre, Bloco de conteúdo, Galeria, Depoimentos, Contato, Formulário de leads, with switches; Chamada para agendamento and Rodapé always included) or the selected section's core fields (Hero: Título, Subtítulo; Sobre: Texto; Bloco de conteúdo: Etapas; Contato: WhatsApp). Everything beyond these core fields (layout, buttons, images, branding, templates, sharing) stays in the Hotsite editor via a link. On mobile the inspector sits below the site and a tap on a section scrolls to it. Below 1024 px the preview moves under the form and the buttons move to the `fb-mobile-bar`. “Fazer depois”, “Salvar sem publicar” and “Começar a usar o Ikaro” (a secondary button after going live) are links (there is no “Salvar e sair” in the steps) to `journeys/staff/prototypes/agenda/00-agenda.html`, the dashboard's first page. Validation shows one summary in the pane (`.fb-error`, `role="alert"`) and a field message without a role under each field.

**Follow-up questions are inline.** Nothing about people, spaces or stages is a "later" step. The answer that needs it reveals it inside the same step (`.reveal`):
- “Quem atende?” → *Uma equipe* reveals the member list (select existing, or the invite form with Nome, Sobrenome, E-mail, 7-day hint). A pending invite can already receive appointments.
- **Generic questions, nothing presumed.** Only for a team (a solo person serves one client at a time, so a space cannot limit anything; a solo manager sees one line saying so and pointing to Recursos for later changes). Two questions, the same for every category: “Algum atendimento ocupa um espaço que só cabe um cliente por vez?” and “Algum atendimento usa um equipamento que só serve um cliente por vez?”. The category contributes only examples, never a prefilled answer (not every barbershop has a basin): the hint lists typical items of that business and one situation that shows why sharing matters (barbershop: “Ex.: cadeira, sala de coloração. Se duas pessoas dividem a mesma cadeira, só uma atende por vez.”; clinic: “Ex.: consultório, sala de procedimentos…”), and each typical item is a one-tap “+ Cadeira” suggestion. The same idea gives each category its own example for “Esse serviço tem etapas, como lavar e depois cortar?” and for the buffer (“Por exemplo, varrer e higienizar a cadeira”). The hint teaches the test (“Se cada profissional tem o seu, responda Não: ele não limita a agenda”). *Não* creates nothing and asks nothing more. *Sim* reveals a list the manager builds: tap a suggestion or type a name, then use − / + for how many; each unit becomes a named resource (Cadeira 1, Cadeira 2) of the real Sala or Equipamento type, and “× Remover” drops the whole kind. Answering *Sim* with an empty list blocks the step.
- **Capacity box** (“Quantos clientes ao mesmo tempo”), live in the same step: per service, the smallest of professionals, rooms and equipment it uses. When one space or equipment is the only limit it says so and what one more unit would give (“limitado por Lavatório · Com mais uma unidade, até 3”). It is a teaching aid computed from the answers, not a scheduling rule: the real engine is the occupancy exclusivity of M22.
- Everything suggested from the category can be removed: room and equipment names, eligible chips and each suggested service (“× Remover” in the service header). Removing the last service, room or equipment blocks the step with “Adicione pelo menos um serviço.” or the matching message. Existing team members are not removable here (they are real staff); only their checkbox changes who can receive appointments.
- Each service then shows its **Elegíveis** chips with × and “+ Adicionar … elegível…”. With two or more professionals it asks “Como é escolhido dentro do grupo elegível?” (*Cliente escolhe* / *Sistema atribui automaticamente*). Eligibility is always an explicit list: emptying it blocks the step, it never means “anyone”.
- “Esse serviço tem etapas, como lavar e depois cortar?” → *Sim, dividir em etapas* opens the *Jornada com múltiplas etapas* editor (Nome da etapa, Duração, Transição até a próxima etapa, Duração total). Duration becomes read-only and calculated.

| Step | Real screen it condenses | Real prototype copied | BFF / status |
| ---- | ------------------------ | --------------------- | ------------ |
| Welcome | First-run entry after login | [AccountCreatedPage](../../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) | GAP. Resolve first-run state after tenant and role |
| 1 Negócio | Settings → Geral (name, read-only slug) | `journeys/manager/prototypes/configuracoes/01-settings-form.html` | GAP. Operator-published presets (A02) |
| 2 Serviços | `ServiceCreatePage` + `ServiceFormFields` + `ServicePriceDurationFields`, Recursos tab (`ServiceResourceRequirementsPanel`, `EligiblePoolPicker`, `ServiceLegsPanel`), `ResourceCreateForm`, team invite | `journeys/staff/prototypes/servicos/02-service-create.html`, `03-service-edit.html` (Recursos), `journeys/manager/prototypes/resources/02-criar-recurso.html`, `journeys/manager/prototypes/equipe/02-invite-form.html` | GAP. One orchestrated apply over Booking (services, resources, requirements, legs) and the existing staff invite |
| 3 Horários | Settings → Horário de funcionamento, Agendamento (Aprovação automática, Buffer); per-person schedules are deferred to Recursos | `configuracoes/01-settings-form.html` | GAP. Tenant settings (Platform). The free-slot line is an illustrative projection of the availability read |
| 4 Site | Hotsite module list, [HotsiteEditor](../../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx) as handoff | `journeys/manager/prototypes/hotsite/01-hotsite-editor.html` | GAP. Text drafting behind the Platform LLM port with preset copy as fallback |
| 5 No ar | One explicit action applies the setup and publishes the Hotsite; “Salvar sem publicar” defers publication to the Hotsite page; share | n/a | GAP. Existing publish operation after the one-time apply |

**Hours step.** The hours are the business's (tenant) opening hours and the step says so; for a team a line points to Recursos for per-person schedules, which onboarding never rebuilds. Two business-language questions follow: “Como os pedidos entram?” (*Aceito direto* / *Eu confirmo cada pedido* = Aprovação automática) and “Precisa de um tempo entre um cliente e outro?” (chips 0, 10, 15, 30 plus the field = tenant-wide Buffer entre agendamentos).

**Vocabulary comes from the product.** Profissional, Sala, Equipamento, Elegíveis, Quantidade (not asked: one unit), Jornada com múltiplas etapas, Aprovação automática, Buffer entre agendamentos, Fuso horário (read-only), “O convite expira em 7 dias”. Staff is never a free-text name: a professional is a registered member, as in `ResourceCreateForm` (“Qual membro da equipe?”).

**States demonstrated.** Validation per step (price, duration, eligible empty, stage names, closing before opening, negative buffer), invite validation, text drafting loading and unavailable (footer toggle), publish failure (footer toggle), mobile bar and the site canvas placement.

**Customer-side links (step 5, after going live).** “Ver como cliente” opens the logged-out site (`journeys/customer/prototypes/login/00-hotsite.html`, built `/{tenantSlug}`). “Entrar como cliente” opens the real customer login (`.../login/00-login.html`, built `/{tenantSlug}/login`, UC-021) that leads to Minha conta. No impersonation exists or is proposed: it is the ordinary Google login, so the same person gets a Customer row in their own tenant next to their staff identity. Open spike: whether a customer login replaces the manager's session cookie in the same browser. The card advises a private window until that is verified.

**Deliberate limits.** Generated text is canned and deterministic (name, description, service names): it demonstrates the contract, not model quality. Photos and testimonials are placeholders. There is no QR code in the prototype (it cluttered the screen); “Enviar no WhatsApp” and “Copiar link” live in the action pane. The link domain is non-routable and the WhatsApp button only opens a prefilled message link. No invitation is sent.

**Known gaps to resolve before promotion.** The simultaneous-capacity count of the discovery (`maxCapacity` of a Sala or Equipamento) is not asked: the first release assumes one unit per name. Per-stage resource requirements (who and which room for each stage) are not asked inline: the stage editor covers names, duration and transitions, and the per-stage resources stay in the service Recursos tab. Open spike: can the visual editor be hosted in the wizard, or is the handoff enough?

## Como fazer (`manager-03-how-to.html`)

A menu item for every role (sidebar and the mobile “Mais” sheet), not only the manager. It holds guided lessons and the “Próximos passos” that used to fill the published screen. The published screen of the golden path keeps three of them (Personalizar o site, Ver como cliente and the lesson) and links to “Ver todos os passos em Como fazer”.

**Deep links.** `manager-03-how-to.html` (index), `?lesson=today` (opens the lesson), `&step=<1-10>`, `?done=today` (marks the lesson as done).

**The lesson shows the real screens, unchanged.** Each step is one real prototype page in a frame, with one highlighted area and a short tag pointing at what to look at, plus a helper card above it (part, step count, title, text, points, dots, Voltar / Próximo / Sair da aula, arrow keys). The frame is not interactive: the lesson only observes. On mobile the frame shows the real mobile layout without highlights, and the buttons move to the bottom bar.

| Step | Real screen shown | Pointed at |
| ---- | ----------------- | ---------- |
| 1-3 Como cliente | `customer/prototypes/book-a-service/01-service-selection`, `02-calendar-slot`, `03-review-confirm` | Service list, day and time, order summary. Step 1 has “Abrir meu site” and a note that the booking is real |
| 4-5 | `staff/prototypes/agenda/00-agenda` | “Precisa de ação”, then a pending card |
| 6-8 | `staff/prototypes/agenda/01-booking-detail` | Cliente and Data e horário, Serviços and Recursos reservados, Ações (Aprovar / Rejeitar / Pedir mais informações) |
| 9 | `staff/prototypes/agenda/02-approve-success` | The approval banner |
| 10 | `staff/prototypes/agenda/03-booking-detail-approved` | Cancelar agendamento, for a test booking |

**Booking goes first.** The data the lesson needs does not exist in a new business, so part 1 has the manager make a real booking on their own site (their own Google account as the customer), and part 2 walks the staff side with it. Known cost: a real booking occupies the slot, sends the real e-mails and can show in reports, so the last step offers to cancel it. A “practice” flag that avoids this would touch booking, notifications, loyalty and reporting and is a spike, not a prototype detail. The alternative that needs nothing new is starting the lesson when the first real booking arrives.

**Prototype limits.** The pointing is drawn over the frame at fixed coordinates of the 1280px desktop layout, because a `file://` page cannot read or draw inside another page. In the product the tour layer would sit on the live screen and find its targets by stable anchors (`data-tour`), which no screen has today. The screens shown are the prototypes' own sample data (Sala + projetor + técnico, João Silva), not the manager's business. The steps' wording is draft copy for review, including when to approve or reject: it states only what the real screens offer.

## Screen 1 — Boas-vindas (`welcome`)

[Open screen](manager-01-setup.html?case=spa&page=welcome) · [Failure example](manager-01-setup.html?case=spa&page=welcome&state=failure)

**File:** GAP for guided screen. EXISTS [AccountCreatedPage](../../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) as reference.

**Props:** `tenantName: string, canStart: boolean`

**Simplified 2026-12-15:** one sentence (“em cerca de 3 minutos”), three short lines (Serviços, Horários, Seu site), “Vamos começar” and “Fazer depois”. No step counter, no “Salvar e sair” and no site preview on this screen.

**BFF call:** A01/A03

| Field or transition | Rule                                                  | Error message                         |
| ------------------- | ----------------------------------------------------- | ------------------------------------- |
| welcome             | Check authenticated manager and first-run eligibility | O negócio ainda está sendo preparado. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 2 — Seu segmento (`category`)

[Open screen](manager-01-setup.html?case=spa&page=category) · [Failure example](manager-01-setup.html?case=spa&page=category&state=failure)

**File:** GAP for guided screen. EXISTS [ChoiceCard](../../../../apps/web/shared/components/ui/choice-card.tsx) as reference.

**Props:** `categories: Category[], selectedId: string`

**BFF call:** A02/A05

| Field or transition | Rule                                     | Error message         |
| ------------------- | ---------------------------------------- | --------------------- |
| category            | A known preset or explicit generic label | Informe seu segmento. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack the preview below the active question. Keep the preview jump link and explicit action buttons accessible.

## Screen 3 — Como você atende? (`model`)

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

[Open screen](manager-01-setup.html?case=spa&page=team) · [Failure example](manager-01-setup.html?case=spa&page=team&state=failure)

**File:** GAP for guided screen. EXISTS [ResourceCreateForm](../../../../apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx) as reference.

**Props:** `people: StaffReference[], allowChoice: boolean`

**BFF call:** A04/A05

| Field or transition | Rule                                                                     | Error message                         |
| ------------------- | ------------------------------------------------------------------------ | ------------------------------------- |
| team                | Existing active staff for application. Unlinked names can only be drafts | Selecione pelo menos um profissional. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Use stacked cards with visible labels and individually reachable controls. Preserve selection when moving between groups.

## Screen 5a — Selecionar da equipe (`members`)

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

[Open screen](manager-01-setup.html?case=spa&page=history) · [Failure example](manager-01-setup.html?case=spa&page=history&state=failure)

**File:** GAP for guided screen. EXISTS [PlatformPricesPage](../../../../apps/web/features/billing/components/operator/prices/PlatformPricesPage.tsx) as reference.

**Props:** `versions: Release[]`

**BFF call:** P03/P07

| Field or transition | Rule                                                        | Error message                |
| ------------------- | ----------------------------------------------------------- | ---------------------------- |
| history             | Only retire active version. Keep pinned references readable | Esta versão já foi retirada. |

**States:** load → ready / empty / denied / retry → validate → submitting → acknowledged / failed / stale → reconcile or resume.

**Mobile notes:** Stack draft controls above the preview. Preserve owner context and version visibility.

## Known limitations

- One shared HTML file with query-string variants replaces separate per-actor fixture files. Keep the discovery directory and relative path to shared tokens intact. Local storage behavior for file URLs depends on browser. A saved example can be replaced when another sample starts. Use fictional data only.
- ⚠ [Conflict](manager-01-setup.html?page=impact&state=conflict) demonstrates a stale edit with illustrative comparison values. It does not implement production merging, locking or role authorization.
- ⚠ [No slot](manager-01-setup.html?page=slot&state=empty) illustrates recovery. The demo calculates a few simple times from the example window. There is no real capacity, calendar date, holiday, policy, eligibility or stage solver. Real rehearsal must query the authoritative engine.
- ⚠ [Partial save](manager-01-setup.html?page=site&state=partial) illustrates a pending site after scheduling succeeds. The logo stays in the current tab. Template previews use color studies rather than the production renderer.
- Name lists and stage resources are illustrative. Production needs typed stable IDs, separate eligibility and quantity, a real staff picker, and commitment checks. The catalog demonstrates one suggestion and a supported subset of conditional choices. It does not actually distribute releases to the sample businesses.
- The simulated client has a fictional identity. No real intake, OAuth, uploads, production approval, publishing or sharing occurs. The simulated conflict cutoff at 18:00 is a fixture, not a domain rule.
- Direct links after the service screen represent a manager who has already entered prices. New journeys leave them blank. Full configuration review in this prototype shows a summary. Real application requires a complete per-field difference view and confirmed business impact.
