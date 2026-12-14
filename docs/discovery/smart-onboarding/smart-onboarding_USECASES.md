# Candidate use cases

[Discovery](smart-onboarding.md) · Review identifiers only. Map existing UC-075 and UC-129 before allocating canonical numbers. [API references](smart-onboarding_API.md) use H01 for existing template/read/save operations and H02 for explicit publication.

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
  3. Persist reviewed draft using existing operations.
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
