# Dev Notes — STAFF: Fidelidade (Customer Loyalty Lookup)

## Overview

Staff and managers can look up any customer's loyalty balance, earning history, and redemption history from `/dashboard/loyalty`. Fully shipped (`M13-S25`, ✅ Done). Updated 2026-07-31 after a docs audit found this file still described the journey as unbuilt and got several real details wrong (route shape, tab naming, missing states).

## File map

| File | Status |
|---|---|
| `apps/web/app/dashboard/loyalty/page.tsx` | ✅ Exists |
| `apps/web/app/dashboard/loyalty/[customerId]/page.tsx` | ✅ Exists — path segment, not a query param |
| `apps/web/features/loyalty/components/dashboard/LoyaltySearchPage.tsx` | ✅ Exists |
| `apps/web/features/loyalty/components/dashboard/CustomerLoyaltyPage.tsx` | ✅ Exists |
| `apps/web/features/loyalty/components/dashboard/LoyaltySearchResults.tsx` | ✅ Exists — result list, skeleton and the search failure state |
| `apps/web/features/loyalty/components/dashboard/CustomerLoyaltyHeader.tsx` | ✅ Exists — avatar, name, e-mail and the balance card |
| `apps/web/features/loyalty/components/dashboard/CustomerLoyaltyEntriesTab.tsx`, `CustomerLoyaltyRedemptionsTab.tsx` | ✅ Exists — the two tab bodies, each with its own "Carregar mais" |
| `apps/web/app/dashboard/loyalty/[customerId]/error.tsx` | ✅ Exists — route error boundary |
| `apps/web/features/loyalty/dashboard-api.ts` (`getCustomerLoyaltyEntries`, `getCustomerLoyaltyRedemptions`) | ✅ Exists |
| `apps/web/features/customer/api.ts` (`searchCustomers`) | ✅ Exists |

## Screen 00 — Customer Search (`LoyaltySearchPage`)

**Route:** `/dashboard/loyalty`
**File:** `apps/web/app/dashboard/loyalty/page.tsx` + `features/loyalty/components/dashboard/LoyaltySearchPage.tsx` (`'use client'`)

**BFF call:**
```
GET /v1/customers?search=:term&limit=:limit
Auth: Bearer JWT, role STAFF or MANAGER (the BFF forwards the actor headers to the backend)
Response: CustomerSearchListResponse { items: [{ customerId, name, email, phone, currentPoints }], total }
```

**States (real, all implemented):**
- Default (no search, `debouncedSearch === ''`): "Clientes recentes" — `limit=5`
- Typing: 300ms debounce before firing the request
- Loading: `LoyaltySearchSkeleton` — 3 skeleton rows (see `00b-loading.html`)
- Results: "Resultados para {term}" — `limit=20`, customer rows link to `/dashboard/loyalty/{customerId}`
- No results: empty state, `t('noResultsTitle')`/`t('noResultsBody')` (see `01c-no-results.html`)
- Fetch error: page-level `FeedbackMessage` (`role="alert"`, title `t('searchErrorTitle')`, body the resolved API error message, retry re-runs the search) inside a card (see `00c-search-error.html`; TD57-S15 — was the empty state with an icon)
- Avatar background cycles through 5 fixed colors by row index (`bg-blue-600`/`violet-600`/`cyan-600`/`amber-600`/`pink-600`) — not tenant-branded.

## Screen 01 — Customer Loyalty Detail (`CustomerLoyaltyPage`)

**Route:** `/dashboard/loyalty/[customerId]` — **path segment, not `?customerId=`** (an earlier draft of this journey assumed a query param; corrected 2026-07-31). Active tab is a query param: `?tab=redemptions` (default `entries`, omitted from the URL).
**File:** `apps/web/app/dashboard/loyalty/[customerId]/page.tsx` + `features/loyalty/components/dashboard/CustomerLoyaltyPage.tsx`

> **As built:** the detail page's server component makes one composite call, `GET /v1/customers/:customerId/loyalty` (`loyalty.controller.ts`), and the BFF fans out to the customer, balance, entries and redemptions (page 1, limit 20). The per-endpoint calls below are what "Carregar mais" uses (`dashboard-api.ts`).

**BFF calls (the loyalty endpoints the composite fans out to):**
```
GET /v1/customers/:customerId/loyalty/balance
  → { currentPoints: number, nextExpiryDate: string|null, nextExpiryPoints: number|null }

GET /v1/customers/:customerId/loyalty/entries?page=1&limit=20
  → { items: LoyaltyEntryItem[], total, page, limit }
  LoyaltyEntryItem: { id, bookingId, serviceName, points, earnedAt, expiresAt, isActive }
  Note: isActive = expiresAt > now(), computed by GetLoyaltyEntriesUseCase

GET /v1/customers/:customerId/loyalty/redemptions?page=1&limit=20
  → { items: LoyaltyRedemptionItem[], total, page, limit }
  LoyaltyRedemptionItem: { id, pointsRedeemed, amountDeducted, redeemedAt, bookingId: string | null, notes: string | null }
```

All three require a STAFF or MANAGER JWT (`@Roles` on the BFF controller).

**States (real, all implemented):**
- Loaded with entries: balance card (fixed blue-600→800 gradient — NOT `--ba-primary`, this page is tenant-agnostic) + tabs with entry/redemption lists
- Loaded with zero points: flat gray-100 balance card. **Tabs stay visible** — each independently renders its own empty state (star icon for entries, circle-slash icon for redemptions) via the shared `EmptyState` component. There is no single combined "sem pontos" screen that replaces the tabs (see `01b-no-entries.html`).
- Header (avatar + name/email) and the balance card sit side-by-side on desktop (`lg:flex-row lg:items-center lg:justify-between`), stacked on mobile.

**Balance card:**
- `conversionRate` on `EnrichedLoyaltyBalanceResponse` (sourced from `pointsPerCurrencyUnit`) drives the "10 pts = R$ 1,00 · Valor total: R$ X" line, shown only when `conversionRate > 0`.
- Avatar background is fixed `bg-blue-600`, not tenant-branded.

**Tabs:**
- URL param is `?tab=entries|redemptions` (default `entries`, omitted from URL when active) — NOT `earn`/`redeem`.
- "Histórico de ganhos" (`entries`): sorted `earnedAt DESC`; active entries show a green "ativo" badge, expired show a grey "expirado" badge at reduced opacity. Each entry with a `bookingId` links to `/dashboard/bookings/{bookingId}` (with a `returnTo` param back to this tab) — this per-entry link was missing from an earlier draft of this screen.
- "Resgates" (`redemptions`): sorted `redeemedAt DESC`; title is `redemption.notes?.trim() || t('redemptionDefaultTitle')`; same per-item booking link when `bookingId` is present.
- "Carregar mais" button appears per-tab when `total > items.length` (no infinite scroll).

## API client

`apps/web/features/loyalty/dashboard-api.ts`:
```typescript
getCustomerLoyaltyEntries(customerId, { page, limit }): Promise<PaginatedLoyaltyEntriesResponse>
// GET /v1/customers/:customerId/loyalty/entries?page=:page&limit=:limit

getCustomerLoyaltyRedemptions(customerId, { page, limit }): Promise<PaginatedLoyaltyRedemptionsResponse>
// GET /v1/customers/:customerId/loyalty/redemptions?page=:page&limit=:limit
```
`apps/web/features/customer/api.ts`:
```typescript
searchCustomers(term?: string, limit?: number): Promise<CustomerSearchListResponse>
// GET /v1/customers?search=:term&limit=:limit
```

## `@ikaro/types` — current shape

`packages/types/src/loyalty.dto.ts` matches the BFF staff-facing loyalty responses used by this page:
- `EnrichedLoyaltyBalanceResponse` exposes `currentPoints`, `nextExpiryDate`, `nextExpiryPoints`, and `conversionRate`
- `PaginatedLoyaltyEntriesResponse` exposes `items[]` with `serviceName`, `points`, `earnedAt`, `expiresAt`, `isActive`, `bookingId` (always a string)
- `PaginatedLoyaltyRedemptionsResponse` exposes `items[]` with `amountDeducted`, `bookingId` (`string | null`), and `notes` (`string | null`)

## Known limitations

- **Entry into this page from booking detail:** UC-003 already shows the customer's balance in the booking detail card, but there's no "Ver histórico completo →" link from there into `/dashboard/loyalty/[customerId]` yet — still an open discoverability gap, not addressed by this story.
- **Manual redemption has no screen, but its client code exists:** `redeemPoints` (`apps/web/features/loyalty/api.ts:18`, `POST /loyalty/redeem`) and `useRedeemPoints` (`hooks/useLoyalty.ts:5`) are built and used by nothing outside specs — dead code until a screen for manual redemption is built (the endpoint is documented as API-only in `docs/USE_CASES.md` UC-146; see `fidelidade.md` open question "Resgate manual sem booking").

## TD57-S15 — feedback pattern on the loyalty screens (drawn 2026-11-04, built 2026-11-04)

The failure states use the shared feedback pattern (`manager/prototypes/feedback-pane/`, `docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane), not their own boxes. These screens have no primary action, so there is no `ActionPane`: every message is a page-level `FeedbackMessage`. Screens: `00c`, `01d`, `01e`; `00`, `00b`, `01`, `01b`, `01c` only gain the card alignment.

| Screen | State | Rule |
|---|---|---|
| `00c` | Customer search fails | Page-level `FeedbackMessage` in a card, title `searchErrorTitle`, body the backend-resolved message, "Tentar novamente" re-runs the debounced search. Replaces the empty state with the search icon. |
| `01d` | "Carregar mais" fails (either tab) | `FeedbackMessage` titled with the backend-resolved message, under "Exibindo X de Y" and above the button, no retry button of its own: "Carregar mais" stays enabled and is the retry. The rows already loaded stay. |
| `01e` | `[customerId]/error.tsx` | Page-level `FeedbackMessage` with `reset()` as the retry. Copy: new keys `dashboard.loyaltyPage.routeErrorTitle` / `routeErrorBody` (the old build read a missing `searchErrorBody` key and showed it raw, and borrowed the search title). |

**Cards:** the search input sits in its own card; the customer header (avatar, name, e-mail) sits in a card; the tabs and both lists sit in one card (as built since M13-S25 — `01` did not draw it before). The balance card is unchanged.

**data-testid:** `page-feedback` (search failure, route error), `load-more-feedback` (load-more failure in either tab).

**Files:** `apps/web/app/dashboard/loyalty/[customerId]/error.tsx`, `CustomerLoyaltyEntriesTab.tsx`, `CustomerLoyaltyRedemptionsTab.tsx`, `LoyaltySearchPage.tsx`, `LoyaltySearchResults.tsx`, `CustomerLoyaltyHeader.tsx`.

| Gap | Status |
|---|---|
| Hand-rolled boxes replaced by `FeedbackMessage` on `00c`, `01d`, `01e`; header and search input in cards | ✅ DONE — TD57-S15 |

## Locked-feature gate (billing, UC-125 — built, `M25-S29`) — not drawn in this journey

When the tenant's plan does not hold `LOYALTY`, the routes `/dashboard/loyalty/**` do not render the screens above: `FeatureGate` renders `LockedFeaturePage` instead (`features/billing/components/FeatureGate.tsx`), the sidebar/bottom-nav item shows `NavLockMark`, and a layout that would read a record for its topbar skips that read (`isShellRouteLocked`, `shells/dashboard/model/dashboard-shell-context.ts:96`). The route-to-feature registry is `shared/lib/billing/feature-registry.ts` (`ROUTE_FEATURES`); the backend (`@RequiresFeature`) is the real enforcement. The locked screens are drawn in `manager/prototypes/billing/` (`03`, `03b`), not here.
