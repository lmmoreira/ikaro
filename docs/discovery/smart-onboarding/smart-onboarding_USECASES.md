# Candidate use cases

[Discovery](smart-onboarding.md) · Review identifiers only. Map existing UC-075 and UC-129 before allocating canonical numbers. [API references](smart-onboarding_API.md) use H01 for existing template/read/save operations and H02 for explicit publication. CAND-18, CAND-19 and CAND-20 were added after the golden-path prototype and are presentation and drafting layers over the same shared draft, not a second setup model.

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
- **Trigger:** Manager searches for a business category.
- **Main Flow:**
  1. Search localized names and synonyms.
  2. Preview suggestions and select a version or Other.
  3. Pin that version and retain compatible confirmed answers.
- **Alternative Flows:**
  - **A1:** Empty search offers manual setup. If retired during selection reload choices. Switching categories requires review before clearing incompatible values.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** An editable starting point exists with all new prices blank.
- **Events Triggered:** None.
- **Contract reference:** A02/A05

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
  - **A1:** No active match keeps the draft incomplete. Offer existing member selection or an explicit Staff invitation. A new invitation returns an active staff ID immediately. Select it and return to service assignments with login pending. A failed draft link must not resend the invitation. Concurrent deactivation or duplicate wrapping forces a refresh.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Each applied staff reference resolves once. No invitation is sent by editing a name.
- **Events Triggered:** StaffInvited only through the existing explicit invitation command. Selection alone emits none.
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
  3. Check resource hours within tenant hours and show a labeled example.
- **Alternative Flows:**
  - **A1:** No valid interval blocks apply. Conflicting existing commitments route to impact review. A concurrent settings edit requires comparison.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Scheduling assumptions are visible before any mutation.
- **Events Triggered:** None.
- **Contract reference:** A05/A06

### **CAND-08: Save, defer and resume**

- **Actor:** Manager
- **Preconditions:** An authorized manager belongs to the business.
- **Trigger:** Manager saves, skips or opens the dashboard checklist.
- **Main Flow:**
  1. Save typed answers at expected revision.
  2. Show acknowledgment and next relevant section.
  3. Allow any active manager of this tenant to resume on another device.
- **Alternative Flows:**
  - **A1:** No draft offers start. A stale save shows differences and preserves unsent edits. Offline changes remain visibly unsaved. A removed manager loses access.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** A single current draft is recoverable without overwriting a colleague.
- **Events Triggered:** None.
- **Contract reference:** A03–A05

### **CAND-09: Review and apply initial scheduling**

- **Actor:** Manager
- **Preconditions:** New business has a valid reviewed draft.
- **Trigger:** Manager confirms the scheduling plan.
- **Main Flow:**
  1. Recheck access, source versions, resource identity and prerequisites.
  2. Apply the approved initial graph and durable receipt under UC-075 guarantees.
  3. Return created IDs and refresh the checklist.
- **Alternative Flows:**
  - **A1:** Invalid answers link to their fields. Already configured routes to edits. Roll back scheduling on failure. A timed-out retry reads the prior receipt.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Exactly one configuration exists for this request.
- **Events Triggered:** TenantSchedulingBootstrapped as planned in UC-075, after commit only.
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
- **Postconditions:** Booking, website and simulation status are independently visible.
- **Events Triggered:** None.
- **Contract reference:** A08

### **CAND-11: Create an optional website draft**

- **Actor:** Manager
- **Preconditions:** Website capability is available.
- **Trigger:** Manager chooses to personalize.
- **Main Flow:**
  1. Show existing content and compatible templates.
  2. Apply locally, choose appearance, preview actual services and inspect replacements.
  3. Persist reviewed draft using existing operations. Offer [drafted text](#cand-19-draft-website-text-from-a-description) when the manager has described the business.
- **Alternative Flows:**
  - **A1:** No templates retains manual customization. A failed image upload preserves previous content. Concurrent edits block replacement. Skip retains scheduling.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** An unpublished preview or unchanged existing website remains.
- **Events Triggered:** Only those of explicitly invoked existing domain operations. No new onboarding event.
- **Contract reference:** H01

### **CAND-12: Rehearse as customer and manager**

- **Actor:** Manager
- **Preconditions:** Manager can read a configured appointment.
- **Trigger:** Manager starts a test booking.
- **Main Flow:**
  1. Select service and eligible time in the simulated customer view.
  2. Use example identity and show expected policy outcome.
  3. Switch perspective and demonstrate hypothetical approval locally.
- **Alternative Flows:**
  - **A1:** Skip leaves rehearsal deferred. No slot offers date or setup review. Stale availability requires a refresh. Missing policy evidence is explicitly unknown.
  - **A2:** Lost manager access stops the operation. Never load another tenant’s draft.
  - **A3:** On read failure show retry without generating an outcome.
- **Postconditions:** No occupancy, booking, message, loyalty mutation or real conversion.
- **Events Triggered:** None.
- **Contract reference:** A09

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

### **CAND-15: Edit a business preset**

- **Actor:** Ikaro platform owner
- **Preconditions:** Owner access is active.
- **Trigger:** Operator creates, duplicates or edits a preset.
- **Main Flow:**
  1. Choose a stable category and both locales.
  2. Add service suggestions, supported blocks, allowed conditions and templates.
  3. Save a revision without making it public.
- **Alternative Flows:**
  - **A1:** Empty catalog offers new. Reject duplicates, unknown questions and prices. A concurrent edit presents the newest revision for reconciliation.
  - **A2:** Failed owner check conceals the resource and prevents the operation.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** An operator draft exists without tenant changes.
- **Events Triggered:** None.
- **Contract reference:** P01–P04

### **CAND-16: Preview and release a preset**

- **Actor:** Ikaro platform owner
- **Preconditions:** A complete operator draft exists.
- **Trigger:** Operator requests publication.
- **Main Flow:**
  1. Preview solo, complex and fallback branches.
  2. Check translations, reachable answers, dependencies and current templates.
  3. Publish an immutable version with expected revision.
- **Alternative Flows:**
  - **A1:** Cycles and missing translations block release. Changed template requires review. Retry with the same request ID and report any distribution delay.
  - **A2:** Failed owner check conceals the resource and prevents the operation.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** Eligible new starts can use the release. Existing drafts remain pinned.
- **Events Triggered:** A catalog distribution fact only if the chosen distribution design requires one.
- **Contract reference:** P05/P06

### **CAND-17: Retire a version**

- **Actor:** Ikaro platform owner
- **Preconditions:** Published version exists.
- **Trigger:** Operator selects retirement.
- **Main Flow:**
  1. Inspect current usage and fallback.
  2. Confirm removal from new starts.
  3. Keep historical references and show effective status.
- **Alternative Flows:**
  - **A1:** Already retired returns current status. Reject approval against a replaced version. If no alternatives remain, preserve the generic path.
  - **A2:** Failed owner check conceals the resource and prevents the operation.
  - **A3:** On transport failure read the last acknowledged state before retrying. Keep local edits available for comparison.
- **Postconditions:** A retired version is unavailable for new selection. Existing configurations remain intact.
- **Events Triggered:** None.
- **Contract reference:** P03/P07

### **CAND-18: Run the golden path**

- **Actor:** Manager
- **Preconditions:** CAND-01 resolved a new business with no scheduling configuration. [Golden-path prototype](prototype/manager-02-quick-start.html) is the reference.
- **Trigger:** First dashboard entry, choosing "Vamos começar".
- **Main Flow:**
  1. Show five steps inside the dashboard shell: business, services, hours, website, live. Persist each answer to the shared draft (A05) so the manager can leave and resume.
  2. In services, reveal follow-up questions in the same step only when an answer needs them: team and invitation, then two generic questions (a space and equipment that serve one client at a time), eligible professionals, who is chosen, and stages. Show how many clients can be served at once and what limits it. A solo answer reveals none of the space and equipment questions.
  3. Compute a first free slot and a preview from the answers so far. Mark both as illustrative.
  4. At the last step review the plan (A06). One explicit “Colocar no ar” applies it once (A07) and then publishes the website (H02), so services, hours and rules are active, the site is public and customers can book. “Salvar sem publicar” applies nothing publicly: the manager publishes later from the Hotsite page.
- **Alternative Flows:**
  - **A1:** Missing price, duration, eligible resource or stage name blocks the step with one summary and field messages. An empty eligible list never means unrestricted.
  - **A2:** An apply failure keeps every answer and offers retry. A publish failure after a successful apply keeps the applied setup and offers retry or leaving the site unpublished.
  - **A3:** Existing configuration or a business shape the golden path cannot represent opens the normal dashboard or the full journey, never a silent simplification.
  - **A4:** Lost manager access stops the operation. Never load another tenant's draft.
- **Postconditions:** A bookable service exists. The link is shared only after publication.
- **Events Triggered:** Only those of the invoked existing domain operations. No new onboarding event.
- **Contract reference:** A01/A03/A05/A06/A07/H02

### **CAND-19: Draft website text from a description**

- **Actor:** Manager
- **Preconditions:** Website capability is available. Manager entered a short description of the business and chose the website sections.
- **Trigger:** Manager asks for suggested text.
- **Main Flow:**
  1. Send the category, name, service names, selected sections and the manager's description to the drafting operation (A12).
  2. Return one text per supported field (hero, about, how it works), each marked as an automatic suggestion.
  3. Show the text in the preview. The manager edits, regenerates or resets a field to the preset's default copy. Edited fields are marked as the manager's own.
  4. Persist only accepted text into the draft and the website draft. Nothing is published by this use case.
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
  1. List lessons and next steps for the person's role, marking finished lessons.
  2. Open a lesson. Show each step on the real screen of the person's own business with one highlighted area and a short explanation.
  3. For a lesson that needs data (for example a pending request), begin with a step that creates it through the normal customer flow, then continue on the staff screens.
  4. Mark the lesson finished and return to the list.
- **Alternative Flows:**
  - **A1:** The screen or the data a step needs does not exist yet. Show the step as unavailable with the reason, or start the lesson when the first real request arrives. Never fall back to invented sample data.
  - **A2:** A step's target is not found on the live screen. Show the explanation without the highlight and let the person continue.
  - **A3:** A role without access to a screen sees only the lessons it can follow.
  - **A4:** Leaving a lesson never changes business data. The lesson only observes.
- **Postconditions:** Only the person's lesson progress changes. A booking created by the first step is a real booking and the lesson offers to cancel it.
- **Events Triggered:** Only those of the ordinary operations the person performs (a booking, a cancellation). No lesson event.
- **Contract reference:** None proposed. Lessons are content in the web app. See the API and data model notes.
