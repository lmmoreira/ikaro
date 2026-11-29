# MANAGER — Configurações (Tenant Settings)

**Actor(s):** MANAGER
**Goal:** Configure tenant-wide operational settings — business hours (the timezone is shown read-only: it is set at signup and only support corrects it), cancellation window, loyalty point expiry, booking buffer, business contact info, the chatbot's knowledge text, and the lead form's retention window — that govern booking, loyalty, chatbot, and lead-form behavior across the tenant
**UCs covered:** UC-026, UC-042
**Status:** ✅ Built — all pages ✅ Done (M13-S31; see "Pages referenced")

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Start(["Dashboard sidebar/bottom-sheet<br/>'Somente Gerente' → Configurações"]) --> Form["/dashboard/settings<br/>Settings Form"]

    Form --> EditFields(("Admin edita campos"))
    EditFields --> Submit(("Click 'Salvar'"))
    Submit --> Valid{"Todos os campos válidos?"}
    Valid -- "não (A1)" --> FieldError["campo destacado<br/>com mensagem de erro inline"]
    FieldError --> Form
    Valid -- "sim → 200" --> Success["confirmação verde sob o botão Salvar (painel de ações)<br/>'Configurações salvas!'"]
    Success --> Form

    class Form,FieldError,Success existing
```

**Also shipped, undocumented by the original prototype (2026-07-31 docs audit):** the real form then had 7 sections (General, Booking, Loyalty, **Notification**, Hours, Contact, **Localization**) vs. the prototype's 5 — it now has 8 (General, Booking, Loyalty, Hours, Contact, Chatbot, Lead Form, Localization; Notification was removed in `M18-S09`, Chatbot and Lead Form added below) — with ~9 additional fields (`autoApproveEnabled`, `minBookingAdvanceHours`, `maxBookingAdvanceDays`, `recurringRenewalReminderDays` (M23-S21), `slotGranularityMinutes`, `welcomeStaffScreenDays`, `pointsPerCurrencyUnit`, `enableNotifications`, `expiryWarningDays`, `notificationMinPoints`), a structured address with ViaCEP zip-lookup instead of one free-text line, and social links (WhatsApp/Instagram/Facebook). This was a deliberate scope expansion on the `M13-S31` branch. **Resolved** — `01-settings-form.html` was already expanded the same day (2026-07-31) to add the sections then present (6 in the file — Geral, Agendamento, Fidelidade, Horário, Contato, Localização; Notification was later removed, and Chatbot and Lead Form live in `01d` / `01e`; see its own inline comment noting the expansion).

**Shipped (`M19-S13`; added 2026-08-08 as a gap, promoted from `docs/USE_CASES.md` UC-033–UC-036 via `/discovery-to-milestone`):** a section, **Chatbot**, containing only `chatbot.knowledgeText` (free-form business info/policy/FAQ text fed into UC-033's system-prompt assembly) — no client-side length cap; the server's `400 PLATFORM_SETTINGS_CHATBOT_KNOWLEDGE_TEXT_TOO_LONG` is the sole backstop, since the resolved max can be a per-tenant Ikaro-only override never exposed to this form. See `manager/prototypes/configuracoes/01d-chatbot-section.html` and its `dev-notes.md` entry. Cross-reference: UC-026 (this journey, edits the field) ↔ UC-033 (`guest/ask-chatbot.md`, reads the field).

**Shipped (`M20-S11`; added 2026-08-23 as a gap, promoted from `docs/USE_CASES.md` UC-037–UC-043 via `/discovery-to-milestone` for milestone `M20-LEAD-FORM-MODULE`; caps design corrected 2026-08-24, see below):** a section added after the Chatbot section (the form now has 8 sections), **Formulário de contato**, containing three tenant-editable fields: `leadForm.retentionMonths` (integer 1-24, default 6), `leadForm.maxSubmissionsPerDay` (integer 1-1000, default 100), `leadForm.maxSubmissionsPerIpPerDay` (integer 1-100, default 3). **Not** an Ikaro-only deviation like the Chatbot section's caps — an earlier draft copied that pattern by surface resemblance, but Chatbot's caps exist specifically to protect Ikaro's own LLM cost exposure (a real shared financial risk), which a Lead Form submission has no equivalent of; all three fields here are normal, tenant-editable settings, same as any other settings category. See `manager/prototypes/configuracoes/01e-lead-form-section.html` (an excerpt of just the new section, not a full-form duplicate — cross-reference `01-settings-form.html`/`01d-chatbot-section.html` for the other sections). Cross-reference: UC-042 (this journey, edits the fields) ↔ UC-039/UC-040 (`guest/submit-lead-form.md`/`customer/submit-lead-form.md`, read the fields at submission time via `LeadFormSubmission.create()`).

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/settings` | `SettingsForm` | M13-S31 | ✅ Done |

## Open questions / gaps

- [x] **BFF endpoint** — **Resolved/shipped.** `apps/bff/src/features/platform/tenant-settings.controller.ts` fully implements `GET`/`PATCH /tenants/settings` with Zod validation. No separate BFF story was needed after all — it shipped as part of `M13-S31`.
- [x] **Two data sources, one form** — **Resolved/shipped** (two calls, see `prototypes/configuracoes/dev-notes.md` "As built"). Original question: UC-026 step 1 describes loading "current `tenants.settings` JSONB," but `Nome do estabelecimento` and `Slug` are actually `tenants` table columns, not JSONB fields (UC step 5 confirms the save updates both `tenants.settings` *and* `tenants.name`). The prototype's single combined form needs to make this invisible to the admin — confirm section grouping (e.g. "Geral" / "Agendamento" / "Fidelidade" / "Contato") so the data-source split doesn't leak into the UI.
- [x] **Business hours editor UX** — **Resolved/shipped.** Per-day `TimePicker` + a closed-toggle, in the shipped `SettingsForm.tsx`.
- [ ] **Audit log surface** — UC-026 step 6 says the system logs "who changed what and when," but CLAUDE.md §6 lists "audit log view" as an explicitly missing/undocumented UC. Treat as out of scope for this journey's prototype (no "Histórico de alterações" panel) unless the user says otherwise — don't invent a screen for an undocumented capability.
- [x] **Timezone field** — **Resolved/shipped (TD61).** Read-only text (`ReadOnlyField`) with a hint that the zone is set at signup and only support corrects it: a manager can never change it (`PATCH /tenants/settings` refuses a changed zone, `422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE`), because Billing keeps an immutable snapshot of it. It was an editable `<select>` before TD61. The form neither holds nor sends the timezone.
- [x] **Feature gating (Billing, UC-125)** — `/dashboard/settings` is route-gated on `HOTSITE` (`feature-registry.ts`), and the Agendamento / Fidelidade / Chatbot / Formulário de contato sections are replaced by a `LockedFeatureCard` when the tenant lacks their feature (`SETTINGS_SECTION_FEATURE`, `apps/web/features/platform/settings-locked-sections.ts:7-12`; `app/dashboard/settings/page.tsx`). Screen `manager/prototypes/billing/03`; details in `prototypes/configuracoes/dev-notes.md` § Two data sources, one form.

## Prototype

Folder: `manager/prototypes/configuracoes/`

| File | Screen | UC | Status |
|---|---|---|---|
| `index.html` | Navigation hub + dry-run checklist | — | ✅ Criado |
| `01-settings-form.html` | Settings form (Geral / Agendamento / Fidelidade / Horário / Contato / Localização — Chatbot and Formulário de contato are in `01d` / `01e`) | UC-026 | ✅ Criado |
| `01b-validation-error.html` | Invalid field value error | UC-026 A1 | ✅ Criado |
| `01c-saved-success.html` | Save confirmation | UC-026 | ✅ Criado |
| `01d-chatbot-section.html` | Full form + new "Chatbot" section (`knowledgeText`, shipped `M19-S13`) | UC-026 | ✅ Criado |
| `01e-lead-form-section.html` | Excerpt + new "Formulário de contato" section (`retentionMonths`, `maxSubmissionsPerDay`, `maxSubmissionsPerIpPerDay`, shipped `M20-S11`) | UC-042 | ✅ Criado |
| `dev-notes.md` | Implementation handoff | — | ✅ Criado |
