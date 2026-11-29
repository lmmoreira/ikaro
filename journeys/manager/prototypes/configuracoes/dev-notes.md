# Configurações — Dev Notes

**Journey:** MANAGER — Configurações (Tenant Settings)
**UCs:** UC-026
**Prototype:** `manager/prototypes/configuracoes/`

---

## Overview

✅ **Fully shipped** (`M13-S31`). Updated 2026-07-31 — this file previously claimed the BFF endpoint didn't exist; it does, and the real form has 8 sections (General, Booking, Loyalty, Hours, Contact, Chatbot, Lead Form, Localization; 9 until M18-S09 removed Notificações — emails now always go From the platform sender with Reply-To = the Contato email, so there is no tenant sender setting) / far more fields than originally scoped here (deliberate scope expansion during `M13-S31`, never backfilled into this handoff doc until now).

---

## Routes

| Prototype file | Production route | Page component |
|---|---|---|
| `01-settings-form.html` | `/dashboard/settings` (no `[slug]` segment) | `SettingsForm` |

---

## BFF calls

| Action | Method + Path | Role guard | Status |
|---|---|---|---|
| Get settings | `GET /v1/tenants/settings` | STAFF, MANAGER | ✅ Exists |
| Update settings | `PATCH /v1/tenants/settings` | MANAGER | ✅ Exists |
| Rename the establishment | `PATCH /v1/tenants` (`{ name }`; `tenant.controller.ts`) | MANAGER | ✅ Exists |
| Chatbot cap status | `GET /v1/tenants/chatbot/cap-status` | MANAGER | ✅ Exists |

`apps/bff/src/features/platform/tenant-settings.controller.ts` (EXISTS) proxies to the backend:

```typescript
// apps/backend/src/contexts/platform/infrastructure/controllers/tenant-settings.controller.ts
GET   /tenants/settings    // -> current tenants.name + tenants.settings JSONB
PATCH /tenants/settings    // -> validates + updates tenants.settings + tenants.name
```

---

## Two data sources, one form

`Nome do estabelecimento` and `Slug` are `tenants` table columns, not part of the `settings` JSONB — everything else (cancellation window, buffer, loyalty expiry, business hours, business_info) lives in `settings`. UC-026 step 5 confirms the save updates both `tenants.settings` *and* `tenants.name` in one request. The form should hide this split from the admin; the BFF/backend already accept a combined payload.

> **As built:** `PATCH /v1/tenants/settings` accepts only `{ settings }` (strict schema). The establishment name is saved by a separate `PATCH /v1/tenants` (`{ name }`, MANAGER only) through `renameTenant`; `SettingsForm` issues both calls. The `name?` field in the shape below was the original design.

> **Locked sections (Billing, UC-125, M25-S29):** `SETTINGS_SECTION_FEATURE` (`apps/web/features/platform/settings-locked-sections.ts:7-12`) maps the `booking`, `loyalty`, `leadForm` and `chatbot` sections to the `BOOKING`, `LOYALTY`, `LEAD_FORM` and `CHATBOT` features. `app/dashboard/settings/page.tsx` reads the access answer and passes a `LockedFeatureCard` (`variant="section"`) per locked section; `SettingsForm` renders it in place of the section, and the save payload leaves the locked keys out so stored values stay untouched. The page itself is gated on `HOTSITE` (`feature-registry.ts`). Screens: `manager/prototypes/billing/03`.

```typescript
interface UpdateTenantSettingsDto {
  name?: string;                         // tenants.name (not in settings JSONB)
  settings: {
    loyalty?: { expiryDays?: number };
    booking?: { cancellationWindowHours?: number; serviceBufferMinutes?: number };
    businessHours?: {
      // timezone is never sent: it is set at signup and read-only (TD61)
      monday?: { open: string; close: string } | null;   // null = closed
      tuesday?: { open: string; close: string } | null;
      // ... wednesday .. sunday
    };
    businessInfo?: {
      phone?: string | null;
      email?: string | null;
      address?: {
        street: string; number: string; complement?: string;
        neighborhood: string; city: string; state: string; zipCode: string;
      } | null;
    };
  };
}
```

**Key casing — resolved:** the BFF exposes the `settings` keys in camelCase (`loyalty, booking, businessHours, localization, businessInfo, chatbot, leadForm`, `.strict()`), as defined by `buildUpdateTenantSettingsSchema` in `packages/validation/src/tenant-settings.ts`; `GET /tenants/chatbot/cap-status` is served by the same controller but consumed by the hotsite chatbot panel (see `manager/prototypes/hotsite/dev-notes.md`).

---

## Field set (real, ✅ shipped — expanded well beyond the original scope)

The real `SettingsForm.tsx` has 8 sections, not the 5 this file originally described (the former Notificações section was removed in M18-S09):

| Section | Fields |
|---|---|
| Geral | name, slug (read-only) |
| Agendamento | cancellationWindowHours, serviceBufferMinutes, **autoApproveEnabled**, **minBookingAdvanceHours**, **maxBookingAdvanceDays**, **recurringRenewalReminderDays** (M23-S21: days before a recurring reservation ends that the customer is e-mailed; 0 = off), **slotGranularityMinutes**, **welcomeStaffScreenDays** |
| Fidelidade | loyaltyExpiryDays, **pointsPerCurrencyUnit**, **loyaltyEnableNotifications**, **loyaltyExpiryWarningDays**, **loyaltyNotificationMinPoints** |
| Horário | timezone (**read-only**, set at signup, TD61) + per-day open/close/closed |
| Contato | phone, email (also the Reply-To of every customer email since M18-S09, and it can appear on the site and in chatbot answers — the field shows a hint saying so), **structured address** (zipCode with ViaCEP lookup, number, street, complement, neighborhood, city, state — not one free-text line as originally drafted), **social links** (whatsapp, instagram, facebook) |
| **Chatbot** (✅ shipped — added 2026-08-08, built by the M19 chatbot milestone) | `chatbot.knowledgeText` only — see below |
| **Formulário de contato** (✅ shipped, M20-S11) | `leadForm.{retentionMonths,maxSubmissionsPerDay,maxSubmissionsPerIpPerDay}` — see below |
| **Localização** (missing from the original draft entirely) | countryCode, currency, language — all read-only, set at tenant creation |

Bold fields (excluding Chatbot/Lead Form, tracked separately below) were entirely absent from this doc and the prototype screen before the 2026-07-31 sync. Section render order in `SettingsForm.tsx` matches this table's order top to bottom.

---

## Chatbot section (✅ shipped)

Promoted from `docs/USE_CASES.md` UC-033–UC-036/§6 via `/discovery-to-milestone` (2026-08-08).
Prototyped in `01d-chatbot-section.html` against the full, current 8-section form (not an excerpt).

**Field:** `chatbot.knowledgeText` — the only tenant-editable field in the `chatbot` settings
category (`docs/TENANTS_SETTINGS_SCHEMA.md` §7). Free-form business info/policy/FAQ/tone text,
assembled into the chatbot's system prompt alongside live services/prices (UC-033).

**BFF call:** part of the existing `PATCH /v1/tenants/settings` call — no new endpoint. Body adds
one key to the existing `settings` payload:
```typescript
interface UpdateTenantSettingsDto {
  // ...existing categories unchanged...
  settings: {
    // ...
    chatbot?: { knowledgeText?: string };
  };
}
```

**Validation:**
| Field | Rule | Error message |
|---|---|---|
| `chatbot.knowledgeText` | optional string, max `maxKnowledgeTextLength` (4000 chars, tenant-overridable but not exposed in this form) | `400` — "O texto de conhecimento do assistente excede o limite de caracteres permitido." (`PLATFORM_SETTINGS_CHATBOT_KNOWLEDGE_TEXT_TOO_LONG`, `packages/i18n/locales/pt-BR/errors.json`) |

**Deliberately absent from this form:** the 8 volume/cost caps (`maxConversationsPerDay`, etc.) and
`llmProvider`/`llmModel` — fixed platform defaults, Ikaro-only per-tenant override, never accepted
through this endpoint even if present in the request body (see
`docs/USE_CASES.md` UC-033–UC-036 for the full rationale, `docs/TENANTS_SETTINGS_SCHEMA.md`
§7 for the complete field list).

---

## Formulário de contato (Lead Form) section (✅ shipped)

Implemented from the lead-form design promoted via `/discovery-to-milestone`
(M20). Prototyped in `01e-lead-form-section.html` as an excerpt against the full, current
8-section form (not a standalone screen) — see that file's own comment block for the excerpt note.

**Fields:** all 3 tenant-editable, unlike Chatbot's caps (`docs/TENANTS_SETTINGS_SCHEMA.md` §8 —
these are genuinely per-tenant abuse-protection knobs, not a shared platform-cost concern):

| Field | Rule | Default | Suffix |
|---|---|---|---|
| `leadForm.retentionMonths` | integer 1-24 | 6 | "meses" |
| `leadForm.maxSubmissionsPerDay` | integer 1-1000 | 100 | "/ dia" |
| `leadForm.maxSubmissionsPerIpPerDay` | integer 1-100 | 3 | "/ dia" |

**BFF call:** part of the existing `PATCH /v1/tenants/settings` call — no new endpoint (schema
already extended by M20-S03 in `@ikaro/validation`'s `LeadFormSettingsSchema`).

**Validation:** each field has its own dedicated `400` error code, already present in both locale
files: `PLATFORM_SETTINGS_LEAD_FORM_RETENTION_MONTHS_INVALID`,
`PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_DAY_INVALID`,
`PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_IP_PER_DAY_INVALID`. Unlike `chatbot.knowledgeText`,
all 3 bounds are fully client-checkable — validated client-side the same way as
`cancellationWindowHours` etc., not via a server-round-trip error mapping.

---

## Feedback placement (TD57-S09)

The form-level message is **not** a banner above the form. It renders in the sticky action pane (`ActionPane`, `SettingsFormActions.tsx`), as a second card under the Salvar button card (`data-testid="form-feedback"`; on mobile `form-feedback-mobile` inside the fixed bar). Error is `role="alert"`, success is `role="status"` and stays until the next edit (no auto-fade, no scroll-to-top).

| Case | What the manager sees |
|---|---|
| Client validation fails | Fields marked (`aria-invalid` + red outline + message under the input); the first invalid field is scrolled to and focused; no pane message (`01b`) |
| Server error with a `field` (e.g. `chatbot.knowledgeText`) | Same field marking; an unknown `field` falls back to the pane message |
| Other server error | Resolved message in the pane |
| Settings saved, **rename failed** | Error in the pane ("As configurações foram salvas, mas não foi possível renomear o estabelecimento: …") and the name input marked invalid; no success card |
| Saved | `successTitle` + `successBody` in the pane (`01c`) |

The `*-error` field test ids are gone; specs assert `aria-invalid` plus the message text.

---

## Validation (UC-026 A1)

| Field | Rule | Error message |
|---|---|---|
| name | min 1 | "Informe o nome do estabelecimento." |
| cancellationWindowHours | 0–720 | "O valor máximo é 720 horas (30 dias)." |
| serviceBufferMinutes | 0–120 | "O valor máximo é 120 minutos." |
| loyaltyExpiryDays | 1–3650 | "Informe um valor entre 1 e 3650 dias." |
| businessInfo.phone | E.164 (`isValidPhoneNumber`, `packages/validation/src/tenant-settings.ts`) — the web form shows the tenant's country calling code (`phonePrefix`) so the submitted value is E.164; optional | `PLATFORM_SETTINGS_BUSINESS_PHONE_INVALID` — server message "O telefone informado é inválido." (`packages/i18n/locales/pt-BR/errors.json`); the form shows `errors.phoneInvalid` = "Telefone inválido." (`dashboard.settingsPage.errors`, `packages/i18n/locales/pt-BR/web.json`) |
| businessInfo.email | `z.email()`, optional | "E-mail inválido." |

Slug is never submitted — input stays `disabled`; UC-026 A2 says the system silently ignores any manipulation attempt, so there's no need for a slug-specific error state.

Address uses a ViaCEP-backed zip lookup (`PostalCodeField`), matching the pattern already used in the guest/customer booking flow's pickup address — not a single free-text field.

---

## Out of scope (confirmed, don't build)

- **Audit log view** — UC-026 step 6 mentions logging who changed what, but CLAUDE.md §6 lists "audit log view" as an explicitly undocumented/missing UC. No "Histórico de alterações" screen in this prototype.

## TD51-S3 — units on the loyalty fields

"Pontos por unidade monetária" shows `pts / R$` (the tenant's currency symbol) and "Pontos mínimos para avisar" shows `pts`, drawn with the same `.input-suffix-group` the other settings fields use; all of them are `ui/number-input` in the app.
