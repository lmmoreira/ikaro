# Guided setup and booking rehearsal

[Smart onboarding](smart-onboarding.md) · Experience proposal · 2026-12-14

## Entry and return

Today the [dashboard root](../../../apps/web/app/dashboard/page.tsx) redirects to bookings. Keep [account activation](../../../apps/web/features/billing/components/public/AccountCreatedPage.tsx) intact. Offer the guided journey automatically at the first eligible manager login for a new business. Avoid interrupting staff, existing configured businesses or subsequent logins after a skip.

> Vamos colocar o Studio Bella no ar?
>
> Vamos começar · Explorar o painel agora

Show a compact dashboard checklist after leaving. “Continuar configuração” resumes the last relevant unanswered question. Under Settings, “Configuração guiada” opens current business data with choices to review everything or change one area. Explain what will change before applying.

## Five chapters, one responsive journey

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

Move the timing decision to individual service cards. “Quero marcar o tempo de cada parte deste serviço” opens a guided sequence with “O que acontece primeiro?”, “Quanto tempo leva?” and “E depois?”. A pet shop can divide one service into bathing and grooming while a separate checkup keeps a single duration. Keep each service's timing independent when it is reordered or disabled. Never copy the spa's stage names to another category.

## Who checks availability and who receives access?

Make the subject explicit. “Sim, verificar o lavatório” tells Ikaro to check availability. “Não, basta o profissional estar livre” means the person's calendar is sufficient. Tailor the object to the business. Never imply a manual check by the manager.

On “Quem atende?”, let the manager pick a registered person, including themselves, or open the existing invitation pattern. Invite only on an explicit “Enviar convite”. The manager can continue assigning the pending member without waiting for sign-in. Show “Convite pendente” separately from scheduling eligibility. Removing somebody from setup does not remove dashboard access. The prototype uses fictional member records and never contacts an email provider.
