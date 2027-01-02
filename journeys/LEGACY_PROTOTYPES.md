# Old hand-written prototypes (`journeys/*/prototypes/`)

> **When to load:** editing a prototype page of a journey that is not yet migrated. Not for new work.
> **Tags:** prototypes

These rules keep an old page consistent while it is edited in place. A **new** design is never built this way or copied from these pages (`docs/DESIGN_SYSTEM.md` § 13). TD78 Story 19 migrates each journey and deletes its old pages; Story 20 deletes this file and `journeys/shared/`.

- A new page added to an old journey uses `ds:include` and `design-system/css/prototype.css`, and is listed in the journey's manifest (`docs/DESIGN_SYSTEM.md` § 13).
- The snippets below with literal colours describe existing pages. A new page must not carry them (`journey-integrity` rejects hand-written colours): copy the catalog markup.
- An existing page keeps `../../../shared/tokens.css`. Never create a local `tokens.css` and never hand-write a token value: they are generated into `design-system/tokens/`.
- `.slot-btn` and `.day-pill` in `shared/tokens.css` draw the hotsite look only (`--ba-*`, green "available" border): hotsite and guest pages use them. A dashboard or customer-account page draws its date and slot picker with `shared/reschedule-picker.css`.

### Prototype folder contents

Every prototype folder must contain:

| File | Required | Purpose |
|---|---|---|
| `tokens.css` | ❌ **never create locally** | Do NOT create in the prototype folder. A page that uses `ds:include` links `design-system/css/prototype.css` (`design-system/README.md`); an existing hand-written page keeps `../../../shared/tokens.css`. Individual copies create update drift. |
| `index.html` | ✅ | Navigation hub — lists all screens + dry-run checklist |
| `dev-notes.md` | ✅ | Implementation handoff — components, API calls, validation rules, states |
| `00-hotsite.html` | when journey starts on hotsite | Fake hotsite with login bar at top |
| `00-login.html` | when journey requires auth | Google OAuth login screen |
| `01-<screen>.html` … | ✅ | One file per step, numbered in flow order |

### Shared assets — check before creating any file

**Before creating any file in a prototype folder, ask: "could this file be needed by more than one actor's prototype?"** If yes, put it in `journeys/shared/` instead.

Currently shared:

| File | Purpose |
|---|---|
| `shared/tokens.css` | Imports the generated `--ba-*` defaults from `design-system/tokens/hotsite-defaults.css` (never hand-copy a value) and holds the reusable CSS classes |
| `shared/hotsite.html` | Fake public hotsite, unauthenticated state — entry point for both guest and customer flows |
| `shared/hotsite-logged-in.html` | Fake public hotsite, authenticated state — avatar dropdown (Minha conta / Sair) instead of "Entrar"; used by customer flows |
| `shared/login.html` | Google OAuth login screen (customer) — referenced by both guest ("Entrar" bar) and customer (auth bar link) |
| `shared/staff-login.html` | Google OAuth login screen (staff/manager) — referenced by all staff-side journeys; links out to the canonical error states in `staff/prototypes/login/` rather than duplicating their copy |
| `shared/customer-dashboard.html` | "Início" tab of `/{slug}/my-account` (the prototype folder keeps the pt-BR name "minha-conta") — overview stats + upcoming/history preview; cross-links to the Agendamentos (`customer/prototypes/minha-conta/01-minha-conta.html`) and Fidelidade tabs |
| `shared/dashboard-shell.html` | Older hand-written staff/manager shell. Do not copy it: a new screen draws its shell with a `ds:include dashboard` directive (`design-system/README.md`), and the `journey-integrity` check rejects pasted shell markup |
| `shared/customer-shell.css` | The look of `CustomerShell` / `CustomerTopbar` / `CustomerBottomNav` and the cards, buttons and badges of the logged-in customer account (SaaS skin — never reads `--ba-*`; it imports the generated `design-system/tokens/ik-tokens.css` first); link it instead of `tokens.css` from a customer-account prototype |
| `shared/reschedule-picker.css` *(reads `--ik-radius` / `--ik-text` with fallbacks — the `--ik-*` tokens come from the generated `design-system/tokens/ik-tokens.css`, imported by `shared/customer-shell.css`, not `tokens.css`; never `--ba-*`)* | The date strip + slot grid + loading/empty/error alerts exactly as `AvailabilityCarousel`/`SlotPicker` render with `variant="dashboard"` (each view draws its own load error) — link it from any dashboard/account-shell prototype that picks a date and time (staff reschedule, customer reschedule) |
| `shared/feedback-pane.css` | The TD57 inline-feedback pattern as a prototype look-alike of the real components (the real `FeedbackMessage`/`ActionPane` use Tailwind utilities, so the `fb-*` class names exist only in prototypes): `.fb*` (`FeedbackMessage`, SaaS skin), `.fb-pane*` / `.fb-mobile-bar` (`ActionPane`), `.fb-ba*` (branded hotsite counterpart) — link it after `tokens.css` from any prototype that shows a form error or success |
| `shared/entry.html` | Prototype-only actor picker (Sou cliente / Sou funcionário) — lets a reviewer start from one URL; has no production equivalent |

**Path convention from a step file to shared/:** Step files live at `<actor>/prototypes/<journey>/`, so shared/ is three levels up then back into shared/:
```
../../../shared/tokens.css
../../../shared/hotsite.html
../../../shared/login.html
```

**Redirect pattern** — when a shared page replaces a previously local one (e.g. `00-hotsite.html`), keep the local file as a minimal HTML redirect so existing links don't break:
```html
<!DOCTYPE html>
<html><head>
  <meta http-equiv="refresh" content="0; url=../../../shared/hotsite.html">
</head><body>
  <p>Redirecting… <a href="../../../shared/hotsite.html">click here</a></p>
</body></html>
```

**Good shareability candidates for future prototypes:** any page that appears identically across actor flows (e.g. a tenant-selection screen after login, a success/error splash, a shared layout shell).

**Rule:** do not duplicate. One change (copy tweak, token update, layout fix) should propagate everywhere automatically.

### Brand + auth bar pattern (mandatory on every public screen)

Every non-dashboard prototype screen (guest booking flow, customer booking flow, standalone public pages like `submit-info`) must show a **combined brand + auth bar** at the top — not a plain right-aligned "Entrar" strip. The brand name gives the page identity; the auth element (Entrar or avatar) goes on the right.

**Unauthenticated (GUEST screens):**
```html
<div style="background:white;border-bottom:1px solid var(--ba-secondary);
            padding:0.625rem 1.5rem;display:flex;align-items:center;justify-content:space-between;">
  <div style="display:flex;align-items:center;gap:0.625rem;">
    <div style="width:1.875rem;height:1.875rem;border-radius:0.375rem;background:var(--ba-primary);
                color:white;display:flex;align-items:center;justify-content:center;
                font-weight:700;font-size:0.8125rem;">B</div>
    <span style="font-weight:700;font-size:0.9375rem;color:var(--ba-text);">Ikaro Demo</span>
  </div>
  <a href="../../../shared/login.html" style="display:flex;align-items:center;gap:0.375rem;
     font-size:0.875rem;font-weight:500;color:var(--ba-primary);text-decoration:none;">
    <!-- person SVG icon -->
    Entrar
  </a>
</div>
```

**Authenticated (CUSTOMER booking screens) — brand left, avatar dropdown right:**
```html
<div style="background:white;border-bottom:1px solid var(--ba-secondary);
            padding:0.625rem 1.5rem;display:flex;align-items:center;justify-content:space-between;">
  <div style="display:flex;align-items:center;gap:0.625rem;">
    <div style="width:1.875rem;height:1.875rem;border-radius:0.375rem;background:var(--ba-primary);
                color:white;display:flex;align-items:center;justify-content:center;
                font-weight:700;font-size:0.8125rem;">B</div>
    <span style="font-weight:700;font-size:0.9375rem;color:var(--ba-text);">Ikaro Demo</span>
  </div>
  <!-- existing auth-bar avatar dropdown -->
  <div style="position:relative;"><details>...avatar + dropdown...</details></div>
</div>
```

**Standalone public pages** (e.g. `submit-info`, no booking flow context) use a minimal brand-only header — same logo mark + name, no "Entrar" link needed if the page has its own clear purpose.

**Rules:**
- The brand bar is **always present** on every public (non-dashboard) screen — including error and loading variants.
- The brand logo ("B" square) + tenant name must appear on the **left** so the user always knows which business they're interacting with.
- The auth element on customer screens **must be clickable** (dropdown or link) so the reviewer can navigate.
- Both guest and customer screens link to **`../../../shared/login.html`** — the single shared login page.
- **Do NOT** use the old pattern of a right-aligned "Entrar" link on a secondary-color background (`var(--ba-secondary)`) — that was replaced.

### Hotsite entry point (`00-hotsite.html`)

When the journey starts on the public hotsite (not on a dashboard), create `00-hotsite.html` as the first screen. It must contain:

- The login bar at the very top (unauthenticated state → "Entrar")
- A `HeroModule` (solid `--ba-primary` background, headline, "Agendar agora" CTA)
- A `ServiceListModule` (2–4 sample service cards)
- A `BookingCtaModule` (secondary CTA banner, `id="booking-form"`)
- A minimal footer

The "Agendar" CTA links to `01-<first-booking-step>.html`. The "Entrar" link goes to `../../../shared/login.html` (shared login page).

**Do not write another hotsite page:** when a journey has none of its own, its `00-hotsite.html` is a redirect stub to `../../../shared/hotsite.html` (see "Shared assets" above).

**Do NOT remove `00-hotsite.html`** (page or stub) — without it, the login bar has no context. The reviewer needs to see where "Entrar" lives relative to the rest of the page before the booking flow starts.

### Screen HTML conventions

An existing screen file follows this structure (a new page uses `ds:include` and `design-system/css/prototype.css` instead, see above):

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Passo N — <Screen Name></title>
  <link rel="stylesheet" href="../../../shared/tokens.css">
</head>
<body>

  <!-- AUTH BAR (guest or customer variant — always first) -->

  <!--
    COMPONENT: <ComponentName>
    FILE:      apps/web/features/<domain>/components/<ComponentName>.tsx  (EXISTS | GAP)
    PROPS:     ...
    BFF CALL:  METHOD /endpoint  (if applicable)
  -->
  <div class="step-container">
    <p class="step-indicator">Passo N de N</p>
    <h2 style="font-size: 1.5rem; font-weight: 700; margin-bottom: 1rem; color: var(--ba-text)">
      Screen title
    </h2>

    <!-- screen content -->

    <div class="nav-buttons">
      <a class="btn-secondary" href="<prev>.html">Voltar</a>
      <a class="btn-primary" href="<next>.html">Próximo</a>
    </div>
  </div>

</body>
</html>
```

**HTML comment rules:**
- Always open a block comment naming the React component, its file path, and `(EXISTS)` or `(GAP — <story>)`.
- For BFF calls: include `METHOD /endpoint`, headers, and brief response shape.
- For **minor conditional content** within a screen (e.g. a field that appears only when a condition is met): keep it commented-out so reviewers can toggle it inline. For **complete alternate states** (loading, fetch-error, empty, validation-error, submission, success): create a separate variant screen — see `journeys/README.md` § Unhappy path screens (mandatory).
- For conditional sections (e.g. pickup address): keep them commented-out so the reviewer can toggle them.

### Summary card ("Revisar pedido")

Any step that asks the user to take a consequential action (fill personal info, confirm booking) should show a read-only summary of what was selected in earlier steps. Format:

```html
<h3 style="font-size: 1.5rem; font-weight: 700; margin-top: 1.5rem; margin-bottom: 1rem; color: var(--ba-text)">
  Revisar pedido
</h3>
<div class="card">
  <p style="font-size: 0.75rem; font-weight: 600; opacity: 0.65; text-transform: uppercase;
            letter-spacing: 0.05em; margin-bottom: 0.5rem;">Serviço</p>
  <p style="font-weight: 600; color: var(--ba-text)">Lavagem Simples</p>
  <p style="font-size: 0.875rem; color: var(--ba-primary); margin-top: 0.125rem;">R$ 60,00 — 30 min</p>
  <hr style="border: none; border-top: 1px solid var(--ba-secondary); margin: 0.875rem 0;">
  <p style="font-size: 0.75rem; font-weight: 600; opacity: 0.65; text-transform: uppercase;
            letter-spacing: 0.05em; margin-bottom: 0.25rem;">Data e horário</p>
  <p style="font-weight: 600; color: var(--ba-text)">Quarta-feira, 18 de junho às 10:00</p>
</div>
```

- The title ("Revisar pedido") is **always a heading element** (`<h2>` or `<h3>`) **outside** the card — never a `<p>` inside the card.
- Apply consistently across all actor paths (guest and customer step 3 show the same card).

### index.html checklist

The `index.html` must list every screen with a tag indicating its status:

```html
<span class="tag tag-green">EXISTS: ComponentName</span>   <!-- already built -->
<span class="tag tag-red">GAP: /route — M13-SXX</span>     <!-- needs building -->
```

It must also include a "what this prototype validates" block — 4–6 specific yes/no questions the reviewer should be able to answer after clicking through.

## Pitfalls

### ❌ Missing hotsite entry point
Starting the prototype at the first booking step (`01-service-selection.html`) without a `00-hotsite.html`. The login bar has no context without the page it lives on. A journey that begins on the public hotsite keeps its `00-hotsite.html`, as a page or a redirect stub.

### ❌ Auth bar not clickable on customer screens
The customer auth bar (showing the user's name) was initially a static `<div>`. It must be wrapped in an `<a href="00-login.html">` so the reviewer can navigate back to the login screen in the prototype. Every customer screen's auth bar must be a link.

### ❌ "Revisar pedido" as a `<p>` inside the card
The "Revisar pedido" title was first written as a paragraph inside the `.card` div. It must be a heading element (`<h2>` or `<h3>`) **outside and above** the card — matching the same typographic weight as other step headings (`font-size: 1.5rem; font-weight: 700`).

### ❌ Summary card missing on guest step 3
The read-only "Revisar pedido" summary card (service + date/time) was initially added only to the customer's step 3. It belongs on the guest's step 3 as well — any step where the user fills in their data or confirms should show what they selected in previous steps.

### ❌ Skipping the index.html dry-run checklist
The `index.html` "what this prototype validates" block is not cosmetic — it forces explicit UX questions before clicking through. Without it, reviewers don't know what they're validating. Always include 4–6 specific yes/no questions.

### ❌ Duplicating shared files across actor folders
Creating a separate `tokens.css`, `hotsite.html`, or `login.html` in each actor's prototype folder means that any copy tweak or token update must be applied N times. Before creating any prototype file, ask: "is this identical — or nearly identical — across all actor flows?" If yes, put it in `journeys/shared/` and reference it via `../../../shared/<file>`. Use the redirect pattern for `00-hotsite.html` and `00-login.html` stubs so that `index.html` links keep working.

### ❌ `dev-notes.md` omitting open questions
The `dev-notes.md` must flag any endpoint or component that is **assumed to exist but not verified**. Example: `GET /customers/me` — note it explicitly: "verify this endpoint exists in `apps/bff/src/` before implementing." Do not silently assume.

### ❌ Using `.topbar-avatar` for dashboard avatars (hidden on desktop)

`tokens.css` hides `.topbar-avatar` at `≥1024px` because the sidebar footer takes over identity display on desktop. `.topbar-avatar` is therefore the **mobile-only** avatar of the standard dashboard shell (`journeys/shared/dashboard-shell.html`, used by most staff and manager screens, where the sidebar footer shows the user on desktop): keep it there. Using it for an avatar that must stay visible on desktop (a clickable avatar with no sidebar footer to take over) makes it disappear.

**Fix:** Use `.auth-avatar` for any avatar that must be visible on every breakpoint (topbar and sidebar footer of screens that are not the standard shell). If the user's display name should appear next to the avatar in the topbar on desktop, add an explicit override: `@media (min-width: 1024px) { .topbar-user-name { display: inline !important; } }`.

### ❌ `.topbar-brand` hidden on desktop in non-sidebar layouts

`tokens.css` hides `.topbar-brand` at `≥1024px` because the sidebar replaces it. Customer dashboards (no sidebar, brand remains in topbar) need an explicit override.

**Fix:** Any prototype layout that shows a topbar brand on desktop without a sidebar must include: `@media (min-width: 1024px) { .topbar-brand { display: flex !important; } }`.

### ❌ Bottom nav visible on drill-down detail pages

The bottom nav is navigation for top-level tabs. Drill-down pages (booking detail, etc.) are reached via a card tap; the only exit is the topbar back arrow. Showing the bottom nav on these pages creates a competing, confusing navigation layer.

**Fix:** Add `.bottom-nav { display: none !important; }` to the `<style>` block of every detail/drill-down page.

### ❌ `.week-nav` strip missing month navigation row or FAB clearance

`.week-nav` (the week navigation strip) is a prototype-local pattern — it is **not** in `tokens.css`. Agents often add the week strip without the month navigation row above it, and forget to lift the FAB above the bottom nav.

**Fix:** Add a `‹ month ›` navigation row above every week strip (`›` links to the next-week page; `‹` disabled on the current week). The FAB needs `@media (max-width:1023px) { .fab { bottom: 5rem; } }` to clear the bottom nav.

### ❌ Full-width action buttons on desktop (form and confirmation pages)

Using `display: flex` with `flex: 1` on save/cancel buttons inside a wide dashboard content area causes them to stretch across the full column on desktop — visually broken and inconsistent with every other dashboard detail page.

**Fix:** Apply the `detail-layout` / `detail-aside` two-column grid pattern to ALL form pages, confirmation pages, and focused-action pages (slot-conflict, error states, etc.):

```html
<!-- In <style>: -->
.detail-layout { display: block; }
.detail-aside  { display: none; }
@media (min-width: 1024px) {
  .detail-layout { display: grid; grid-template-columns: 1fr 22rem; gap: 1.5rem; align-items: start; }
  .detail-aside  { display: block; position: sticky; top: 1.5rem; }
  .form-actions  { display: none !important; } /* hide mobile-only button row */
}

<!-- In <body>: -->
<div class="dashboard-body">
  <div class="detail-layout">
    <div>
      <!-- form fields / content -->
      <div class="form-actions"> <!-- mobile only, hidden on desktop -->
        <a class="btn-secondary">Cancelar</a>
        <a class="btn-primary">Salvar</a>
      </div>
    </div>
    <div class="detail-aside">
      <div class="card" style="padding:1.25rem;">
        <a class="btn-primary" style="display:block;...">Salvar</a>
        <a class="btn-secondary" style="display:block;...">Cancelar</a>
        <!-- optional: context note, status chip, danger link -->
      </div>
    </div>
  </div>
</div>
```

This pattern applies to: service create/edit, confirmation pages (cancel, deactivate), focused error states (slot conflict), settings forms, invite forms, and any other page where the primary content is a form or a single focused decision.

### ❌ Narrow `max-width` on `dashboard-body` instead of `detail-layout`

Using `<div class="dashboard-body" style="max-width: 36rem;">` to constrain narrow content (error messages, focused choices) leaves a large empty void on the right half of the screen on desktop — not a consistent dashboard feel.

**Fix:** Always use `detail-layout` instead. The left column naturally constrains the content width; the right aside provides context or a back action. Even when there is no meaningful aside, a minimal card with a "← Voltar" link is better than empty white space.

### ❌ Bottom sheet triggered on desktop without the shared modal override

Writing per-file CSS to convert a `.bottom-sheet` to a centered modal on desktop. This was needed once (before June 2026) but has since been added to `shared/tokens.css` globally: on `≥1024px`, all `.bottom-sheet` elements automatically reposition to a centered scale+fade modal (`top: 50%; left: 50%; transform: translate(-50%, -50%)`).

**Fix:** Do NOT add per-file `@media (min-width: 1024px) { .bottom-sheet { ... } }` overrides. The shared CSS already handles this. Only override per-file if a specific sheet needs different dimensions.

### ❌ Fixed action bar overlapping the bottom nav on mobile

Using `position: sticky; bottom: 0` on `.form-actions` in a page that also has a bottom nav causes the save button to be hidden behind (or overlap) the fixed nav — the two compete for the same bottom space.

**Fix:** On pages with BOTH a bottom nav and a primary action button (settings forms, invite forms, editor pages), use `position: fixed; bottom: 3.75rem` on `.form-actions` so it floats above the nav. Set `padding-bottom: 9rem` on `<main class="main-content">` to clear both the nav (~3.75rem) and the action bar (~4.5rem). On desktop, hide `.form-actions` via the `detail-layout` / `detail-aside` pattern.

```css
/* Mobile: action bar floats above bottom nav */
.form-actions {
  position: fixed; bottom: 3.75rem; left: 0; right: 0; z-index: 20;
  background: white; border-top: 1px solid var(--ba-secondary);
  padding: 0.75rem 1rem; box-shadow: 0 -2px 8px rgba(0,0,0,.06);
  display: flex; gap: 0.75rem;
}
/* Desktop: hidden — detail-aside handles it */
@media (min-width: 1024px) {
  .form-actions { display: none !important; }
}
```

And on `<main class="main-content">`:
```html
<main class="main-content" style="padding-bottom:9rem;">
```

Pages with a bottom nav but NO fixed action bar (list pages, read-only detail pages, success states) only need `padding-bottom: 5.5rem`.

### ❌ Using floating toasts for success states

Creating a floating `.toast` element with `position: fixed; top: 1rem` as a success notification. Toasts at `top: 1rem` overlap the prototype banner on prototype pages and are impossible to see. More importantly, the rest of the system uses **inline banners** — not floating elements — for success states.

**Fix:** Always use the inline green banner pattern, consistent with booking detail pages throughout the system:

```html
<div style="background:#f0fdf4;border:1px solid #86efac;border-radius:var(--ba-radius);
            padding:1.125rem 1.25rem;margin-bottom:1.5rem;
            display:flex;align-items:flex-start;gap:0.875rem;">
  <div style="width:2rem;height:2rem;border-radius:9999px;background:#16a34a;
              display:flex;align-items:center;justify-content:center;flex-shrink:0;">
    <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="white"
         stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  </div>
  <div>
    <p style="font-weight:700;font-size:0.9375rem;color:#15803d;margin-bottom:0.125rem;">
      Operação concluída!
    </p>
    <p style="font-size:0.875rem;color:#166534;opacity:0.85;line-height:1.5;">
      Descrição do que foi salvo/publicado/concluído.
    </p>
  </div>
</div>
```

This banner is in the page flow — always visible, no positioning conflicts, no timer needed. It can remain permanently on the prototype page for reviewers to see.

### ❌ Validation error variant pages showing only the errored section

Creating a validation error variant (e.g. `01b-validation-error.html`) that shows only the section containing the invalid field, omitting all the other form sections. This misleads the reviewer into thinking the rest of the form disappeared on error.

**Fix:** The validation error page must show the **complete form** — all sections, all fields — exactly as it appears in the normal state. Only the invalid field(s) are highlighted (red border + field error message below). All other data entered by the user is preserved and visible. In production, the server returns 422 and the same form page re-renders with error annotations; the reviewer must be able to see this correctly.

### ❌ Dashboard nav items linking to `#` or self-looping instead of the real cross-journey path

Sidebar, bottom-nav, and bottom-sheet items that point to another journey (e.g. "Fidelidade" from inside `servicos/`, or "Equipe"/"Configurações"/"Hotsite" from inside any staff page) were found pointing at `href="#"` or self-looping back to the current page's own file, instead of the real destination — **218 separate occurrences** across `staff/` and `manager/` in one audit pass (2026-06-17). This happens easily because every dashboard page copies its sidebar/bottom-nav markup from an earlier page rather than generating it, so a placeholder link or a self-referencing copy from the "home" page's own nav item silently propagates into every page copied from it afterward.

**Fix (existing hand-written shells only; a new screen uses `ds:include`, whose generated nav is not edited):** Every nav item representing a journey OTHER than the current one must link to that journey's real canonical entry-point file (e.g. Agenda → `staff/prototypes/agenda/00-agenda.html`, Equipe → `../prototypes/manager/team/01-team-list.html`), using the standard relative-path convention (`../<journey>/<file>.html` within the same actor, `../../../<other-actor>/prototypes/<journey>/<file>.html` across actors). Before declaring a prototype done, grep the folder for `href="#"` on `sidebar-nav-item`/`bottom-nav-item`/`bottom-sheet-item` classes, and for any nav item whose href resolves to the current file under a different journey's label — both are bugs.

---

### ❌ A branded public screen drawing its fields with the faint `--ba-secondary` edge

The field border in the real app is `--ba-field-border`, derived by `applyBranding()` to reach 3:1 against the page and the fill; the secondary colour is almost the page colour on most tenants, so a `--ba-secondary` border makes the field invisible.

**Fix:** a screen of the branded public booking, submit-info or phone-completion flows opts in with `<body class="branded-fields">`, and `shared/tokens.css` draws `.form-input` with `--ba-field-border` (focus and the red invalid outline still win). A hand-written prefix box (the `+55` span) uses `border: 1px solid var(--ba-field-border)` directly. Dashboard and account prototypes never use it, and the lead-form and availability-alert screens keep their own look.
