# Guided setup and booking rehearsal

[Smart onboarding](smart-onboarding.md) · Experience proposal · 2026-12-14

## Entry and return

Today the [dashboard root](../../../apps/web/app/dashboard/page.tsx) redirects to bookings. Keep [account activation](../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) intact. Offer the guided journey automatically at the first eligible manager login for a new business. Avoid interrupting staff, existing configured businesses or subsequent logins after a skip.

> Vamos colocar o Studio Bella no ar?
>
> Vamos começar · Fazer depois

Show a compact dashboard checklist after leaving. “Continuar configuração” resumes the last relevant unanswered question. Under Settings, “Configuração guiada” opens current business data with choices to review everything or change one area. Explain what will change before applying.

## Golden path: the default first run

[Open the prototype](prototype/manager-02-quick-start.html). Target: a live, shareable link in about three minutes. It is the default entry. It lives inside the dashboard shell, under Configurações, and every field, label and control is the one the manager will meet later in Serviços, Recursos, Equipe and Configurações, so setup teaches the product instead of hiding it.

| Step (tab) | What the manager does | Immediate feedback |
| ---------- | --------------------- | ------------------ |
| Welcome | Sees five steps and “about 3 minutes”; can explore the panel instead | Name from signup |
| 1 · Negócio | Picks a category, confirms the name; the slug is read-only | Nothing to preview yet: the site is shown only in step 4 |
| 2 · Serviços | Answers “Quem atende?”, switches Sala and Equipamento on if needed, then fills each service: name, price, duration | Follow-ups appear in place (below). The manager sees the entered prices in the website preview from step 4 |
| 3 · Horários | Taps a preset or edits the week (open, close, Fechado), chooses Aprovação automática, sets the buffer | First free slot is computed from those answers |
| 4 · Site | Describes the business and taps “Escrever os textos para mim”. Then edits the site itself: a click on a section opens its core fields on the right, as in the Hotsite's visual editor | The site is the canvas and the preview at once, with “Rascunho — selecionado: Hero”. Skipping keeps the category's default copy |
| 5 · No ar | Reviews a short summary that lists what going live does (services, hours and rules active, site published, customers can book), then taps “Colocar no ar” (one explicit action). “Salvar sem publicar” leaves the site for the Hotsite page | Link, WhatsApp message, QR code, Instagram tip, then three next steps |

**Follow-ups appear where the answer needs them.** The manager is never sent elsewhere to finish a decision they just made:
- “Uma equipe” reveals the member list, with the invite form (name, surname, e-mail) one tap away. A pending invite can already be scheduled.
- Switching on “Sala” or “Equipamento” reveals their names, prefilled from the category.
- Each service then shows its eligible professionals, rooms and equipment as chips (the Recursos tab's pattern), and, with two or more professionals, “Cliente escolhe” or “Sistema atribui automaticamente”.
- “Dividir em etapas” opens the stage editor inside the service, and the duration becomes the calculated total.
A solo manager answering “Só eu” and leaving both switches off sees none of this.

**Rules this path demonstrates.**
- Prices are never suggested. Price is the only required value per service that has no default.
- The conservative default is one client at a time; capacity only grows when the manager adds eligible people, rooms or equipment.
- An empty eligible list blocks the step. It never silently means “anyone”.
- A failure in an optional step (text suggestions, publish) keeps every earlier answer and offers retry or skip.
- Errors appear once in the action pane and under the field; on mobile the pane is the bottom bar and the website preview moves under the form. In the Site step there is no separate preview: the site is the canvas, a section click selects it and the inspector shows “Estrutura da página” (module list with switches) or the selected section's fields, copying `VisualHotsiteEditorView`; on mobile the inspector sits below the site. Only the Site step has a site view. Steps 1 to 3 and No ar have none: the review lists what goes live, and the published screen offers “Ver como cliente” instead of a preview.
- There is no “Salvar e sair” in the steps: it is a three-minute flow. “Fazer depois” (welcome), “Salvar sem publicar” and “Começar a usar o Ikaro” (after going live) leave for the dashboard's first page (the agenda). The golden path has no save, pause or resume: answers live only while the page is open, which is acceptable for a three-minute flow. Leaving early simply returns to the dashboard.

**After the link works.** Personalize the site in the existing editor, see the site as a customer, sign in to the customer area (Minha conta) through the real customer login, test a booking in the simulation, complete contact details in Configurações. There is no impersonation: signing in as a customer uses the ordinary Google customer login of the tenant.

**Observe in the pilot.** Time to first free slot and to publish, price entry mistakes, which follow-ups solo and team managers open, whether managers accept, edit or discard drafted text, share-channel use. Compare against the full journey.

## Five chapters, one responsive journey (deep path)

| Chapter     | Example interaction                                                                 | Immediate feedback                                                         |
| ----------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Seu negócio | “O que você faz?” Search categories or choose Outro                                 | Show the signup name and relevant examples                                 |
| Serviços    | Select services, edit duration and price, identify people and spaces only as needed | Update a customer-facing service card                                      |
| Agenda      | Copy common hours, adjust exceptions and confirm approval rules                     | Show a sample day and explain the next possible appointment                |
| Seu site    | Choose a style, adjust logo and colors or skip                                      | Show actual services in a preview and preserve edits when comparing styles |
| Experimente | Try a booking and switch perspectives                                               | See what the customer requests and what the manager receives               |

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

## The manager's first test booking

1. Offer “Experimentar meu primeiro agendamento” and “Fazer depois”. Keep a visible “Simulação” label throughout. Allow a service preview when the site is unpublished or skipped.
2. Choose a real configured service, eligible professional when relevant, date and time. Present applicable intake questions using example answers. Never request real customer details for rehearsal.
3. Stop before any live submission. Show the expected customer state according to the configured policy. A request awaiting approval must never appear confirmed.
4. Offer “Ver como administrador”. Show the same example in a simulated manager view. For manual approval demonstrate the decision and its effect locally. For automatic confirmation explain the confirmed state. Keep the live queue untouched.
5. Let the manager adjust the configuration and repeat. Offer explicit publication and sharing only when eligible. Completing the simulation does not publish a website or prove a real transaction completed.

## Recovery and pilot evidence

| Situation                       | Expected response                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| No slots in the selected week   | Offer another date and explain known constraints. Distinguish a full diary from invalid setup |
| Save failed                     | Retain local edits, clearly indicate unsaved changes and offer retry                          |
| Configuration changed elsewhere | Show differences and request review before applying                                           |
| Optional feature unavailable    | Preserve unrelated work and explain which action is unavailable                               |
| Manager skips the website       | Continue to appointment review without claiming a public link exists                          |

Observe a solo owner and a spa manager independently on both device sizes. Measure time to first meaningful preview, time to verified availability, abandonment by chapter, successful resume and corrections after rehearsal. Ask each manager to describe what a customer can book and when approval is necessary. Track real bookings separately.

## Short-path experiment

For a one-person business with no special equipment or multi-stage work, offer a combined service, hours, policy and optional style card. No prices are prefilled. A manager can expand into the detailed path without clearing entered values. Review and confirm before applying. Offer rehearsal and publishing independently. Compare time, edits and understanding with the standard sequence. Fewer screens alone do not prove lower effort.

When a manager returns from another device, show the last acknowledged section and who updated it. Another authorized manager can continue. On conflict show the newer version alongside the unsaved section, permit deliberate reconciliation and revalidate dependencies. The prototype demonstrates the interruption only.

## Ask about work in everyday language

Ask “Quem atende os clientes?” and offer “Só eu” or “Uma equipe”. Ask for actual simultaneous appointments in familiar units, such as cars. Then test whether something needs reserving. For a salon, ask “Para marcar um horário, o Ikaro também precisa verificar se há um lavatório livre?” For a practice, ask whether an appointment requires reserving a consultation room. Give an example and let the manager correct the suggestion.

Move the timing decision to individual service cards. “Dividir o atendimento em partes” opens an inline editor with “O que acontece primeiro?”, “Quanto tempo leva?” and “E depois?”. A pet shop can divide one service into bathing and grooming while a separate checkup keeps a single duration. Keep each service's timing independent when it is reordered or disabled. Never copy the spa's stage names to another category.

## Who checks availability and who receives access?

Make the subject explicit. “Sim, verificar o lavatório” tells Ikaro to check availability. “Não, basta o profissional estar livre” means the person's calendar is sufficient. Tailor the object to the business. Never imply a manual check by the manager.

On “Quem atende?”, let the manager pick a registered person, including themselves, or open the existing invitation pattern. Invite only on an explicit “Enviar convite”. The manager can continue assigning the pending member without waiting for sign-in. Show “Convite pendente” separately from scheduling eligibility. Removing somebody from setup does not remove dashboard access. The prototype uses fictional member records and never contacts an email provider.
