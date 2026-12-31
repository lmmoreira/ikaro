# TD78 Story 15a: exported screens compared with the running app

**Date:** 2026-12-31 · **Story:** TD78-S15a (`td/TD78-IKARO-DESIGN-SYSTEM-AND-PROTOTYPE-ALIGNMENT.md`) · **Journey:** `manager/equipe`

**What was compared.** For each screen, three full-page screenshots side by side at 1280 px and 390 px: the running app (local stack, seed tenant `lavacar-beloauto`, a manager signed in through dev-login), the export under `prototypes/manager/team/`, and the earlier hand-written page under `journeys/manager/prototypes/equipe/`. The capture script was a one-off and is not committed. The comparison was made by eye, not by pixel threshold: the app and the export show different data, so a pixel count would measure the data.

**Result.** For `01`, `02`, `02b`, `03`, `03b`, `03c` and `04`, the export and the app have the same layout, components, copy and controls at both widths. The seed tenant cannot reach the last-active-manager refusal on its own, so for `03c` the app's `PATCH /staff/:id/deactivate` answer was replaced in the browser with the `409 STAFF_LAST_ACTIVE_MANAGER` problem.

## Remaining differences between the export and the app

| Difference | Cause |
|---|---|
| Tenant, user and member names, e-mails, list counts | Fixtures against seed data |
| Date in the topbar | The generated shell partials use a fixed date |
| A "Leads" item in the sidebar | The shell fixture has the lead form enabled; the seed tenant does not |
| "?" avatar, e-mail as the title and an empty name field in the app | The seeded staff records have no name; the export's members have one |

## What the earlier hand-written pages show that the app does not

These are the differences the export removes.

- A "(você)" marker and an invitation date in the list rows, and coloured avatars.
- The literal text "[Nome]" in the deactivation confirmation.
- Role names "Funcionário" and different role descriptions on the edit page, with the role options in the opposite order.
- A different message on the last-active-manager refusal.
- A side text beside the deactivation buttons, and a second "Voltar para Equipe" button on the self-deactivation refusal.
- Below 1024 px, the "Mais" sheet drawn over the page, no card around the forms and no role badge in the topbar.
- No "Reservas a resolver", "Leads" or "Assinatura" navigation items: the page was drawn before they shipped.

## Defects the work found in production UI, fixed in the same change

- The dashboard sidebar and a form's action pane were two unnamed `aside` landmarks, which fails axe's `landmark-unique`. The sidebar is now labelled.
