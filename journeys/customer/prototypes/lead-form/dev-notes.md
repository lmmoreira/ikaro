# Dev Notes — CUSTOMER: Submit Lead Form (prefilled)

**Status:** ✅ Shipped in M20-S09. The authenticated, prefilled variant shares the production `LeadFormPage` with the guest flow (`docs/USE_CASES.md` UC-040).

---

## Overview

Same page and same `LeadFormPage` component as `guest/prototypes/lead-form/01-form.html` — not a separate component. An authenticated Customer reaches `/[slug]/lead-form` and the shared `LeadFormWidget` additionally resolves the customer profile client-side (via the `useLeadFormData` hook — `useLeadFormProfile` in `apps/web/features/platform/hooks/useLeadFormData.ts` — which calls `getHotsiteCustomerProfile`; the page itself is ISR, `revalidate = 300`) to pre-fill name/email/phone (visible, editable autofill — not a hidden field, matching the user's explicit request during discovery). `customerId` is set on the submission by the BFF from the JWT `sub` only when the token's role is `CUSTOMER` **and** its `tenantId` equals the tenant resolved from the URL slug (`platform.public.controller.ts`); any other token (staff, or a customer of another tenant) is treated as anonymous, never rejected. It is never shown to the visitor as a field.

Loading, validation error, captcha error, rate-limited, and submission-error are **identical** to the guest flow (same markup, same copy) — see `../../../guest/prototypes/lead-form/` for those. **Success is the one state duplicated in this folder** (`01b-success.html`), not because the content differs, but because the auth bar does: the guest success screen (`01f-success.html`) shows the unauthenticated "Entrar" link, which would be visibly wrong for a customer who is already logged in — this screen swaps in the same avatar-dropdown auth bar `01-form-prefilled.html` itself uses. A real bug in an earlier draft of `01-form-prefilled.html` linked its "Enviar" button straight to the guest success screen; fixed to link here instead.

**Also handles the `CUSTOMER_ONLY`-audience gate's resolution:** when a guest hits `guest/prototypes/lead-form/01g-login-required.html` and logs in, they land back on `/[slug]/lead-form` — which, now that they're authenticated, renders this exact prefilled screen.

---

## File map

Same as `guest/prototypes/lead-form/dev-notes.md` — `apps/web/app/[slug]/lead-form/page.tsx` and `LeadFormWidget` (which fetches the catalog and the customer profile) are shared by both actors, not duplicated.

---

## BFF calls

Same as guest (`docs/API_CONTRACTS.md` § Lead Form Widget), plus a client-side customer-profile fetch (`getHotsiteCustomerProfile`, called from `useLeadFormProfile` in `useLeadFormData.ts` and consumed by `LeadFormWidget`; existing endpoint) to resolve the prefill values after mount.

## Validation

Same as `guest/prototypes/lead-form/dev-notes.md` § Validation — the prefilled name/email/phone go through the identical `Email`/`PhoneNumber` VO checks on edit, not a relaxed variant.

## States

Same as `guest/prototypes/lead-form/dev-notes.md` § States, with `filled` starting pre-populated instead of empty.

## Known limitations

Same as `guest/prototypes/lead-form/dev-notes.md`.
