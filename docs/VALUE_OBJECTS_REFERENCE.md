# Value Objects — Agent Reference

> **When to load:** working with aggregate fields, repository mappers, JSONB columns or in-memory repo comparisons: the shared value-object catalog and the aggregate props pattern; aggregate shapes are in `docs/DOMAIN_MODEL.md`.
> **Tags:** backend, agent-process

---

## Catalog (`src/shared/value-objects/`)

| Field | VO Class | File | Rule |
|---|---|---|---|
| Email address | `Email` | `email.vo.ts` | validates format; normalises to lowercase; getter: `.address` |
| Tax id (Billing) | `TaxId` | `tax-id.vo.ts` | BR CPF (11 digits) or CNPJ (14 chars, numeric or alphanumeric) with check digits (the digit functions are `isValidCpf` / `isValidCnpj` in `@ikaro/types`, shared with the web signup form); US: optional 9-digit EIN typed `EIN` (digits-only) or, when the user declares it, another document as free text typed `OTHER` (trim, max 32); any other country: `OTHER`; `create(raw, spec, declaredType?)` checks the declared type only and never falls back to `OTHER` on its own; `isAllowedFor(spec)` checks the type belongs to the country; rules come from `countrySpec(code).taxId`; normalises a checked type (strips `. / -` and whitespace, uppercase; a free-text `OTHER` is only trimmed); `createOptional(raw, spec, declaredType?)` returns `null` for a blank input where the country does not require one (`spec.required`), else throws the required error; getters: `.value`, `.type`; throws `TaxIdValidationError` (`SIGNUP_TAX_ID_INVALID` / `SIGNUP_TAX_ID_REQUIRED`; the billing identity save wraps both as `BILLING_IDENTITY_TAX_ID_INVALID`) |
| Phone number | `PhoneNumber` | `phone-number.vo.ts` | strict E.164 (`+<prefix><digits>`, e.g. `+5511912345678`) via `isValidPhoneNumber` from `@ikaro/validation`; no digit-stripping or normalization — `create()` throws on anything else; getter: `.value` |
| Physical address | `Address` | `address.ts` | structured fields; `create(props, spec: AddressSpec)` validates against a country-specific spec (postal regex, state pattern, neighborhood requirement) — takes a mandatory `spec` param, not a fixed Brazilian-CEP-length check; `reconstitute()` skips validation |
| Money amount | `Money` | `money.ts` | currency code + decimal precision — never a plain `number`; built with `Money.from(amount, currency)` / `Money.zero(currency)` (there is no `create()`): the amount is held as a 2-decimal string, the currency trimmed/uppercased to 3 letters; `add()`/`subtract()` reject mixed currencies; `format(locale)`, `isGreaterThan()`, `isZero()`; used across aggregates/use cases/repositories |
| Hex colour | `HexColor` | `hex-color.vo.ts` | must match `#RRGGBB`; normalises to uppercase; getter: `.value` |
| IANA timezone | `Timezone` | `timezone.vo.ts` | validates through `isValidTimezone` from `@ikaro/validation` (an `Intl.DateTimeFormat` construction in a try/catch); getter: `.value` |
| HH:MM time | `TimeOfDay` | `time-of-day.vo.ts` | `create()` accepts `HH:MM` or `HH:MM:SS` (PostgreSQL `TIME` columns return seconds) and normalises to `HH:MM` (00:00–23:59, via `isValidTimeOfDay` from `@ikaro/validation`); `isValid()`, `isBefore()`, `toMinutes()`, `addMinutes()`, `fromMinutes()`; getter: `.value` |
| YYYY-MM-DD calendar date | `CalendarDate` | `calendar-date.vo.ts` | validates a real calendar date via `isValidCalendarDate` from `@ikaro/validation` (Zod's `z.iso.date()` — rejects `2026-02-30`, non-leap Feb 29); `isBefore()` comparison; `today()` (UTC); getter: `.value` |
| URL-safe slug | `Slug` | `slug.vo.ts` | `/^[a-z0-9-]+$/`; used for tenant slugs; getter: `.value`. Format only: the 3-30 length, hyphen and reserved-word rules of self-signup are `SlugPolicy` (`contexts/platform/domain/slug-policy.ts`, UC-128), not the VO |
| ISO country code | `CountryCode` | `country-code.vo.ts` | validates against supported country list; getter: `.value` |
| SEO page title | `SeoTitle` | `seo-title.vo.ts` | length-bounded per SEO best practice; getter: `.value` |
| SEO meta description | `SeoDescription` | `seo-description.vo.ts` | length-bounded per SEO best practice; getter: `.value` |

**Booking-only value objects (`src/contexts/booking/domain/`, TD56-S03):**

| Field | VO Class | File | Rule |
|---|---|---|---|
| Service public-page address | `ServicePublicSlug` | `service-public-slug.vo.ts` | `/^[a-z0-9]+(-[a-z0-9]+)*$/`, 3–60 chars, never typed by a user: `fromName(name, uniqueSuffix?)` derives it (accents stripped; a name with no usable text becomes `servico`; the suffix is appended and the base shortened so it always fits 60) on the first publish; `create()` validates and lowercases/trims, `reconstitute()` skips validation; typed error `ServicePublicSlugInvalidError` (`BOOKING_SERVICE_PUBLIC_SLUG_INVALID`, defensive only: the slug is always generated, never user input); getter: `.value` |
| Service public-page content | `ServicePublicProfile` | `service-public-profile.vo.ts` | cover + gallery (≤ 8) image paths (never a URL or traversal), `longDescription` ≤ 4000 (restricted Markdown), `inclusions` ≤ 12 × 120 (blank rows dropped), `preparationNotes` ≤ 1000; each image path ≤ 512 characters; limits from `SERVICE_PUBLIC_PROFILE_LIMITS` (`@ikaro/types`); typed error `ServicePublicProfileInvalidError` with seven reasons (`gallery-too-large`, `long-description-too-long`, `inclusions-too-many`, `inclusion-too-long`, `preparation-notes-too-long`, `image-path-invalid`, `image-not-uploaded`) — the two image reasons always report the field `coverImageUrl`, even when the bad path is a gallery entry; `imagePaths()`/`mapImagePaths()` expose and rewrite the paths for promotion; persisted as one JSONB column via `toJSON()`/`reconstitute()` |

**Other context-owned value objects (not in `src/shared/value-objects/`):**

| Field | VO Class | File | Rule |
|---|---|---|---|
| Billing amount | `MinorAmount` | `contexts/billing/domain/value-objects/minor-amount.vo.ts` | non-negative safe integer in minor units (centavos/cents) + an ISO 4217 code checked against the runtime's currency list; sits beside the Decimal-based shared `Money` (which stays untouched) because Billing stores `amount_minor` as a bigint and never sees a float; `create()` / `reconstitute()`; getters: `.amountMinor`, `.currency`; throws `MinorAmountValidationError` (a `BillingDomainError`, not a shared VO error) |
| Tenant settings | `TenantSettings` | `contexts/platform/domain/value-objects/tenant-settings.vo.ts` | wraps the typed `tenants.settings` sections (`loyalty`, `booking`, `businessHours`, `localization`, `businessInfo`, `chatbot`, `leadForm`; shapes in `shared/value-objects/tenant-settings-data.ts`); `default(timezone?, countryCode?)`, `create()` runs one validator per section and normalises country/emails, `reconstitute()` skips validation and fills defaults for keys added later; per-key rules: `docs/TENANTS_SETTINGS_SCHEMA.md` |
| Service leg | `ServiceLeg` | `contexts/booking/domain/service-leg.ts` | one step of a multi-leg service: a stable `id` (TD72), `legIndex` ≥ 0, non-blank `name`, `durationMinutes` > 0, ≥ 1 `ResourceRequirement`, `transitionGapAfterMinutes` ≥ 0 (default 0); typed error `ServiceLegInvalidError`; `toJSON()` / `reconstitute()` |
| Resource requirement | `ResourceRequirement` | `contexts/booking/domain/resource-requirement.ts` | `id`, optional `label` (required when a type repeats), `type`, `selectionMode` (`NONE` / `CUSTOMER_CHOICE` / `AUTO_ANY` / `AUTO_FUNGIBLE_POOL`), optional `resourcePoolIds`, `requiredQuantity` > 0 (default 1); typed error `ResourceRequirementInvalidError` |
| Class resource slot | `ClassResourceSlot` | `contexts/booking/domain/class-resource-slot.ts` | `type` + non-empty `eligibleResourceIds` (an empty pool cannot round-trip through persistence, so `ClassResourceSlotEmptyPoolError`); stored on a CLASS-model service but, per the class comment, inert until `ClassScheduleTemplate` ships (M24); `reconstitute()` delegates to `create()` |

### A value object that accepts several formats (M25-S06, `TaxId`)

- **The user declares the type.** `create(raw, spec, declaredType?)` checks the declared type only. Without one, the country's checked types are tried, and free-text `OTHER` is never a silent fallback, so a mistyped value is refused, not stored unchecked.
- **Two formats can share a shape** (a US SSN and EIN are both nine digits), so only the declared type tells them apart.
- **Which types a country accepts, its label and one placeholder per type live in `CountrySpec`**, never in the VO. The same spec carries `taxBehavior` (`INCLUSIVE` for BR, `EXCLUSIVE` for the US and the fallback): whether list prices include the tax, read through `CountryCode.spec` by the public price list (UC-128) and by the provider charge (M26-S23). It also carries `billingEmail: { required }` (`false` for BR and the fallback, `true` for the US), whether a billing account needs a billing email to be billable: `BillingAccount.hasBillableIdentity()` reads it together with the tax id and the address, and the manager summary's `addressRequired` follows that one predicate (M28-S02; `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/USE_CASES.md` UC-113 A9b).
- **Length limits count characters, not UTF-16 units:** `[...value].length`, and `codePointAt` rather than `charCodeAt` (SonarCloud S7758).
- **An aggregate holding an id it did not build checks `isAllowedFor(spec)`.**

The folder also holds two plain type files that are not validated VOs and have no `create()`: `business-hours.vo.ts` (the `BusinessHours`/`DayHours` shapes and `DAYS_OF_WEEK`) and `tenant-settings-data.ts` (the typed `tenants.settings` sections). Do not copy them as a VO template.

---

## Aggregate props pattern (Option A — mandatory)

Props interfaces use VO types. Getters return the VO — never a derived string.

```typescript
export interface CustomerProps {
  email: Email;
  phone: PhoneNumber | null;
  defaultAddress: Address | null;
}

get email(): Email { return this.props.email; }
get phone(): PhoneNumber | null { return this.props.phone; }
```

`create()` factory receives raw strings and constructs VOs:

```typescript
static create(raw: { email: string; phone: string | null }): Customer {
  return new Customer({
    email: Email.create(raw.email),
    phone: raw.phone === null ? null : PhoneNumber.create(raw.phone),
  });
}
```

---

## Repository mapper pattern

### `toDomain()` — DB row → aggregate

```typescript
toDomain(entity: CustomerEntity): Customer {
  return Customer.reconstitute({
    email: Email.create(entity.email),
    phone: entity.phone ? PhoneNumber.create(entity.phone) : null,
    // JSONB column — skip re-validation with reconstitute()
    defaultAddress: entity.defaultAddress ? Address.reconstitute(entity.defaultAddress) : null,
  });
}
```

`Money`, `Slug`, `TimeOfDay` and `Timezone` have no `reconstitute()`. `Email` and `PhoneNumber` have one, but the customer repository re-validates them with `create()`, as above.

### `toEntity()` — aggregate → DB row

```typescript
toEntity(customer: Customer): CustomerEntity {
  const entity = new CustomerEntity();
  entity.email = customer.email.address;          // Email VO
  entity.phone = customer.phone?.value ?? null;   // PhoneNumber; Slug / HexColor follow the same shape
  // JSONB column — extract plain object
  entity.defaultAddress = customer.defaultAddress?.toJSON() ?? null;
  return entity;
}
```

### VO getter reference

| VO | How to extract primitive |
|---|---|
| `Email` | `.address` |
| `TaxId` | `.value` and `.type` |
| `PhoneNumber`, `Slug`, `HexColor`, `Timezone`, `TimeOfDay`, `CalendarDate`, `CountryCode`, `SeoTitle`, `SeoDescription` | `.value` |
| `Address` | `.toJSON()` (for JSONB) |
| `Money` | `.amount` (a `Decimal`, not a JavaScript `number`) and `.currency` (a string) |

---

## In-memory repo comparisons

In-memory repos must extract the primitive before comparing:

```typescript
// ✅ correct
if (tenant.slug.value === slug) { … }
if (customer.email.address === email) { … }

// ❌ wrong — comparing VO object reference
if (tenant.slug === slug) { … }
```
