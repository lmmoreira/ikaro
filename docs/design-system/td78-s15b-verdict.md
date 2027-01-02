# TD78 Story 15b: verdict on the authoring path for a planned journey

> **When to load:** migrating a journey to exported spec screens (TD78 Stories 16 and 19), or judging what those screens prove.
> **Tags:** prototypes

**Date:** 2026-12-31 · **Story:** TD78-S15b (`td/TD78-IKARO-DESIGN-SYSTEM-AND-PROTOTYPE-ALIGNMENT.md`) · **Journey:** `guest/book-a-class` (M24, unbuilt)

## Verdict

The method works for both kinds of journey. For a **built** journey (15a, `manager/equipe`, `docs/design-system/td78-s15a-comparison.md`) the export is the real page with fixtures and matched the running app at 1280 px and 390 px. For a **planned** journey it is a reviewable composition of shipped pieces: it proves layout, states, navigation and copy, not the behaviour of the component that does not exist yet.

## Old and new screens

There is no app to compare with, so the comparison is with the old hand-written pages, by eye at 1280 px and 390 px.

| Old screen | New screens | What changed and why |
|---|---|---|
| `01-class-agenda` | `01`, `01a`, `01b`, `01c` | Loading, empty and fetch-error states added. The day strip is the hotsite's own component. One day is shown; the day strip and filters are marked as not simulated |
| `02-class-access` (one page, three states behind a switcher) | `02`, `02a`, `02a2`, `02f`, `02b2`, `02b3`, `02b4`, `02b5`, `02b6`, `02b7`, `02b8`, `02b9`, `02f2` | One page per state. A customer without a contract pays in person and gets no free class (UC-087); the old page offered it |
| link sent (inside `02`) | `02b` | The four outcomes are prototype controls on the page |
| `02c-guest-verified` | `02c`, `02c2`, `02e` | Confirmed, pending approval and session filled are separate (UC-097) |
| `02d-guest-verification-expired` | `02d` | Restart only: the old page also offered the waitlist, which UC-097 A1 does not |
| `03-waitlist` | `03`, `03c`, `03e`, `03f`, `03g`, `03h`, `03i`, `03j` | One seat per customer; the old page queued a group of two (UC-090). The login boundary is its own page |
| `03b-waitlist-erro` | `03b` | Renamed to English |
| `04-business-profile` | none | Dropped: no use case or story, and the hotsite already shows the same information |

Navigation: every branch of the old pages is reachable by click, plus the two access tabs. The frame is the studio tenant's real hotsite header and footer, so the header menu and footer replace the old pages' minimal top bar.

## Status cues

The first export drew every message as the same panel. Success, waiting and warning states now use the feedback box, which gained a `warning` variant for this, and an icon above the heading of an outcome.

## What the method cannot do

- **No behaviour.** Forms do not validate, filters and the day strip do not change the list, and a button leads where the definition says. A state exists only if a screen is defined for it.
- **No proof of the future component.** M24-S19 replaces the drafted markup with its components and may change the layout.
- **Layout not covered by a catalogued piece is composed inside the journey** (the status icon, skeletons). A second journey that needs the same piece is the signal to catalogue it.
- **Text is exported in `pt-BR` only.** The `en` copy is rendered by the journey spec, not published.
- **The session is a stub.** The customer header shows the shell fixture's user, so journey fixtures use that name.
- **The browser check is local** (`pnpm local:e2e --exec pnpm design-system:screens:browser`); CI runs only the drift and component specs.

## For Stories 16 and 19

- A new tenant-branded journey needs a definition, fixtures, two locale files and its manifest; a new tenant needs two shell variants in `shells/hotsite-frame.tsx` and `shells/variants.ts`.
- Name fixture files `*.fixture.ts`: the stylesheet scan reads journey screens and skips specs and fixtures.
- A class used only in `render-screens.tsx` is not compiled; screens' classes belong in the journey folder.

## Why `journey-integrity` skips colours on exported pages

The shipped components emit fixed colours (the feedback message's palette, the day strip's shadow). Replacing them with tokens would change the tenant hotsite, which this story does not do, and copying the values into the detector would break on the next component. So the colour rule skips only a `prototypes/` page that carries the exporter's header, and a spec fails a page that claims the header outside a listed journey. Every other rule still runs on those pages.
