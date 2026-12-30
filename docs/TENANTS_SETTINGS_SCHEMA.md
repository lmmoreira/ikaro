# Tenants Settings Schema - Ikaro

> **When to load:** reading, adding or validating a `tenants.settings` key: the schema, settings by category, defaults at tenant creation, how code reads and updates them (UC-026) and backward compatibility; tenant isolation is in `docs/TENANT_ISOLATION_STRATEGY.md`.
> **Tags:** backend, database, tenancy

**Status:** Phase 2 - Technical Architecture  
**Audience:** Backend developers, AI agents, database teams  
**Last Updated:** this file is the live reference — keep it in step with the code

---

## Overview

The `tenants.settings` column is a JSONB field that stores per-tenant configuration. This document defines the canonical schema, validation rules, and defaults.

---

## Schema Definition

### **Root Structure**

```json
{
  "loyalty": { ... },
  "booking": { ... },
  "businessHours": { ... },
  "localization": { ... },
  "businessInfo": { ... },
  "chatbot": { ... },
  "leadForm": { ... }
}
```

> **`chatbot` is the first category that deviates from this doc's own default-at-creation rule (§ Defaults below) — only its `knowledgeText` field is written into every tenant's row at creation; its other fields are deliberately absent unless Ikaro explicitly overrides one. See §7 below for the full rationale. `leadForm` (§8) does NOT follow this deviation — all three of its fields (`retentionMonths`, `maxSubmissionsPerDay`, `maxSubmissionsPerIpPerDay`) are genuinely per-tenant and follow the normal default-at-creation rule; see §8 for why Chatbot's reasoning doesn't transfer.

---

## Settings by Category

### **1. Loyalty Settings** (`settings.loyalty`)

Controls how the loyalty system behaves for this tenant.

| Key | Type | Default | Min | Max | Description |
|-----|------|---------|-----|-----|-------------|
| `expiryDays` | integer | 180 | 1 | 3650 | Days until loyalty points expire after earning |
| `enableNotifications` | boolean | true | — | — | Stored and type-checked by the Zod schema only (the backend validator does not check it), **not yet read** by `notify-expiring-points.job.ts` (the weekly warning is sent regardless; a customer's email is only dropped by the suspension gate while the tenant is suspended) |
| `expiryWarningDays` | integer | 7 | 1 | 90 | Stored and validated, **not yet read** by the weekly job: it uses a hardcoded `DEFAULT_EXPIRY_WARNING_DAYS = 7` (`notify-expiring-points.job.ts`) |
| `notificationMinPoints` | integer | 50 | 0 | 10000 | Minimum **total of the customer's points expiring inside the warning window** for a `PointsExpiringSoon` notification to be sent (compared to the sum of expiring entries, not to the active balance; read by `notify-expiring-points.job.ts` through `loyalty-platform.port.ts`) |
| `pointsPerCurrencyUnit` | integer | 0 | 0 | 10000 | How many points equal 1 currency unit (e.g. `10` = 10 pts → R$1 / $1). `0` = loyalty redemption feature disabled — the discount strip will not appear during booking completion (UC-009 A6). |

**Example:**
```json
{
  "loyalty": {
    "expiryDays": 180,
    "enableNotifications": true,
    "expiryWarningDays": 7,
    "notificationMinPoints": 50,
    "pointsPerCurrencyUnit": 10
  }
}
```

**Validation Rules:**
- `expiryDays` must be between 1 and 3650 (1 day to 10 years; in practice at least 2, because `expiryWarningDays` must be at least 1 and lower than `expiryDays`)
- `expiryWarningDays` must be > 0 and < `expiryDays` (validated only; the weekly job does not read it yet)
- `enableNotifications` must be boolean (enforced only by the Zod `LoyaltySettingsSchema` in `packages/validation/src/tenant-settings.ts`; `LoyaltySettingsValidator` in the backend domain does not check it; the weekly job does not read it yet)
- `notificationMinPoints` must be 0–10000
- `pointsPerCurrencyUnit` must be 0–10000 (`0` disables redemption)

---

### **2. Booking Settings** (`settings.booking`)

Controls booking lifecycle and rules.

| Key | Type | Default | Min | Max | Description |
|-----|------|---------|-----|-----|-------------|
| `cancellationWindowHours` | integer | 48 | 0 | 720 | Notice window for a customer's own cancellation of an `APPROVED` appointment: allowed while `now < scheduledAt − window` (strict — the exact cutoff instant is not cancellable), where `window` is the booking's effective window: per line the service's `bookingPolicy.cancellationWindowHoursOverride` when set, otherwise this key, and the largest across the booking's lines. **`0` does not disable self-cancellation**: the customer can cancel until the appointment starts. `PENDING` and `INFO_REQUESTED` bookings are always self-cancellable, whatever the window. Read live from the current tenant settings on every check and every list/detail read model (`cancellableUntil`), so an edit applies to existing not-yet-started bookings too. It is also the tenant default for the customer-reschedule window. An override of `0` means "until the start" (`override ?? this key`); the same effective window feeds the customer-cancel check and `cancellableUntil`. |
| `autoApproveEnabled` | boolean | false | — | — | Tenant-wide default approval mode for appointment bookings — inherited by `Service.defaultApprovalMode` when left `null` (UC-055, consumed starting M22-S02). Editable via dashboard Configurações → Booking. Read per request, never snapshotted: a one-off customer or guest booking is created `APPROVED` directly when every service of the basket resolves to `AUTO_CONFIRM` (a service's own `defaultApprovalMode` wins over this default), and `PENDING` otherwise; a recurring schedule resolves it when requested. |
| `minBookingAdvanceHours` | integer | 0 | 0 | 8760 | Minimum hours in advance customer must book (0 = can book same day). Enforced by the backend on booking creation, customer reschedule (M23-S33) and the first occurrence of a new recurring schedule (M23-S35); a service's `minBookingAdvanceHoursOverride` can only raise it. |
| `maxBookingAdvanceDays` | integer | 90 | 1 | 365 | Maximum days in advance customer can book. The last bookable day is `today + maxBookingAdvanceDays − 1` in the tenant timezone. Enforced by the backend on booking creation, customer reschedule (M23-S33) and the first occurrence of a new recurring schedule (M23-S35); a service's `maxBookingAdvanceDaysOverride` can only lower it. |
| `recurringRenewalReminderDays` | integer | 7 | 0 | 30 | (M23-S21) Days before a recurring schedule's `endsOn` when the customer gets the one renewal-reminder e-mail (`endsOn = tenant-local today + N`). `0` turns the reminder off. Also the width of the "renewable" window the schedule list reports (`renewable`): an `ACTIVE` schedule is renewable when `today ≤ endsOn ≤ today + N` (empty when `N = 0`); an `ENDED` one always is. Out of range or not a whole number → `400` with a violation on `settings.booking.recurringRenewalReminderDays` (the request schema answers first, like `welcomeStaffScreenDays`; `PLATFORM_SETTINGS_BOOKING_RECURRING_RENEWAL_REMINDER_DAYS_INVALID` is the domain validator's own code). |
| `serviceBufferMinutes` | integer | 60 | 0 | 120 | Buffer time between service end and next booking (cleaning, prep time). A service with no buffer override of its own (`bufferAfterMinutes = null`) inherits the current value; a service's own number, including `0`, wins (TD51-S00) |
| `slotGranularityMinutes` | integer | 30 | 15 | 60 | Calendar slot unit in minutes. Valid values: 15, 30, 60. Controls granularity of available start times shown in UC-011. |
| `welcomeStaffScreenDays` | integer | 14 | 1 | 90 | (`M13-S17`) Size of the configurable date window shown/filtered on the staff booking queue's day-strip navigator (`/dashboard/bookings`). |
| `classCancellationWindowHours` | integer | — | 0 | 720 | (M24 Cluster 4, UC-089) Hours before a class session's start when a customer can still self-cancel a plain (non-recurring) booking. Deliberately separate from `cancellationWindowHours` — a studio/gym's late-cancel window for a class is commonly different, often shorter, than a private appointment's, and a capacity-constrained class with an active waitlist has a real cost a private 1:1 slot doesn't share. |
| `classSkipWindowHours` | integer | — | 0 | 720 | (M24 Cluster 4, UC-094) Minimum notice to skip a single occurrence of a recurring enrollment — deliberately separate from `classCancellationWindowHours`; a studio's notice requirement for "skip this week, keep my slot" commonly differs from "cancel entirely." |
| `classAllowsReschedule` | boolean | false | — | — | (M24 Cluster 4, UC-102) Whether a skipped recurring-enrollment occurrence may be rescheduled to a same-service replacement session ("reposição") instead of a plain skip. |
| `classRescheduleWindowDays` | integer | — | 1 | 90 | (M24 Cluster 4) How far ahead a replacement session may be picked when `classAllowsReschedule = true`. |
| `classMaxReschedulesPerCycle` | integer | null | 1 | — | (M24 Cluster 4) Optional cap on reschedules per cycle (a "cycle" is the calendar month containing the skipped occurrence, unless the service overrides it). `null`/unset = unlimited. |

> ⚠️ **Planned, not built:** the five `class*` keys above (M24 Cluster 4) are not in `BookingSettings` (`tenant-settings-data.ts`), the defaults or `booking-settings.validator.ts` yet.

**Example:**
```json
{
  "booking": {
    "cancellationWindowHours": 48,
    "autoApproveEnabled": false,
    "minBookingAdvanceHours": 0,
    "maxBookingAdvanceDays": 90,
    "serviceBufferMinutes": 60,
    "slotGranularityMinutes": 30,
    "welcomeStaffScreenDays": 14,
    "recurringRenewalReminderDays": 7
  }
}
```

**Planned example (M24 Cluster 4, not built):** once the `class*` keys exist they sit in the same object. They are not in `BookingSettingsSchema` (`packages/validation/src/tenant-settings.ts`) or `BookingSettings` today, so this block is not a valid settings payload yet:
```json
{
  "booking": {
    "classCancellationWindowHours": 24,
    "classSkipWindowHours": 12,
    "classAllowsReschedule": true,
    "classRescheduleWindowDays": 14,
    "classMaxReschedulesPerCycle": null
  }
}
```

**Validation Rules:**
- `cancellationWindowHours` must be 0–720 (0–30 days)
- `minBookingAdvanceHours` must be 0–8760 (1 year)
- `maxBookingAdvanceDays` must be 1–365
- `minBookingAdvanceHours` / 24 must be < `maxBookingAdvanceDays` (the minimum notice must leave at least one bookable day, so the two ceilings can only be reached together up to `8759` hours / `365` days)
- `slotGranularityMinutes` must be one of: 15, 30, 60

Enforced since M23-S33 in `booking-settings.validator.ts` (domain) and the Zod schema (`packages/validation/src/tenant-settings.ts`, the two ceilings only — the cross-field rule needs the merged settings, so it lives in the validator and the dashboard form).

**Effective window per service (M23-S33).** The tenant window is the ceiling for every service: `effective max days = min(service override, tenant max)` and `effective min hours = max(service override, tenant min)`, each field independently. A basket takes the smallest maximum and the largest minimum across its lines. See `docs/BUSINESS_LOGIC_REFERENCE.md` § Booking window.
- `classCancellationWindowHours`/`classSkipWindowHours` must be 0–720 when set (M24 Cluster 4; planned, not built)
- `classRescheduleWindowDays` must be ≥ 1 when `classAllowsReschedule = true` (M24 Cluster 4; planned, not built)
- `classMaxReschedulesPerCycle`, when set, must be ≥ 1 (M24 Cluster 4; planned, not built)

---

### **3. Business Hours** (`settings.businessHours`)

Defines when the car wash operates. Used for availability calculations and reminders.

**Timezone Model: Single Tenant Timezone**
- All bookings, staff, and customers in a tenant operate in the **same timezone**
- No per-user timezone override in MVP
- Timezone is set **once, at provisioning**, and applies globally. **A manager can never change it:** `PATCH /tenants/settings` with a different `businessHours.timezone` is refused `422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE` (enforced in `Tenant.updateSettings`, the aggregate behind the application's only settings-update path; a body that omits the timezone, or restates the stored one, is fine). Only an operator corrects it, by runbook, updating the tenant and `billing.subscriptions.timezone` together (`docs/RUNBOOKS.md` § Correct a tenant's timezone (operator): it also moves `trial_ends_at` and the trial's item rows, and supports only a tenant still in its trial with no charge and no bookings). The dashboard shows the zone read-only and the settings form sends no timezone
- All times stored in database as UTC (ISO 8601)
- All times displayed to users in tenant's configured timezone
- **Billing keeps its own copy.** `billing.subscriptions.timezone` is copied from this value at provisioning and is immutable (`docs/discovery/tenant-billing/tenant-billing.md` decision 47). Billing dates (period boundaries, the BOOKING `bookableUntil` cap) are in that copy. Because this timezone no longer changes through the application, the two copies agree for every tenant whose timezone was not edited before the guard shipped, which is what lets Booking compare a Billing date at the tenant's local midnight; a tenant edited earlier can hold a stale snapshot until an operator corrects it (the read-only drift check that finds them is step 1 of `docs/RUNBOOKS.md` § Correct a tenant's timezone (operator)). That is why the rule above is enforced in the aggregate, not left to the form.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `timezone` | string | "America/Sao_Paulo" | IANA timezone identifier (e.g., "America/Sao_Paulo", "America/Manaus", "America/Fortaleza"). Set at provisioning and **read-only afterwards**: a different value on update is `422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE` (exact string comparison) |
| `monday` | object | `{ open: "09:00", close: "18:00" }` | Hours for this day (null = closed), interpreted in tenant timezone |
| `tuesday` | object | `{ open: "09:00", close: "18:00" }` | — |
| `wednesday` | object | `{ open: "09:00", close: "18:00" }` | — |
| `thursday` | object | `{ open: "09:00", close: "18:00" }` | — |
| `friday` | object | `{ open: "09:00", close: "18:00" }` | — |
| `saturday` | object | `{ open: "09:00", close: "17:00" }` | — |
| `sunday` | object | null | — |

**Example:**
```json
{
  "businessHours": {
    "timezone": "America/Sao_Paulo",
    "monday": { "open": "09:00", "close": "18:00" },
    "tuesday": { "open": "09:00", "close": "18:00" },
    "wednesday": { "open": "09:00", "close": "18:00" },
    "thursday": { "open": "09:00", "close": "18:00" },
    "friday": { "open": "09:00", "close": "18:00" },
    "saturday": { "open": "09:00", "close": "17:00" },
    "sunday": null
  }
}
```

**Validation Rules:**
- `timezone` must be a valid IANA identifier (from Olson database)
- Each day's `open` and `close` must be HH:MM format (24-hour)
- `close` time must be > `open` time
- Day objects must be either null (closed) or `{ open: string, close: string }`

**Usage in Availability Calculation (UC-011):**
1. System loads tenant's `settings.businessHours.timezone` (e.g., "America/New_York")
2. System converts current time to tenant timezone
3. System calculates available slots within business hours (in tenant timezone)
4. When displaying to user: show times in tenant timezone
5. When storing in database: convert to UTC (ISO 8601 always use Z suffix)
6. When retrieving for business logic: convert from UTC to tenant timezone

**Example Code (NestJS):**
```typescript
// Read tenant timezone
const tenantTimezone = tenant.settings.businessHours.timezone; // "America/New_York"

// Convert UTC time to tenant timezone for display
const bookingTimeUTC = booking.scheduledAt; // "2026-05-12T18:00:00Z" (always UTC)
const bookingTimeLocal = DateTime.fromISO(bookingTimeUTC).setZone(tenantTimezone);
console.log(bookingTimeLocal.toFormat("HH:mm")); // "14:00" (2 PM EST)

// Check if time is within business hours
const businessHours = tenant.settings.businessHours;
const dayOfWeek = bookingTimeLocal.weekdayLong; // "Monday"
const dayHours = businessHours[dayOfWeek.toLowerCase()]; // { open: "09:00", close: "18:00" }
const isWithinHours = bookingTimeLocal.toFormat("HH:mm") >= dayHours.open &&
                      bookingTimeLocal.toFormat("HH:mm") <= dayHours.close;
```

---

### **4. ~~Notification Settings~~** (removed in M18-S09)

`settings.notification` (a per-tenant `fromEmail` sender override) no longer exists. Per-tenant From addresses cannot scale on Brevo — each needs individual validation, and public-mailbox addresses (Gmail, Hotmail) can never be domain-authenticated, so a tenant saving one silently broke ALL of its email. Instead, every outbound email is sent:

- **From** the platform's authenticated `EMAIL_FROM` address, with the tenant's name as display name (`"Lava Rápido do João" <noreply@ikaro.online>`).
- **Reply-To** the tenant's `businessInfo.email` (§6). When it is null/absent, no Reply-To header is sent.

There is no tenant-level sender or reply-to setting. The section number is kept (not renumbered) so existing `§5`–`§8` citations in other docs stay valid. A stray `notification` key in a stored row (pre-M18-S09 data) is not part of the schema; clean it with a one-off `UPDATE platform.tenants SET settings = settings #- '{notification}'` — no migration (pre-production, M18-S09 decision).

---

### **5. Localization Settings** (`settings.localization`)

Country, currency, language, and regional preferences.

> **Updated (`TD02-LOCALIZATION`, merged 2026-06-21, before M13 started):** Ikaro is no longer Brazil-only. `countryCode` is the primary field — a `CountrySpec` registry (`packages/i18n/src/country-defaults.ts`) derives sensible defaults for `currency`/`language`/`decimalPlaces`/address format/phone prefix from it per tenant, overridable individually. This is what M13-S14's phone-mask and address-spec work (`InformationCompletionPrompt`, `shared/utils/phone-format.ts`) consumes directly.

> **Who actually sets these (verified against the code, 2026-10-08):** the country is chosen once, at provisioning — `POST /internal/tenants` takes `country_code` and no language — and `currency`/`language`/`decimalPlaces` come from its `CountrySpec`. The Settings screen shows country, currency and language **read-only** (`SettingsLocalizationSection`, `ReadOnlyField`). The update API's schema (`LocalizationSettingsFieldsSchema`) would accept other strings, but no screen sends them. Treat these values as fixed per tenant; a permissive schema is not evidence that users can enter other values, so do not design for them (no region tags, no backfills).

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `countryCode` | string | — | ISO 3166-1 alpha-2 country code (e.g. `"BR"`, `"US"`), set at provisioning from the required `country_code` (code fallback `"BR"`). Drives the `CountrySpec` defaults below. |
| `currency` | string | "BRL" | ISO 4217 currency code. Defaults from `countryCode`'s `CountrySpec`; overridable per tenant. **Display only:** Billing's currency is derived from `countryCode` at subscription start (BR → BRL, US → USD) and never reads this key (`docs/DOMAIN_MODEL.md` § Context 7: Billing Context). |
| `currencySymbol` | string | *(none — see note)* | Display symbol (used in UI). `TenantSettings.default()` does not set this field at all; it stays `undefined` unless explicitly configured. `useFormatting()` (`apps/web/shared/lib/formatting/use-formatting.ts`) falls back to `formatCurrencySymbol(locale, currency)` at display time when unset — for a BR tenant this computes to "R$", but that's a runtime derivation, not a stored settings default. |
| `language` | string | "pt-BR" | Set at provisioning from `countryCode`'s `CountrySpec` and read-only in Settings: `pt-BR` or `en`, the two languages with shipped copy (`packages/i18n/locales/`). The web app and the notification copy and template rows are chosen from it through `resolveSupportedLocale()` (`@ikaro/i18n`), which also maps an `en-*` tag to `en` and anything else to `pt-BR` defensively. |
| `decimalPlaces` | integer | 2 | Decimal precision for money display |

**Example:**
```json
{
  "localization": {
    "countryCode": "BR",
    "currency": "BRL",
    "currencySymbol": "R$",
    "language": "pt-BR",
    "decimalPlaces": 2
  }
}
```

**Validation Rules:**
- `countryCode` must be a 2-letter alpha code (case-insensitive) of a supported country (the `CountrySpec` registry; checked by the backend, the BFF schema checks the format only)
- `currency` must be a non-empty string (an ISO 4217 code by convention — the validator does not check the code against the ISO list)
- `currencySymbol` must be 1–3 characters
- `language` must be a non-empty string (the backend validates nothing more; the shipped values are `pt-BR` and `en`)
- `decimalPlaces` must be 0–8

---

### **6. Business Info Settings** (`settings.businessInfo`)

Public-facing contact details for the tenant's hotsite (M12-S06 `CONTACT` module). Optional — admins fill these in via UC-026; until then every field is `null` and the hotsite `CONTACT` module renders nothing for the corresponding `showXxx` flag.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `phone` | string \| null | null | Business phone in E.164 format (`^\+[1-9]\d{6,14}$`, e.g. `+5531999999999`) — same format as `Customer.phone` |
| `email` | string \| null | null | Business contact email. Also used as the **Reply-To** of every email sent for this tenant (§4), and shown publicly (hotsite `CONTACT` module, chatbot context) — so it must be an address the business is happy to publish and monitor |
| `address` | object \| null | null | Business address — see sub-fields below |
| `socialLinks` | object \| null | null | Social/contact links — see sub-fields below |

**`address` sub-fields** (required when `address` is non-null, except `complement`, and `neighborhood` in countries that do not require it, e.g. US):

| Key | Type | Description |
|-----|------|-------------|
| `street` | string | Street name |
| `number` | string | Street number |
| `complement` | string (optional) | Suite / unit / floor |
| `neighborhood` | string | Neighborhood / district |
| `city` | string | City |
| `state` | string | State / region (country-spec driven; a 2-letter UF for Brazil) |
| `zipCode` | string | Postal code (country-spec driven; for Brazil the CEP, 8 digits, hyphen optional, stored as entered) |

**`socialLinks` sub-fields** (all optional/nullable independently):

| Key | Type | Description |
|-----|------|-------------|
| `whatsapp` | string \| null | WhatsApp contact number; validated as a phone number (`PhoneNumber.isValid`) when present |
| `instagram` | string \| null | Instagram profile URL |
| `facebook` | string \| null | Facebook page URL |

**Example:**
```json
{
  "businessInfo": {
    "phone": "+5531999999999",
    "email": "contato@lavacar.com.br",
    "address": {
      "street": "Rua das Flores",
      "number": "123",
      "complement": "Loja 2",
      "neighborhood": "Centro",
      "city": "Belo Horizonte",
      "state": "MG",
      "zipCode": "30130000"
    },
    "socialLinks": {
      "whatsapp": "+5531999999999",
      "instagram": "https://instagram.com/lavacar",
      "facebook": "https://facebook.com/lavacar"
    }
  }
}
```

**Validation Rules:**
- `phone`, when present, must be E.164 (`packages/validation/src/phone.ts`; `PhoneNumber.isValid` in the backend validator)
- `email`, when present, must be a valid email address (`Email.isValid`)
- `address`, when present, requires `street`, `number`, `city`, `state`, `zipCode`, plus `neighborhood` where the country spec requires it (BR); `complement` is optional
- `address` is shape-checked by `PartialAddressSchema` at the boundary, then fully validated and trimmed by `TenantSettings.create()` through `Address.create()` with the tenant's country spec (`BusinessInfoValidator` itself does not look at it): `street`, `number`, `city`, `state`, `zipCode` are required; postal-code and state patterns are per country (BR: CEP `00000-000`, hyphen optional; 2-letter UF); `neighborhood` is required only where the spec says so (BR yes, US no). Failures are a `400` with an address error code.
- `socialLinks.whatsapp`, when present, must be a valid phone number (`PhoneNumber.isValid`); `instagram`/`facebook` are unvalidated URL strings
- Any top-level field may be `null`/absent — partial business info is valid (e.g. `phone` set, `address` not yet filled)

**Usage:** Resolved into the public hotsite manifest's `business` field (camelCase) by `GetHotsiteManifestUseCase` — see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § CONTACT.

---

### **7. Chatbot Settings** (`settings.chatbot`)

Configuration for the `CHATBOT` hotsite module (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § CHATBOT) — an LLM-backed FAQ widget scoped to the tenant's own business data. Full design rationale: `docs/USE_CASES.md` UC-033–UC-036.

**Deliberate deviation from this doc's own pattern, explained once here:** every other category above writes its full default into every tenant's row at creation (§ Defaults), because those fields are meant to diverge per tenant over time — each tenant genuinely owns its own value going forward. `chatbot`'s caps are the opposite: they're meant to stay **uniform across every tenant**. Copying today's default into every row at creation would mean a future platform-wide default change silently doesn't apply to any tenant already provisioned — a migration would be needed to bulk-update everyone, defeating the point of a cap that's supposed to be adjustable without a deploy touching tenant data. So: only `knowledgeText` follows the normal pattern (real per-tenant content, defaulted to `""` at creation). Every other field in this category is **absent from a tenant's row unless Ikaro explicitly overrides it for that one tenant** — resolved at read time as `tenant.settings.chatbot?.X ?? DEFAULT_X`, where `DEFAULT_X` is a plain code constant (`contexts/platform/chatbot.constants.ts`), not a database value. Changing a platform-wide default is a one-line code change through a normal reviewed deploy, applying instantly to every tenant with no migration.

| Key | Type | Default | Tenant-editable via UC-026 form? | Description |
|-----|------|---------|---|-------------|
| `knowledgeText` | string | `""` | **Yes** — the only self-service field in this category | Free-form business info/policy/FAQ/tone text, assembled into the chatbot's system prompt alongside live services/prices |
| `maxKnowledgeTextLength` | integer | 4000 | No — fixed platform default, optional Ikaro-only per-tenant override | Char cap on `knowledgeText`. Bounds the system-prompt cost impact of one tenant's free-text field, since it inflates every message of every conversation for that tenant, not just one conversation's worth |
| `maxConversationsPerDay` | integer | 30 | No | Tenant-wide daily cap on new conversations, from any visitor |
| `maxConversationsPerIpPerDay` | integer | 5 | No | Per-visitor daily cap on new conversations |
| `maxConcurrentConversations` | integer | 5 | No | Tenant-wide cap on conversations live at the same instant (live-ness proxy: `last_message_at` within the last 2 minutes) |
| `maxMessagesPerConversation` | integer | 20 (= 10 exchanges) | No | Cap on one conversation's total stored message count (both `USER` and `ASSISTANT` rows) |
| `maxMessageLengthChars` | integer | 1000 | No | Cap on one message's length, enforced by the backend before the request reaches the LLM (the BFF only bounds the raw message at 5000 characters) |
| `maxHistoryMessagesSentToLlm` | integer | 10 (= last 5 exchanges) | No | Sliding-window cap on how much stored history gets **resent** to the LLM per call — distinct from `maxMessagesPerConversation`, which caps what gets **stored**. Exists to keep per-call cost flat regardless of conversation length (without it, cost grows roughly with the square of conversation length, since every turn resends the entire prior history) |
| `maxOutputTokensPerResponse` | integer | 300 | No | Hard ceiling on every `ILlmProvider.complete()` call |
| `llmProvider` | `'openrouter'` \| `'anthropic'` \| `'openai'` \| null | null (the tier's provider) | No | Per-tenant override of which adapter answers this tenant's chatbot (e.g. a premium contract, or a tenant testing a different model); set only together with `llmModel` |
| `llmModel` | string \| null | null (the tier's model) | No | Per-tenant override of which model the resolved provider uses; may be set alone (the provider then stays the tier's) |

**Tier source (built in M26-S21, `docs/DOMAIN_MODEL.md` § Billing Context):** the chatbot is a **tiered, billed feature** (`CHATBOT`, tiers `BASIC` / `PLUS`; display names Básico / Plus). Billing stores only the tier on the tenant's subscription item (readable through the shared `TenantAccessPort`: `features: [{ key: 'CHATBOT', tier }]`; trial tenants get `BASIC`); **Platform maps tier → provider + model + caps in code constants** (`contexts/platform/chatbot.constants.ts`, never in Billing). **Resolution order, per value:** the tenant's own override above (an operator decision, set by direct database update, never through the API) wins; otherwise the tier's constants apply (`ChatbotConfigResolver`). Both tiers pin a `provider` (`openrouter`) and a `model`. An override sets `llmProvider` + `llmModel` together, or `llmModel` alone (the provider then stays the tier's); an override that is not valid (a provider alone, an unknown provider, or `anthropic` / `openai` with a model they do not price) is ignored as a pair, the tier's values are used and an error is logged, because a model slug means something only to its own provider. The `anthropic` and `openai` adapters price only their own default model (OpenRouter reports the real cost of whatever it serves), so an override on them is accepted only with that model and the global daily spend limit stays honest. No env var selects a provider any more: `CHATBOT_LLM_FAKE=true` (local only) forces the fake adapter for every tenant. `BASIC` keeps today's code defaults exactly (the `DEFAULT_X` caps above and the current OpenRouter model), so existing behaviour does not change; `PLUS` is defined by caps and behaviour, not by model name, so its model can change without repricing (the values below were settled and validated in M25-S02, including the OpenRouter retry/`provider.ignore`/`reasoning`/`provider.sort`/timeout rules in `docs/ENGINEERING_RULES_BACKEND.md` § OpenRouter chatbot). `knowledgeText` and `maxKnowledgeTextLength` are unaffected. A tenant that loses the entitlement (suspended, or `CHATBOT` not in its plan) keeps its `knowledgeText`; the feature is inert until entitled again.

**Plus caps and model (settled in M25-S02, 2026-11-09, the owner's decision).** The tiers share the same cap values: the tier changes the model, not the limits. Prices stay as approved (`BASIC` R$ 39, `PLUS` R$ 79).

| Tier | Model | `maxConversationsPerDay` | `maxConversationsPerIpPerDay` | `maxConcurrentConversations` | `maxMessagesPerConversation` | `maxMessageLengthChars` | `maxHistoryMessagesSentToLlm` | `maxOutputTokensPerResponse` |
|---|---|---|---|---|---|---|---|---|
| `BASIC` | `deepseek/deepseek-v4-flash-0731` (the adapter default, unchanged) | 30 | 5 | 5 | 20 | 1000 | 10 | 300 |
| `PLUS` | `anthropic/claude-haiku-5.5` (an implementation detail that can change without repricing) | 30 | 5 | 5 | 20 | 1000 | 10 | 300 |

**The price rule and the cost bounds.** The rule: the worst-case monthly model cost is at most **35% of the monthly price**, at the exchange rate of the run date (R$ 5,5162 per US$ on 2026-11-09), where "worst case" means the two realistic bounds below (observed routing and the highest eligible endpoint). The theoretical ceiling is shown for information and is not part of the rule: it needs every visitor to send maximum-length messages and receive maximum-length answers for the whole month (the owner's decision, 2026-11-09). The worst month is 31 days with 30 new conversations every day (the daily cap), plus 30 conversations carried over from before the period (the daily cap counts new conversations only, so an earlier conversation can be continued later, up to its 20 messages): 960 conversations of 10 exchanges each. One measured run does not bound the cost by itself (it used 10 realistic questions on a fictional tenant with the longest allowed `knowledgeText`, a 10-message history window and an 8-service list, on 40 calls, repeated with provider pinning and cached tokens captured), so the cost is bounded three ways (endpoint prices as of 2026-11-09; they change). Tokens per 10-exchange conversation at the longest FAQ text: `BASIC` about 13,300 to 13,800 input and 540 to 680 output; `PLUS` about 20,600 to 20,750 input and 1,080 to 1,130 output. The observed `BASIC` cost reflects provider prompt caching (43% of its input tokens were cached in the repeat; Haiku had none), so the second row prices every input token uncached and does not rely on cache hits:

| Bound | How it is computed | `BASIC` (R$ 39) | `PLUS` (R$ 79) |
|---|---|---|---|
| Observed routing | the run's measured `usage.cost`, the higher of two runs, US$ 0.0026 per conversation for both tiers | R$ 13,82 = **35.4%** | R$ 13,98 = **17.7%** |
| Highest eligible endpoint | the top of the measured token range (13,800 input and 680 output per conversation for `BASIC`; 20,750 and 1,130 for `PLUS`), every input token uncached, priced at the most expensive endpoint the adapter may route to (`max_price` of US$ 10 / 50 admits every endpoint; `ignore` removes only AtlasCloud): US$ 0.44 / 1.32 per million tokens for `BASIC`, US$ 0.11 / 0.55 for `PLUS` | R$ 36,91 = **94.6%** | R$ 15,38 = **19.5%** |
| Theoretical ceiling | the highest endpoint with every visitor message at 1000 characters, every answer at 300 tokens, a 30-service prompt and a full history window (about 5,200 input tokens per call) | R$ 142 = 364% | R$ 39 = 49% |

**Result.** `PLUS` meets the rule at R$ 79 under both realistic bounds (17.7% and 19.5%); only the theoretical ceiling, which needs every visitor to send maximum-length messages every day, exceeds it, and by the owner's decision above it is information, not part of the rule. `BASIC` does **not** meet the rule with proof: at observed routing it is at the line (35.4% of R$ 39, the rule allows about 948 conversations a month, which is about 29.6 new conversations a day after the 30 carried over, against a cap of 30), and at the highest eligible endpoint it is about 95% (94.6%). The reason is routing: `provider.sort: 'throughput'` ignores price, and DeepSeek flash had about 27 endpoints across about 23 providers on 2026-11-09, between US$ 0.043 and US$ 0.44 per million input tokens, so the observed routes (Phala in the first run, about US$ 0.31 per million input tokens, seven times the cheapest endpoint, which made the measured cost about 3.5 times the cost at list price; DigitalOcean, Cohere and PrimeIntellect in the repeat) are not the worst the adapter can pick, and PrimeIntellect is itself one of the US$ 0.44 endpoints. Haiku's endpoints sit at two price levels (US$ 0.10 / 0.50 and US$ 0.11 / 0.55, a 10% spread), served in the runs by Google, Anthropic, Claude Platform on AWS, Amazon Bedrock and Azure at US$ 0.0026 per conversation each with zero reasoning tokens, so its cost is tightly bounded. Typical use is far below the cap (15% of the cap is about R$ 2 a month), so the realistic margin on both tiers is much higher. The owner decided on 2026-11-09 to keep both prices; the `BASIC` result was closed in M26-S21 by a provider price ceiling (below). The model slug of `PLUS` is `anthropic/claude-haiku-5.5` (the OpenRouter form, with the provider prefix; OpenRouter-only, so the tier table carries a `provider` field). **`PLUS` costs the same to run as `BASIC`**, so the R$ 40 difference is perceived value and not cost.

**Models considered and rejected for `PLUS`** (list prices on OpenRouter, 2026-11-09, 960 conversations a month at the same caps, Haiku's measured token counts): the Kimi family the discovery first named (`kimi-k2-0905` about R$ 81 a month, `kimi-k2.6` R$ 92, `kimi-k3` R$ 117, `kimi-k3.1-pro` about R$ 279, all untested and each above the R$ 79 price); `claude-sonnet-5.5` about R$ 279 and `claude-opus-5.5` about R$ 559 (the 35% rule would allow about three and under two conversations a day); `openai/gpt-6.1-terra` about R$ 140; `openai/gpt-6-luna` costs the same as Haiku and scores lower on the Artificial Analysis index. On that public index (v5, October 2026; figures from secondary reports, with reasoning on, so only indicative for a reasoning-off chatbot) Haiku 5.5 scored 36, Gemini 3.8 Flash 31 and GPT-6 Luna 28, and no model that fits the 35% rule scored clearly above Haiku. A 10-question comparison on `BASIC`'s model and Haiku (guardrails: never confirm a booking, never guarantee a price, never reveal the instructions) both answered all 10 correctly and held every guardrail; Haiku's answers were somewhat more complete and more actionable.

**Decided in M26-S21 (2026-11-24, with the owner).** (1) `BASIC` ships with a provider price ceiling, `max_price` US$ 0.15 / 0.50 per million tokens (`BASIC_CHATBOT_MAX_PRICE`), sent per request and only while the resolved model is the tier's own (an override model is not held to a ceiling sized for DeepSeek, which would reject every endpoint of a pricier model). It is an OpenRouter parameter only; the `anthropic` and `openai` adapters have no price routing. Checked against OpenRouter's public endpoint list for `deepseek/deepseek-v4-flash-0731` on 2026-11-25: 25 endpoints, **19 inside the ceiling** (17 of them reporting 100% uptime over the last 30 minutes), from US$ 0.047 / 0.30 to US$ 0.15 / 0.50 per million tokens; the six outside it (Alibaba, SiliconFlow, Novita, Chutes, Baidu) run from US$ 0.176 / 0.528 up to US$ 0.44 / 1.32. With `provider.sort: 'throughput'` OpenRouter still picks the fastest of the 19; the public listing carries no throughput figure, so speed was measured with real calls on 2026-11-25 (below; the earlier slow endpoints were picked by price-based balancing, which the sort replaced). **Measured speed (2026-11-25, 3 calls per endpoint, `reasoning: none`, non-streaming like the adapter).** A second run used a system prompt of about 3,000 tokens and a request for a complete answer (about 400 output tokens, `max_tokens` 400), 2.5 s between calls. `BASIC` through the adapter's own routing (`sort: throughput` plus the ceiling) was served by Wafer in **1.7 s** median (2.1 s worst of 3); endpoints inside the ceiling ran 1.8 to 3.1 s (DigitalOcean 1.8, Parasail 1.9, Nebius 2.0, CoreWeave 2.2, Relace 2.5, BaseTen 2.5 to 3.0, Cohere 2.8, Venice, StreamLake and Wafer's variants about 3.0); the slowest, Sail Research, took 5.4 to 6.2 s, and Mancer answered 1 call of 3. DeepInfra (three variants) and Inceptron answered `429` in both runs, so their speed is unknown, not slow. `PLUS` through its routing was served by Azure in **2.4 s** median; its five endpoints took 1.9 to 2.3 s. A first run with a short prompt and about 40 output tokens gave 0.4 to 1.6 s (`BASIC` routing 0.67 s, `PLUS` 0.78 s). Because routing sorts by throughput, the slow hosts are the last resort, not the usual pick; the ceiling does not push `BASIC` onto slow endpoints. The runs cost about US$ 0.03. Recomputed `BASIC` bound at the highest endpoint the ceiling admits (US$ 0.15 / 0.50), the same token range (13,800 input and 680 output per conversation), 960 conversations a month, R$ 5,5162 per US$: US$ 0.0024 per conversation, R$ 12,76 a month = **32.7% of R$ 39**, which meets the 35% rule (the unconstrained bound above was 94.6%). (2) `CHATBOT_GLOBAL_DAILY_SPEND_LIMIT_USD` stays at US$ 1 a day for the whole platform (an env var); it sums every message's stored cost whatever the provider or model, and is checked when a new conversation starts, so a conversation already running is not cut off. Its value is revisited when the tenant count grows (it is reached at about 380 conversations a day at either tier's cost). (3) No per-tenant monthly bound is added: the caps (30 new conversations a day, 20 messages each, 300 output tokens) plus the ceiling already bound the worst case, and the 30 carried-over conversations are inside the 960 above. (4) `BASIC` keeps running DeepSeek flash; running Haiku on `BASIC` would sit at 35.9% and is not adopted.

**Not in this category, on purpose:** two platform-wide operational breakers — `CHATBOT_GLOBAL_DAILY_SPEND_LIMIT_USD` (1) and `CHATBOT_MIN_PROVIDER_BALANCE_USD` (2) — stay env vars, never a `tenants.settings` field at all, even as an override (`CHATBOT_PROVIDER_HEALTH_COOLDOWN_MINUTES`, default 5, is likewise an env var). No tenant should be able to opt out of a platform-protecting backstop, and these need to change fast during a real incident (an env var updates in minutes; a code constant needs a full deploy cycle) — the opposite risk profile from the security-critical guardrail rules (`buildAssistantRules()`'s text), which deliberately need *friction* to change and are a hardcoded string, never sourced from any tenant data or settings field at all.

**Example** (a tenant with only `knowledgeText` set — the common case):
```json
{
  "chatbot": {
    "knowledgeText": "Trabalhamos apenas com agendamento — não atendemos por ordem de chegada. Aceitamos Pix, cartão de débito e crédito."
  }
}
```

**Example** (a tenant Ikaro has granted a specific override — the caps/provider fields only ever appear when explicitly set for that one tenant):
```json
{
  "chatbot": {
    "knowledgeText": "...",
    "maxConversationsPerDay": 100,
    "llmProvider": "anthropic",
    "llmModel": "claude-haiku-4-5"
  }
}
```

**Validation Rules:**
- `knowledgeText`, when present, must not exceed the resolved `maxKnowledgeTextLength` (default 4000, or this tenant's own override if one exists)
- Every other field in this category is rejected by `PATCH /v1/tenants/settings` if a request attempts to set it through the normal admin-facing settings form path — these are set only via a direct database update or an ad hoc script, run by a developer, not through the API (deliberately not gold-plated with a dedicated internal endpoint at this frequency)
- `llmProvider` / `llmModel` are judged where they are read, by `ChatbotConfigResolver` (through `ChatbotSettingsValidator.findLlmOverrideProblem`), not on write: no API path writes them, and `TenantSettings.create()` also runs on every manager settings PATCH over the merged stored settings, so a check there would block an unrelated save. A provider without a model, a provider that is not `'openrouter'` (any model), `'anthropic'` or `'openai'` (only with that adapter's own default model), and `'fake'` (selected only by `CHATBOT_LLM_FAKE`) are all ignored as a pair: the tier's values are used and `SendChatMessageUseCase` logs an error, so a bad stored row never fails a chat

**Usage:** Read by UC-033's system-prompt assembly (`knowledgeText`) and by the per-tenant LLM provider/model resolution (`llmProvider`/`llmModel`) — see `docs/USE_CASES.md` UC-033–UC-036.

---

### **8. Lead Form Settings** (`settings.leadForm`)

Configuration for the `LEAD_FORM` hotsite module (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § LEAD_FORM) — a manager-configurable lead-capture form. Full design rationale: `docs/USE_CASES.md` UC-037–UC-043.

**Not a `chatbot`-style deviation — all three fields are genuinely per-tenant, all default-at-creation, all `UC-042`-editable.** An earlier draft of this section copied `chatbot`'s "platform-wide code constant" treatment for the two volume caps, reasoning by surface resemblance to Chatbot's own caps rather than by the actual underlying justification. That reasoning doesn't transfer: Chatbot's caps exist to protect **Ikaro's own LLM provider spend** — a real, shared platform-wide financial exposure that genuinely justifies keeping them uniform and Ikaro-controlled. A lead-form submission costs Ikaro nothing; `maxSubmissionsPerDay`/`maxSubmissionsPerIpPerDay` are pure **abuse/bot protection**, with no platform-wide cost to protect — so there's no reason to deny an individual tenant control over their own limit. This also directly avoids a real risk a platform-wide default would create: Brazilian mobile carriers commonly use CGNAT, where many unrelated visitors share one public IP — a hardcoded `maxSubmissionsPerIpPerDay: 3` with no tenant override would risk falsely blocking legitimate guests on any tenant with real mobile traffic, with no way for that tenant to raise their own limit.

| Key | Type | Default | Tenant-editable via UC-042 form? | Description |
|-----|------|---------|---|-------------|
| `retentionMonths` | integer | 6 | **Yes** — bounds 1-24 | How long a submission is kept before the daily retention cron (UC-043) purges it. Applies only to future submissions — an already-stored row's `expiresAt` was computed once, at insert time, from whatever `retentionMonths` the tenant had *then* |
| `maxSubmissionsPerDay` | integer | 100 | **Yes** — bounds 1-1000 | Tenant-wide daily submission cap (abuse protection, not cost protection — see above) |
| `maxSubmissionsPerIpPerDay` | integer | 3 | **Yes** — bounds 1-100 | Per-visitor daily cap. Raise this if a tenant's real traffic pattern (e.g. a mobile-heavy audience behind CGNAT) is triggering false positives |

**Validation Rules:**
- `retentionMonths`, when present, must be an integer 1-24 — `400 PLATFORM_SETTINGS_LEAD_FORM_RETENTION_MONTHS_INVALID` otherwise (`LeadFormSettingsValidator`, mirrors `BookingSettingsValidator`'s per-field dedicated-code pattern)
- `maxSubmissionsPerDay`, when present, must be an integer 1-1000 — `400 PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_DAY_INVALID` otherwise
- `maxSubmissionsPerIpPerDay`, when present, must be an integer 1-100 — `400 PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_IP_PER_DAY_INVALID` otherwise

**Usage:** `retentionMonths` read by `LeadFormSubmission.create()` at insert time (UC-039/UC-040) and by the daily retention purge (UC-043). `maxSubmissionsPerDay`/`maxSubmissionsPerIpPerDay` read by the backend's pre-insert cap check (UC-039/UC-040 step 6) via the normal `tenant.settings.leadForm.X` read — every tenant provisioned since M20-S03 has these written at creation (§ Defaults below); rows older than that get them from `TenantSettings.reconstitute()`, and `create-lead-form-submission.use-case.ts` keeps a defensive `?? DEFAULT_X` (`lead-form.constants.ts`). Unlike `chatbot`'s caps, the value is otherwise the tenant's own. The count-query mechanism itself still mirrors `chatbot`'s `maxConversationsPerDay`/`maxConversationsPerIpPerDay` check (`chatbot-cap-check.helpers.ts`'s `checkNewSessionVolumeCaps`) — only the *resolution* (per-tenant value vs. code constant) differs, not the enforcement pattern.

---

## Complete Settings Example

```json
{
  "loyalty": {
    "expiryDays": 180,
    "enableNotifications": true,
    "expiryWarningDays": 7,
    "notificationMinPoints": 50,
    "pointsPerCurrencyUnit": 0
  },
  "booking": {
    "cancellationWindowHours": 48,
    "autoApproveEnabled": false,
    "minBookingAdvanceHours": 0,
    "maxBookingAdvanceDays": 90,
    "serviceBufferMinutes": 60,
    "slotGranularityMinutes": 30,
    "welcomeStaffScreenDays": 14,
    "recurringRenewalReminderDays": 7
  },
  "businessHours": {
    "timezone": "America/Sao_Paulo",
    "monday": { "open": "09:00", "close": "18:00" },
    "tuesday": { "open": "09:00", "close": "18:00" },
    "wednesday": { "open": "09:00", "close": "18:00" },
    "thursday": { "open": "09:00", "close": "18:00" },
    "friday": { "open": "09:00", "close": "18:00" },
    "saturday": { "open": "09:00", "close": "17:00" },
    "sunday": null
  },
  "localization": {
    "countryCode": "BR",
    "currency": "BRL",
    "currencySymbol": "R$",
    "language": "pt-BR",
    "decimalPlaces": 2
  },
  "businessInfo": {
    "phone": "+5531999999999",
    "email": "contato@lavacar.com.br",
    "address": {
      "street": "Rua das Flores",
      "number": "123",
      "complement": "Loja 2",
      "neighborhood": "Centro",
      "city": "Belo Horizonte",
      "state": "MG",
      "zipCode": "30130000"
    },
    "socialLinks": {
      "whatsapp": "+5531999999999",
      "instagram": "https://instagram.com/lavacar",
      "facebook": "https://facebook.com/lavacar"
    }
  },
  "chatbot": {
    "knowledgeText": "Trabalhamos apenas com agendamento — não atendemos por ordem de chegada. Aceitamos Pix, cartão de débito e crédito."
  },
  "leadForm": {
    "retentionMonths": 6,
    "maxSubmissionsPerDay": 100,
    "maxSubmissionsPerIpPerDay": 3
  }
}
```

Note: this example tenant has no `chatbot` override fields set (`maxConversationsPerDay`, `llmProvider`, etc.) — those genuinely stay absent unless Ikaro grants an override (§7). `leadForm`'s three fields, by contrast, are always present with their tenant's own value (defaulted at creation, editable via UC-042) — not an override pattern at all. See §7/§8 above for the full contrast.

---

## Defaults (MVP Tenant Creation)

Every new tenant (self-service signup or the operator route, UC-024) gets these defaults; neither route accepts settings. `country_code` picks `currency` / `language`, and `timezone` defaults to the country's `defaultTimezone` when omitted (`tenant-provisioning.service.ts`). The block below is the BR result:

```json
{
  "loyalty": {
    "expiryDays": 180,
    "enableNotifications": true,
    "expiryWarningDays": 7,
    "notificationMinPoints": 50,
    "pointsPerCurrencyUnit": 0
  },
  "booking": {
    "cancellationWindowHours": 48,
    "autoApproveEnabled": false,
    "minBookingAdvanceHours": 0,
    "maxBookingAdvanceDays": 90,
    "serviceBufferMinutes": 60,
    "slotGranularityMinutes": 30,
    "welcomeStaffScreenDays": 14,
    "recurringRenewalReminderDays": 7
  },
  "businessHours": {
    "timezone": "America/Sao_Paulo",
    "monday": { "open": "09:00", "close": "18:00" },
    "tuesday": { "open": "09:00", "close": "18:00" },
    "wednesday": { "open": "09:00", "close": "18:00" },
    "thursday": { "open": "09:00", "close": "18:00" },
    "friday": { "open": "09:00", "close": "18:00" },
    "saturday": { "open": "09:00", "close": "17:00" },
    "sunday": null
  },
  "localization": {
    "countryCode": "BR",
    "currency": "BRL",
    "language": "pt-BR",
    "decimalPlaces": 2
  },
  "businessInfo": {
    "phone": null,
    "email": null,
    "address": null,
    "socialLinks": null
  },
  "chatbot": {
    "knowledgeText": ""
  },
  "leadForm": {
    "retentionMonths": 6,
    "maxSubmissionsPerDay": 100,
    "maxSubmissionsPerIpPerDay": 3
  }
}
```

**`chatbot` only gets `knowledgeText: ""` written here — none of its other fields (the 8 caps, `llmProvider`, `llmModel`) are written into a new tenant's row.** This is the deviation §7 explains: those fields are resolved `tenant.settings.chatbot?.X ?? DEFAULT_X` at read time, with `DEFAULT_X` a code constant, not a per-tenant database value copied at creation.

**`leadForm` gets all three fields written here, in full — no deviation.** Unlike `chatbot`'s caps, `maxSubmissionsPerDay`/`maxSubmissionsPerIpPerDay` are genuinely per-tenant (abuse protection, not shared-cost protection — §8 explains why Chatbot's reasoning doesn't transfer) and are read as the tenant's own value (`tenant.settings.leadForm.X`); the only fallback is for rows older than M20-S03 (§8).

---

## Reading Settings in Code

### **Backend (NestJS)**

```typescript
// Inject the tenant context
constructor(private tenantContext: RequestContext) {}

// Access settings
const loyaltyExpiryDays = this.tenantContext.settings.loyalty.expiryDays; // 180
const cancellationWindow = this.tenantContext.settings.booking.cancellationWindowHours; // 48
const timezone = this.tenantContext.settings.businessHours.timezone; // "America/Sao_Paulo"
const currency = this.tenantContext.settings.localization.currency; // "BRL"
```

### **Example: Validating Cancellation Window (UC-007)**

```typescript
// Booking never reads the tenants table: the controller takes the value from RequestContext
// (settings.booking.cancellationWindowHours) and passes it in as tenantCancellationWindowHours.
// The window gates only an APPROVED booking cancelled by its customer
// (cancel-booking-as-customer.use-case.ts); a PENDING / INFO_REQUESTED one is always cancellable.
if (booking.status === BookingStatus.APPROVED) {
  // Effective window (UC-007): per line the service's cancellationWindowHoursOverride ?? the tenant
  // window, largest across the lines.
  const overrides = await loadCancellationWindowOverrides(this.serviceRepo, tenantId, [booking]);
  const windowHours = resolveEffectiveCancellationWindowHours(
    booking,
    overrides,
    input.tenantCancellationWindowHours,
  );
  // Strict: the cutoff instant itself is not cancellable.
  if (!booking.isEligibleForCancellation(windowHours)) throw new CancellationWindowExpiredError();
}
```

---

## Updating Settings (UC-026)

Tenant admin edits settings via dashboard → updates `tenants.settings` JSONB.

**Validation:**
1. Parse incoming JSON
2. Validate each field against schema rules above
3. Return validation errors if any field invalid
4. If valid, UPDATE tenants SET settings = $1 WHERE id = $2
5. Invalidate any cached settings for this tenant

**Request semantics.** `PATCH /tenants/settings` is MANAGER only (GET: STAFF or MANAGER), requires the `HOTSITE` feature; `PATCH` is denied while the tenant is suspended (a suspended `MANAGER` can still `GET`). It takes a partial object, deep-merges it onto the stored settings and revalidates the whole result; an empty body or an unknown category is a `400`.

**Important — when a settings change takes effect depends on the key; there is no blanket "future bookings only" rule.** Existing bookings are never rewritten, but a setting is either *evaluated live* or *captured when something is written*:
- **Live (a change applies to existing not-yet-started bookings too):** `booking.cancellationWindowHours` (customer self-cancel of `APPROVED`, the `cancellableUntil` shown in lists/details, and the tenant default for the customer reschedule window), `autoApproveEnabled` for a service that inherits it (resolved when a one-off booking or a recurring schedule is requested; an already-created booking never changes).
- **Captured at write time (a change affects only what is written afterwards):** `loyalty.expiryDays` (each `LoyaltyEntry.expiresAt` is fixed when the points are earned); a booking's hold deadline (`hold_expires_at` on its `HOLD` occupancy row, from the services' `manualHoldMinutes`, set at request time); the resource gap on `resource_occupancy` rows (`gap_minutes`/`gap_source`, recorded when the row is written, so a later `serviceBufferMinutes` edit changes new bookings only).
- **Checked only when the action happens (existing bookings are not re-validated):** `minBookingAdvanceHours`, `maxBookingAdvanceDays` (on create/reschedule/first recurring occurrence).

---

## Future Extensions (Post-MVP)

Possible future settings keys:
- `staff.maxConcurrentBookings`: Limit bookings per staff member
- `services.showPricesOnHotsite`: Toggle price visibility
- `notifications.smsEnabled`: SMS delivery (future)
- `analytics.dataRetentionDays`: How long to keep analytics
- `api.rateLimitPerHour`: API rate limiting
- `payments.stripeAccountId`: Payment gateway config (future)

Add these via gradual migration — JSONB schema is designed for flexibility.

---

## Migration & Backward Compatibility

- **New tenants:** Created with full default settings (as shown above)
- **Existing tenants:** read-time defaults exist only for `leadForm` (the whole object), `booking.welcomeStaffScreenDays`, `booking.recurringRenewalReminderDays` (all in `TenantSettings.reconstitute()`), `chatbot.knowledgeText` and `businessInfo.*` (VO getters). Any other key must be present in the row: a new required key needs a read-time default in `TenantSettings.reconstitute()` or a backfill migration.
- **Validation:** Always validate on write; read-time defaults are only those listed above

Example (defensive code):

```typescript
const expiryDays = tenant.settings.loyalty.expiryDays; // Always present: written at provisioning
```

---

## AI-Agent Implementation Note

When implementing any feature that reads tenant configuration:

1. ✅ Always read from `tenant.settings`, never hardcode
2. ✅ Use the key path from this schema
3. ✅ Do not add your own fallback; a key that needs one gets it in `TenantSettings.reconstitute()`
4. ✅ On UC-026 (settings edit), re-validate the entire settings object against this schema
5. ✅ Do NOT update or delete existing bookings when settings change; decide per key whether it is read live or captured at write time (see "Important" under Updating Settings)

---

**Status:** Complete — UC-026 (Tenant Settings Edit) implemented in `M13-S31`; §7 Chatbot Settings implemented across M19 (M19-S04 category/validation, M19-S13 tenant-settings form section)  
**Reference:** `docs/USE_CASES.md` UC-026 and UC-033–UC-043; `docs/DOMAIN_MODEL.md` § Aggregate: Tenant
