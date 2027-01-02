# Test catalog - Ikaro

> **When to load:** choosing which integration, component or Playwright specs cover a change, labelling a new spec, or checking which tests run locally, on a PR and on `main`.
> **Tags:** testing

Every backend integration spec, BFF component spec and Playwright spec declares a **tier**; every Playwright spec also declares its **areas**. The headers are the source: this file lists no specs, the commands below print them.

## Tiers

| Tier | A failure would | Examples |
|---|---|---|
| `critical` | lose data or money, cross a tenant boundary, break sign-in, or stop a customer from booking | charging and payment, the tenant-access guard, login, submitting a booking, purging a tenant |
| `standard` | break anything else | a list filter, a settings form, a notification template |

The tier is per file and follows the file's **main subject**. The table above is the meaning; the rule below decides.

### The rule for a new spec

A spec is `standard` unless all three hold:

1. Its main subject is one of five guards: sign-in, customer booking, charging, tenant isolation, data deletion.
2. If it fails, a user is harmed: money or data is lost, another tenant's data is reachable, someone cannot sign in or a customer cannot book. A wrong screen, filter, message or setting is not this.
3. No `critical` spec already guards that harm on that flow. If one does, add the case to it, or mark the new spec `standard`.

When unsure, `standard`: `main` runs it all the same. A new `critical` spec names, in the story's test plan and the PR body, the harm it guards and why no existing `critical` spec covers it. A change to a spec's tier is reviewed the same way.

| Guard | `critical` | `standard` |
|---|---|---|
| Sign-in | the staff lookup at login | the branded alert of a failed sign-in |
| Customer booking | creating and changing a booking | a further resource or basket variant of it |
| Charging | the payment webhook | an operator's charge summary |
| Tenant isolation | the guard that denies another tenant's read | a feature-gating case of one context |
| Data deletion | the whole tenant purge, all participants | one participant's purge spec |

Tenant isolation keeps at least one `critical` spec in every bounded context.

### The limit

`criticalLimit` in `scripts/test-areas.json` caps the number of `critical` specs per suite, and the `test-catalog` detector fails above it. Raise it only when a new spec passes the rule, in the same change, and say why in the PR. Lower it when specs leave.

## Areas

Areas are for Playwright only: a browser test's imports do not show which app code it exercises. Integration and component specs carry none, because Jest finds the related ones by import tracing. Each area's source paths are in `scripts/test-areas.json`.

| Area | Covers | A change touches it when it edits |
|---|---|---|
| `booking` | public booking and service pages | the booking journey, service pages, the booking context |
| `customer-account` | my-account and the profile prompt | a customer's bookings, reservations, alerts or profile |
| `staff-agenda` | dashboard bookings, schedule, approvals | the agenda, booking detail, scheduling exceptions |
| `catalog` | services and resources | service or resource management |
| `hotsite` | editor, templates, chatbot, localization, not-found | the public hotsite or its editor |
| `leads` | lead forms and the lead list | the lead form or lead handling |
| `loyalty` | loyalty screens | points, balances, redemptions |
| `billing` | billing and trial signup | plans, charges, suspension, signup |
| `auth-team` | logins, tenant switch, team | staff management or the sign-in pages |
| `platform` | platform owner, tenant purge, settings | tenant settings or owner operations |

## What runs when

| When | Integration and component specs | Playwright | Web unit specs |
|---|---|---|---|
| Local self-verify | the specs written and the related ones, `pnpm local:int` | the specs the change touches, `pnpm local:e2e <spec>` | the related ones, `pnpm test:related` |
| `/pre-pr` | related specs (`jest --findRelatedTests`), or the story's named specs when most of the suite is related | not run | not run |
| PR CI (app change) | all | all | all |
| `main` (push that changes test inputs) | all, before a staging deploy | all, before a staging deploy | all, before a staging deploy |

No tier or area changes what runs in CI today. Web unit specs carry no labels; how `pnpm test:related` picks them: `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure.

## Commands

```bash
pnpm test:catalog list                          # every catalogued spec
pnpm test:catalog list --tier critical
pnpm test:catalog list --area billing           # Playwright specs of one area
pnpm test:catalog select <changed path>...      # what a change selects, per suite (JSON)
pnpm test:catalog select --include-critical <changed path>...
```

`select` answers per suite with `all` (why everything is selected, or `null`) and `specs`. The first rule that matches a path wins: a changed spec selects itself; a `runEverything` path selects all; a `skip` path selects nothing; then, for Playwright, `e2eShared`, deleted or unmapped paths select all and a mapped path selects its areas; for integration and component specs, Jest traces the imports of a changed `.ts` file under that app's `src/`, and anything it cannot trace selects all. Two backend specs read source files from disk, so any backend source change selects them (`alwaysOnBackendChange`).

## Labelling a spec

The header is the first lines of the file, before the imports:

```ts
// @tier standard
// @area billing, auth-team
```

`@area` is for Playwright specs only. The `test-catalog` detector (`pnpm architecture-check`) fails a missing, repeated or unknown label, a map path that matches nothing, an area with no spec and a difference between the map's areas and the table above. It also fails more `critical` specs than `criticalLimit` allows. Otherwise it checks spelling and existence only: whether a tier is right and whether an area's paths are complete is for review.

## Changing an area

A spec carries the area of every dashboard page it visits, not only of the feature it is about: the landing page after a sign-in or the page a back link returns to counts.

Public tenant pages (`apps/web/app/[slug]/**`) belong to no area on purpose: journeys cross them, so a change there selects every spec. Do not map them. The map is not proven complete anywhere: a change to a mapped component, feature or context can still reach a spec of another area, so a consumer that runs only the selection must allow for that.

Edit `scripts/test-areas.json`, the Areas table and the specs' headers in one change. Map a path only when it clearly belongs to the area: an unmapped path selects everything, which is safe, while a wrong mapping skips a test. The matcher supports `*` and `**` only, so a Next.js dynamic segment is written as `*`.
