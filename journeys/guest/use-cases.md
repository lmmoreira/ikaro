# GUEST — Use Case Inventory

Source: `docs/USE_CASES.md`. Working checklist for journeys in this folder — the unauthenticated visitor on a tenant's public hotsite.

| UC | Title | Notes | Journey file |
|---|---|---|---|
| UC-001 | Guest Requests Booking (No Authentication) | The booking is born `APPROVED` when every service of the basket resolves to `AUTO_CONFIRM` (TD65): the success screen then reads "Agendamento confirmado!" (`04j`) | `book-a-service.md` |
| UC-011 | Guest Views Real-Time Calendar Availability | Shared algorithm with `customer/` booking flow | `book-a-service.md` |
| UC-061–068 | Resource-scoped/bundled/legged/variable-duration/intake booking extensions | Promoted 2026-08-31 from `docs/discovery/multivertical-booking/` for `M23` (Cluster 3). Backend/BFF shipped (M23-S01–S03) plus `M23-S29` (public read APIs); frontend = `M23-S11a` (steps, intake, picker, success box — ✅ built) + `M23-S11b` (bundle/journey, variable duration, combined-basket summary/review/success — ✅ built; screens `03e`/`04g`/`04h`/`04i`/`10c`). UC-066 = the picker flow (a staff directory is deferred). Automatic resources have no screen; one picker serves every resource type. Intake step: its own step after Personal Info (see `book-a-service.md`). TD72 (planned): several requirements of one type per service — prototypes `05i`/`05j`/`04k`/`04l`, GAP until TD72 Story 6. | `book-a-service.md` |
| UC-072 (entry) | Guest starts an availability alert from the booking flow | Alt flow only — the alert itself is created by an authenticated customer (`customer/use-cases.md`). The calendar step shows "Avise-me quando abrir" when the basket holds exactly one alert-eligible service; the button links to the alert page of the booking flow, which shows a login-required card to a guest, and after login/account creation the guest lands on the same page. Story `M23-S31` — ✅ built. | `book-a-service.md` |
| UC-109 | Visitor Opens a Service Page | Public service page `/{slug}/services/{serviceSlug}` with the service's long description, photos, inclusions and preparation notes, then a service-preselected booking. The page exists only while the manager has it published (UC-013 A5, `staff/use-cases.md`). Built — `TD56-S03`. | `service-detail.md` |
| UC-122 | Hotsite Is Effectively Unpublished When Suspended | The neutral "Página indisponível" page with the team and customer login bar, shared by every unpublished or suspended hotsite and by a published hotsite whose lead-form module is disabled, on every public hotsite route; never reveals why. Promoted from `docs/discovery/tenant-billing/` for the planned Billing milestone. Shipped (M25-S30). | `unpublished-hotsite.md` |
| UC-127 | Visitor Signs Up for a Trial (Self-Service) | Promoted from `docs/discovery/tenant-billing/` for the planned Billing milestone. Google sign-in, business name, slug, country, CPF/CNPJ (BR) and terms, with Turnstile on the final submit; ends at the account-created page (the invitation email continues in `staff/login.md`). The BFF and backend half is built (M26-S24) and so are the pages (M26-S33). | `ikaro-trial.md` |
| UC-128 | Visitor Reads Public Prices and Checks a Slug | Same promotion. Price table (Brasil only until M28; a failed price load never blocks signup) and a throttled slug-availability check. The routes are built (M26-S22, S23) and so is the page (M26-S33). | `ikaro-trial.md` |
| UC-085, UC-088, UC-090, UC-097 | Browse class agenda, guest multi-attendee group booking, waitlist boundary, guest email verification | Promoted 2026-08-31 from `docs/discovery/multivertical-booking/` for `M24` (Cluster 4). Draft — not yet shipped. Story: `M24-S19` (frontend; backend in M24-S04/S07). | `book-a-class.md` |
| UC-005 (A2) | Guest submits requested info | Alt flow only — main flow (admin requests info) lives in `staff/use-cases.md`. Fully implemented (`M13-S38`/`S39`/`S40`, all ✅ Done), incl. guest tokenised-link endpoint (`PATCH /v1/bookings/:id/submit-info/guest?token=`). Email link uses `/bookings/:id/submit-info?token=` (renamed from `/responder` as part of the same story). | `submit-info.md` |
| UC-033 | Guest Asks Chatbot a Question | Implemented M19 (M19-S05 backend, M19-S09 BFF, M19-S11 widget). | `ask-chatbot.md` |
| UC-034 | Guest Checks Chatbot Availability | Widget mount-time pre-flight check. Implemented M19 (M19-S06 backend, M19-S09 BFF, M19-S11 widget). | `ask-chatbot.md` |
| UC-038 | Visitor Sees the Lead Form Teaser | Built (M20-S07/S09). Teaser renders on `shared/hotsite.html`, no dedicated screen. | `submit-lead-form.md` |
| UC-039 | Guest Submits the Lead Form | Built (M20-S07/S09). | `submit-lead-form.md` |
| UC-040 (A1) | Guest hits the `CUSTOMER_ONLY` login gate | Alt flow only — main flow (authenticated customer submits) lives in `customer/use-cases.md`. Built (M20-S09). | `submit-lead-form.md` |

## Exit point

A guest who clicks "Entrar com Google" leaves this folder's journeys and enters `customer/login.md` (UC-021).
