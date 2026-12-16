# Candidate use cases

[Discovery](smart-onboarding.md) · Review identifiers only, updated 2026-12-16. Map existing UC-075 and UC-129 before allocating canonical numbers. [API references](smart-onboarding_API.md) define H01 (save the site and templates), H02 (publish), H03 (update tenant settings) and H04 (stage a logo). CAND-18, CAND-19, CAND-21 and CAND-22 are presentation and drafting layers over the same shared draft, not a second setup model. **CAND-20 (Como fazer) is a separate feature with no draft.** CAND-12 (rehearsal) and CAND-15/16/17 (operator catalogue) are dropped, see [the decisions](smart-onboarding.md).

### **CAND-01: Enter guided setup**

- **Actor:** Manager
- **Preconditions:** New business has an eligible authenticated manager.
- **Trigger:** First dashboard entry.
- **Main Flow:**
  1. Check role, tenant access, onboarding status and existing configuration.
  2. Offer a personalized start, skip or resume action.
  3. Create or reuse the shared draft on start.
- **Alternative Flows:**
  - **A1:** Existing setup opens normal dashboard with a Settings action. Missing provisioning data offers retry. Concurrent starts return one draft.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Manager reaches the appropriate entry without repeating signup.
- **Events Triggered:** None.
- **Contract reference:** A01/A03

### **CAND-02: Choose a starting point**

- **Actor:** Manager
- **Preconditions:** An editable shared draft exists.
- **Trigger:** Manager searches for or picks a business category.
- **Main Flow:**
  1. Search the 13 catalogue types by name and synonym in the browser (accent-insensitive, no model call). One category only.
  2. Preview the suggestions and select a type or Outro. The category's examples for the generic space and equipment questions come with it.
  3. Pin the catalogue version in the draft and retain compatible confirmed answers.
- **Alternative Flows:**
  - **A1:** A search with no match offers “Usar Outro” and sends the normalized term to the demand command (CAND-22). Switching categories asks for confirmation before clearing incompatible values. Choosing the already selected category changes nothing.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** An editable starting point exists with all new prices blank.
- **Events Triggered:** None.
- **Contract reference:** A02/A05/A13

### **CAND-03: Resolve relevant questions**

- **Actor:** Manager
- **Preconditions:** Category or generic entry selected.
- **Trigger:** Manager describes capacity, people, equipment and stages.
- **Main Flow:**
  1. Ask what limits concurrent work.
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
- **Trigger:** Manager selects suggested or custom appointments.
- **Main Flow:**
  1. Choose services.
  2. Enter name, positive price and duration or derive duration from stages.
  3. Preview service cards and save incomplete work.
- **Alternative Flows:**
  - **A1:** No selection blocks apply. Reject invalid prices, duration or missing service names. Changing a referenced service marks its assignments for review.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Selected services have stable draft identifiers.
- **Events Triggered:** None.
- **Contract reference:** A05

### **CAND-05: Resolve people and facilities**

- **Actor:** Manager
- **Preconditions:** At least one appointment needs resources.
- **Trigger:** Manager opens the relevant resource blocks.
- **Main Flow:**
  1. Read existing same-tenant resources and active staff.
  2. Reuse existing wrappers or link eligible staff and define rooms and devices.
  3. Review shared hours and exceptions.
- **Alternative Flows:**
  - **A1:** No active match keeps the draft incomplete. Offer existing member selection and tell the manager that anyone missing is invited in Equipe (an e-mail invitation the person needs in order to log in). The wizard never sends an invitation, so no invitation race exists in it. A person invited but not yet logged in is already selectable. Concurrent deactivation or duplicate wrapping forces a refresh.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Each applied staff reference resolves once. No invitation is sent by onboarding.
- **Events Triggered:** None. Invitations are Equipe's.
- **Contract reference:** A04/A05

### **CAND-06: Configure compatibility and stages**

- **Actor:** Manager
- **Preconditions:** A service and eligible resources exist.
- **Trigger:** Manager specifies specialist or stage requirements.
- **Main Flow:**
  1. Apply common eligibility and individual exceptions.
  2. Define ordered durations, gaps and per-stage requirements.
  3. Review span and check selections against active resources.
- **Alternative Flows:**
  - **A1:** Zero eligible people never becomes an unrestricted pool. Reject invalid leg count or custom duration conflicts. Preserve an unsupported continuity requirement as a blocker.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** A reviewable service plan describes valid allocations or identifies missing support.
- **Events Triggered:** None.
- **Contract reference:** A05/A06

### **CAND-07: Set hours and booking policies**

- **Actor:** Manager
- **Preconditions:** Service choices are available.
- **Trigger:** Manager sets the working week.
- **Main Flow:**
  1. Copy common hours to selected days.
  2. Review overrides, preparation time, advance rules and confirmation.
  3. Save hours, approval mode and buffer through the settings update (H03) when the step is finished, before any resource is created. Check resource hours within tenant hours and show a labeled example. The buffer starts from the category's suggestion because a new tenant's default is 60 minutes.
- **Alternative Flows:**
  - **A1:** No valid interval blocks apply. Conflicting existing commitments route to impact review. A concurrent settings edit requires comparison.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Scheduling assumptions are visible and the business settings hold them.
- **Events Triggered:** None.
- **Contract reference:** H03 (A06 only reads the plan)

### **CAND-08: Save, defer and resume**

- **Actor:** Manager
- **Preconditions:** An authorized manager belongs to the business.
- **Trigger:** Manager finishes a step, closes the page, skips or opens the dashboard checklist.
- **Main Flow:**
  1. Save typed answers at the expected revision on every step change and, with a keep-alive request, when the page closes.
  2. Show acknowledgment and the next relevant section. On return, resume at the saved step with a note (“Continuamos de onde você parou”).
  3. Allow any active manager of this tenant to resume on another device.
- **Alternative Flows:**
  - **A1:** No draft offers start. A stale save shows differences and preserves unsent edits. A close-time save that conflicts is dropped, never applied silently. A removed manager loses access.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** A failed save says so, keeps the answers on screen and retries on the next step. It never reports a save that did not happen.
- **Postconditions:** A single current draft is recoverable without overwriting a colleague. Skipping stores a deferred draft so the wizard is not offered at every login.
- **Events Triggered:** None.
- **Contract reference:** A03–A05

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
- **Trigger:** Manager requests verification.
- **Main Flow:**
  1. Read real service availability and website state.
  2. Separate invalid configuration from occupied or out-of-window dates.
  3. Link each blocker to its owning screen.
- **Alternative Flows:**
  - **A1:** No slots offers another date. A failed read is unknown, never ready. Recheck after another manager edits the service.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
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
  - **A1:** A template with sample testimonials flags them here and again in the final review, because publishing them is a defect. Choosing “Sem modelo” afterwards turns the module off again. A failed image upload preserves previous content. Concurrent edits block replacement. Skip keeps the scheduling setup and the default layout.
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
  1. Check permissions, sample content and current website revision.
  2. Publish only on explicit confirmation and expose the verified link.
  3. Finish with optional tasks and the dashboard.
- **Alternative Flows:**
  - **A1:** Unpublished sites have no share link. Failure leaves scheduling intact. Lost response requires status read before retry. Skipping publication is allowed.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Completion, publication and first real booking remain separate outcomes.
- **Events Triggered:** Only those of explicitly invoked existing domain operations. No new onboarding event.
- **Contract reference:** H02/A11

### **CAND-14: Reconfigure an operating business**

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

### **CAND-15: Operator catalogue authoring** — dropped

Dropped on 2026-12-16 with the decision to ship the catalogue as a versioned package. Adding, editing or retiring a business type is a reviewed change plus a deploy. P01–P07 are removed.

### **CAND-16: Operator catalogue authoring (continued)** — dropped

See CAND-15.

### **CAND-17: Operator catalogue authoring (continued)** — dropped

See CAND-15.

### **CAND-18: Run the golden path**

- **Actor:** Manager
- **Preconditions:** CAND-01 resolved a new business under the first-run rule. [Golden-path prototype](prototype/manager-02-quick-start.html) is the reference.
- **Trigger:** First dashboard landing after login, choosing "Vamos começar".
- **Main Flow:**
  1. Show six steps inside the dashboard shell: business, services, hours, contact, website, live. Services and the website answers are saved to the shared draft (A05) on every step change. Hours, approval mode and buffer, and the contact fields, are saved to the business settings (H03) when their step is finished, hours first.
  2. In services, reveal follow-up questions in the same step only when an answer needs them: team, then two generic questions (a space and equipment that serve one client at a time), eligible professionals, who is chosen, and stages. The team list shows people who already exist and says that anyone missing is invited in Equipe, by e-mail, and needs the invitation to log in. Show how many clients can be served at once and what limits it.
  3. Compute a first free slot and a preview from the answers so far. Mark both as illustrative.
  4. At the last step review the plan (A06). One explicit “Colocar no ar” applies the Booking graph once (A07), saves the site and publishes it (H01, H02), so services, hours and rules are active, the site is public and customers can book. “Salvar sem publicar” applies the Booking graph and leaves publication for the Hotsite page.
- **Alternative Flows:**
  - **A1:** Missing price, duration (whole minutes, 1 to 720), eligible resource or stage name, a buffer outside 0 to 120, or an invalid phone, WhatsApp, CEP or Instagram handle blocks the step with one summary and field messages. An empty eligible list never means unrestricted.
  - **A2:** An apply failure keeps every answer and offers retry. A publish failure after a successful apply keeps the applied setup and offers retry or leaving the site unpublished.
  - **A3:** Existing configuration or a business shape the golden path cannot represent opens the normal dashboard or the full journey, never a silent simplification. A step whose feature the plan lacks is shown as locked.
  - **A4:** Lost manager access stops the operation. Never load another tenant's draft.
  - **A5:** A failed autosave, a CEP that is not found and a conflict with another manager each have their own message and keep what the manager typed.
- **Postconditions:** A bookable service exists. The link is shared only after publication. The last screen offers the first Como fazer lesson and the Equipe invitation reminder.
- **Events Triggered:** Only those of the invoked existing domain operations. No new onboarding event.
- **Contract reference:** A01/A03/A05/A06/A07/H01–H03

### **CAND-19: Draft website text from a description**

- **Actor:** Manager
- **Preconditions:** Website capability is available. Manager entered a short description of the business. It is asked first, before any template.
- **Trigger:** Manager asks for suggested text.
- **Main Flow:**
  1. Send the category, name, service names, selected sections and the manager's description to the drafting operation (A12).
  2. Return one text per supported field (hero, about, how it works), each marked as an automatic suggestion.
  3. Show the text in the preview. The manager edits, regenerates or resets a field to the preset's default copy. Edited fields are marked as the manager's own.
  4. Persist only accepted text into the draft and the website draft. Nothing is published by this use case. Applying a template afterwards replaces the text, so the manager is asked first, and “Escrever de novo para este modelo” is a manager click, never an automatic second call.
- **Alternative Flows:**
  - **A1:** Provider failure, timeout or budget exhaustion returns a non-blocking "unavailable" result and the preset default copy stays. Setup continues.
  - **A2:** Text containing prices, addresses, years, certifications or other facts not in the manager's input is a defect of the draft. The manager reviews every field before publication.
  - **A3:** No description entered keeps the preset default copy and does not call the provider.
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
  2. Send it to the demand command, which counts it per tenant with no user identity.
  3. Continue with Outro and no suggestions.
- **Alternative Flows:**
  - **A1:** A failed or rate-limited call is ignored. It never blocks the step.
  - **A2:** Open: whether the term is stored in a table or only counted as a metric, and who reviews it.
- **Postconditions:** Demand for a missing business type is measurable. Nothing identifies the manager.
- **Events Triggered:** None.
- **Contract reference:** A13
