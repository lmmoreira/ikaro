# Ikaro — Engineering Rules: Frontend (apps/web)

> **When to load:** dashboard/admin frontend, hotsite/public frontend work.
> Split from the former single `ENGINEERING_RULES.md` (TD41-S4, 2026-09-23). Summary rules are in `CLAUDE.md §7`.
> **Tags:** agent-process, web

---

## Web — Shared Helpers (`apps/web`)

### Shared format functions belong in `shared/lib/formatting/`

Any function that takes `locale`, `currency`, `timezone`, or `dateFormat` as a parameter belongs in `apps/web/shared/lib/formatting/` — not in a feature-owned folder like `features/booking/` or `features/platform/hotsite/`. The boundary test: *if the function would work identically in the booking flow and the hotsite, it's shared formatting, not domain logic.*

Current `shared/lib/formatting/` inventory:

| File | Exports |
|---|---|
| `format-money.ts` | `formatMoney(amount, locale, currency)`, `formatCurrencySymbol(locale, currency)` |
| `format-duration.ts` | `formatDuration(minutes)` |
| `format-time.ts` | `formatTime`, `formatDate`, `formatDateLong` (an instant, in the tenant zone), `formatCalendarDateLong` (a date-only day, pinned to UTC), `formatMonthYear`, `formatMonthYearRange` (the visible-period label, e.g. "Outubro – Novembro 2026", M18-S11); also `formatCalendarMonthYear` (a calendar month and year from a `Date`); re-exports `DateFormat` from `@ikaro/i18n` |
| `minor-units.ts` | `minorUnitDigits(currency)`, `minorToMajor(amountMinor, currency)` — minor units (cents) to the currency's major amount |
| `date-utils.ts` | `toISODate`, `toISODateInTimezone`, `addDays`, `isSameDay`, `inWindow`, `dayNumber`, `dayCarouselLabel`, `monthMarkerLabel` — pure date math |
| `calendar-day.ts` | `toLocalISODate`, `localDateFromISO`, `utcDateFromISO` — calendar-day conversions without timezone drift |
| `locale-validators.ts` | `isValidTimezone`, `resolveDateFormat` |
| `formatting-context.ts` | `FormattingContext`, `FormattingState` |
| `use-formatting.ts` | `useFormatting()` hook |

### Other shared web helpers

- `apps/web/shared/lib/api/` owns the browser/server BFF transport helpers that multiple features need.
- `apps/web/shared/lib/i18n/` owns the shared Next Intl request helpers and locale resolution logic.
- `apps/web/shared/utils/` owns pure helpers like phone and postal-code formatting, digit/hex helpers, and initials (date math lives in `shared/lib/formatting/date-utils.ts`).
- Feature-specific helpers should live under `apps/web/features/<domain>/...`; shell-specific helpers should live under `apps/web/shells/<surface>/...`.

### `DateFormat` and `TimeFormat` types — use `@ikaro/i18n`

`DateFormat` (`'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD'`) and `TimeFormat` (`'24h' | '12h'`) are exported from `packages/i18n` — they derive from `CountrySpec` which already defines them. Import from there, never redefine locally:

```ts
import type { DateFormat, TimeFormat } from '@ikaro/i18n';
```

### NBSP normalization in `Intl.NumberFormat` output

`Intl.NumberFormat` for currency formatting emits non-breaking spaces that vary by locale:
- `U+00A0` (NBSP) — `pt-BR` between `R$` and the amount; `ru-RU` emits two of them
- `U+202F` (narrow NBSP) — `fr-FR` between digits and currency symbol

A bare `.replace(' ', ' ')` is wrong in two ways: no `g` flag (misses duplicates) and misses `U+202F`. Always use:

```ts
.replace(/[  ]/g, ' ')
```

### `reconstitute()` skips domain validation — guard at the web boundary

`TenantSettings.reconstitute()` (used when loading an entity from the DB) deliberately skips validation to avoid erroring on rows written before a validation rule existed. Any web code that consumes a field loaded via `reconstitute()` — such as `timezone` from the hotsite manifest — must apply a defensive guard before passing the value to a strict API like `Intl.DateTimeFormat`:

```ts
// BAD — trusts that DB row is valid; Intl throws on malformed timezone
const timezone = manifest.localization.timezone;

// GOOD — falls back to 'UTC' if DB value is malformed
const timezone = isValidTimezone(manifest.localization.timezone)
  ? manifest.localization.timezone
  : 'UTC';
```

`isValidTimezone` is in `lib/formatting/locale-validators.ts`. The same pattern applies to any manifest field whose DB-level validity is enforced only by `create()`, not `reconstitute()`.

---


## CSP allowances for a new external UI resource must be scoped to what a fresh document load can carry, not to the one page that uses it

**Content-Security-Policy is a document-response header — the browser only re-reads and re-applies it on a fresh top-level navigation, never on a Next.js client-side (`next/link`) route transition.** A CSP directive computed per-pathname in middleware (`apps/web/proxy.ts`'s `buildContentSecurityPolicy()`) only takes effect for the *document* the browser actually requested fresh; every subsequent client-side navigation inside that same document keeps enforcing whatever CSP came back with it, regardless of what the new pathname's own middleware logic would otherwise compute. Scoping a new external resource's CSP allowance narrowly — "only the one page that uses it" — is correct reasoning for a route the user always reaches via a fresh top-level load, but silently wrong for any route also reachable via client-side navigation from a page whose own CSP doesn't carry the allowance.

**Confirmed live (M20-S15, 2026-08-28):** `needsTurnstileSrc()` allowed `challenges.cloudflare.com` only when the pathname was exactly `/[slug]/lead-form`. The lead-form CTA (`LeadFormModule.tsx`) is a plain `next/link` `<Link>` from the hotsite home page — a soft navigation. A guest who loaded the home page fresh (its CSP excluded Turnstile) and then clicked the CTA kept enforcing the home page's CSP the whole time; the Turnstile script/iframe was silently blocked with no console error a casual check would catch, and the widget hung on "Verificando segurança..." forever. A hard refresh (Ctrl+F5) masked the bug during manual testing by forcing a fresh top-level load straight to `/lead-form`, which does get the correct CSP — every existing E2E spec also used `page.goto()` directly for the same reason, so none of them caught it either.

**Fix — scope the CSP allowance to the same route tree a user could soft-navigate within, not to the one page that actually needs the resource** (mirrors `needsMapsFrameSrc`'s existing tree-wide scoping in the same file):

```ts
// BAD — correct in isolation, wrong once soft navigation is possible from a page with a
// narrower CSP: a guest landing on the hotsite home page (no Turnstile allowance) and then
// clicking into /lead-form via <Link> keeps the home page's CSP the whole time.
function needsTurnstileSrc(pathname: string): boolean {
  return isHotsiteRoute(pathname) && pathname.split('/')[2] === 'lead-form';
}

// GOOD — whichever hotsite page loads fresh already carries a CSP that permits the resource,
// regardless of which page within that tree the user then soft-navigates to.
function needsTurnstileSrc(pathname: string): boolean {
  return isHotsiteRoute(pathname);
}
```

**Before adding CSP support for any new external service reachable from the UI** (a script, an iframe, a `fetch`/`connect-src` target, a font, an image host) — check every page a user could realistically soft-navigate *from* into the page that needs it, not just the page that needs it. If any such entry point's own CSP wouldn't carry the allowance, scope the directive to the whole reachable route subtree instead of the single consuming page. Widening the CSP tree-wide is almost always simpler and lower-risk than trying to force every entry point into a full top-level navigation — per the "mounting complexity" principle (CLAUDE.md §7): reach for the approach that needs no extra machinery, not the one that needs a new safeguard bolted on per entry point.

---


## Hotsite full-page components must explicitly paint `--ba-background`

**`app/[slug]/layout.tsx`'s `applyBranding()` only defines `--ba-*` CSS custom properties on the root element — it never sets an actual `background-color`.** Every existing full-page hotsite view (`/[slug]/login`, `/[slug]/booking`'s `BookingForm`, `InformationCompletionPrompt`, `Unavailable`, `SubmitInfoForm`/`SubmitInfoSuccessView`, the chatbot panel) independently wraps its own content in a `min-h-screen` element that explicitly sets `backgroundColor: 'var(--ba-background)'` — the branding variables are consumed, not inherited as an actual paint. A component that only sets `color: 'var(--ba-text)'` and skips the background falls through to the browser's default white background regardless of the tenant's actual branding.

**Confirmed via live manual testing (M20-S09 PR #433, 2026-08-26):** all 5 lead-form states (skeleton, form, login-required gate, terminal/error card, success) shipped without this, and passed every automated check — type-check, lint, `pnpm architecture-check`, and jsdom-based axe-core accessibility tests (41/41 green) — because none of them compute real rendered color contrast. The bug was invisible in CI and only surfaced when the user tested against a real dark-themed tenant (white `--ba-text`, near-black `--ba-background`): white text on the browser's default white background, completely unreadable, for every one of the 5 states.

**Fix — the established pattern, copy it exactly:**

```tsx
// BAD — text color is branded, but nothing paints an actual background
<div className="mx-auto max-w-2xl px-6 py-12" style={{ color: 'var(--ba-text)' }}>
  ...
</div>

// GOOD — matches every other full-page hotsite view
<main className="min-h-screen" style={{ backgroundColor: 'var(--ba-background)', color: 'var(--ba-text)' }}>
  <div className="mx-auto max-w-2xl px-6 py-12">
    ...
  </div>
</main>
```

A secondary trap in the same incident: a component with a *fixed*, non-branded accent background (e.g. a hardcoded `bg-blue-50` info callout) must pair it with a *fixed* text color (`text-blue-900`), never `--ba-text` — a dark-themed tenant's white text is invisible against a background that never changes with branding. This is the same fixed-bg/fixed-text pairing this codebase's validation/captcha banners already use (`text-red-800` on `bg-red-50`, `text-amber-800` on `bg-amber-50`) — the inconsistency was in the one component that didn't follow its own siblings' pattern.

**Since jsdom-based axe-core cannot catch this class of bug, don't treat a green component-test suite as proof a new full-page view is visually correct — this is exactly the class of defect the Local verification gate (CLAUDE.md §0) exists to catch, and is worth a real-browser check against at least one dark-themed and one light-themed tenant before considering a new public-facing page done.**

---

## The `--ba-*` exception

**A dashboard or account component never reads a `--ba-*` custom property.** The staff dashboard and the customer account (`CustomerShell`) are the fixed SaaS palette, Tailwind and shadcn (`docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § 2). `applyBranding()` defines the variables on a wrapper element, so outside that wrapper they are undefined and a use renders the browser default (a black or transparent element, with no build error: `Topbar.tsx`, `HotsiteAuthBar` and `/switch-tenant` each broke this way). Under `app/[slug]/` the wrapper (`#hotsite-root`) also encloses `my-account`, so the variables are inherited there; the account shell still stays on the fixed palette by design, because a tenant colour would repaint account chrome.

**The exception: a `features/customer` component may read `--ba-*` only if it renders inside a wrapper that applies the tenant's `applyBranding()` styles.** Three files qualify, in two flows, and no other `features/customer` file does:

| Files (`features/customer/components/`) | Flow | Where the variables come from |
|---|---|---|
| `InformationCompletionPrompt.tsx`, `InformationCompletionPhoneField.tsx` | The information-completion prompt, reached from the hotsite | `app/[slug]/layout.tsx` renders the prompt inside `#hotsite-root` |
| `TenantOptionRow.tsx` | The tenant switch (`/switch-tenant`) | `app/switch-tenant/page.tsx` sits outside `[slug]` and wraps `SwitchTenantClient` in its own `applyBranding()` div |

**Where the rule is enforced.** `scripts/pre-pr.sh` check 27 greps every changed file under `shells/dashboard/components/`, `features/*/components/dashboard/` and `features/customer/components/` for `--ba-`, and its `web_dashboard_tsx` filter excludes exactly the three files above by path. `/bad-smell-audit` WEB-10 flags the same pattern in a full audit and reads this section for the same three names. A new tenant-branded customer flow needs three changes in one PR: its wrapper, a row in the table above and its path in that filter; an exception added to the script alone is invisible to the audit and to a reader. A tenant-branded component that draws its own `<input>`, `<textarea>` or `<select>` also needs its path (or its tree) in `rawFormControlExemptPaths` in `apps/web/eslint.config.js`, the one list the raw-control lint rule reads (§ Reuse the repo's UI primitives).

**A surface painted with a tenant colour takes its text and accent from the matching derived token (TD51-S05).** A panel, a field or a card drawn on `--ba-secondary` never leaves its text on an inherited `--ba-text` or on `--ba-primary`: a tenant whose `textColor` is close to its `secondaryColor` then gets text the same colour as its background (the "Mensagem da equipe" box on the submit-info page of the `smassagem` tenant was unreadable this way). `applyBranding()` derives `--ba-secondary-text` (text readable on the secondary colour), `--ba-secondary-accent` (a label or accent) and `--ba-secondary-muted` (an input hint or a secondary line, a softened tint of the text colour that still meets 4.5:1; use it, via `BrandedMutedText`, instead of an `opacity-*` class on text over the secondary colour, because an opacity lowers a colour that was derived to exactly the minimum), and the shared pieces in `shared/components/hotsite/` apply them so a caller never chooses a colour: `BrandedPanel` (a bordered panel with an optional label), `BrandedInput`, `BrandedTextarea` and `BrandedSelect` (a branded form control, TD51-S06: they apply `brandedFieldStyle({ invalid })`, the placeholder class, the red invalid outline and `aria-invalid` from one `invalid` prop, accept only `borderRadius` through `style`, and never remove the focus outline) and `brandedSurfaceStyle` (a row, card or button that is not a panel). A field's **edge** is `--ba-field-border`, derived by `deriveFieldBorder()`: the first of 21 steps from the page colour towards the text colour that reaches 3:1 against both the page and the field's fill (WCAG 1.4.11), falling back to the black and white paths when none does; the secondary colour was almost the page colour on five of six catalogue templates, so a secondary border made the field invisible. The phone prefix next to an input calls `brandedFieldStyle` directly (two copies, below the 3-copy promotion threshold). All four tokens are derived, so a manager gets no new editor field. **CI-enforced**: ESLint `RAW_FORM_CONTROL_SELECTORS` flags a raw `<input>`, `<textarea>` or `<select>` in the branded trees and names the atom (`BrandedInput`, `BrandedTextarea`, `BrandedSelect`); only the exact-path files in `rawFormControlExemptPaths` (the atoms, a file input, a radio or checkbox group, the pill-shaped chat input and the unbranded lead-form controls) keep a native control, and `IntakeQuestionField`, `IntakeAnswersStep` and `IntakeAttendeesList` (`brandedChoiceControlPaths`) may keep a static `checkbox`, `radio`, `file` or `hidden` input but not a text control. The branded trees keep the `<button>` and `<label htmlFor>` allowance (`brandedTreePaths`). The exempt lists become one selector list per file through `exceptionBlocks()`, so no hand-written block can drop a ban. ESLint `SECONDARY_SURFACE_SELECTOR` (`apps/web/eslint.config.js`) flags a literal `backgroundColor`/`background` of `var(--ba-secondary)`, also as a template literal, a conditional or `??` branch, a computed key or a spread object. The files that may write the colour are listed by exact path in `secondarySurfaceExemptPaths` (the shared helper, `module-styles.ts` and the shell files verified to pair it with the derived tokens); a new shell file needs the same check before it is added. **Not covered, by design:** a Tailwind `bg-[var(--ba-secondary)]` class, a colour held in a constant or returned by a function, and `borderColor: 'var(--ba-secondary)'` (a border is decorative and never hides content). `branded-panel-contrast.spec.ts` pins the 4.5:1 text ratios and the 3:1 field-edge ratios for every catalogue template and the adversarial palettes.

---

## UI layer model — where a piece of UI lives, what it may import and what the repo enforces

**`apps/web` is built bottom-up in six layers (atomic design).** Read this before adding any component, hook or folder: a piece placed in the wrong layer is the commonest source of duplicated markup and of dependencies pointing the wrong way.

| Layer | Where | Holds | May import | Enforced by |
|---|---|---|---|---|
| 1. Tokens | `app/globals.css` | role-named colour tokens (`--primary`, `--border`, `--surface-app`, …) | — | `shared/lib/design-tokens/globals-css-tokens.spec.ts`, `hotsite-token-isolation.spec.ts` |
| 2. Primitives (atoms) | `shared/components/ui/` | one control or surface, no domain word in it (`button`, `input`, `badge`, `dialog`, `tabs`) | tokens, other primitives, `shared/lib` | ESLint `no-restricted-imports` (no feature, shell, provider, app or i18n import); raw controls elsewhere are lint errors |
| 3. Composed patterns (molecules) | `shared/components/ui/` too | a frame built only from primitives, repeated 3+ times (`labeled-section`, `empty-state`, `page-header`, `form-action-pane`, `feedback-message`, `filter-chip`, `choice-card`, `list-card`, `initials-avatar`) | primitives | review |
| 4. Feature components (organisms) | `features/<domain>/components/`, grouped by flow (`bookings/detail/`, `bookings/sheets/`, `public/`) | domain-aware screens and sections that compose layers 2–3 | `ui/`, `shared/lib`, their own slice's `model/`, `hooks/`, `api/`; another slice only under the actor-scoped rule (`docs/REPOSITORY_STRUCTURE.md` § Web placement rules) | review |
| 5. Shells (templates) | `shells/dashboard/`, `shells/hotsite/` | chrome and route composition: sidebar, topbar, section shell, the topbar status context; no business policy | features, `ui/` | review |
| 6. Pages | `app/**/page.tsx`, `layout.tsx` | thin: read the route, call a fetcher, render a shell or feature component | anything | E2E only (no unit test beside a page) |

**Logic never sits in a view layer.** `model/` (pure functions, shared types), `hooks/` and `api/` hold state, effects, fetching and mapping; a component renders what they return. A `hooks/` or `model/` file imports nothing from a `components/` directory (ESLint, `shared/components/ui/**` excepted): a type both sides need lives in `model/`, and a value a component owns is passed into the hook as a parameter (`useBookingDetailTopbarSync` takes the topbar handle).

**Where does a new piece go?**

| The piece is… | Put it in |
|---|---|
| a single control with no domain word (a toggle, a field) | `shared/components/ui/`, ported wholesale from the shadcn/Radix reference with a spec (never a one-off inside a feature) |
| a frame built only from primitives that **3 or more** places already draw the same way | `shared/components/ui/` as a composed pattern; migrate the copies in the same change |
| the same, with fewer than 3 copies, or it names a domain type (`Booking`, `Service`) | the feature, in its flow folder; promote it when a third copy appears |
| form values, selection, submit state or an effect | a hook in `features/<domain>/hooks/`; the component renders it. A hook over the 40-line function cap is sub-hooks plus module-level helpers from the start, never an `eslint-disable`. Skeleton: `docs/AGENT_PATTERNS.md` Pattern #26; exemplars: `useServiceDetailsForm`, `useServiceEditSession`, `useAvailabilityCalendarState`, `useBookingSubmitRunner` |
| a fetcher or a response mapper | `features/<domain>/api/` or a BFF mapper (`docs/BFF_ARCHITECTURE.md`); never in a component |
| chrome shared by every screen of a surface | `shells/<surface>/` |
| needed by both the branded hotsite and the dashboard | share `model/` and hooks, write two views (the dashboard never reads `--ba-*`; § The `--ba-*` exception) |
| a customer's or staff's view of another domain's aggregate | the owning domain's slice, with an actor-scoped export name (`.copilot/context.md` §11) |
| route-level logic that needs a test | extract it to `shared/lib/**` or the feature and unit-test it there; `page.tsx` stays thin |

**Rules of thumb that review checks.** Promote at 3 copies, not 1 or 2: an early promotion freezes a guess, a late one leaves drift (TD58 audited `apps/web` and found 32 copies of one input string and 25 of one eyebrow, each spelled slightly differently). A `ui/` primitive uses the semantic tokens, never a raw `gray-*` or a hex literal (§ Reuse the repo's UI primitives); feature components may use the Tailwind palette classes. A screen is one folder per flow, not a flat folder of 60 files.

**What the repo enforces, and what only review catches.**

| Rule | Mechanism |
|---|---|
| a raw `<input>`, `<textarea>`, `<select>`, `<label htmlFor>` or `<button>` outside `ui/` (in the tenant-branded trees only the `<button>` and `<label htmlFor>` allowance holds; a text control is `BrandedInput` / `BrandedTextarea` / `BrandedSelect`) | ESLint `no-restricted-syntax` (the exempt lists are by exact path in `eslint.config.js`, expanded to one selector list per file) |
| a bare `<Input type="number">` (a numeric field with no visible unit), including `type={'number'}`, a template literal and a conditional; a `type` held in a variable or spread is the one shape the selector cannot follow | ESLint `no-restricted-syntax` (`NUMBER_INPUT_SELECTOR`; `ui/number-input.tsx` is exempt by exact path in `numberInputExemptPaths`) |
| a hand-written `role="alert"` / `role="status"`, a hardcoded locale literal, a raw `fetch()`, an `as React.CSSProperties` return | ESLint `no-restricted-syntax` |
| a literal `backgroundColor` / `background` of `var(--ba-secondary)` outside the reviewed files (also as a template literal, a conditional or `??` branch, a computed key); a Tailwind `bg-[var(--ba-secondary)]` class and a colour held in a constant are the shapes it cannot see | ESLint `no-restricted-syntax` (`SECONDARY_SURFACE_SELECTOR`; the exempt files are listed by exact path in `secondarySurfaceExemptPaths`) |
| a `hooks/` or `model/` file importing from a `components/` directory | ESLint `no-restricted-imports` (`features/*/hooks`, `features/*/model`, `shells/*/model`); a dynamic `import()` is not covered |
| function and file size (40 lines for a `.ts` function, 200 for a `.tsx`, 300 per file) | ESLint `max-lines-per-function`, `max-lines` |
| a token without its `--color-*` alias; the hotsite reading dashboard tokens | `globals-css-tokens.spec.ts`, `hotsite-token-isolation.spec.ts` |
| a `--ba-*` variable in a dashboard or account component | `scripts/pre-pr.sh` check 27 and `/bad-smell-audit` WEB-10 (not ESLint) |
| a `shared/components/ui/**` file importing from `features/`, `shells/`, `providers/`, `app/` or `i18n/` (alias or relative; a spec may) | ESLint `no-restricted-imports` in `apps/web/eslint.config.js`; pinned by `shared/lib/eslint/ui-layer-imports.eslint.spec.ts`. A dynamic `import()` is not covered. `shared/components/hotsite/**` and `shared/lib/**` are outside it |
| **not enforced, review only:** the 3-copies promotion threshold; one folder per flow; keeping a page thin; a state-heavy component being split into a hook | — |

**Known reach-ups, not a licence to add more.** The dashboard shell hands services to features: `topbar-status-context` (imported by about 40 files outside `shells/`, in `features/customer/components/my-account`, `features/booking` and a few other slices), `mobile-action-bar` and `WeekNav`, and `shells/` imports from `features` slices too (`platform/hotsite`, `billing`'s `FeatureGate` and `talk-to-us`, `auth`, `booking`, `staff`). Two `shared/lib` files import from a feature (`i18n/resolve-locale.ts` → `platform/api.server`, `api/bff-server.ts` → `auth/session-cookie`). Each is a deliberate seam; a new one needs the same reason written next to it.

## Reuse the repo's UI primitives — never hand-roll a control that already exists

**The component catalog is the first place to look.** `apps/web/design-system/catalog/entries/` holds one entry per catalogued primitive (intent, usage rules, variants, states, what was checked for accessibility, deviations); `pnpm design-system:catalog` shows them. A `ui/` primitive draws semantic tokens only, never a raw palette class (`bg-red-50`) or a hex literal; a primitive whose entry exists changes its entry and regenerates its HTML (`pnpm design-system:catalog-html`) in the same PR. → `docs/DESIGN_SYSTEM.md` § 15

**Traps the catalog's browser checks found in `ui/` primitives (the checks run locally, CI does not enforce them: `pnpm design-system:catalog:check`).**
- A focus style uses `focus-visible:outline-hidden`, never `outline-none`: only the former keeps a transparent outline that forced-colors mode paints, so `outline-none` leaves a keyboard user with no focus indicator there.
- A modal returns focus to the control that opened it when it closes, including one opened from state and not from a trigger: use `shared/lib/dialog/use-opener-focus-return.ts` and do not hand-roll it.
- Footer buttons are stacked in DOM order on phones (`flex flex-col gap-2 sm:flex-row sm:justify-end`), so Tab order equals reading order; never reverse the visual order with `flex-col-reverse` or `order-*`.
- The generated HTML under `design-system/catalog/` is never edited by hand: change the component or its story and regenerate; a spec fails on drift.
- A new `ui/` or `hotsite/` component ships its story and entry in the same PR, and a change to a catalogued one changes its entry or stories file: the `catalog-coverage` detector fails the push otherwise. The components that have no entry yet are the rows of `packages/architecture-check/catalog-coverage-baseline.json`; the story that catalogues one deletes its row (the file only shrinks, never gains a row).

**Before writing any interactive control (a calendar, a date or time picker, a select, a popover, a dialog, a switch, a badge, a card), list `apps/web/shared/components/ui/` and grep the app for an existing usage — and build on that.** Writing the control from raw HTML or Tailwind (a hand-built month grid, a bare `<input type="date">`, a homemade popover or modal, a `<div>` styled as a button) when a primitive already exists is a defect, whatever the story's prototype looks like: the prototype shows the *result*, the repo already knows how to build it. A hand-rolled control also forfeits what the primitive carries for free — keyboard handling, focus management, WCAG 2.1 AA, the fixed shadcn palette, and a layout that has already been verified in a real browser (jsdom cannot catch broken layout or hit-testing, which is how M18-S01's calendar shipped three bugs).

**A screen of a type that already exists is copied from the built component, not from a prototype.** A prototype can be stale (the list prototypes drew the filter chips above the card while `ResourceListPage` has them inside it, and M26-S42 shipped that mistake). Open the nearest built sibling first, then the prototype; when they differ the code wins and the prototype is corrected. In Tailwind 4 a bare `border` or `divide-y` is drawn in the text colour (black). Inside the dashboard shell the default border colour is the design token (`globals.css`, `[data-slot='dashboard-shell']`), but name `border-border` / `divide-border` anyway, and outside the dashboard it is required.

**Before a screen is drawn, built or reviewed, its type is named and its sibling is opened (the checkpoint every command repeats).** Name the type (list, detail, form with an action pane, confirmation, dialog), open the built sibling of that type and the primitives of the inventory below, and write down which `ui/` components and which layout (where the filters sit, what a row is made of, where the action pane sits) the screen reuses. A screen that needs a layout no primitive draws is a decision for the user, never a quiet new layout, and the repo's promotion rule applies (§ UI layer model: a frame that 3 or more places draw the same way becomes a `ui/` component and the copies migrate in the same change; at the second use, copy the first one's structure exactly so the third can be promoted without a redesign). `/prototype`, `/story-discovery` (4k), `/implement-story` and `/pre-pr` each carry this checkpoint.

**A prop that decides what a user sees has no default, and a gate repeated in several layouts takes the same shell props.** `DashboardShell`'s `operational` and `isPlatformOwner` are required: three layouts passed one and forgot the other, and the owner section then vanished on those routes with no type error. A default hides the omission; a required prop makes `tsc` list every caller.

**A preview-then-apply form stores the exact request it previewed, locks its fields while the preview is pending, and applies the stored request, never the live form values.** The user's confirmation is of what the preview showed. Applying `values` re-read at click time lets an edit made between the two (or a response that arrives late) change what is saved. Pin it with a test that edits a field after the preview and asserts the applied request is the previewed one.

**A deadline the copy promises in a zone is read in that zone by every place that saves, checks or shows it.** The grace deadline is "the end of the day in Brasília": the day picker, the minimum day, the saved instant, the account row and the success message each converted it with the owner tenant's own zone, and Codex found one more place each round (four rounds). Put the zone in one named constant (`GRACE_TIMEZONE`), grep every formatter call that touches the value before pushing, and test with an owner zone that differs from the promised one (Pacific/Auckland: its date is a day ahead of Brasília's). A calendar day (`YYYY-MM-DD`) is formatted pinned to `UTC`; an instant is formatted in the zone the copy names.

**The inventory (account and dashboard shells — Tailwind + shadcn; hotsite pages have their own `--ba-*` building blocks, see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`):**

| Need | Use | A real usage to copy |
|---|---|---|
| A day (single or range) | `ui/calendar` inside `ui/popover` | `LeadFormDateRangeControl`, `ScheduleDateTimeRangeSheet`, `AvailabilityAlertPickers` |
| A time of day | `ui/time-picker` | `AvailabilityAlertPickers`, `ResourceWorkingHoursEditor` |
| A choice from a list | `ui/select`, or `ui/pill-select` for a few short options | `TimeSelectField`, `BrandingTab` |
| An on/off setting | `ui/switch-field` | `ResourceWorkingHoursEditor`, `LayoutTab` |
| A confirm / destructive prompt | `ui/alert-dialog` (or a dedicated confirmation page where the journey says so) | `DiscardChangesDialog` (when it asks and the labels: § Form actions and unsaved changes) |
| A modal that holds a form or read-only content and closes on Escape or a backdrop click | `ui/dialog` (Radix; mounted by the caller only while open, `open` + `onOpenChange`; it has **no** built-in close "X", so compose `DialogClose` with a translated label; a popover opened inside it must portal into the dialog's content element, since a modal leaves the rest inert). Never a native `<dialog>` with a hand-written focus trap | `BookingActionSheetShell` (booking's bottom-sheet molecule, used by every action sheet), `IntakeVersionModal` |
| Tabs (a tab bar or a small mode switch, with its panels) | `ui/tabs` (Radix; `TabsList variant="underline"` for a page's tab bar, `"segmented"` for a small mode switch; roving focus, arrow keys, Home/End come with it). Every tab controls a real `role="tabpanel"`: wrap each branch of a conditional block in `TabsContent` (it unmounts the inactive panel unless `forceMount`, which also needs the panel hidden), never a `role="tab"` with nothing behind it. A panel that is its own component and owns its `role="tabpanel"` and id keeps the `TabsTrigger` `id` / `aria-controls` overrides, and sets `aria-controls` only while that panel is the mounted one | `HotsiteEditorMainView`, `CustomerChooserStep` (`segmented`, one `TabsContent` per mode), `ServiceEditTabBar` (panels in their own components) |
| Single-line text or other native text-like input (not a number) | `ui/input` (same look as `ui/textarea`; `className` overrides the default `w-full`; `aria-invalid` paints the red border and background, callers still add `FIELD_INVALID_CLASS` for the ring) | `ConfigTextField`, `SettingsFormFields` |
| A number the user types (a duration, a count, points, a percentage, an amount of money) | `ui/number-input` (`NumberInput`: an `Input` with `type="number"` and the unit drawn inside the field; `unit` is a required, already-translated string, `unitPosition="prefix"` puts a currency symbol before the number; `wrapperClassName` sets the width of the whole field, `className` styles the `<input>`; it hides the browser spin buttons, which would sit under the unit). A bare `<Input type="number">` fails lint (`NUMBER_INPUT_SELECTOR`, TD51-S3). New units live in `common.units` (`minutes`, `hours`, `days`, `points`, `people`, `spots`, …); the settings page keeps its own `*Suffix` keys, so min, horas and dias exist in both places on purpose; the label no longer carries it ("Duração mínima", not "Duração mínima (minutos)"). A tenant-branded tree (`features/booking/components/public/**`) cannot use it (`--ba-*`): it keeps its raw `<input>` and draws its own branded unit | `ServiceBufferAfterMinutesField`, `PolicyNumberField`, `SuffixNumberField` (`SettingsFormFields`); branded: `IntakeAnswersStep` |
| The label of a field | `ui/label` (`htmlFor` association; carries the shared `mb-1.5 block text-sm font-semibold text-gray-900` look). A caption above a `Textarea` is `<div><Label htmlFor={id}>…</Label><Textarea id={id} /></div>` with `useId()`, never a `<label>` wrapping a styled `<span>` | `ConfigTextField`, `AboutConfigPanel`, `SettingsFormFields` |
| A list of rows in a card, with the filter chips inside the card, above the rows (Resources, Services, Team, Accounts, Prices) | `ui/list-card`: `ListCard` (the card; its `header` slot holds the filter chips inside the card, bordered), `ListCardRows` (`as="ul"` when each row is an `li`; the one place that writes `divide-y divide-border`) and `ListCardMessage` (the empty text). Never a hand-written `divide-y`, and never the chips in a row above the card | `ResourceListPage`, `PlatformAccountsPage` |
| A round avatar with a name's initials in a row (only where the row design has an avatar; the Resources rows have none) | `ui/initials-avatar` (`InitialsAvatar`; `avatarToneAt(index)` cycles the five tones, a fixed `tone` when the colour means something, as the price rows' feature colour) | `AccountRow`, `PriceRow`, `MemberRow` |
| A tick box | `ui/checkbox` (a native `<input type="checkbox">`, found by `getByRole('checkbox')`) | `LeadFormSortableQuestion` |
| A radio button | `ui/radio` (a native `<input type="radio">`, found by `getByRole('radio')`; a radio drawn as a clickable card keeps its own wrapping `<label>`) | `ReassignSheet`, `NewBookingIntakeStep` |
| A native dropdown that must stay a real `<select>` (specs drive it with `selectOptions`, the value can be empty, or the mobile picker is wanted) | `ui/native-select` (shadcn's `NativeSelect`: a width goes on `wrapperClassName`, `className` styles the `<select>`); Radix `ui/select` stays for custom pickers | `SettingsFormFields` (`SelectField`), `SettingsHoursSection` |
| A file picker | `ui/file-input` (a native `<input type="file">`, `sr-only`; the visible control is a label), or `ui/file-dropzone` for the dashed "click to add" card (takes translated `title`/`hint`, an optional `preview`, an `invalid` flag; every other prop goes to the hidden input) | `SingleImageUploadField`, `AfterServicePhotoUpload`, `CustomerPhotoUpload` (`FileDropzone`); `GalleryImageManager` (`FileInput`) |
| Multi-line text | `ui/textarea` | `ManifestTab`, `AboutConfigPanel` |
| A short inline notice (info, warning or neutral) that is not a form's result message | `ui/notice` (`variant`: `info`, `warning`, `neutral`); a form's or action's result is `FeedbackMessage`, never a `Notice` |
| A status or count chip | `ui/badge`; a chip with a fixed meaning uses a tone variant (`neutral`, `info`, `success`, `warning`, all borderless) and `size="sm"` for the compact text; a chip whose colour comes from data (a status or type class map) keeps passing its own `className` | `Topbar`, `LoyaltySearchResults`; tones: `BookingParticipantsCard`, `BookingCard` |
| The uppercase eyebrow above a group of fields or cards | `ui/section-label` (`as` picks the element, default `p`; `tone="info"` is the blue form; margins stay with the caller through `className`) | `BookingDetailSection`, `MarkCompleteSummaryCard` |
| A block of a dashboard screen under its uppercase label (a card, a list, a photo grid) | `ui/labeled-section` (renders the `<section>`, the `SectionLabel` and the `mb-2` gap; the caller composes the content below it, usually a `Card`, so there are no card props; `testId`, `labelTestId` and `className` are the only options; a block where the label shares a row with a badge or action, or whose gap is not 0.5rem, stays hand-written) | `BookingStatusHistory`, `MarkCompleteSummaryCard`; with a note and divided rows: `BookingDetailSection` |
| An empty list: icon, title, body and an optional call to action | `ui/empty-state` (takes already-translated strings and an icon node; the action is a slot, so the caller owns its link and `data-testid`; the card keeps its own `<section>`, it does not compose `Card`) | `BookingEmptyState`, `RecurringScheduleList` |
| The header of a dashboard or account page: an optional eyebrow, the `h1`, an optional description and an optional actions slot (a badge, a menu) | `ui/page-header` (takes already-translated strings; the title is always the page's `h1`, the eyebrow is drawn by `SectionLabel`; it draws no card chrome, so a title shown inside a `Card` puts it inside the card, and `className="items-center"` centres the actions on a one-line title. It is not the topbar title, which stays in its provider, and a branded public or auth page keeps its own heading. A page with no container component: page widths are the shell's, and a second `PageContainer` was rejected until a third consumer needs one). The raw `<h1>`s that remain are legitimate and need no migration: the topbar title (`Topbar`), the staff login, the auth error and not-found pages, the schedule day header and the screen-reader-only heading of the recurring-schedule result. | `BookingsList`, `RecurringScheduleDetail` (description and badge), `NewRecurringScheduleForm` (eyebrow) |
| A grouped surface | `ui/card`, `ui/section-card` | `CustomerLoyaltyPage`, `BrandingTab` |
| A save, submit or action result (error or success), or a page-level load failure | `ui/feedback-message`; in a screen with a primary action also `ui/action-pane` and `shared/lib/feedback/use-form-feedback`; a field's own message is `ui/field-feedback` — never a new `role="alert"` box (§ A form's error or success message lives in the action pane) | `NewBookingServicesStep` (`FeedbackMessage`); `ResourceCreateForm`, `InviteForm` (`ActionPane` through `FormActionPane`) |
| The save and cancel buttons of a create or edit form (desktop pane, mobile bar, message under the buttons; the labels and what the pane may hold: § Form actions and unsaved changes) | `ui/form-action-pane` | `ResourceCreateForm`, `InviteForm`, `StaffDetailPage` |
| A button | `ui/button`; a secondary action beside a primary one on an action rail is `variant="surface"`, a destructive one that has to stand out from the neutral rail (rejecting a recurring-schedule request beside approve) is `variant="destructive-outline"`, while a neutral triage action on the booking action panel (reject, request info, cancel) stays `surface`; a text action inside a row or a paragraph ("Remover", "Ativar", "Selecionar todos") is `variant="link" size="inline"`, red is `link-destructive` and gray is `link-muted`; an icon-only action is `size="icon"` (36px) or `icon-sm` (32px) with `variant="ghost-muted"` or `outline`; add width with `className`, never re-spell the colours. A raw `<button>` outside `ui/` fails lint (`RAW_BUTTON_SELECTOR`, TD58-S13): a genuinely bespoke control (a full-width option row, a week cell, a nav item) is added to `rawButtonExemptPaths` in `apps/web/eslint.config.js` by exact path, with the reason | `DiscardChangesDialog`; variants: `BookingActionPanel`, `RecurringApprovalActions`; text links and icons: `MemberRow`, `IntakeQuestionCard` |
| A filter row on a list screen: rounded chips, one applied, each showing a count ("Todos (12)") | `ui/filter-chip` (`selected` drives `aria-pressed` and the filled look, so it is a toggle button, not a radio; everything else is a plain button prop). A choice inside a form, with a label and group semantics, is `ui/pill-select` / `ui/pill-multi-select` instead | `ResourceListPage`, `ServiceListPage`, `TeamListPage` |
| One of a few mutually exclusive options drawn as a bordered card with a title and a hint (a booking model, a resource mode, a role) | `ui/choice-card` (`selected` drives `aria-pressed` and the blue look; a toggle button, found by its test id; `className` adds padding or alignment). A radio drawn as a card is `ui/radio` | `ServiceCreatePage`, `ServiceResourceModePicker`, `RoleOption` |
| The grip a sortable row is dragged by | `ui/drag-handle` (`label` is the translated accessible name; spread `@dnd-kit`'s `attributes` and `listeners` onto it; the six-dot icon is the default child) | `LayoutTab`, `LeadFormSortableQuestion`, `NavigationItemRow` |
| The mobile create action of a list screen (a round "+" floating above the bottom nav; desktop uses the topbar) | `ui/floating-create-button` | `ResourceListPage`, `ServiceListPage`, `TeamListPage` |
| A user's avatar | `ui/avatar` | `Topbar`, `Sidebar` |
| A searchable list inside a popover | `ui/command` | `ui/font-picker` |
| Several choices from a few short options | `ui/pill-multi-select` | `RecurringScheduleFields` |
| A colour or font choice | `ui/color-picker`, `ui/font-picker` | `BrandingColorsSection`, `BrandingTab` |
| A weekday-with-hours row | `ui/week-day-row` | `ResourceWorkingHoursEditor`, `SettingsHoursSection` |
| A booking date + time-slot picker (a day strip, then the day's slots) | `AvailabilityCarousel` + `SlotPicker` (`features/booking/components/public/`) with `variant="dashboard"` in the account and dashboard shells (`hotsite` is the tenant-branded look, never used there) | `RescheduleBookingPage` |

Treat this table as a starting point, not the full list — `ls apps/web/shared/components/ui/` is the source of truth, and a feature-level component (a shared form field, a date helper in `shared/lib/formatting/`) may already do the job.

**Procedure:**
1. For each control the UI needs, name the existing primitive and one real usage *before* writing it (a story's discovery records this — `/story-discovery` § 4s).
2. If a primitive exists, compose it. Swap only colours/branding, never the structural classes.
3. If none exists, say so explicitly, then fetch the library's or shadcn's current reference source and port it wholesale (`docs/ANTI_PATTERNS.md`, the "reconstructed from memory" row; the M21-S04 hand-rolled toggle that duplicated `SwitchField` is the same defect), add it under `shared/components/ui/` with its spec so the next story reuses it — never a one-off inside a feature.
4. A deliberate deviation (the primitive cannot do what the story needs) is recorded in the story with the reason; it is never silent.

**Form-field conventions that go with the primitives:**
- A raw `<input>` (except `type="hidden"`), `<textarea>`, `<select>` or `<label htmlFor>` outside `shared/components/ui/` is a lint error (ESLint `RAW_FORM_CONTROL_SELECTORS`; the exempt list is `rawFormControlExemptPaths` in `apps/web/eslint.config.js`). In the tenant-branded trees the text controls are `BrandedInput`, `BrandedTextarea` and `BrandedSelect`; only the exact-path files in that list keep a native control, and the trees keep the `<button>` and `<label htmlFor>` allowance. A `<label>` that wraps its control and has no `htmlFor` is allowed. A label drawn as a button for a hidden file input is the one case that keeps its `htmlFor`, with an inline disable that says so (`GalleryImageManager`).
- `ui/label` always takes `htmlFor` with the control's `id`; a `Label` with no matching control leaves the field unnamed for screen readers. A group of radios or checkboxes is a `<fieldset>` with a `<legend>` (a legend cannot be a `<label>`), and a wrapping `<label>` with a caption `<span>` around its control stays hand-written.
- Pass only the *differences* in `className` on `ui/input`, `ui/textarea` and `ui/native-select` (a width, a height, a state colour). Re-spelling the border, padding and focus string forks the look again.
- A `ui/` primitive's colours are the semantic tokens of `app/globals.css` (`bg-background`, `border-input`, `text-foreground`, `bg-primary`, `focus:ring-ring`, `text-subtle-foreground`, `border-border-strong`, `bg-destructive-tint`, …), never a raw `gray-*`/`blue-*`/`red-*` class or a hex literal; the token roles and the `@theme inline` alias trap are in `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § 3. The tenant hotsite tree never reads them.
- A `<select>` that must stay a real native select (specs drive it with `selectOptions`, or its value can be empty) is `ui/native-select`; Radix `ui/select` does not accept `value=""` and cannot be driven that way.

**A form that two shells both need — extract the fields, keep the shells.** The logic layer (`features/<domain>/model/`, hooks) is always shared. The *view* is duplicated per shell only when one of the two paints tenant `--ba-*` branding (the public booking steps vs `dashboard/bookings/new-booking/NewBooking*Step.tsx`), because the dashboard must never read it. When both shells are unbranded Tailwind/shadcn (the customer account and the dashboard), extract the fields card and its generic parts into the owning domain slice and let each shell keep its own title, action pane, help text, result and empty state; the shared field copy lives in a neutral i18n namespace, not under one shell's. Copying the form is the defect there. The existing specs of the first shell must pass unchanged after the move. (M23-S19, 2026-10-16: the customer's recurring-reservation form and the staff form.)

---

## A dashboard page's status or type badge is a `TopbarStatusBadge` the page renders, never a chip in its body

A detail, create or edit page shows what it is about (a booking's status, a service's Ativo/Inativo, a team member's role, a resource's type, a recurring request's status, a subscription's state) as one badge at the right of the dashboard topbar. The page renders `TopbarStatusBadge` (`shells/dashboard/components/TopbarStatusBadge.tsx`) with a label it has already translated and a `BadgeTone`; the component portals a `Badge` into the slot `Topbar` registers in `topbar-status-context`. The badge is part of the page's own tree, so it appears with the page and leaves with it: nothing sets it, nothing clears it, and the layout seeds nothing. The shell knows no feature's vocabulary.

**To add one:**
1. A small component in the feature (`<Thing>TopbarBadge`, beside its siblings: `BookingTopbarBadge`, `ServiceTopbarBadge`, `StaffRoleTopbarBadge`, `RecurringTopbarBadge`, `ResourceTopbarBadge`) owns the label key and the tone, looked up in a typed `Record` rather than branched on (Sonar S2301 flags a boolean that picks behaviour). Its own `.spec.tsx` covers every value in both locales.
2. The page renders it once, passing the value the page *owns*: if the form can change that value (a type picker, an active toggle), pass the local state, not the saved record, or the badge shows the old value while the form saves the new one.
3. A tone that does not exist is a new `ui/badge` variant (tinted, borderless), with a case in `badge.spec.tsx`; a status that already has colours elsewhere gets a `*_TONE` map pinned to the old class map by a spec (`BOOKING_STATUS_TONE`).

**Traps:**
- **Render it in every return branch** of the page (loading, success, form). A badge returned from only the main branch vanishes in the success state.
- **No `className`, no body chip.** A status chip drawn in the page body (the recurring page's was) is the divergence this pattern removes; the size and shape live once in `TopbarStatusBadge`.
- **Never push it into context from an effect** (a set-on-mount/clear-on-unmount hook, or a layout seed). That was the first design of TD74-S00 and needed a mounted-ref guard, ordering care and extra server reads to avoid a stale or late badge; the portal needs none of them.
- **A spec must give the page a slot.** Without a provider and a registered node the component draws nothing. Mock `@/shells/dashboard/components/topbar-status-context` to return `{ badgeSlot }` (a `document.createElement('div')`) and assert with `expectTopbarBadge` from `shells/dashboard/components/topbar-status-badge.fixture.ts`; the label alone does not prove the tone.
- **A page that renders inside another badged page opts out** (`showTopbarBadge={false}` on `RescheduleBookingPage`), or two badges compete for the one slot.
- **An E2E that clicks the back link right after `goto` can lose the click:** the link is replaced by the unsaved-changes guard's button on hydration. Wait for the badge (`header` → `topbar-status-badge`) first.
- On a direct load the badge appears just after hydration, not in the first paint; that is the accepted cost of having no server seed.

The customer topbar has its own provider (`customer-topbar-status-context`) and is outside this pattern.

---

## A form's error or success message lives in the action pane, never at the bottom of the form

Every dashboard and customer-account screen reports a save, submit or action result through one shared pattern (TD57). Inline only — no toast, no new dependency. Build it from `ui/feedback-message`, `ui/action-pane`, `ui/field-feedback` and `shared/lib/feedback/use-form-feedback`; never draw a new `role="alert"` box. Reference: `journeys/manager/prototypes/feedback-pane/`.

| Surface | Rule |
|---|---|
| **Form with a primary action** | The form-level error and success render in a second card **below the buttons card, inside `ActionPane`**. On desktop the pane is `lg:sticky lg:top-6`, so the message follows the scroll. On mobile the fixed bottom bar renders it above the buttons, `max-height` about 6.5rem with scroll. The card exists only while there is a message. |
| **Roles** | Error `role="alert"`, success `<output>` (its implicit `status` role; SonarCloud S6819 rejects `role="status"` on a `<div>`). `FeedbackMessage` chooses both. Success persists until the next edit: the panel calls `clear()` from its `patch()`; no auto-fade. |
| **Field level** | The offending input gets `aria-invalid` and `aria-describedby` (`fieldProps(name)`), the `FIELD_INVALID_CLASS` outline, and a `FieldFeedback` under it (`id={fieldErrorId(name)}`). The first invalid field is scrolled to (`block: 'center'`) and focused. The error comes from the server (`setFromApiError(err, locale)` reads `ProblemDetail.field`) or from client validation (`setFieldErrors({ name: message })`). A `field` the form never registered leaves only the form-level message. |
| **An action's failure vs a state of the booking** | A failure of the action the user just took (approve, reject, cancel, complete, reschedule, a no-show or correction that failed on the network) is a pane message with its retry. A *state* the booking is now in (the no-show `409` "already closed", an approved or cancelled result banner, a hold banner, the "precisa de decisão" notice) is page content: a banner, never `role="alert"`, pinned by a test. A sheet's own validation message stays in the sheet. |
| **Row action in a list** | When the action changes a status the row already shows (activate, deactivate, approve), the changed badge or button *is* the confirmation: no success text. An action with no visible change (resend invite) gets a short `FeedbackMessage size="inline"` beside the button. A failure shows the backend-resolved message inline beside the row, never a fixed string. |
| **Page level** | A load failure or a route `error.tsx` is a page-level `FeedbackMessage` with `onRetry`. Never exempt. |
| **Alignment and cards** | Every tab or section body starts with a card level with the pane's card; intro text lives *inside* that card (the cards that carry intro text take an optional `intro` prop (`PolicyDurationPricingCard`, `IntakeQuestionsCard`; `ui/card` and `ui/section-card` have none)); only the tab bar sits above the grid. Every control sits inside a card: no loose label, input, button or filter chip on the page background, including below the last card (a list screen's filter chips sit inside the list card). A floating action button is the one exemption: it is `position: fixed`, overlays the viewport instead of sitting on the page background, and cannot live in a card (the mobile create action of a list screen, `ui/floating-create-button`). Card headings use `text-sm font-semibold`; do not mix in `SectionCard`'s larger title on a page of plain `Card`s. |
| **Public hotsite** | `FeedbackMessage` reads no `--ba-*`, so it is dashboard and account only. The public hotsite uses `shared/components/hotsite/branded-feedback-message` (with `BrandedFieldFeedback` and `BRANDED_FIELD_INVALID_CLASS`): no `ActionPane`, the message sits under the submit button. Only `--ba-radius`, `--ba-body-font` and `--ba-heading-font` are branded; the colours are a fixed semantic pair painted on the box's own white surface, with an accent bar and a fixed dark 1px ring (so the white surface or the ring stands out by at least 3:1 on any tenant background), **never** `--ba-text`, `--ba-background` or a tenant colour (a tenant colour equal to the message colour would make the box vanish). Every public hotsite form and step uses it (TD57-S16 removed `ErrorAlert`); a form that can receive a backend `field` routes it through `useFormFeedback` and marks the input with `BRANDED_FIELD_INVALID_CLASS`, `aria-invalid` and `aria-describedby`. A component with a `dashboard` and a `hotsite` look (`PickerLoadError`) picks `FeedbackMessage` or the branded message by its `variant`; it never reads both skins in one markup. |

The skeleton (hook, field marking, `ActionPane` with desktop and mobile actions): `docs/AGENT_PATTERNS.md` Pattern #25.

- `ActionPane` takes `actions` for the desktop card and an optional `mobileActions` for the bar (default: the same node; pass `null` for no bar). Desktop and mobile each render the controls, so give the two copies different `data-testid`s and scope an E2E click to `action-pane-desktop` (`docs/ENGINEERING_RULES_TESTING.md` § On a customer account or dashboard detail page every action exists twice).
- The mobile bar sits at `bottom-0` by default. A screen shown above the dashboard `BottomNav` passes `mobileOffsetClassName={MOBILE_ACTION_BAR_CLEARANCE_CLASS}` (`shells/dashboard/utils/mobile-action-bar.ts`); `shared/` imports nothing from `shells/`, so the caller supplies it.
- `registerField` takes any `HTMLElement`. A control that forwards no ref (`color-picker`, `pill-multi-select`, `time-picker`) attaches it to its wrapper; focus falls to the first focusable descendant.
- A spec that exercises `focusFirstInvalid` stubs `HTMLElement.prototype.scrollIntoView` (jsdom has none) with `Object.defineProperty`, and asserts `{ block: 'center' }` (§ `scrollIntoView({ block: 'start' })` in `docs/ENGINEERING_RULES_TESTING.md`).
- A new `FeedbackMessage` title that comes from an API error goes through `resolveApiErrorFeedback` / `resolveErrorMessageFromApiError`; never render `error.message` from the backend.
- **A field-level message has no `role` — by design, always.** `FieldFeedback` and `BrandedFieldFeedback` render without `role="alert"` (TD57 Story 1, § 3a); the form-level `FeedbackMessage` / `BrandedFeedbackMessage` is the one `role="alert"` box. A field message reaches assistive technology through `aria-invalid` + `aria-describedby`, with focus moved to the first invalid input, and a `role="alert"` on each would fire several announcements beside the form-level one. A review finding asking for `role="alert"` on field messages is answered with this rule (TD57-S16 round 4). A message about a button group or picker with no single input (the availability-alert weekday pills and date and time pickers) is linked the same way: the group is a `<fieldset>` with a `<legend>` (SonarCloud S6819 rejects `role="group"` on a `<div>`) and takes `aria-describedby` pointing at the message. A form that validates on submit must announce the refusal some other way than a field role: focus moves to the first invalid input (`useFormFeedback.setFieldErrors`), or, when the invalid things are groups, a form-level `BrandedFeedbackMessage` under the buttons (`focusOnMount`, `key` bumped per refused submit so the same errors are announced again). Check this before removing a role from a field message: a failed validation that sets state and moves nothing is silent to a screen reader.
- **A hand-written `role="alert"` or `role="status"` is a lint error** (TD57-S05, ESLint `FEEDBACK_ROLE_SELECTOR`). Only `feedback-message.tsx` and `branded-feedback-message.tsx` may write the role; every other message uses the shared components above. The rule keys on the role attribute and its bypass shapes only: a role-less red box and `<output>` are not covered (`docs/ANTI_PATTERNS.md`), so a review still checks that a new message goes through `FeedbackMessage` / `BrandedFeedbackMessage`.
- **A hand-drawn red field message is a lint error too, by a naming heuristic** (TD57-S17, ESLint `FEEDBACK_FIELD_MESSAGE_SELECTOR`): a `text-red-*` class and a `data-testid` naming an error (`error` or `invalid`) on the same element or props object. A red class alone is not a usable signal (page banners, the required `*` marker, destructive links, status badges and error icons all use it; 41 elements in `apps/web` at TD57-S17, 7 of them field messages), and the pair matched exactly those 7 with no file allowlist. It is a heuristic, not proof: a field message with no `data-testid`, or one named otherwise, passes the rule, so a review still checks that every message under an input is a `FieldFeedback` / `BrandedFieldFeedback` with an `id` that the input points at with `aria-invalid` + `aria-describedby`. A message that is a **live hint**, not a submit result (a blank intake label, fewer than two legs, a lead-form question with fewer than two options), needs no focus move and no role: the control it describes carries `aria-describedby`, so a screen reader reads it on focus, and the action it blocks (Save, Publish) is already disabled.
- **A message that must name a value** (a business limit the request exceeded) takes it from the problem's `params`: the backend error carries `params`, its mapper forwards them, `errors.json` holds the `{placeholder}` and `resolveApiErrorFeedback` interpolates them. Never read the backend `detail` to build the text.
- **A panel that does not own the action pane** (the service edit tabs register their Save with the page) passes its feedback up with the action: `useRegisterTabAction(onActionChange, { …, feedback })` (Billing keeps its own copy in `features/billing/model/billing-tab-action.ts`, to be promoted when a third panel needs it) where `feedback` comes from `useTabFeedback(form)` (`features/booking/components/dashboard/services/service-tab-action.ts`). It is memoized on the message strings, so a re-render never re-registers an unchanged message.
- **A handler that is not the submit never goes through `feedback.edit` or `setFieldErrors`.** `edit` closes every message and field error; `setFieldErrors` queues a focus on the first invalid field. A blur that calls either erases what a submit just showed (the submit moves focus off the field, the field blurs, the blur clears the errors) or traps focus on the field. A blur that proposes a value sets that value only; a blur that checks a value keeps its own state and renders its message under the field with `aria-invalid` and `aria-describedby` set by hand, without touching `fieldErrors`; the submit still validates everything (M26-S33: the address proposal and the CPF/CNPJ check).

## Form actions and unsaved changes — one label says what happens to the screen and to the edits

Every dashboard and customer-account screen with a primary action names its secondary button, and treats unsaved edits, by one rule (TD75). The label is not a taste call: it tells the user whether they leave, whether they keep their edits, or whether they reset in place. The rows below come from a screen-by-screen audit of 117 screen rows (every `apps/web/app/dashboard/**` route and every customer-account route), and the prototypes the rule was approved on are `journeys/manager/prototypes/form-actions/` and `journeys/customer/prototypes/form-actions/`. A screen that disagrees with a row is a defect of that screen, not an exception to the row. The rows state the target: until the TD75 stories ship, some screens still deviate (a caption line in the pane, a form with no guard), each is fixed by the story that owns it, and a new or changed screen follows the rows now.

### The labels

| Label | What it does | Where it applies |
|---|---|---|
| **The action's own name** (`Salvar alterações`, `Criar serviço`, `Confirmar plano`, `Cancelar aviso`) | The primary button. It names what the click does, never a generic "OK" or "Enviar" | Every form and confirmation page |
| **Cancelar** | Leaves the screen without doing the thing, so it always navigates away. With unsaved edits it asks first, through `DiscardChangesDialog`. On a sheet or dialog it only closes that overlay and leaves the screen underneath where it is | The leave button of a create or edit page opened from a list, and of a destructive confirmation page whose primary is not itself a cancellation |
| **Descartar alterações** | Stays on the page and resets every field to the last saved values. No dialog | Top-level form pages with no list to return to: Settings and the Billing Dados and Plano tabs |
| **Voltar** | Plain navigation with nothing to lose. The button never asks, because it is only used where nothing is unsaved; the topbar back of a dirty create or edit page is a different control and asks like Cancelar | Detail views, result pages, steps of a flow, and a confirmation or sheet whose primary is itself a cancellation |

The bare word "Cancelar" belongs to the leave-the-screen button of a form. An entry action that cancels a domain thing keeps its own name (`Cancelar solicitação`, `Cancelar aviso`, `Cancelar agendamento`, and the worklist's `Cancelar # reserva(s)`), because the user is asking to cancel that thing and the contextual name says which; renaming them to "Cancelar" would make two different buttons share a word. Billing's top-level pages use "Descartar alterações" and not "Cancelar" for the same reason: Billing also has `Cancelar assinatura`, and a top-level page has no list to leave for.

**Stable form buttons.** On a top-level form page "Salvar…" and "Descartar alterações" are both on screen whenever the form is on screen and editable. "Descartar alterações" is disabled while the form equals the last saved values, enabled once it differs, and disabled while saving. "Salvar…" follows the same rule: disabled while the form equals the last saved values and while saving, enabled once it differs (decided with the user, 2026-12-06, so Settings and Billing do not differ); Plano also waits for its price quote before enabling it. A button never appears or disappears with the dirty state, so the pane does not jump on the first keystroke. Where the form is not editable or not shown (Billing Plano read-only, loading, error or provisioning; Dados loading, error or provisioning; the Resumo, Cobranças and Automática tabs, which have no form) there is no revert button at all, not even a disabled one. The leave buttons ("Cancelar", "Voltar") do not depend on edits and are always enabled.

### Which label for which kind of screen

| Kind of screen | Primary | Secondary | Unsaved edits |
|---|---|---|---|
| Create or edit page opened from a list (a screen that holds typed text, a chosen file or a configured set of values the user would have to rebuild) | the action's name | **Cancelar**, leaves for the list | dirty: `DiscardChangesDialog` on Cancelar and on the topbar back, and the browser's own `beforeunload` prompt on a reload or close (the dialog cannot be shown there); clean: navigates at once |
| Top-level form page (Settings, Billing Dados and Plano) | the action's name, disabled while clean and while saving | **Descartar alterações**, resets in place, disabled while clean | nothing to lose by leaving the page's own buttons; a dirty page asks when left through the shell navigation (below) |
| Confirmation page whose primary is a destructive action (`Desativar…`) | the action's name | **Cancelar** | not applicable: nothing is typed |
| Confirmation page or sheet whose primary is itself a cancellation (`Cancelar aviso`, `Cancelar agendamento`, `Cancelar # reserva(s)`, `Confirmar cancelamento`) | the cancellation's name | **Voltar** | not applicable. Never two buttons that both start with "Cancelar" |
| Detail view | the action's own name per status; no secondary | none, the topbar back is the exit | not applicable |
| Result page (a save or an action finished) | the next step (`Ver agendamento`) | **Voltar** to where the user came from | not applicable |
| Step of a flow, with nothing typed (the customer Reschedule form picks only a slot) | the step's action | **Voltar**, discards the selection | no prompt: there is nothing the user would have to rebuild |
| Step of a flow that holds typed or configured values (the New booking step 0, the New recurring pattern form) | the step's action | **Cancelar** leaves the flow and asks when dirty; **Voltar** between steps keeps the draft | as the create or edit row |
| Sheet or dialog | the action's name | the label of the two confirmation rows above: **Voltar** next to a cancelling primary, **Cancelar** otherwise | never asks before closing, even with a typed reason: a sheet is one short field opened from a screen that is still there |

Rulings the audit left open, each as decided with the user on 2026-12-05:

1. **Sheet and dialog dismiss label.** Of 16 sheet and dialog rows the audit found "Cancelar" in 11 (among them the admin cancel-booking sheet), "Voltar" in 3 (the cancel sheet, the reassign sheet and the recurring-decision sheet), and two with a label that is a prop (the shared shell) or one in-page alert ("← Voltar sem aprovar"). The rule is the table's last two rows: "Voltar" when the primary is itself a cancellation, "Cancelar" otherwise. A sheet or dialog is exempt from the unsaved-edits rule.
2. **Entry links named "Cancelar…".** They keep their contextual names, on a page or on a sheet, as above. The audit rows: the customer alerts list and alert detail ("Cancelar aviso"), the staff and customer booking detail ("Cancelar solicitação", "Cancelar agendamento"), and the worklist ("Cancelar # reserva(s)").
3. **A step with nothing typed.** A screen is a create or edit page (guarded "Cancelar") only when it holds typed text, a chosen file or a configured set of values the user would have to rebuild. The customer Reschedule form (a slot only) is a step: "Voltar", the selection is discarded, no prompt. The staff Reschedule form holds notes, so it is a create or edit page.
4. **A cancelling primary.** Its secondary is "Voltar", never "Manter …" and never a second "Cancelar". The audit rows: the customer alert cancellation ("Cancelar aviso", which said "Manter aviso") and the customer booking cancellation (already "Voltar"); the staff booking cancel sheet follows the same line. The customer recurrence end is the other side of the rule: its primary is "Encerrar recorrência", not a cancellation, so its secondary is "Cancelar" (it said "Manter recorrência").
5. **A summary beside the buttons.** The pane may hold one (next section). The audit rows: the staff and customer Reschedule from-and-to block and the New booking step rail.

### Where each piece lives

The rule uses the layers of § UI layer model and adds no component. "Salvar…" and "Descartar alterações" are `ui/button` atoms, and their disabled state is a prop of the button. `FormActionPane` and `ActionPane` are the layer-3 molecules that compose them. The dirty flag, the saved baseline and the reset live in a hook in `features/<domain>/hooks/`, never in the component, which only renders what the hook returns. The unsaved-changes guard (`useUnsavedChangesGuard`, Story 2) holds no business policy and no per-page state in the shell: a page passes it its dirty flag and leave target, and how a page registers its dirty state with the shell for the Sidebar, BottomNav and MoreSheet is chosen at Story 5's discovery, so a page never reads the shell and never builds its own interception.

### What the action pane holds

The action pane (`ActionPane`, `FormActionPane`) holds the buttons, the result message of the action, a live summary of the values the primary action will submit (the from-and-to of a reschedule, the New booking step rail's client, services, date and total) and a one-line reason a button is disabled ("Disponível após o término do atendimento"). It never holds a static explanatory line that restates the tab or a button: of 117 audited rows, 43 carried one. A screen with none of these has no pane, and its content takes the whole width: the 22rem column is not reserved for an empty pane. An account for which the whole page is moot (an exempt Billing account) shows one notice on every tab and nothing else. Billing is the reference implementation (`BillingActionPane`, `hasPaneContent`). The pane carries no heading either (TD75 Story 6 removed the booking panes' "Ações"). Every pane is `ActionPane`: never hand-build an `<aside>` plus a fixed bottom bar for buttons. A block that belongs above the buttons on desktop only (the New booking step summary) goes in its `desktopTop` prop, and a screen whose bottom bar is not an action pane's (the visual hotsite editor's "view live / publish") uses `MobileActionBar`, the bar `ActionPane` is built from.

**A disabled Apply is decided by one predicate that every host reads.** A module panel is hosted by the inline inspector, the detail screen and the preview screen; each one disables Apply and shows the reason in the action pane from `isModuleDataApplicable` (`features/platform/hotsite/module-data-applicable.ts`, schema-backed, including `presentation`), through `useApplyBlockedMessage`. A check written against the text fields alone let an invalid section surface through to a 422 on save (M26-S34), and a host that re-implements the check drifts from the others. A spec for a gated type runs against every host (`trial-signup-cta-hosts.spec.tsx`).

### One dialog, and the status of shell navigation

`DiscardChangesDialog` (`shared/components/DiscardChangesDialog.tsx`) is the one unsaved-changes dialog. It takes its labels as props. For an unsaved-edits leave the keep label is "Continuar editando" and the confirm label is "Descartar alterações", the same words as the in-place reset on purpose: both throw away unsaved edits. One caller asks a different question and passes its own labels (the hotsite template gallery's undo confirmation, "Cancelar" and "Desfazer mesmo assim"); it is not an unsaved-edits leave and this rule does not rename it. Do not add a second dialog for an unsaved-edits leave.

Leaving the dashboard through the Sidebar, the BottomNav or the MoreSheet with unsaved edits asks with the same dialog (decided 2026-12-06, TD75 Story 5). The shell's links are `ShellNavLink` (`shared/components/`, one for both shells), which passes Next's `Link` `onNavigate` to the one interceptor a page registers in the shell's `NavigationGuardProvider` (`shared/lib/unsaved-changes/navigation-guard-context.tsx`); a click on the page's own path is not a leave and is not intercepted (Billing keeps every tab's draft mounted). The interceptor is registered once per mount and reads its dirty flag through a ref, and `beforeunload` is attached only while dirty, so a keystroke re-renders no nav link. A page gets it by calling `useDashboardLeaveGuard` (create or edit page), or, for a top-level page with no back arrow (Settings, Billing), rendering `ShellNavigationGuardDialog` alone, which calls `useDashboardNavigationGuard` itself (do not call both: each registers its own interceptor and keeps its own dialog state); the hotsite editor registers through `useRegisterNavigationInterceptor` and gates it by mode. Logout is a plain anchor and keeps the browser's own prompt. A new form page must not build its own shell interception. **A ref an event handler reads for "is it dirty" or "which callback" is written in `useLayoutEffect`, not `useEffect`:** a plain effect runs after paint, so a click that lands right after a non-discrete update (a controlled input's last keystroke) can read the previous value and let a dirty page navigate away silently; `useUnsavedChangesGuard` and `useRegisterNavigationInterceptor` write theirs in layout effects (TD75 Story 5). Cancelar and the topbar back of a create or edit page go through the shared guard: `useUnsavedChangesGuard` (`shared/lib/unsaved-changes/`, no shell import) and its dashboard adapter `useDashboardLeaveGuard` (`shells/dashboard/components/`), which the page gives its dirty flag and leave target and whose dialog state it renders with `DiscardChangesDialog`; `FormActionPane` takes the guard's click handler as `onCancelClick` and renders no dialog (TD75 Story 2). The customer account's own navigation is guarded the same way (decided 2026-12-08, TD75 Story 8): the tab nav, the bottom nav, the `+ Novo` menu and the avatar menu's "back to site" and "switch tenant" are `ShellNavLink`, `CustomerTopbarStatusProvider` mounts the `NavigationGuardProvider`, and `useCustomerLeaveGuard` registers the page's interceptor; every nav link a shell renders is a `ShellNavLink`, and logout stays a plain anchor with the browser's own prompt. A customer page that shows a topbar back sets it through `useCustomerTopbarBack(href, label)` (`features/customer/components/use-customer-topbar-back.ts`), never its own set-and-clear effect on the topbar context; the two account list pages (recurring reservations, alerts) use `useCustomerBackToBookings(tenantSlug)` and keep the bottom nav hidden (decided 2026-12-09, TD76). A tab owns the routes below it that its `href` does not cover through `activePaths` on its `getCustomerNavItems` entry (Agendamentos owns the two lists), matched on a path-segment boundary; `shouldShowCustomerBottomNav` still reads only each tab's own `href`.

**The customer account guards its two forms with the same core hook** (TD75 Story 7). `useCustomerLeaveGuard` (`features/customer/components/`, beside the customer topbar context, because a `hooks/` file may not import `components/`) is the customer's adapter over `useUnsavedChangesGuard`. The New recurring page owns it for the pattern and the review step and for every result that saved nothing (a conflict, a full cap and a failure keep the draft); the answer form of an information request (`InfoResponseLeaveGuard`) mounts it only while its fields are on screen. Both ask on the topbar back and on the browser's reload or close; New recurring's "Cancelar" asks too. **A guarded customer page's topbar back is a button, not a link, for as long as the guard is mounted** (the core registers its handler whenever it is mounted, clean or not), so mount the guard only where the page can hold something to lose. The domain action `Cancelar solicitação` next to the answer form keeps its name and does not ask (it cancels the booking; `journeys/customer/prototypes/form-actions/06-info-response-dirty-dialog.html`). A form that opens with prefilled values (a renewal) or picks a resource for itself measures its edits against `useRecurringPatternDirty`'s baseline, resolved with the same `resolveResourcePicks` rule the auto-picker uses.

### What a guarded form measures its edits against

A guarded form is dirty when its values differ from the values it **opened with**, captured once and compared by value (typing then reverting is clean). Four mistakes cost TD75 Story 2 three review rounds, each from treating data that can change under the form as fixed:

- **Never compare with a live prop or query result.** An edit form seeded from `resource` or `staff` and measured against that prop moves its baseline whenever the query refetches (refetch on focus is on): the stored value can become equal to what was typed, so the form reads clean and Cancelar discards the edit silently, or another manager's change prompts an untouched form. Capture the opening values in state (`useState(() => …)`) and compare with those.
- **A value the form picks for itself after async data arrives (the first resource offered) is part of the baseline, captured the first time its source is known.** Recomputing it from the current options lets a refetch that reorders or drops options turn the user's own pick into the baseline. A different pick is an edit.
- **A result or fallback shown after a save never renders form state as server data.** An uploaded file's value in the form is a storage path; the web never turns a path into a URL (`docs/API_CONTRACTS.md` § Stored objects in responses and requests). When reading the saved record back fails, keep what the page opened with, say the details could not be refreshed and offer a retry.
- **The guard clears only for a successful in-place result.** A refused or failed save keeps the draft guarded.

Test it with a `rerender` that hands the form changed props (or a refetch that changes the options) after the user edited: the dialog must still open for the edit, and must not open for an untouched form.

`docs/ANTI_PATTERNS.md` carries the row a reviewer applies to a new screen.

## Every `apps/web` route renders per request — verify the rendering mode before designing around a cache

The root layout sets `export const dynamic = 'force-dynamic'` (`apps/web/app/layout.tsx`, with its reasoning in the comment above it), so a production `next build` lists every HTML route as `ƒ` (dynamic), `app/[slug]/page.tsx` and `app/[slug]/booking/page.tsx` included. A page-level `export const revalidate = 300` does not make that page's HTML cacheable. What is cached is the **data**: `fetchManifest` and `fetchServices` carry `next.revalidate` and tags, and the hotsite and booking pages share them.

- **Before locking a design on "this page is cached" (or "static", "ISR", "stays cacheable"), read `app/layout.tsx` and the build's route table** (`pnpm --filter @ikaro/web build`, the `Route (app)` list: `○` static, `ƒ` dynamic; a local build needs the user's yes, CLAUDE.md §0) — not the page's `revalidate` export. (M23-S44 locked "the booking page stays cached" and an acceptance criterion on it in discovery, on the strength of that export; the build showed `ƒ` before and after the change, so there was nothing to preserve and the criterion had to be rewritten after merge.)
- On a dynamic route `useSearchParams` is available during the server render, so the component that reads it renders with the real query string and a `Suspense` fallback is never shown. The boundary is still worth keeping, with the plain component as its fallback: Next client-renders everything up to the nearest boundary on a prerendered route and fails the production build without one, so it keeps the route correct if the layout ever stops forcing dynamic rendering.
- Live booking data (availability, quotes, resource options) is fetched in the browser through `bffClient` and is never cached by Next.
- The caching model in full — the Data Cache that is in effect, the Full Route Cache that is not, and how on-demand revalidation uses tags — is `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § 6 Manifest Caching.

## A mutation that changes server state owned by another feature must invalidate that feature's query keys — and the E2E must navigate client-side to see it

**React Query keys are per feature (`['resources', tenantId]`, `['scheduling-exceptions', tenantId]`), and a mutation only refreshes the keys it names.** Deactivating a resource also creates "Reservas a resolver" entries and changes the sidebar badge, but `useDeactivateResource` only invalidated `['resources', tenantId]`: the manager deactivated a room, kept navigating, opened the worklist and saw an empty list and no badge until F5. The cached empty answer from the earlier visit was served as-is.

- **For every mutation, list what else the same request changes on the server** (rows another feature reads, counts, grouped lists) and invalidate those keys in `onSuccess`: `Promise.all([queryClient.invalidateQueries({ queryKey: [...] }), ...])`. `useDeactivateResource` and `useDeactivateStaff` now also invalidate `['scheduling-exceptions', tenantId]`; `useResolveSchedulingExceptions` invalidates the bookings and day-grid keys it moves.
- **The key prefix is the contract.** Invalidate the feature's prefix (`['scheduling-exceptions', tenantId]`), not one concrete child key, so a later `count` or `list` sibling is covered.
- **A mutation whose side effect lands asynchronously (an event, a cascade) can only be refreshed best-effort at `onSuccess`.** `useDeactivateStaff` raises its entries through the staff cascade event; if that lags, the next focus or mount refetch picks it up. Say so in the hook's comment instead of assuming it is synchronous.
- **Unit-test it with a query client you own** (`vi.spyOn(queryClient, 'invalidateQueries')`, then `toHaveBeenCalledWith({ queryKey: [...] })`), and **prove it end to end in Playwright by navigating client-side**: open the dependent page first (so its empty result is cached), click through the sidebar to the mutating page, mutate, click back. A `page.goto` reloads the document and throws the cache away, so it can never catch this bug. See `apps/web/e2e/scheduling-exceptions.spec.ts` ("without a reload"); removing the invalidation makes it fail.

Real incident: M23-S14, 2026-10-15 (found by the manager while testing, not by any spec).

## "A read after X arrived" is not a React Query result field: observe the cache with `useSyncExternalStore`

**A `useQuery` observer re-renders only for the result properties the component reads, and only when their value changes.** A refetch that brings the same data as before (structural sharing keeps the same reference, so `data` is unchanged) leaves a component that reads only `data` untouched, so it never learns that a fresh read arrived. M26-S28 tracked "the summary was read again after the return was reported" to stop treating a cached "not pending" as final; with the value taken from the page's own observer the state never ended when the fresh answer equalled the cached one, and Codex found the polling that kept running as a Critical.

- **When the logic needs "the cache was written after instant T", subscribe to the cache for that value:** `useSyncExternalStore((notify) => queryClient.getQueryCache().subscribe(notify), () => queryClient.getQueryState(key)?.dataUpdatedAt ?? 0, () => 0)` (`usePaymentConfirmationPolling.ts`, `useSummaryUpdatedAt`). The snapshot is a number, so React re-renders only when it changes, and it changes on every write, equal data included.
- **Do not break a circular dependency by reading the ref in render or by setting state in an effect.** The value that decides `enabled` or `refetchInterval` of an observer cannot come from that same observer's result in the same render; read it from the cache first (as above), then build the observer.
- **Unit-test the case that matters: the fresh read returns the same data as the cached one** (`mockResolvedValue` of the summary already seeded), and assert the state ends and the polling stops.

## A detail page opened from a list must carry `?returnTo=` so its back arrow returns to that list

**The booking detail's back arrow goes to `/dashboard/bookings` (the queue) unless the URL carries `?returnTo=<a /dashboard/ path>`.** The Reservas a resolver card linked to `/dashboard/bookings/{id}` without it, so a manager who opened a booking from the worklist landed in the booking queue on back — the wrong place in the middle of a triage flow.

- **Build the link with `appendReturnTo(path, returnTo)` from `features/booking/model/booking-navigation.ts`** (the loyalty tabs and the schedule timeline already do); the destination validates it with `resolveReturnTo`, which only accepts a path starting `/dashboard/`.
- **Every list or card that opens a booking detail from somewhere other than the queue passes its own path.** The topbar back link, the aside's "Voltar" card and the reschedule/complete child routes all read the same value.
- **Cover it in the E2E that opens the detail:** click `topbar-back-button` and assert the URL is the list you came from, not just that the detail opened.

Real incident: M23-S14, 2026-10-15.

## A saved image is rendered as the URL the backend returned — the web composes no public storage URL

Every response field that refers to a saved public image is already a full URL (`docs/API_CONTRACTS.md` § Base Standards, "Stored objects in responses and requests"). Put it in `<img src>` / `next/image` as given. There is no web-side resolver for saved data: `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL` is an **origin only**, read by `next.config.ts` (`remotePatterns`) and `proxy.ts` (CSP `img-src`), and nothing may append a path to it.

- **CI-enforced:** ESLint `IMAGE_BASE_URL_SELECTOR` (`apps/web/eslint.config.js`) rejects any mention of `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL` outside `proxy.ts`, `next.config.ts`, `shared/lib/runtime-env/public-env.ts` and `test-utils.tsx` (specs are exempt). It does not catch a hardcoded host, a second variable, or a backend that returns a raw path — those rest on `/story-discovery` check 4h, `/pre-pr` and `/pr-review`.
- **The only image-path decision the web makes** is `isTmpImagePath()`: an upload not yet saved lives under `tmp/` in the private bucket and previews through a signed read URL (`docs/API_CONTRACTS.md` § Hotsite Image Preview).
- **On write, recover the path from the URL the form holds** with `extractRawStoragePath()` (`features/platform/hotsite/strip-resolved-image-urls.ts`), the function the hotsite editor's `stripResolvedImageUrls` uses — never a second copy. A `tmp/` path passes through unchanged.
- **A component test** that renders an image sets the base-URL variable to a deliberately wrong host and asserts the `src` is still the URL it was given; a web-side composition would change it.

Real incident: TD56-S07, 2026-10-25.

## A dashboard section gated by a feature: the gate runs on the server, a layout read must skip a locked route, and a lock cue never dims the label

A tenant that lacks a feature sees its nav item padlocked (the real `href` kept) and its route replaced by `LockedFeaturePage`, never a 404, a redirect or an error (UC-125). `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (the locked-features bullet) says how it is wired; these are the traps that wiring has:

- **The gate is a server component inside the section layout** (`FeatureGate`, mounted by `DashboardSectionShell` / `DashboardLayoutShell` or by a hand-rolled layout), and it replaces `{children}`. Gating inside the client `DashboardShell` would not stop the page from running: the children are already rendered on the server by then.
- **A layout or page that reads a record before the gate must skip the read while the route is locked** (`isShellRouteLocked(shell)`). A booking or service detail read for the topbar is refused by the backend for a tenant without `BOOKING`, and its error replaces the locked page. The same goes for a section's topbar action (`DashboardLayoutShell` drops it on a locked route).
- **A gated piece inside a page that is not itself locked** (a section of Configurações, the gated module panels of the hotsite editor): the page reads `fetchTenantAccess` (React's `cache` shares it with the layout in the same render) and hands the locked card down as a node (`lockedSections` keyed by the sections in `SETTINGS_SECTION_FEATURE`, `LockedModulePanelsProvider`), so the feature slice never imports the billing slice. A new settings section that belongs to a feature is one entry in that registry. The locked save must not write the gated settings (`withoutLockedSettings`), and the gated read must not be made.
- **A lock cue never dims the whole link.** `opacity-60` on a nav label stacked on its muted colour and fell to about 1.7:1 contrast; the padlock (with its accessible name, `NavLockMark`) and a dimmed icon carry the cue.
- **A locked drill-down route keeps the bottom nav** (`BottomNav` skips its hide-on-drilldown rule when the route is locked): the locked page has no back arrow of its own.
- A failed access read fails open: `lockedFeatures` is empty and the dashboard renders as before billing.

Real incident: M25-S29, 2026-11-16 (the bookings and services layouts read a record before the gate; found in review).

## A surface of a missing feature or a suspended tenant: absent, locked or disabled, by who sees it

A tenant's plan decides which surfaces exist, and no actor ever meets a dead link or an error page for one that does not (UC-121, UC-122, UC-125). The same two situations look different to each actor, on purpose:

| Actor | The tenant lacks a feature | The tenant is `SUSPENDED` |
|---|---|---|
| Hotsite visitor | The feature's sections are omitted from the manifest, no button or navigation link leads to them, and its pages (`/booking`, `/booking/availability-alert`, a service page) render the neutral "Página indisponível" | The whole hotsite is unpublished and renders the same neutral page, with the login links |
| Customer account | The feature's tab, menu entry and tiles are **absent**, and each page the feature owns returns to Início (`redirectCustomerWithoutFeature`) | Every tab stays, open bookings carry the "Empresa inativa" badge, history stays readable, creating actions are **disabled** |
| Manager and staff | A **locked** card or padlock in place of the item, page or settings section (`FeatureGate`, `LockedFeatureCard`, `SETTINGS_SECTION_FEATURE`), never a 404 or an error | A manager is redirected to the billing page, the one page left, with every other navigation entry **disabled**; staff see the suspended notice page |

Absent is for people who cannot buy the feature (a visitor, a customer); locked is for the people who can (staff and the manager); disabled is for a state that will end. Do not mix them. The traps:

- **A suspended tenant's access answer carries `features: []`**, because a suspended subscription entitles nothing. Read as "the tenant lacks every feature" it hides every tab and sends the customer to Início, away from the history UC-121 keeps readable. A feature list means something only when the same answer says `operational === true` explicitly; for a suspended tenant, an absent or malformed `operational`, or a list that is not plain keys, it is unknown and fails open, so every surface stays (`fetchCustomerFeatures`). `operational` alone decides what a suspended tenant's customer sees.
- **A public fetcher maps the tenant's own denial to the unavailable page, never to an error.** A tenant with a purge requested is denied under every policy, the public manifest included, so `fetchManifest` answers `403 BILLING_TENANT_SUSPENDED`, which `isTenantSuspendedResponse` (`shared/lib/api/errors.ts`) turns into `notFound()` (UC-134 A1's purged outcome). Any other 403, such as `BILLING_FEATURE_NOT_ENTITLED`, still throws. A new public fetcher of tenant data does the same.
- **Never learn whether a tenant holds a feature by calling the feature's own read and catching its denial in each page.** Every new feature would need its own probe, its own fail-open rule and its own tests. Read the one access answer (`GET /v1/billing/access`, request-cached in `access.server.ts`, shared by the layout and the page). The typed `BILLING_FEATURE_NOT_ENTITLED` denial stays as a backstop for a direct URL and a stale cache, where it means "nothing to show" (an empty catalog, no points), never an error.
- **The web reads the backend's flag; it never decides entitlement.** The backend owns the decision (`unavailableFeatures` in the manifest, `features` in the customer answer), and a failed read fails open.
- **Hiding a section means hiding every link to it.** The manifest omits the module; the generic rule in `fetchManifest` drops the buttons that lead to it (the hero draws no button without a label), and navigation links already follow the rendered sections.
- **The surfaces are registries, not conditions.** A new gated surface is an entry (`HOTSITE_MODULE_FEATURE`, `HOTSITE_LINK_TARGET_MODULE`, `HOTSITE_PAGE_FEATURE`, `CUSTOMER_FEATURE_KEYS`, `SETTINGS_SECTION_FEATURE`, `ROUTE_FEATURES`, `DASHBOARD_NAV`), and the full checklist is in `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement.
- **A customer-account state is a capability, never a prop or an `if`.** What a suspended tenant, or one without a feature, changes in the customer account is a named decision of `resolveCustomerCapabilities` (`features/customer/customer-capabilities.ts`), read through `useCustomerCapabilities()` from the tenant state `CustomerTenantAccessProvider` carries. Only the account shell takes `tenantOperational` (from the layout, to seed the provider); no component below it receives it or asks "is the tenant suspended?" itself: twelve components once each re-decided it, so a new rule meant twelve edits.
- **A disabled item never wears the padlock (manager and staff).** A suspended tenant's access answer lists no feature (the first trap above), so the dashboard reads every route as locked. While the tenant is suspended `resolveDashboardNav` marks every item but the one flagged `reachableWhenSuspended` (the subscription page) `disabled` and never `locked`: disabled wins, or a suspended manager sees "Recurso não contratado" on features it holds. A disabled item is an `aria-disabled` span with no `href`, no role and no handler (`ShellNavLink`'s `disabled`); SonarCloud S6819 rejects `role="link"` on a non-anchor. An item a shell composes outside the registry (the scheduling-exceptions entries) takes the same `disabled` and mounts no query the backend would refuse.
- **State that must survive a change of section lives above the section layouts.** Each section's `layout.tsx` renders its own `DashboardShell`, so crossing sections unmounts the shell and whatever it holds, and a flag kept there (a hidden banner) comes back on every section change. Put it in a provider mounted by `app/dashboard/layout.tsx` (`DismissedBannersProvider`), and read the tenant in the consumer hook, because the section's `TenantProvider` sits below it. The React Query cache is no home for UI state: an entry nobody observes is dropped after the default `gcTime` of 5 minutes.

Real incident: M25-S31a, 2026-11-17 (the first customer reduction hid both tabs of a suspended tenant; found while testing, after ten review rounds). M26-S32, 2026-12-09: the first local run of a suspended manager's navigation showed the padlock on every disabled item (found before the PR); the hidden-banner flag was first sketched in the query cache and moved above the sections.

## A resource requirement is identified, keyed and joined by `requirementId`, never by its type — and shown through `useRequirementRowLabel`

A service may hold several requirements of one resource type (each with a tenant-entered label), so a type no longer names one requirement. A React `key`, a `data-testid`, a map or a `.find()` that joins a pick, an options entry or an assignment to a requirement uses the requirement's `requirementId` (a stored row with a `null` id falls back to its position or, for a pick that never had an id, to its type only after every exact id has matched). Text that names a requirement on a recap, a detail row or a kept pick goes through `useRequirementRowLabel` (`apps/web/features/booking/hooks/`): "{type} · {label}", the type alone when the label is `null`. The label is the tenant's own wording and is never translated. A request body names a pick as `{ requirementId, resourceId }`; a by-type pick is a 400.

Real incident: TD72-S07 (PR for the booking-detail, reschedule and recurring surfaces): the leg basket still paired a leg's picks with their options by position within a type, and two same-type requirements could swap picks when the options came in another order (found in review round 2).
