# Guided setup

[Smart onboarding](smart-onboarding.md) · Experience proposal · 2026-12-14

## Entry and return

Today the [dashboard root](../../../apps/web/app/dashboard/page.tsx) redirects to bookings. Keep [account activation](../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) intact. Offer the guided journey automatically at the first eligible manager login for a new business. Avoid interrupting staff, existing configured businesses or subsequent logins after a skip.

> Vamos colocar o Studio Bella no ar?
>
> Vamos começar · Fazer depois

Show a compact dashboard checklist after leaving. “Continuar configuração” resumes the last relevant unanswered question. Under Settings, “Configuração guiada” opens current business data with choices to review everything or change one area. Explain what will change before applying.

## Golden path: the default first run

[Open the prototype](prototype/manager-02-quick-start.html). Target: a live, shareable link in about four minutes for someone who works alone. It is the default entry. It lives inside the dashboard shell, under Configurações, and every field, label and control is the one the manager will meet later in Serviços, Recursos, Equipe and Configurações, so setup teaches the product instead of hiding it.

| Step (tab) | What the manager does | Immediate feedback |
| ---------- | --------------------- | ------------------ |
| Welcome | Reads one sentence (“about 4 minutes” for someone who works alone) and three short lines; “Vamos começar” or “Fazer depois”. No step counter, preview or save action on this screen | Name from signup |
| 1 · Negócio | Searches or picks a category, confirms the name; the slug is read-only | Nothing to preview yet: the site is shown only in step 5 |
| 2 · Serviços | Answers “Quem atende?”. With a team, answers two generic questions about a space and equipment that serve one client at a time ([question model](#ask-about-constraints-not-about-equipment)), then fills each service: name, price, duration | A live “how many clients at once” box and in-place follow-ups (below). The manager sees the entered prices in the website preview in step 5 |
| 3 · Horários | Taps a preset or edits the week (open, close, Fechado). The step states these are the business's hours; with a team it points to Recursos for each person's own schedule. Chooses Aprovação automática and the buffer between clients | First free slot is computed from those answers |
| 4 · Contato | Fills the same fields as Configurações → Contato: telefone, e-mail, WhatsApp, e-mail, address (CEP lookup fills street, district, city and estado, plus number and complemento) and Instagram/Facebook. Everything is optional. The e-mail is also the Reply-To of every message the business sends, so the step says so. The values are saved to the business settings when the step is finished | No preview here. An empty field simply does not appear on the site in step 5 |
| 5 · Site | First describes the business and taps “Escrever os textos para mim”. Then, optionally, picks a template from a strip of the six real ones plus “Sem modelo” (the default), then chooses logo and color, then edits the site itself: a click on a section opens its core fields on the right, as in the Hotsite's visual editor | The site is the canvas and the preview at once, with “Rascunho — selecionado: Hero”. Skipping keeps the category's default copy. The screen says a template is only a starting point, that it replaces texts, section images, colors and fonts, and that name, logo, services, prices, contact, gallery photos, testimonials and forms stay the manager's. Sample testimonials from a template are flagged here and again in the review |
| 6 · No ar | Reviews a short summary that lists what going live does (services, hours and rules active, site published, customers can book), then taps “Colocar no ar” (one explicit action). “Salvar sem publicar” leaves the site for the Hotsite page | The link and an Instagram tip. The action pane holds “Enviar no WhatsApp”, “Copiar link” and “Começar a usar o Ikaro” (opens the agenda). Three next steps: personalize the site, see it as a customer, and the first Como fazer lesson |

**Follow-ups appear where the answer needs them.** The manager is never sent elsewhere to finish a decision they just made:
- “Uma equipe” reveals the list of people who already exist. A note says that anyone missing is invited in Equipe, by e-mail, and needs the invitation to log in; the wizard never sends an invitation. A person with a pending invitation can already be scheduled.
- With a team, “Algum atendimento ocupa um espaço que só cabe um cliente por vez?” and “Algum atendimento usa um equipamento que só serve um cliente por vez?” each answer Não or Sim. Sim reveals the units (named “<kind> <n>”, with − / + and “× Remover”), suggestions from the category and a free-text add. A solo manager is not asked.
- Each service then shows its eligible professionals, rooms and equipment as chips (the Recursos tab's pattern), and, with two or more professionals, “Cliente escolhe” or “Sistema atribui automaticamente”.
- “Dividir em etapas” opens the stage editor inside the service, and the duration becomes the calculated total.
A solo manager answering “Só eu” and leaving both switches off sees none of this.

**Rules this path demonstrates.**
- Prices are never suggested. Price is the only required value per service that has no default.
- The conservative default is one client at a time; capacity only grows when the manager adds eligible people, rooms or equipment.
- An empty eligible list blocks the step. It never silently means “anyone”.
- A failure in an optional step (text suggestions, publish) keeps every earlier answer and offers retry or skip.
- Errors appear once in the action pane and under the field; on mobile the pane is the bottom bar and the website preview moves under the form. In the Site step there is no separate preview: the site is the canvas, a section click selects it and the inspector shows “Estrutura da página” (module list with switches) or the selected section's fields, copying `VisualHotsiteEditorView`; on mobile the inspector sits below the site. Only the Site step has a site view. Steps 1 to 4 and No ar have none: the review lists what goes live, and the published screen offers “Ver como cliente” instead of a preview.
- There is no “Salvar e sair” in the steps: it is a short flow of about four minutes. “Fazer depois” (welcome), “Salvar sem publicar” and “Começar a usar o Ikaro” (after going live) leave for the dashboard's first page (the agenda). There is still no manual “Salvar e sair”, but answers are **autosaved to the shared draft at every step change** (CAND-18, A05), so a refresh, a lost connection or leaving early never loses work. The three-minute figure holds only for a solo business. The welcome screen says so (“cerca de 3 minutos para quem atende sozinho”) and each step then shows the time left (“faltam cerca de N min”), computed from the answers so far: a team, a space, equipment and each split service add time. Returning shows the last step with “Continuamos de onde você parou”; “Continuar configuração” on the dashboard does the same. The draft is saved when the step changes and when the page is closed.

**After the link works.** The published screen keeps three next steps (personalize the site in the existing editor, see the site as a customer, the first lesson). The rest moves to [Como fazer](#como-fazer-lessons-on-the-real-screens): sign in to the customer area (Minha conta) through the real customer login, and the lessons. There is no impersonation: signing in as a customer uses the ordinary Google customer login of the tenant.

**Observe in the pilot.** Time to first free slot and to publish, price entry mistakes, which follow-ups solo and team managers open, whether managers accept, edit or discard drafted text, share-channel use. Compare against the full journey.

## Chapters of the deep path (reference), one responsive journey

| Chapter     | Example interaction                                                                 | Immediate feedback                                                         |
| ----------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Seu negócio | “O que você faz?” Search categories or choose Outro                                 | Show the signup name and relevant examples                                 |
| Serviços    | Select services, edit duration and price, identify people and spaces only as needed | Update a customer-facing service card                                      |
| Agenda      | Copy common hours, adjust exceptions and confirm approval rules                     | Show a sample day and explain the next possible appointment                |
| Contato     | Fill phone, address and social links, all optional                                  | The same fields as Configurações                                           |
| Seu site    | Optionally pick a template, adjust logo and colors or skip                          | Show actual services in a preview and keep the manager's own data when comparing templates |

Use chapter names instead of a changing question count. Offer a short summary such as “Você atende uma pessoa por vez. Todos os serviços seguem seu horário.” Let the owner accept or adjust. Ask about the next meaningful exception, avoiding repeated setup for each employee.

Keep the path to a working business visible. Move elective enhancements such as loyalty or extra imagery to a checklist when available. Never hide a required service constraint behind an optional task. If a specialist editor is necessary, save progress, explain why and provide a return path.

## Interaction design

Reuse [choice cards](../../../apps/web/shared/components/ui/choice-card.tsx), section cards, the existing action pane and [visual hotsite editor](../../../apps/web/features/platform/components/hotsite/HotsiteEditor.tsx). Keep dashboard controls in dashboard styling and tenant branding inside the website preview.

| Desktop                              | Mobile                                                   |
| ------------------------------------ | -------------------------------------------------------- |
| Questions beside a live preview      | Expand preview without losing answers or scroll position |
| Service-by-professional matrix       | Expand one service and select eligible people            |
| Side-by-side style comparison        | Switch styles with an undo action                        |
| Stage timeline with room for details | Vertical stage cards with editable time ranges           |

Show changes as they happen. Use a subtle checkmark on chapter completion, respect reduced motion and provide keyboard access and visible focus. Preserve the same decisions and validation on both devices. Label example slots until real availability is verified.

## Rehearsal (dropped on 2026-12-16)

The simulated first booking, with a customer view and a manager view that changed nothing, is no longer part of the proposal. Teaching the booking flow is the job of Como fazer, which uses the real flow on the real screens (see below). Setup ends with a live link and an offer to start that lesson. No simulation label, side-effect-free decision API or rehearsal screen is needed.

## Recovery and pilot evidence

| Situation                       | Expected response                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| No slots in the selected week   | Offer another date and explain known constraints. Distinguish a full diary from invalid setup |
| Save failed                     | Retain local edits, clearly indicate unsaved changes and offer retry                          |
| Configuration changed elsewhere | Show differences and request review before applying                                           |
| Optional feature unavailable    | Preserve unrelated work and explain which action is unavailable                               |
| Manager skips the website       | Continue to appointment review without claiming a public link exists                          |

Observe a solo owner and a spa manager independently on both device sizes. Measure time to first meaningful preview, time to verified availability, abandonment by chapter, successful resume. Ask each manager to describe what a customer can book and when approval is necessary. Track real bookings separately.

## Short-path experiment

For a one-person business with no special equipment or multi-stage work, offer a combined service, hours, policy and optional style card. No prices are prefilled. A manager can expand into the detailed path without clearing entered values. Review and confirm before applying. Offer publishing independently. Compare time, edits and understanding with the standard sequence. Fewer screens alone do not prove lower effort.

When a manager returns from another device, show the last acknowledged section and who updated it. Another authorized manager can continue. On conflict show the newer version alongside the unsaved section, permit deliberate reconciliation and revalidate dependencies. The prototype demonstrates the interruption only.

## Ask about constraints, not about equipment

The manager does not know what to type, and not every business has the same things (not every barbershop has a washbasin). So the product guides with rules: short questions about **what limits how many clients are served at once**, generic in form and specific only in their examples.

| Rule | In the golden path |
| ---- | ------------------ |
| Ask only where the answer can limit capacity | Nothing about spaces or equipment for a solo manager: one person serves one client at a time. With a team, two questions: a space that serves one client at a time, equipment that serves one client at a time |
| Stay generic, presume nothing | The question never names a washbasin or a chair. Answering Não is always allowed and is the default for “there is enough for everyone” |
| Give examples of the chosen business type | The hint under each question shows examples from the category (salon: Cadeira, Sala de coloração, Lavatório, Secador). A category with none (Outro) shows no suggestions and keeps the question generic |
| Show the consequence | A box says how many clients can be served at once, names what limits it and what one more unit would change. Staff, space and equipment each count; the smallest sets the number |
| Reveal more only when an answer needs it | A service asks about stages with an example from the category (“lavar e depois cortar”). The buffer hint gives an example (“varrer e higienizar a cadeira”) |
| Never block on a guess | Empty pools are rejected with a message; a Não answer clears the pool. Changing category or choosing solo clears pools |

The box is a teaching aid built from the answers. The booking engine (`resource_occupancy`) remains the authority. Known cases the box cannot represent: a room's `maxCapacity` (several clients in one room, used by class sessions), different resources per stage, and a solo person sharing a space with someone outside Ikaro. Each is asked about later, in the specialist editor.

Unit names follow the product's own vocabulary: Sala (room), Equipamento (equipment), Profissional (staff), “Aprovação automática”, “Buffer entre agendamentos” (tenant-wide) and “Jornada com múltiplas etapas”.

## Choosing the category

Applies to step 1 of the golden path (and the deep path). Proposal, 2026-12-16.

- **Search, not a fixed list.** The manager types (“manicure”, “tatuador”, “quadra”) and the list filters on the catalogue name and synonyms in both locales. No model call. The existing shortcuts stay as a starting list.
- **One category only.** A second category was tried and dropped (2026-12-16): the label did not explain itself and it added a merge mechanism to a quick step. A business that fits two types picks the closest, or “Outro”, and adds or removes services in the next step.
- **No match.** “Outro” keeps the generic questions with no suggestions. The searched text is recorded, without the manager's identity, as demand a developer can turn into a new catalogue entry.
- **Observe.** How often search finds a preset, how often “Outro” is chosen, which unmatched terms repeat.

## Como fazer: lessons on the real screens

[Open the prototype](prototype/manager-03-how-to.html). A menu item for every role (sidebar and the mobile “Mais” sheet), not only the manager. It holds guided lessons and the next steps that would otherwise crowd the published screen.

- **Real screens, unchanged.** Each lesson step shows one real screen with one highlighted area and a short tag pointing at what to look at, plus a helper card (part, step, title, text, points, dots, Voltar and Próximo). The manager only observes in the lesson. A desktop frame keeps the real layout; on mobile the real mobile layout is shown, with the text carrying the pointing and the buttons in the bottom bar.
- **The manager's own business, no temporary tenant.** Every tenant meets this during onboarding, so lessons must use the tenant's real data.
- **Booking goes first.** The first lesson, “Do pedido ao atendimento”, has nothing to decide in a new business, so it begins with the manager requesting a service on their own site and then follows that booking through the agenda, the decision, what the customer sees, an optional test cancellation and completion with loyalty points (13 steps, see [the mission](#first-mission-from-request-to-completed-appointment)). The wording only describes what the real screens offer. It states no approval policy.
- **Why not “+ Novo → Agendamento”.** Staff can already create a booking for a customer (UC-108), but it is created directly as approved, so there is nothing to decide. That path is a good second lesson (“Agendar para um cliente”) and needs no customer login.
- **Cost of a real booking.** It occupies the slot, sends real e-mails and may count in reports. A practice flag would avoid that but touches booking, notifications, loyalty and reporting, so it is a spike. The alternative needing nothing new is starting the lesson when the first real booking arrives.
- **Prototype limit.** The pointing is drawn over the frame at fixed coordinates because a local page cannot read another. In the product the layer sits on the live screen and finds its targets by stable anchors.

### Not part of onboarding

Como fazer and onboarding are different features (decision 2026-12-16). Onboarding collects information through forms and never shows an overlay. Como fazer teaches the product once real screens and real data exist. The published screen only offers the first lesson; the same lessons stay in the menu for every role.

### Format: an overlay that follows the manager's actions

- A spotlight on one area and a small coach card over the **live** screen, using the manager's own services and prices. No images or video: they go stale with each UI change, need both locales and show someone else's business.
- A step advances when the manager really does the action (clicks Aprovar), not only on “Próximo”. “Próximo” remains as a fallback and for observe-only steps.
- Needs stable anchors on each screen and a way to know the lesson's state (booking created, approved, completed). Adding anchors must not change layout or accessibility. The pilot may start with “Próximo” only and add detection later.
- Keyboard and screen-reader access, reduced motion, and “Sair da lição” at any time.

### First mission: from request to completed appointment

“Do pedido ao atendimento” follows one booking through its lifecycle:

1. **Customer books** on the manager's own site: service, time, confirmation.
2. **Request arrives** on the agenda under “Precisa de ação”, as a pending card.
3. **Decision**: approve, reject or ask for more information, and what each does to the customer.
4. **Customer sees the result** in Minha conta (confirmed or declined).
5. **After the appointment**: mark it Concluído. No-show exists only after the end time (UC-074).
6. **Payoff**: loyalty points on completion, if the current flow awards them. Verify before writing this step.

Lesson wording uses the category's own examples (“Lavagem completa”, “Banho e tosa”); the steps are the same for every business.

**Open problems.**
- A new business has no booking. Options: the manager books on their own site and cancels at the end; or the mission starts when the first real booking arrives; or a practice flag (touches booking, notifications, loyalty and reporting, so a spike).
- Manager and customer in one browser: unverified whether a customer login replaces the manager's session. Spike first; the fallback is a private window.
- Whether a booking can be completed before its time passes. Verify against the state machine and UC rules.
- **Shorter first version:** “Agendar para um cliente” (UC-108, “+ Novo → Agendamento”) creates an approved booking, so it teaches steps 2 to 5 with no customer login, but skips the pending decision.

## Ask about work in everyday language

Ask “Quem atende os clientes?” and offer “Só eu” or “Uma equipe”. Ask for actual simultaneous appointments in familiar units, such as cars. Then test whether something needs reserving, with a question that is the same for every business and examples that come from the chosen category (see [the question model](#ask-about-constraints-not-about-equipment)). A salon's examples may include a washbasin and a practice's a consultation room, but neither is assumed. Give an example and let the manager correct the suggestion.

Move the timing decision to individual service cards. “Dividir o atendimento em partes” opens an inline editor with “O que acontece primeiro?”, “Quanto tempo leva?” and “E depois?”. A pet shop can divide one service into bathing and grooming while a separate checkup keeps a single duration. Keep each service's timing independent when it is reordered or disabled. Never copy the spa's stage names to another category.

## Who checks availability and who receives access?

Make the subject explicit. “Sim” on the equipment question tells Ikaro to check that equipment's availability. “Não” means the person's calendar is sufficient. The object is named by the manager, with category examples as suggestions. Never imply a manual check by the manager.

On “Quem atende?”, let the manager pick a registered person, including themselves and people whose invitation is still pending (they can already be scheduled). The wizard never invites: it says the person must be invited in Equipe by e-mail and link there. Show “Convite pendente” separately from scheduling eligibility. Removing somebody from setup does not remove dashboard access. The prototype uses fictional member records and never contacts an email provider.
