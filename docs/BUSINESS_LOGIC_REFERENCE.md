# Ikaro — Business Logic Reference (Visual)

> **When to load:** implementing or changing a complex rule that spans several use cases or aggregates (resource-scoped scheduling, booking window, booking duration / intake / attendees / reschedule, the customer cancellation window, the full booking detail, recurring reservations, the worklist, availability alerts, no-show, hotsite template application, the loyalty earn-and-settle on a completed booking, and Billing: subscription state and suspension, the charge lifecycle, the provider webhook, charge issuing, the status sweep, reconcile, self-heal, dunning reminders and manager emails, manager reads, payment links, the billing identity, the plan save, the self-signup trial rule and the tenant purge: warning sweep, admission, job steps, retry and the provider step); read the one section for your context. Aggregate shapes are in `docs/DOMAIN_MODEL.md`, flows in `docs/USE_CASES.md`.
> **Tags:** backend

**Audience:** developers and AI agents who need to understand a genuinely complex, cross-cutting piece of business logic without re-deriving it from prose scattered across several docs.

**Scope:** algorithms, state machines, and formulas that span multiple use cases or aggregates within one bounded context — the kind of logic that's easy to get subtly wrong from memory and expensive to re-verify from scratch. This doc does **not** duplicate the canonical sources:
- Aggregate shapes/invariants → `docs/DOMAIN_MODEL.md`
- Event payloads → `docs/DOMAIN_EVENTS.md`
- Use-case flows/alternative flows → `docs/USE_CASES.md`
- Schema DDL/constraints → `docs/DATABASE_SCHEMA.md`

Everything below cross-references those instead of restating them.

**Structure:** one section per bounded context, added **incrementally** — a section is written the first time a story in that context introduces business logic complex enough to earn it, not upfront for every context. `/story-discovery`'s own checklist flags when a new story likely needs a new/updated section here; `/mark-done`'s stale-reference sweep checks existing sections against what actually shipped. A bounded context with no section below simply hasn't had complex-enough logic land yet — that's not staleness, it's "not written yet."

---

## Booking — Resource-Scoped Scheduling & Availability (M21–M22)

### Why this exists

Through M21, "is the tenant free at this time" was answerable from one `Booking` row's own `scheduledAt`/`totalDurationMins` — one exclusion constraint (`EX_booking_bookings_approved_slot`, retired by M22-S03) protected the whole tenant as a single unit. Starting with M22, a `Service` can require a specific resource (or a bundle of several, or a different resource per leg of a multi-stage service), so "is this booking possible" became "is every resource this booking needs simultaneously free for its own sub-window" — a materially different algorithm, described below.

### Resource requirement shapes

A `Service`'s `resourceRequirements`/`legs` fields (M22-S01) determine which shape applies:

| Shape | Service configuration | Meaning | Example |
|---|---|---|---|
| **Degenerate** | `resourceRequirements: []` (the default — no service starts with one configured), or exactly one `{ type: LOCATION, resourcePoolIds: null/[] }` requirement, and no `legs` | Falls back to the tenant's single backfilled `LOCATION` resource — byte-identical to the pre-M21 whole-tenant booking model. Exact check: `isDegenerateService()` in `availability-resource-scope.helpers.ts`. | Car wash's original "Lavagem Simples" |
| **Flat, single requirement** | One entry in `resourceRequirements`, no `legs` | The resolved resource(s) block the line's *whole* duration | A single hairdresser's chair |
| **Flat, bundle** | 2+ entries in `resourceRequirements`, no `legs` | **Every** requirement must have its own free candidate *simultaneously* — intersection | A service needing a ROOM **and** an EQUIPMENT unit together |
| **Legged** | `legs: [{ legIndex, durationMinutes, resourceRequirements, transitionGapAfterMinutes }, ...]` | Each leg has its own duration, own resource requirement(s), and own resource — sequenced by `AvailabilityService.computeLegSpans()`, not the flat model | A multi-stage spa treatment |

Recurring reservations (UC-070) accept the degenerate shape (no requirement, or the stored unrestricted `{ LOCATION, NONE }` row), the "flat, single requirement" shape with one explicit `CUSTOMER_CHOICE`/`AUTO_*` requirement of quantity 1, and, since TD49 Story 0, a **bundle**: several such requirements (staff + room, an older location + staff service). A legged service and a requirement of quantity above 1 are refused (`assertServiceEligible()`). Every service runs through its list of "effective requirements" — its explicit requirements, or the same `{ LOCATION, NONE }` default a one-off booking falls back to — so the conflict check, the lock and the occurrence plan hold every requirement's resource exactly as a one-off booking does. The assignment policy is derived from the service: `FIXED_ASSIGNMENT` when any requirement is `CUSTOMER_CHOICE` (a mixed bundle included: only the picks get an assignment row, the automatic requirements are resolved per occurrence), otherwise `RESOLVE_PER_OCCURRENCE`, which writes no row and counts against the per-service cap. An occurrence is refused when **any** requirement is unsatisfied, and the whole request with it; the plan never gives one resource to two requirements of an occurrence. Picks are keyed by requirement id (TD72-S03, through the one-off booking's resolver): the stored row names the requirement it fills, an approval replays only rows whose id the service still holds and never matches a `NULL` id by type (a removed requirement's resource cannot attach itself to a new requirement of the same type), and the occurrence plan assigns requirements that share resources exactly (`assignUnits`, fixed requirements first, then the pick, the least-loaded `AUTO_ANY` resource, the lowest-id pool unit) instead of one requirement at a time, so a term is refused only when no assignment serves every requirement. Approval repeats the eligibility check against the current service, so an edit made while the request waited refuses it.

A requirement's `resourcePoolIds` (when set) restricts candidates to that explicit list; when unset, candidates are every active resource of the requirement's `type` for the tenant. `requiredQuantity` (default 1) is how many *distinct* resources that one requirement needs simultaneously — this is what makes a requirement "fungible pool" shaped (`requiredQuantity > 1`) versus "single resource" shaped (`requiredQuantity === 1`), independent of the `selectionMode` field. A requirement is only saveable when its candidate set (the explicit non-empty `resourcePoolIds`, otherwise every active resource of the `type`) holds at least `requiredQuantity` resources — enforced by `assertResourceRequirementsAvailable()` at write time (`quantity-exceeds-candidates`, 422) because neither availability nor occupancy resolution could ever satisfy it. `selectionMode` (`NONE` / `CUSTOMER_CHOICE` / `AUTO_ANY` / `AUTO_FUNGIBLE_POOL`) is carried on the `ResourceRequirement` value object; through M22 it was a UX/booking-flow signal not yet branched on by resolution — **as of M23-S01, the write path (only) is selectionMode-aware**, per its own subsection below. The read/availability path (the algorithm immediately below) never auto-selects anything and takes the union of every eligible candidate for a requirement — with one exception, added by M23-S29: a customer's validated pick for a `CUSTOMER_CHOICE` requirement *pins* that requirement's candidate set to the chosen resource(s) (see "Pinned selections and a chosen duration" below); an unpinned `CUSTOMER_CHOICE` requirement keeps the union.

### Availability computation algorithm

Three read paths exist, chosen by `GetAvailabilityUseCase.computeSlots()`/`GetAvailabilitySummaryUseCase.execute()`:

```mermaid
flowchart TD
  A["Availability request: one or more serviceIds, a date or date range"] --> B{"Every requested service degenerate?"}
  B -->|Yes| C["Degenerate path: tenant's LOCATION resource"]
  B -->|No| D{"Explicit resourceId in the request?"}
  D -->|Yes| E["Explicit-resource path: that one resource"]
  D -->|No| F["Resource-scoped path"]

  C --> G["AvailabilityService.calculate()"]
  E --> G
  G --> G1["Candidate start times = business hours minus closures minus existing occupancy, using the LAST requested service's own bufferAfterMinutes override"]
  G1 --> G2["Byte-identical to pre-M22 tenant-wide behavior"]

  F --> F1["Outer candidate start times: same calculate(), empty occupancy = pure business-hours fit check only"]
  F1 --> F2["For each outer candidate start time"]
  F2 --> F3["resolveAvailabilityRequirementWindows: cursor across lines, computeLegSpans for legged services"]
  F3 --> F4["For each resolved requirement's window entry"]
  F4 --> I["Bundle requirement: needs >= 1 free candidate = every requirement in the entry list must clear"]
  F4 --> J["Fungible-pool requirement: needs requiredQuantity DISTINCT free candidates from that requirement's own pool"]
  I --> K["isWindowFree per candidate: resolveEffectiveHours + raw start/end occupancy overlap check"]
  J --> K
  K --> L{"Every requirement satisfied?"}
  L -->|Yes| M["Candidate start time is available"]
  L -->|No| N["Candidate start time is unavailable"]
```

Key files: `availability-query.service.ts` (single day), `availability-summary.helpers.ts` (date range — batches each distinct resource's schedule/occupancy once for the whole range, not once per day), `resource-scoped-availability.helpers.ts` (shared outer-slot orchestration), `availability-window-resolution.helpers.ts` (per-line/per-leg window resolution + the intersect/union combinator), `availability-window-candidates.helpers.ts` (the shared per-calculation `WindowResolutionContext` and promise-cached candidate loading), `availability-lines.helpers.ts` (the per-request `AvailabilityLine`s — quoted duration + validated pins — built once up front, M23-S29), `resource-pool.helpers.ts` (the one pool rule shared by the write path, the read path and the public resource-options read), `resource-occupancy.helpers.ts` (the write-path orchestrator — same cursor/leg-span shape, delegates per-shape candidate building to `resource-occupancy-candidate-builders.helpers.ts` and per-requirement resolution to `resource-requirement-resolution.helpers.ts`, split out M23-S01 for file length).

### Pinned selections and a chosen duration (M23-S29)

`GET /schedule/availability` and `/summary` accept the customer's `CUSTOMER_CHOICE` picks (`resourceSelections`) and the chosen duration of the one `CUSTOMER_SELECTED` service (`durationMinutes`). Both are resolved **once, up front**, into `AvailabilityLine`s (`availability-lines.helpers.ts`) — each line is a requested service plus its quoted duration plus its validated pins — which the three read paths then consume. The write-path `ResolutionContext` helpers are not reused (a separate engine that throws instead of degrading); only the pure pool rule (`isInResourcePool`, `resource-pool.helpers.ts`) is shared between the write path, the read path and the public resource-options read.

```mermaid
flowchart TD
  A["resourceSelections and/or durationMinutes present?"] -->|No| B["Plain lines: service.durationMinutes, no pins — byte-identical to before"]
  A -->|Yes| C{"More than one CUSTOMER_SELECTED service and durationMinutes sent?"}
  C -->|Yes| X1["422 BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES"]
  C -->|No| D["CUSTOMER_SELECTED service: BookingQuoteService.quote() — missing or out of range = 422 BOOKING_DURATION_OUT_OF_RANGE"]
  D --> E["For each pick: find the CUSTOMER_CHOICE requirement with that requirementId (an id of no requested service = 422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN)"]
  E -->|None| X2["422 BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE"]
  E -->|Found| F{"Resource of this tenant, active, right type, inside the pool?"}
  F -->|No| X2
  F -->|Yes| G["Pin: that requirement's candidate set is exactly the picked resource(s)"]
  G --> H["Read engine: pinned requirements use the pin; unpinned requirements keep the union of eligible candidates; bundle intersect / leg chain / requiredQuantity unchanged"]
  B --> H
```

Rules that are easy to get wrong:
- **Stricter than the write path on purpose.** `POST /bookings` ignores a selection entry that names a known non-`CUSTOMER_CHOICE` requirement (its replay of existing assignments depends on that); the read path rejects it (an id belonging to no requested service is `422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` on both), because a silently ignored pick would show the customer availability for a resource they never constrained.
- **A pin replaces the candidate set, it does not add to it.** With `requiredQuantity > 1` and fewer distinct picks than the quantity, the requirement can never be satisfied and no slot is offered — the read path never over-promises.
- **Unpinned `CUSTOMER_CHOICE` requirements keep the union** so the UI can show availability progressively before every pick is made; `POST /bookings` still requires the full selection.
- **A pinned service takes the resource-scoped path even if it is otherwise degenerate** (`LOCATION`-only) — a pin is meaningless to the tenant-wide model. A degenerate `CUSTOMER_SELECTED` service with only a duration stays on the degenerate path, using the quoted duration.
- **The duration threads through every read site** — the outer fit-check, flat-line windows, the degenerate path and the summary's per-day slots all read `line.durationMinutes`, never `service.durationMinutes`.
- **A legged service's windows never depend on a chosen duration.** Its length is the sum of its legs (UC-052), and the aggregate forbids combining `legs` with `durationPolicy = CUSTOMER_SELECTED` in both directions (`BOOKING_SERVICE_LEGS_CUSTOM_DURATION_CONFLICT`, 409). For data that predates that rule, the read path still validates a chosen duration (exactly as `POST /bookings` does) but builds a legged line's windows from the legs alone — the same as the write path, so the two never disagree. **A legged service's persisted `durationMinutes` is always that span** (M23-S11b: `Service.setLegs()` writes it, `Service.update()` recomputes it, migration `1748500000024` backfilled the older rows) — it matters because every booking line copies `durationMinutes` and the line-to-line cursor below advances by it, while only the legs' own windows come from the legs: were the two to differ, the line after a journey would overlap or leave a gap.
- **One `WindowResolutionContext` per calculation** (promise-cached candidate sets and resource rows, `availability-window-resolution.helpers.ts`) is shared by every candidate start time — and by every day of a summary — so a requirement's candidates are loaded once, not once per slot per day; slots, days and lines are then evaluated concurrently without duplicating a load.
- `resourceId` together with `resourceSelections` is a `400`: the explicit-resource view is a single resource's own schedule, not the service's requirements.

**Write path vs. read path divergence (M22 gap, closed by M23-S01 and M23-S32):** the read path unions across *every* free pool member, regardless of `selectionMode` — except that a `CUSTOMER_CHOICE` requirement pinned by the customer's pick (M23-S29, below) is narrowed to that resource. The write path's behavior now depends on `selectionMode` — see the subsection immediately below. For `AUTO_FUNGIBLE_POOL` the gap is closed as of M23-S32: the write path narrows the pool to units free for the exact window (each with its own trailing gap) and takes the first `requiredQuantity` of them by `resourceId` ascending, so a slot the read path advertises because *some* unit is free books onto that unit; the unit stays anonymous to the customer (UC-062), and a pool needs no workload balancing, so its tie-break is the id alone. `NONE` (a plain `LOCATION`) keeps the original first-eligible pick. The same holds for simultaneous requests: automatic selection reads occupancy while holding the lock on every unit it might pick (`lockCandidateResources()`, `resource-candidate-locking.helpers.ts`, called by `resolveBookingLinesResourceCandidates()` before the first line is resolved), so two requests on an empty pool queue behind each other, the second reads the first's committed row, and picks the other unit instead of colliding on the same one.

### Same-type requirements: one overlap group (TD72-S01)

A service (or a leg) may hold several requirements of one resource type (a lighting kit and a camera, both `EQUIPMENT`). Requirements are identified by their id, not their type: a pick, a candidate and an assignment row carry `requirementId` (`null` only for the synthetic LOCATION of a service with no requirement, which is never persisted).

**Overlap group.** All requirements of one flat line, or of one leg, start at the same instant, so one resource can fill at most one of their units. Separate lines and separate legs are independent groups, as before: the same resource in two legs (different windows) is allowed. A resource whose turnover runs into the next leg's window is an existing edge case this story does not change.

**Write path** (`resolveRequirementGroup`, `resource-requirement-group.helpers.ts`). Each requirement is first resolved on its own exactly as in the algorithm below (`resolveCandidateIds`, selectionMode-aware, same errors). When no resource is a candidate of two requirements of the group, that is the answer, with no extra work (every service with one requirement per type). Otherwise the group is solved as an exact assignment (`domain/resource-assignment-matching.ts`, Kuhn's algorithm in which a free candidate is always taken before another unit is moved): a `CUSTOMER_CHOICE` pick is a fixed single-candidate unit, an automatic requirement contributes `requiredQuantity` units over its ordered candidates. Two stages keep the established errors: stage 1 uses only candidates that are really usable for their own effective window (open per the hours gate, no closure, no conflicting HOLD/COMMITTED row); if that is infeasible, stage 2 matches over every eligible resource so `assertSlotFree` or the hours check names the real obstacle (409 / hours), and only a structurally infeasible group (pools too small, two requirements pinned to one resource) is a `422 BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE` naming the failing requirement by label. The assignment runs after the resource locks are taken (`lockCandidateResources` locks the union of every eligible candidate and every pick in one sorted call, so the lock set and its order are unchanged).

**Configuration check** (TD72 Story 4, `assertResourceRequirementsAvailable()` in `resource-requirement-availability.ts`, run for a flat service and once per leg). A service or leg may hold several requirements of one type, so saving it is refused unless the set can work: at most 4 requirements per type and a total `requiredQuantity` of at most 8 (this also bounds the matching above); at most one `LOCATION`; every requirement of a type that appears more than once has a label, unique within the type (trimmed, case-insensitive); and, per type, the exact assignment above succeeds when every requirement's units are matched to its candidates (the explicit pool, or every active resource of the type), so `{r1}`, `{r1}`, `{r2, r3}` is refused although it has as many candidates as units. Each refusal is a `422` with its own `BOOKING_SERVICE_RESOURCE_REQUIREMENT_*` code and a `field` naming the row (`resourceRequirements.<i>.<prop>`, in a leg `legs.<legIndex>.resourceRequirements.<i>.<prop>`). A request row with no `id` never matches by type once the service holds two or more requirements of that type: it is a new requirement when the request names stored ones of that type by id, and `422 …_ID_REQUIRED` when it names none. The check reads the active resources at save time; a resource deactivated later is met at booking time, as for one requirement.

**Read path** (`groupSatisfied`, `availability-window-resolution.helpers.ts`). The availability engine builds one group per flat line and per leg, takes each requirement's free candidates for the exact window, and a group is offered when every requirement has its quantity and, when candidate sets intersect, the same assignment succeeds over the free sets. The read verdict therefore equals what the write path then does: a slot is offered exactly when a booking can fill it.

**Picks.** A pick is `{ requirementId, resourceId }`; an id no requested service holds is `422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN`. A by-type pick no longer exists (removed in TD72 Story 7); a pick for a non-`CUSTOMER_CHOICE` requirement is ignored. Stored assignments are replayed by requirement id; a row without one (a booking written before TD72) is mapped by service, leg and type when that names exactly one requirement.

### selectionMode resolution algorithm (M23-S01)

Real, `selectionMode`-aware resolution — choosing *which* resource gets assigned — only exists on the **write path** (`resource-requirement-resolution.helpers.ts`'s `resolveCandidateIds()`), triggered from `RequestBookingUseCase`/`RequestAuthenticatedBookingUseCase`/`CreateBookingByStaffUseCase` (fresh input) and replayed by `ApproveBookingUseCase`/`RescheduleBookingUseCase` (no fresh input available at those points — see below):

```mermaid
flowchart TD
  A["resolveCandidateIds(requirement, chosenResourceIds, windowStart)"] --> B{"requirement.selectionMode"}
  B -->|CUSTOMER_CHOICE| C{"[...new Set(chosenResourceIds)].length >= requiredQuantity?"}
  C -->|No| D["BookingResourceSelectionRequiredError (422)"]
  C -->|Yes| E["Return the deduplicated ids"]
  E --> F["lookupResource() per id: active + type + tenant-scoped (findById) + resourcePoolIds membership if restricted"]
  F -->|fails any check| G["BookingServiceResourceTypeUnavailableError (422)"]

  B -->|AUTO_ANY| H["resolveEligibleResources: ONE findByTenant(type, isActive) query, filtered to resourcePoolIds when restricted"]
  H --> H2["preferFreeResources: findConflictingResourceIds against EACH candidate's own effective window — raw window (a flat line's lineEnd, or a leg's own computeLegSpans end) + that candidate's own trailing buffer/turnover gap"]
  H2 --> I["countActiveByResource(tenantId, freeIds, tenant-local day bounds of windowStart)"]
  I --> J["Sort ascending by workload count, resourceId as stable tie-break (UC-063 A1)"]

  B -->|AUTO_FUNGIBLE_POOL| K2["resolveEligibleResources, then preferFreeResources (fewer than requiredQuantity free → full list), sorted by resourceId ascending — no workload sort (M23-S32)"]
  B -->|NONE| K["resolveEligibleResources only — original deterministic first-pick, unchanged"]
```

- **AUTO_ANY's tie-break only applies among candidates already free for the exact requested window** (UC-063 A1's own wording — "more than one staff member is free... System selects the one with the least already-locked workload"). `preferFreeResources()` narrows to the conflict-free subset (via `findConflictingResourceIds`, the same method the final `assertSlotFree()` backstop uses) *before* the workload sort runs — otherwise a candidate with lower total day-workload but a real conflict at the exact window could be preferred over a busier-overall candidate that's genuinely free, incorrectly 409ing a bookable slot. Applies equally to flat **and legged** requirements: a leg's own raw `[startsAt, endsAtWithTurnover)` span is knowable from the service's static leg definitions alone (`computeLegSpans`, called with zero turnover, is independent of which resource ends up chosen for the leg — only that resource's own trailing turnover extension isn't known yet), so `resolveLeggedLineCandidates` computes every leg's span *before* resolving resources and feeds each leg's own span into the identical pre-filter flat lines get. If every eligible candidate appears busy, the filter (for a multi-unit requirement: when fewer than `requiredQuantity` units are free) falls back to the unfiltered list so the normal `requiredQuantity`/`assertSlotFree` error paths still fire correctly — this is what preserves UC-065 A1's atomic all-or-nothing design: preferring a free candidate up front only reduces needless 409s, it never substitutes for the final cross-line `assertSlotFree()` check.
- **The pre-filter checks each candidate's own TRUE effective window, not a shared raw window.** The window actually persisted/checked for a chosen resource extends past its raw window by that specific resource's own trailing buffer/turnover gap (`effectiveFlatGapMinutes(bufferAfterMinutes, resource.turnoverMinutes)` for a flat line, or the resource's own `turnoverMinutes` for a leg) — a resource with a longer turnover can be busy only during that trailing extension while still appearing "free" against the raw window alone. `preferFreeResources()` takes an `effectiveGapMinutes(resource)` callback and builds one conflict-check window per candidate rather than one shared window for all of them. Both `resolveFlatLineCandidates()` and `resolveLeggedLineCandidates()` (`resource-occupancy-candidate-builders.helpers.ts`) define this gap function once and pass the identical closure into both the pre-filter and the final candidate build, so the two can never compute a different answer for the same resource.
- **`resolveEligibleResources()` always loads the tenant's full active set of the requirement's type in ONE `findByTenant()` query, populating `ctx.resourceCache` from it** — never a per-candidate `findById()` loop. A `resourcePoolIds`-restricted requirement filters that same loaded set down to the configured pool ids, rather than returning the raw pool ids unfiltered: a pool is a fixed, curated list that can drift out of date (a member deactivated since it was configured), and returning it unfiltered let a since-deactivated pool member reach the workload sort, possibly win the tie-break over a genuinely eligible member, and then fail the *entire* requirement at the final `lookupResource()` check — even though an active, free pool member existed. Both fixes (the N+1 query and the stale-pool-membership correctness gap) share this one function because they share the same root cause: eligibility was previously computed from bare ids without ever loading (or filtering by) the actual `Resource` rows.
- **`resourceSelections`** (`POST /bookings` body, `ResourceSelectionInput[]`) is keyed by `requirementId` (`{ requirementId, resourceId }`). Deduplicated before the `requiredQuantity` check — a client submitting the same resourceId twice can't satisfy a multi-unit requirement with one physical resource. An entry naming a non-`CUSTOMER_CHOICE` requirement of a booked service is simply unused, never an error — this is what makes replay-based re-resolution (next bullet) safe; an id belonging to no requirement of a booked service is `422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN`.
- **Duplicate-service disambiguation:** two lines booking the *same* service (`docs/API_CONTRACTS.md`'s "duplicates are allowed — two Basic Wash lines = two cars") share one `requirementId` key, so a plain `Map.get(key)` can't tell which occurrence a submitted selection belongs to — the first version of this algorithm resolved every occurrence against the SAME first-submitted entry, silently discarding a customer's second choice with no error at all (worse than a 409, since sequential same-basket lines never actually overlap in time). `consumeSelections()` (`resource-resolution-context.helpers.ts`) instead shifts the next `requirement.requiredQuantity` ids off the front of that key's own queue and mutates it in place, so the Nth line-occurrence of a duplicated service consumes the Nth batch, in the client's own submission order — the same "order is preserved" guarantee the API contract already makes for `serviceIds`, extended to `resourceSelections`.
- **Approval/reschedule re-resolution replay:** `ApproveBookingUseCase`/`RescheduleBookingUseCase`/`RescheduleBookingAsCustomerUseCase` re-run the *entire* resolution (not just a re-check) every time, to stay the single source of truth for "what resources does this booking occupy". `ApproveBookingUseCase` has no HTTP body carrying a fresh `resourceSelections` at all. `deriveResourceSelectionsFromAssignments()` (`resource-occupancy.helpers.ts`) replays the booking's existing picks as `resourceSelections`, so a `CUSTOMER_CHOICE` pick survives re-resolution unchanged (the customer's confirmed staff member doesn't silently change at approval time) while `AUTO_ANY`/`AUTO_FUNGIBLE_POOL` requirements simply ignore the replayed entries and re-derive fresh, exactly as before M23-S01. Reads via the **live `resource_occupancy` projection** (joined to `booking_line_resource_assignments` for `resourceType`/`legIndex`), not the audit table directly — that table is append-only and never deletes a superseded row, so a booking rescheduled to a different resource more than once would otherwise resurface stale, no-longer-occupying resource ids. **Ordered by each row's own `booking_line_id`'s position within the caller-supplied line-id list** (`array_position()` in the TypeORM adapter's SQL), not just `quantity_position` — Postgres gives no defined secondary order among rows tied on `quantity_position` alone (`NULL` for every single-unit requirement, the common case), so without this a duplicate-service booking's two lines could replay with their assignments swapped, defeating the consume-in-order disambiguation above at approval/reschedule time specifically. **Reschedule-only override (M23-S03, UC-069):** unlike approval, both reschedule use cases *do* have an optional fresh `resourceSelections` in their request body — `mergeResourceSelections()` (`resource-occupancy.helpers.ts`) lets a body-supplied entry override the replayed pick for its exact `requirementId` key (a customer picking a different staff member on reschedule, or a staff A3 override), while every other key still replays unchanged; an override entry naming a non-`CUSTOMER_CHOICE` requirement is simply unused (an unknown id is `422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN`), same as `POST /bookings`'s own `resourceSelections` handling.
- **AUTO_ANY workload counting excludes the booking's own existing occupancy** (`countActiveByResource(..., excludeBookingLineIds)`, mirroring `findConflictingResourceIds`'s identical self-exclusion) — `resolveBookingLinesResourceCandidates()` always passes the resolution's own line ids as the exclusion set. A no-op at creation time (the lines are brand new); at approval/reschedule, without this a booking's own already-held `HOLD`/`COMMITTED` row would count as workload *against itself*, biasing the tie-break away from the resource it's already holding for no real reason.
- **Tenant isolation** falls out of `lookupResource()`'s existing `findById(id, tenantId)` call — a `resourceSelections` entry naming another tenant's resource id resolves to nothing and fails the same `BookingServiceResourceTypeUnavailableError` check as an inactive/wrong-type resource; no separate tenant check was needed.
- **`resourcePoolIds: []` (a real, empty, non-null array) means unrestricted, identically to `null`** — the same convention `isDegenerateService()`, `resolveEligibleResources()`, and `availability-window-resolution.helpers.ts`'s own pool check all already use. `lookupResource()`'s `poolRestricted` check must use `.length > 0`, never a bare truthiness check on the array itself — an empty array is truthy in JS, so a bare check would treat an intentionally-unrestricted `CUSTOMER_CHOICE` requirement (`ResourceRequirementSchema` has no `.min(1)` on `resourcePoolIds`, so `[]` is a real, saveable config) as "restricted to nothing," rejecting every selection.
- **Response identity fields:** `ResourceOccupancyCandidate.selectionMode` (stamped from the originating requirement) lets `toBookingResult()` (`booking-request.helpers.ts`) decide what to reveal — a flat `AUTO_ANY` candidate's `resourceName` (UC-063), or every legged candidate's full `itinerary` entry regardless of its own `selectionMode` (UC-065 — schedule disclosure isn't identity disclosure). `AUTO_FUNGIBLE_POOL`/`CUSTOMER_CHOICE` flat candidates reveal nothing (UC-062: pool identity must stay hidden; `CUSTOMER_CHOICE`: the customer already knows their own pick).
- **Conflict-error granularity:** `BookingSlotConflictService.assertSlotFree()` classifies a genuine submit-time conflict (UC-064 A2, UC-065 A1) using `ResourceOccupancyCandidate.isBundleMember` — stamped per-candidate at resolution time from its own line's requirement count (`resourceRequirements.length >= 2`, the story's own bundle definition), not inferred from the flattened conflict list's candidate count. Any conflicting candidate with a non-null `legIndex` → `BookingLegUnavailableError`; else any conflicting candidate with `isBundleMember` → `BookingBundlePartiallyUnavailableError`; else the original generic `BookingSlotUnavailableError`. An ordinary multi-service basket (two independent single-resource services, neither itself a bundle) correctly falls through to the generic message — inferring "bundle" from flat-candidate-count alone would mislabel that case.

### `resource_occupancy.lock_state` lifecycle

```mermaid
stateDiagram-v2
  [*] --> REQUESTED: PENDING request, degenerate service
  [*] --> HOLD: PENDING request, resource-scoped service (manual approval)
  [*] --> COMMITTED: staff-created booking (UC-108), recurring occurrence or reschedule born APPROVED, an AUTO_CONFIRM one-off request, or a pre-existing APPROVED booking backfilled by M22-S03's migration

  REQUESTED --> COMMITTED: staff approves
  REQUESTED --> [*]: reject or cancel (row deleted)

  HOLD --> COMMITTED: staff approves
  HOLD --> [*]: reject or cancel (row deleted)
  HOLD --> HOLD: customer answers an information request (hold_expires_at restarts for a full manualHoldMinutes)
  HOLD --> [*]: hold_expires_at passes on a PENDING booking (ExpireBookingHoldsJob cancels it, row deleted)

  COMMITTED --> COMMITTED: reschedule (release + reassign to the new window, same lock_state)
  COMMITTED --> [*]: reject or cancel (row deleted)
```

- **`REQUESTED`** exists so a degenerate (LOCATION-fallback) service's PENDING request never blocks a *concurrent* PENDING request for the same popular slot — it's structurally excluded from the GIST exclusion constraint's own `WHERE` clause (`lock_state IN ('HOLD','COMMITTED')`), preserving car-wash-vertical byte-identical behavior. It still blocks against an existing `COMMITTED`/`HOLD` row (the pre-check in `BookingSlotConflictService` isn't scoped by `lock_state`) — only REQUESTED-vs-REQUESTED is deliberately unguarded. `REQUESTED`'s only *read* consumer is M22-S05's manager day grid (`IBookingAvailabilityPort.findDayGridOccupancy()`) — every other read path (availability computation, conflict checking) queries `lock_state IN ('HOLD','COMMITTED')` only and never sees these rows.
- **`HOLD`** is the resource-scoped-service equivalent of a manual-approval pending booking — it *is* included in the GIST exclusion (two customers can't both hold the same real resource), and carries a `hold_expires_at`. **`hold_expires_at` is enforced by `ExpireBookingHoldsJob` (TD51), never by a query or the constraint:** it is set at request time to the longest `Service.bookingPolicy.manualHoldMinutes` among the booking's services from now, **never below 30**: 30 is a floor (`resolveHoldExpiresAt`, a null value counts as 30), so a configured value under 30 is accepted by validation but has no effect on a one-off hold. The exclusion constraint cannot depend on `now()` and no read query treats an expired `HOLD` as free, so an unanswered request keeps blocking its slot until the job runs (every 30 minutes on `cron-reminders`, its own consumer `booking-hold-expiry`). It runs for operational tenants only, so a suspended tenant's holds are not auto-cancelled and resume expiring on reactivation. Per tenant it finds the `PENDING` bookings with a `HOLD` row at or past its deadline (the partial `(tenant_id, hold_expires_at) WHERE lock_state = 'HOLD'` index), and for each one, in its own transaction: reloads the booking, skips it unless it is still `PENDING` and still past its deadline, calls `Booking.expireApproval()` (`PENDING → CANCELLED` by the `SYSTEM` actor, `cancelledBy` null, `cancellationReason = 'APPROVAL_EXPIRED'`) and persists through `saveTerminalBookingsInTransaction` (resource locks, saves, deletes the `HOLD` rows, dismisses the booking's open worklist entries). It raises `BookingCancelled` with `cancelledByHoldExpiry = true` and `cancelledBy = null`: the customer gets the dedicated `BOOKING_APPROVAL_EXPIRED_CUSTOMER` email, managers get none, and the availability-alert matcher still offers the freed slot.
  - **Only `PENDING` expires.** An `INFO_REQUESTED` booking keeps its hold while the customer has the question (waiting on the customer is not staff silence); the cost, accepted, is that a customer who never answers leaves it blocking the slot. When the customer answers (`INFO_REQUESTED → PENDING`) the hold restarts for a full `manualHoldMinutes`, so the job never expires a booking the moment its customer replies.
  - **Races are settled by the locks and the version check, not the clock.** Approve, reject, cancel and a customer's answer all change the booking; the job saves through the same optimistic version check, so exactly one wins and the loser sees `BookingConcurrentModificationError` (the job skips it; the use cases surface their usual 409).
  - **Approve refuses a passed deadline even if the job has not run** (`409 BOOKING_APPROVAL_HOLD_EXPIRED`, for `PENDING` and `INFO_REQUESTED` alike), so the 30-minute schedule only delays the cleanup. Reject and cancel still work in that gap.
  - **A degenerate (`REQUESTED`) booking and a `COMMITTED` one are never touched:** they carry no deadline. An `AUTO_CONFIRM` one-off request is born `APPROVED`/`COMMITTED` (`Booking.requestAutoApprovedBooking()`) and so carries no deadline either; a degenerate service under `MANUAL_APPROVAL` keeps its non-exclusive `REQUESTED` row.
  - (`RecurringBookingSchedule.approvalHoldExpiresAt` is a different mechanism with its own job, `ExpireRecurringBookingScheduleApprovalsJob`.)
- **`COMMITTED`** backs every approved booking, whether it arrived via staff approval, a staff-created booking, a recurring occurrence or reschedule born `APPROVED`, or the historical backfill or a one-off request whose services all resolve to `AUTO_CONFIRM`, born `APPROVED`.
- `booking_line_resource_assignments` (a *separate* table) is the immutable audit record of which resource a line was ever assigned to — `release()` only ever deletes `resource_occupancy` rows, never assignment rows; re-resolving the same `(line, resource, requirement, leg, quantity)` tuple (a reschedule back to the same resource, or an approval that reuses the request-time resolution) reuses the existing assignment row via an idempotent upsert rather than duplicating it.

### Buffer / turnover / transition-gap formulas

| Scenario | Formula | Where computed |
|---|---|---|
| Flat service, the line's own **last** position in a multi-service booking | `max(service.bufferAfterMinutes, resource.turnoverMinutes)` added once, after the line's own duration | `AvailabilityService.effectiveFlatGapMinutes()` — write path: `resource-occupancy-candidate-builders.helpers.ts`; read path: `availability-window-resolution.helpers.ts` |
| Flat service, a **non-last** line in a multi-service booking | No gap — the next line starts exactly when this one ends | same |
| Legged service, **each leg's own** `endsAt` | That leg's resolved resource's own `turnoverMinutes`, added only to that leg's own occupied window | `AvailabilityService.computeLegSpans()` is called once with **zero** turnover for every leg (turnover never affects leg *sequencing* — verified directly against its implementation); each resolved candidate then adds its own resource's turnover to its own raw span independently, so two different pool members for the same leg can carry different gaps |
| Legged service, **between** two legs | `leg.transitionGapAfterMinutes` — a static, per-leg, service-configured value, entirely independent of any resource's turnover | `computeLegSpans()`'s own cursor advance |
| Outer/coarse candidate-start-time generation (all three read paths) | The **last** requested service's own `bufferAfterMinutes`, falling back to the tenant-wide default only when the service has none set (`null` = inherit; `0` is an explicit override) — never the tenant default when a smaller override exists | `resource-scoped-availability.helpers.ts`, `availability-query.service.ts`, `availability-summary.helpers.ts` |

**Two end times per availability slot (TD51-S01).** The slot the engine offers carries `appointmentEndsAt` = `startsAt` + the summed line durations (a legged service's persisted duration is already its total span, transition gaps included) and `endsAt` = `appointmentEndsAt` + the last line's effective buffer (resource turnover is not in it: it is only known per candidate resource). `AvailabilityService.generateSlots()` computes both; the fit check, occupancy and conflict logic keep using the buffer-inclusive `endsAt`, so which slots are offered is unchanged. Everything a person reads (the slot picker, the review, confirmation and post-submission details, the reschedule screens, the staff conflict alternatives) shows the appointment end: `appointmentEndsAt`, or for a journey the end derived from the line durations; neither carries the buffer. A 50-minute service with a 10-minute buffer starting 09:00 is shown `09:00–09:50` and held through 10:00.

**One resolver for the service buffer (TD51-S00).** `Service.effectiveBufferAfterMinutes(tenantDefault)` (`bufferAfterMinutes ?? tenantDefault`) is the only place a `null` buffer is resolved; every read path and every write path (booking create, reschedule/reassignment, recurring materialization and request checks) uses it, so the gap an availability slot was offered with equals the gap persisted on `resource_occupancy`. The gap is persisted at write time and never recomputed, so a later tenant-default change affects only future bookings.

**Which rule held a resource, and why it is persisted (M18-S10).** The same formula is also stored *with its origin* on each `resource_occupancy` row at write time — `gap_minutes` + `gap_source` (`SERVICE_BUFFER` or `RESOURCE_TURNOVER`; NULL = no gap, or a row written before the columns existed) — so the manager's schedule can say who is held and why without recomputing from current config (which is wrong after any later edit). One rule, `resolveGap()` (`resource-gap-source.ts`, exposed as `AvailabilityService.resolveFlatGap()`): the larger of buffer and turnover wins, a **tie goes to the service buffer**, none when both are 0; only the booking's last line carries the service buffer, and a legged line's gap is its resource's turnover alone. Writers: create, reschedule and recurring materialization record it; a **resource reassignment recomputes it from the target resource** (the leg's work interval stays the persisted one — end minus recorded gap — never the current leg definition) and checks the recomputed window for conflicts. Views: the columns board draws one strip per held resource; the merged Day timeline and Week view draw one strip per booking (longest hold, resources named, cause = a service buffer if any held-longest resource has it, else the turnover, else "origin not recorded"), MANAGER only.

The non-obvious correctness point worth remembering: turnover is a **per-resource, per-leg-position-independent** quantity. Because it never influences a *later* leg's start time, a fungible pool's individual members can each keep their own turnover instead of the whole pool being forced onto its slowest member's value — this was a real bug (pool-wide max turnover applied to every candidate) found and fixed during M22-S03's review cycle.

### Why one shared GIST exclusion table, not one per family

`booking.resource_occupancy` is the *only* DB-level structural guarantee against double-booking a resource — the query-time conflict check (`BookingSlotConflictService`) is a companion to it, not a replacement (per `docs/ENGINEERING_RULES_BACKEND.md`'s "companion to the DB constraint" rule). A Postgres exclusion constraint cannot span two tables, so once a resource can be contended for by more than one *family* of commitment — an APPOINTMENT `Booking` line today, a `ClassSession` once M24 ships — every family that can ever contend for that resource has to write into the *same* table. `source_type` (`BOOKING_LINE` / `CLASS_SESSION`) discriminates which family a row belongs to; only `BOOKING_LINE` is reachable until M24. Full rationale: `docs/DOMAIN_MODEL.md` § Aggregate: Booking, `docs/ENGINEERING_RULES_BACKEND.md` § "A single exclusion constraint stops generalizing".

### Migration sequencing (historical — fully executed)

M22-S03 (PR #483, merged 2026-09-17) executed the documented expand → backfill → dual-write → validate → contract sequence in one story:

| Phase | Migration / mechanism | Outcome |
|---|---|---|
| 1. Expand | `1748500000012-CreateResourceOccupancy.ts` | Creates `booking_line_resource_assignments`, `resource_occupancy` (with the GIST exclusion), `UNIQUE(tenant_id, line_id)` on `booking_lines`. Old constraint not yet dropped. |
| 2. Backfill | `1748500000013-BackfillResourceOccupancy.ts` | Every pre-existing `APPROVED` booking line gets an assignment + `COMMITTED` occupancy row against the tenant's `LOCATION` resource, with correct per-line sequential sub-windows and buffer/turnover on the last line. |
| 3. Dual-read/write | Shipped in the same PR's use-case changes | New booking creation/approval/reschedule/reject/cancel all read/write `resource_occupancy`; the old tenant-wide constraint stayed live as a safety net through this window. |
| 4. Validate | Integration test suite (`typeorm-resource-occupancy.repository.integration.spec.ts`) | Confirms GIST exclusion behavior and tenant scoping against real Postgres. |
| 5. Contract | `1748500000014-DropTenantWideExclusion.ts` | Drops `EX_booking_bookings_approved_slot` — mechanically fails closed first: a `DO $$ ... RAISE EXCEPTION` block verifies every `APPROVED` booking line already has a `COMMITTED` `resource_occupancy` row before the `DROP CONSTRAINT` runs, rather than relying only on the originally-planned manual pre-deploy check. |

---

## Booking — Duration, Intake, Attendees and Reschedule (M23-S02, S03, S30)

### Why this exists

A booking is no longer always "this service, its fixed length, a name and a time". A service can let the customer pick the length (UC-067), collect versioned answers and named participants (UC-068), and a booking can be moved with a price change recorded (UC-069). These rules are small but spread across the quote service, the intake validator and the reschedule use cases, so they are described once here. Resource resolution and the exclusivity engine they feed are in the first section.

### Customer-selected duration (UC-067)

`BookingQuoteService.quote(service, requestedDurationMinutes)` is pure (no I/O). A service whose `bookingPolicy.durationPolicy` is not `CUSTOMER_SELECTED` returns its own `durationMinutes` and `price` unchanged. For `CUSTOMER_SELECTED`:

1. **Validation.** The request must carry a duration (there is **no fallback** to `Service.durationMinutes`, which is not authoritative for that policy), `durationMinMinutes <= d <= durationMaxMinutes`, and `(d - durationMinMinutes) % durationIncrementMinutes == 0`. Otherwise `BOOKING_DURATION_OUT_OF_RANGE`.
2. **Price.** With `pricingPolicy = PER_TIME_INCREMENT`: `ceil(d / pricingIncrementMinutes) × pricePerIncrementAmount`, then floored at `minimumChargeAmount` when set. `pricingIncrementMinutes` is independent of `durationIncrementMinutes`. Any other pricing policy keeps the service price.
3. **Where it is used.** `GET /services/:id/quote?durationMinutes=` (`QuoteServiceDurationUseCase`) returns what booking creation would persist; booking creation, the staff create and a reschedule all call the same `quote()`.
4. **Invariants.** At most one line of a basket may be `CUSTOMER_SELECTED` (`BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES`); a legged service cannot also be custom-duration (`BOOKING_SERVICE_LEGS_CUSTOM_DURATION_CONFLICT`), because its length is the sum of its legs.

### Intake answers and attendees (UC-068)

`BookingIntakeValidationService.resolve()` runs at request time against the service's intake schema (`service_booking_intake_schema`, versioned append-only; a new version never edits an old one).

- **No active schema:** any intake fields sent are ignored (no error); the booking stores no intake.
- **Version:** the client may echo the version it displayed; that version is used if it exists (never rejected merely for not being the latest). A version the service never published → `BOOKING_INTAKE_ANSWER_MISSING` naming `intakeSchemaVersion`.
- **Answers:** every required question must be answered; a whitespace-only string counts as missing; a submitted answer must match its type (`FREE_TEXT` string, `BOOLEAN` boolean) and is never coerced. `participantCount` is required when the schema says so. Consent must be accepted. All failures are one `BOOKING_INTAKE_ANSWER_MISSING` listing the field keys.
- **Snapshot:** `intakeSchemaVersion`, `intakeAnswers`, `consentAcceptedAt`, `consentVersion` are stored on the booking and never change. The booking detail (S47) resolves labels from the **booked** version.
- **Attendees:** only when the schema has `requiresNamedAttendees`; each needs a non-blank name (`BOOKING_ATTENDEE_NAME_REQUIRED`) and an `isMinor` flag. `customerId` is always null: an attendee is not linked to a customer record.
- **Staff-created bookings (UC-108):** `intakeOptional` — no required answer, count or consent is demanded; blank answers are dropped; if staff entered nothing the booking has no intake (the detail says "Não coletado — reserva da equipe").

### Customer cancellation window (UC-007, TD66-S0)

1. **Only an `APPROVED` booking has a window.** `PENDING` and `INFO_REQUESTED` bookings are always self-cancellable, and `cancellableUntil` is `null` for every status but `APPROVED`.
2. **Per line:** `Service.cancellationWindowHoursOverride ?? tenant cancellationWindowHours` (`??`, so an override of `0` means "cancellable until the start", not "unset"). A line whose service cannot be found counts at the tenant window.
3. **Per booking:** the **largest** line window (the strictest notice). A basket of [2h override, a service with no override] under a 48h tenant window gets 48h. This differs on purpose from the reschedule rule below, which ignores an inheriting line.
4. **Read live, never snapshotted:** a policy or tenant edit also applies to existing bookings. The check is strict (`now < scheduledAt − window`).
5. **One resolver, three callers:** `resolveEffectiveCancellationWindowHours` (`booking-cancellation-window.helpers.ts`) feeds `CancelBookingAsCustomerUseCase`, the booking list and the booking detail, so the cancel button (which reads `cancellableUntil`) and the server check use the same policy values. A policy edit made after a page loaded its deadline is only picked up on the next read (the server check always uses the current values). The overrides come from one narrow `IServiceRepository.findCancellationWindowOverrides` query per request (the service id and that one column, a primary-key lookup; no aggregate hydration, no cache), only for the `APPROVED` bookings.

### Reschedule and quote revisions (UC-069, S03, S30)

Two use cases share their helpers: `RescheduleBookingUseCase` (staff) and `RescheduleBookingAsCustomerUseCase` (the customer's own booking; `BOOKING_FORBIDDEN` for anyone else's).

1. **Only an `APPROVED` booking can be rescheduled** (`Booking.reschedule()`), and the new start must be in the future.
2. **Customer window.** The notice required is the **largest** `rescheduleWindowHoursOverride` among the basket's lines, else the tenant's cancellation window (`BOOKING_RESCHEDULE_WINDOW_EXPIRED`). The largest is a conservative reading for divergent per-service overrides; it was never confirmed as a business rule. The booking window (next section) also applies to the new start for customers, not for staff.
3. **Duration change.** An optional `durationMinutes` applies to the one `CUSTOMER_SELECTED` line; with none, it is silently ignored (the same "unused, never an error" convention as a mismatched intake).
4. **Resolution replays.** The new window's resources are resolved again (every line, every `selectionMode`), a body-supplied `resourceSelections` entry overriding the default for its key; the booking's own current occupancy is excluded from the conflict check, so it never conflicts with itself. Resource locks (old resources included) come first, then the booking's open future-commitment entries, then the booking row (`docs/LOCK_CATALOG.md` §2); the occupancy rows move in the same transaction with their `COMMITTED` state. The new window is also held to the business hours and closures, by the pass described in "One-off bookings — hours, closures and resource selection" (after the resource locks, before the occupancy check): a closed or off-hours target is refused with `BOOKING_SLOT_CLOSED` / `BOOKING_OUTSIDE_BUSINESS_HOURS` and the booking keeps its time, for the customer, the staff member and the worklist alike.
5. **Quote revision.** If the total price changed (a variable-duration re-quote), one append-only `booking_quote_revisions` row is written (`reason = RESCHEDULE_DURATION_CHANGE`, actor type and id, `revision_no` = previous + 1); a time-only move writes nothing. The customer's result carries `quoteRevision` when one was written.
6. **Events.** `BookingRescheduled` carries the previous and new slot; the alert matcher listens for the freed slot and the worklist closes the booking's stale entries in the same transaction (S48).

## Booking — Booking Window (M23-S33)

### Why this exists

How far ahead and how soon a booking may be made used to be a UI rule only: the calendar hid dates and nothing on the backend read `maxBookingAdvanceDays` or `minBookingAdvanceHours`, so a direct API call booked any date. The backend is now the authority, and a service can tighten the tenant's window with its own overrides.

### The effective window

The tenant window (`settings.booking`) is the **ceiling** for every service. A service override can only tighten it:

```mermaid
flowchart LR
  T["tenant minBookingAdvanceHours / maxBookingAdvanceDays"] --> R
  S["service minBookingAdvanceHoursOverride / maxBookingAdvanceDaysOverride (nullable)"] --> R
  R["per service:<br/>min hours = max(override, tenant min)<br/>max days = min(override, tenant max)"] --> B["basket (several services):<br/>smallest max days, largest min hours"]
```

The clamp is applied on **every read**, never persisted, so a tenant that shrinks its window later wins over a stale looser override with no cascade or migration (`resolveEffectiveBookingWindow()`). The same resolved values ride on every service read (`bookingPolicy.effectiveMinBookingAdvanceHours` / `effectiveMaxBookingAdvanceDays`) so the booking page never recomputes them. This is deliberately **not** the MAX-override rule of `resolveEffectiveRescheduleWindowHours()`: a basket's window is the strictest of its services.

### The check

`assertWithinBookingWindow()` runs, in this order, on the requested start:

1. `startsAt <= now` → `422 BOOKING_SCHEDULED_IN_PAST` (the creation path had no past check before this).
2. `startsAt < now + minAdvanceHours` → `422 BOOKING_TOO_SOON` (an instant comparison — no timezone).
3. tenant-local date of `startsAt` `> today + maxAdvanceDays − 1` (today also tenant-local) → `422 BOOKING_TOO_FAR_AHEAD`.

It is called by `POST /bookings`, `POST /bookings/authenticated` and the **customer** reschedule (the new start), before any transaction opens. **`POST /bookings/staff`** (UC-108, M23-S39) calls it too, with `ignoreMinAdvance`: step 2 is skipped (the minimum notice is zero, so a same-day phone booking works) while steps 1 and 3 still apply — a past start and a start beyond the maximum advance are refused for staff as for anyone. The option exists only on `assertWithinEffectiveBookingWindow()`; no customer-facing entry point passes it. Staff and manager reschedules (including the M23-S08 worklist) are exempt, like they are from the cancellation and reschedule windows (UC-069 A3); the billing `bookableUntil` cap is the one exception and holds for them too (§ The billing `bookableUntil` cap). Existing bookings are never re-checked. A recurring schedule is checked against the window on its **first occurrence only** (M23-S35, below under Recurring Reservations; the billing cap refuses a whole term, § The billing `bookableUntil` cap); the rest of its term is bounded by its own `recurringHorizonDays`.

**Availability reads are deliberately not trimmed.** Staff use the same endpoints, and a read that threw would also stop the alert sweep's per-group read. The public booking page instead hides what the backend would reject: its calendar and carousel use the basket's effective maximum and disable the days before the first one the minimum notice leaves, and the slot picker hides a slot that has already started or starts inside the minimum notice.

### Tenant-local "today"

"Today" for the availability reads (`GetAvailabilityUseCase`, `GetAvailabilitySummaryUseCase`), `OpenScheduleUseCase`, the alert sweep and the public calendar/carousel is the **tenant-local calendar day** — the same boundary as the window rule. It was the UTC date before M23-S33, which for a UTC−3 tenant flipped "today" to tomorrow at 21:00 local.

### Saving a service policy

`UpdateServiceBookingPolicyUseCase` rejects (`422 BOOKING_SERVICE_POLICY_MAX_ADVANCE_EXCEEDS_TENANT`, `..._MIN_ADVANCE_BELOW_TENANT` or `..._WINDOW_EMPTY`, field named, the business limit in `params`) a *changed* override that is looser than the tenant window, and one that leaves `effective min hours / 24 >= effective max days` (nothing bookable). An override left unchanged is not re-validated, so one that went stale after the tenant shrank its window does not block saving the rest of the policy. The tenant settings validator enforces the same cross-field rule on the tenant's own two values (`minBookingAdvanceHours / 24 < maxBookingAdvanceDays`, ceilings 8760 h / 365 days).


### The billing `bookableUntil` cap

*(The guard is built, M26-S18a; the cap is built, M26-S18b — Billing, UC-136 A11.)* Once a manager saves the removal of the `BOOKING` feature, the bookable window is capped at the removal's effective date. The cap is **not** expressible as "days": it is a new `bookableUntil` input to the window resolver that every window consumer must honour — request / authenticated / staff / reschedule booking, the recurring-schedule window helpers, availability-alert create / update and the `selectableDays` / `bookingWindow` context, and the manifest `booking` block — so no new commitment can appear after the removal guard has checked. The guard is built as `GetBookingFeatureRemovalImpactUseCase` over two Booking queries (bookings whose end is after the local midnight that starts the effective date, recurring schedules with `endsOn >= date`; availability alerts deliberately do not block, because only the customer can cancel one) behind one Booking use case, reached from Billing through a cross-context port; occurrence bookings of an active schedule are counted once. The guard rule is in `docs/DOMAIN_MODEL.md` § Context 7: Billing Context; the consumers and the two queries above are canonical here.

**The cap as built (M26-S18b, decided at discovery 2026-11-26).** `bookableUntil` is a `YYYY-MM-DD` tenant-local date, the first day the feature no longer applies, derived from the subscription's items (a running item's `endsAt`, or the trial end when the first paid period omits `BOOKING`; `null` for no removal and for `SUSPENDED`, which the entitlement gate already blocks). One pure rule, `assertEndsWithinBookableUntil(endInstant, bookableUntil, timezone)`, refuses a commitment whose **end instant** is after the local midnight that starts that date (an end exactly at it is accepted), the same boundary as the removal guard, so nothing the cap accepts can block the removal; a recurring request is checked over its whole term (every occurrence's end and `endsOn`), refused whole and never trimmed. It has **no actor exemption**: it caps the staff / manager reschedule, the worklist's RESCHEDULE, approve with a new time and a staff-on-behalf or renewed recurring request, which the tenant window (a preference) lets staff bypass; the recurring approve and the availability reads are not capped. Display values (the manifest `booking.maxBookingAdvanceDays`, the reschedule-options `window`, `selectableDays`) are clamped to the whole days until the date and are cached up to 300 s, so the picker can offer a day the server refuses; the server's uncached read is authoritative. The race with the plan save is closed by one per-tenant advisory lock, **shared** for Booking's new-commitment paths and **exclusive** for the plan save, which takes it when `BOOKING` leaves the plan (`lockCommitmentsExclusive`, `docs/LOCK_CATALOG.md` B-U1): with it, a booking is either committed before the removal guard counts or starts after the cap is committed.

**The cap's timezone.** The cap date is derived in the **subscription's** timezone, copied once from the tenant at provisioning, while Booking compares it at the local midnight of the **tenant's** timezone. The two agree as long as the tenant's timezone was never edited before the guard: `Tenant.updateSettings` refuses a change from now on (`422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE`, TD61), but it does not move an existing subscription snapshot, and the settings form allowed an edit before the guard, so such a tenant can keep a stale snapshot. A manager cannot edit the timezone now; only an operator corrects it, by runbook (`docs/RUNBOOKS.md` § Correct a tenant's timezone (operator): its step 1 finds the tenants already out of step), updating the tenant, the subscription, `trial_ends_at` and the trial's item rows together. Raw SQL is the one path around the aggregate, so an operator correction must change all of them in the same transaction.

### Known limitations

- **After business hours the tenant's today stays an enabled day with no slots left.** The summary marks a day available when the business hours leave slots, without looking at the clock, and the availability read is deliberately untrimmed (above), so the carousel and calendar show today enabled; the page then hides every elapsed slot and says there is none. Decided on 2026-10-07 to leave it, and to make the E2E helpers clock-aware instead (`docs/ENGINEERING_RULES_TESTING.md`): trimming the read would change what staff and the alert sweep see.

---

## Booking — Recurring Reservations (M23-S04, M23-S05)

### Why this exists

`RecurringBookingSchedule` (UC-070) is a fixed-term WEEKLY-only pattern (MVP scope, locked in during story-discovery) — one shared time-of-day across a set of weekdays, no per-day override, no other frequency value. A schedule is checked over its whole term up front and its occurrences are materialized **once** as ordinary linked `Booking` rows: at creation for an `AUTO_CONFIRM` service, at staff approval for a `MANUAL_APPROVAL` one (M23-S05). There is no rolling generation. `apps/backend/src/contexts/booking/domain/recurrence-rule.helpers.ts` is a domain-layer, zero-framework-deps pure-function module shared unchanged by the creation-time checks, the approval-time re-check and the materialization — all import the exact same `enumerateRecurrenceOccurrences()` function so they can never silently disagree about what "conflict-free" or "in the term" means. Skip and reschedule of one occurrence are the linked booking's ordinary cancel and reschedule (M23-S08).

### Term validation and occurrence enumeration

`resolveHorizonEndDate(startsOn, horizonDays)` adds `horizonDays` calendar days to `startsOn` (via `apps/backend/src/shared/utils/calendar-date.ts`'s `addDaysUTC` — UTC-string arithmetic, safe for calendar dates since a date string's weekday is timezone-invariant). `horizonDays` is `Service.bookingPolicy.recurringHorizonDays` (nullable; `null` inherits the 90-day platform default `DEFAULT_RECURRING_HORIZON_DAYS`, exported by `@ikaro/types` next to the cap so the customer's creation form (M23-S17) limits its end date by the same number), capped at 180 (`MAX_RECURRING_HORIZON_DAYS` in `@ikaro/types`, enforced by the shared Zod schema — every occurrence of the term is materialized at creation, so the ceiling bounds one request's work). It is the schedule's **maximum term**: `endsOn` is required and `resolveHorizonEndDate(startsOn, horizonDays)` is the latest date it may take (`RecurringBookingScheduleTermExceededError`, `422`, `BOOKING_RECURRING_SCHEDULE_TERM_EXCEEDED` with `maxTermDays` and `latestEndsOn`, otherwise; a range reversed the other way, `endsOn` before `startsOn`, is `RecurringBookingScheduleInvalidDateRangeError`, `422`).

`enumerateRecurrenceOccurrences(recurrence, startsOn, endsOn, timezone)` walks every calendar date from `startsOn` to `endsOn` inclusive (the term was already validated by `assertValidTerm()`: `startsOn <= endsOn <= startsOn + the maximum term`), keeping the ones matching `recurrence.daysOfWeek` (via `getUtcWeekDayName`), and converts each matching local date + `recurrence.startTime` to a UTC instant via `localDateTimeToUTCIso`. Returns both the UTC instant and the tenant-local calendar date string (the latter is the key for the working-hours check's per-date lookup).

### Creation-time checks — hours and closures, occupancy

An occurrence that cannot be honored blocks the whole request atomically, before either the `ACTIVE` or `PENDING_APPROVAL` status branch commits (UC-070 A1) — no partial schedule ever exists. The refusal is one `409` listing every affected occurrence as `{ occurrenceStart, reason }`, `reason` being `OCCUPIED`, `CLOSED` or `OUTSIDE_HOURS`, with hours and occupancy violations merged into one list.

0. **Working hours and closures (M23-S18)** — runs inside the same transaction, once the considered resources are resolved (the cap check has already taken the resource/service lock), as one exported pure in-memory pass over the occurrences that calls `AvailabilityService.windowHoursVerdict()` — the hours-and-closures half that `isWindowFree()` itself delegates to, which also says whether a refusal is `CLOSED` or `OUTSIDE_HOURS` — so creation and availability apply literally the same rule (business hours, the resource's own hours, full and partial closures, tenant-wide and resource-scoped openings). The window checked is the one the occupancy check uses, `occurrenceStart → start + durationMinutes + max(service.bufferAfterMinutes, resource.turnoverMinutes)`, because that is what availability offers a slot against. Closures and openings for the whole term are loaded once per pattern (batched over the considered resources), then grouped by tenant-local date in memory. Per policy: `FIXED_ASSIGNMENT` — the chosen resource must be open; `AUTO_ANY` and `AUTO_FUNGIBLE_POOL` — at least one eligible resource must be open (M23-S32 aligned the pool with a one-off booking, which takes any free unit). M23-S05 runs the same pass, and the occupancy layer below, again at approval, for a `MANUAL_APPROVAL` schedule, since a closure or booking may have appeared while it waited; see § Approval, expiry and end of term.

Then the occupancy layer:

**`assertPatternConflictFree()`** (`recurring-booking-schedule-request.helpers.ts`) — checks every enumerated occurrence against `resource_occupancy` in a number of queries independent of the occurrence count: the resources that decide the outcome are resolved once, locked once (`lockResources()`), every (resource × occurrence) window — each extended by that resource's own trailing gap, `max(service.bufferAfterMinutes, resource.turnoverMinutes)` — goes into a single `IResourceOccupancyRepository.findConflictingWindows()` query, and the verdict is decided per occurrence in memory. Which resources decide it follows the requirement's `selectionMode`, mirroring what `resolveRequirementResources()` does for a one-off booking: `CUSTOMER_CHOICE` (`FIXED_ASSIGNMENT`) — the caller's pick, validated by the same rules, must be free in every occurrence; `AUTO_ANY` — an occurrence is blocked only when **every** eligible resource is busy in it (the workload tie-break never affects accept/reject), where busy and closed count together: `findCombinedRefusals()` refuses an occurrence when each considered resource is busy or closed in it, whichever mix, so a closed free resource and an open busy one never satisfy the two checks separately; `AUTO_FUNGIBLE_POOL` — like `AUTO_ANY`, an occurrence is blocked only when **every** eligible unit is busy, since a one-off booking now assigns any free unit (M23-S32); only the pick differs (below). Zero occurrences make no queries at all. It sees every already-materialized `Booking` row — a one-off booking or another schedule's materialized occurrence — so two recurring schedules colliding on the same resource are reported here as ordinary `OCCUPIED` entries in the one `conflicts` list (there is no separate schedule-versus-schedule check: M23-S05 removed it, because once every `ACTIVE` schedule holds its occurrences this check alone catches the collision).

### One-off bookings — hours, closures and resource selection (TD50)

A one-off booking (`POST /bookings`, `/bookings/authenticated`, `/bookings/staff`) is held to the same hours-and-closures rule as a recurring occurrence, with one difference in shape: it is judged **per resource candidate**, not per occurrence. A basket has one window per line and a legged service one per leg, each on its own resource, and availability judges exactly those windows (`enoughCandidatesFree` → `isWindowFree`), so the write path does too.

```mermaid
flowchart TD
  A[lock step: every resource a requirement can land on is cached and locked] --> B[load closures and openings once: 4 reads, the tenant-local dates the booking can touch]
  B --> C{requirement}
  C -- AUTO_ANY / AUTO_FUNGIBLE_POOL --> D[keep resources open for their own window, then free of other bookings]
  C -- CUSTOMER_CHOICE / NONE --> E[the pick, as before]
  D --> F{enough open and free?}
  F -- yes --> G[pick by workload or id among them]
  F -- no, enough open but busy --> H[pick among the open: the occupancy check refuses as taken]
  F -- no open resource --> I[full list: the verification below refuses as closed or outside hours]
  E --> J
  G --> J[verify every chosen candidate over its own window, buffer and turnover included]
  H --> J
  I --> J
  J -- closed day / closure --> K[409 BOOKING_SLOT_CLOSED]
  J -- outside the day's hours --> L[409 BOOKING_OUTSIDE_BUSINESS_HOURS]
  J -- open --> M[occupancy check, then save]
```

- **Same rule as availability.** The verdict is `AvailabilityService.windowHoursVerdict()` through `resourceWindowHoursVerdict()` (`schedule-hours.helpers.ts`, shared with the recurring check): tenant hours, the resource's own hours, full and partial closures (tenant-wide and resource-scoped) and openings. The window is the candidate's own `[startsAt, endsAt)`, which already carries the line's trailing buffer and the resource's turnover, so a slot whose buffer runs past closing is refused as the read would refuse it. The day is the tenant-local date the window starts on.
- **Selection is steered, not only audited.** `AUTO_ANY` and `AUTO_FUNGIBLE_POOL` pick by occupancy and workload alone, so a check made only after the pick would refuse a slot availability offers whenever the lowest-workload resource is closed (its own hours, or a resource closure) and another is open. A closed resource is excluded in `preferFreeResources` like a busy one, and the pick falls back (open but busy, then the full list) so the refusal names the right reason. `CUSTOMER_CHOICE` and `NONE` are verified, not re-chosen.
- **Bundles and baskets.** Every requirement of every line and leg must be satisfied, so a bundle needs all its requirements open and an automatic requirement needs one open unit.
- **Order and cost.** The hours reads happen inside the booking transaction, after the resource locks and before the occupancy check, so a closed day reports as closed even when the slot is also taken. They are a fixed four queries (two per table, tenant-wide and resource-scoped) whatever the number of lines or resources.
- **No lock, by design.** Booking creation does not take the tenant-day lock: a closure that commits while a booking is in flight is indistinguishable from the booking having been made first, because closing a day never looks at existing bookings (`docs/LOCK_CATALOG.md` § Known hazards (H6)). Existing bookings are never re-checked.
- **No exemption.** Staff and managers are held to it too (UC-108 A8); the only rule staff skip on the creation path is the minimum notice.
- **Reschedule and approval (TD50 Story 1).** The same pass runs wherever a booking becomes a commitment at a time: the customer reschedule, the staff reschedule, the worklist's RESCHEDULE (all three through `rescheduleBookingInTransaction`, whose deps carry the two schedule repositories and whose params carry the tenant's hours) and **every** approval, `ApproveBookingUseCase` passing the hours whether or not the request overrides `scheduledAt`. Approval is judged at the time it commits because the booking was a request until then: otherwise a request made before a closure would be approved into it, which a direct staff booking cannot be. The pass runs after the resource locks and before the occupancy check, as at creation (four reads, no new lock, `docs/LOCK_CATALOG.md` H6). A refusal rolls the transaction back: a reschedule leaves the booking at its time, an approval leaves it `PENDING`/`INFO_REQUESTED`, a worklist entry stays `OPEN` with the error code. There is no staff, manager or worklist exemption. These stay unchecked because they keep the booking's time or end it: reassign (same time, another resource), cancel, reject, request-info, complete and no-show, and an `APPROVED` booking is never re-checked when a closure is added later.
- **Edge case.** The booking, reschedule and staff screens route the two codes to the existing slot-conflict states (TD50 Story 2; see the journeys' `dev-notes.md`). A window that runs into the next local day is outside the hours, for the read and the write alike (`windowVerdictWithinDay()`).

### Cap + locking protocol

Every request and every approval first locks on `serviceId` (`lockService()`), then resolves the resources that decide each requirement — the pick for a `CUSTOMER_CHOICE` one, every eligible resource for `AUTO_ANY`, `AUTO_FUNGIBLE_POOL` and `NONE` — and locks the union in one `ITenantLockPort.lockResources()` call (canonical order, each resource once; TD49 Story 0). The resource lock is taken before the cap is read, so a request for another service that picks the same resource cannot race the per-resource cap. Both locks, acquired inside the same transaction, atomically cover two things in one critical section: the `MAX_ACTIVE_SCHEDULES_PER_RESOURCE`/`MAX_ACTIVE_RESOLVE_PER_OCCURRENCE_SCHEDULES_PER_SERVICE` cap check (both 50, app-enforced), and — inside `prepareRequest()` — a `findByIdForUpdate()` re-read of the `Service` row itself, so a concurrent `UpdateServiceBookingPolicyUseCase`/resource-requirements write can never be based on a stale eligibility/approval-policy read (both use cases lock the same `Service` row).

### Optimistic concurrency on mutation

`RecurringBookingScheduleEntity.version` (`@VersionColumn`, default 1) protects `end()`, `reassignResource()`, `approve()`, `reject()`, `expire()` and `markEnded()` (M23-S08 removed `skipOccurrence()`/`rescheduleOccurrence()`: an occurrence is its linked booking) — each loads the schedule outside any transaction, mutates in memory, then saves inside one. `TypeOrmRecurringBookingScheduleRepository.persist()`'s update path is a version-checked `UPDATE ... WHERE version = :version`, incrementing via a raw SQL literal (`version: () => '"version" + 1'`); a mismatch throws `BookingConcurrentModificationError` (409, the same generic error `Booking`'s own optimistic-concurrency path uses). This exactly mirrors `TypeOrmBookingRepository`'s own `persistBooking()` shape — a brand-new aggregate (`version === undefined`) inserts and lets the DB default apply; every subsequent save re-checks and re-increments.

### Approval, expiry and end of term (M23-S05)

```mermaid
flowchart TD
  A[Request: AUTO_CONFIRM] --> M[materialize term: one APPROVED booking per occurrence, same transaction]
  B[Request: MANUAL_APPROVAL, customer] --> P[PENDING_APPROVAL, hold set, nothing materialized]
  B2[Request: MANUAL_APPROVAL, staff on a customer's behalf] --> M
  P --> S{staff decides before the hold ends}
  S -- reject --> X[CANCELLED, APPROVAL_REJECTED, RecurringBookingScheduleRejected]
  S -- approve --> C{hold still valid and every occurrence still passes hours, closures and occupancy}
  C -- yes --> M
  C -- no --> R[409 conflicts list, nothing created, stays PENDING_APPROVAL]
  P --> E[expiry job, every 30 min] --> Y[CANCELLED, APPROVAL_EXPIRED, RecurringBookingScheduleRejected]
  M --> AC[ACTIVE]
  AC --> N[end-of-term step of the same job, tenant-local today is after endsOn] --> D[ENDED, no event]
```

**A staff actor is the approver (M23-S19).** `resolveApprovalStatus(policy, actorType)` gives a STAFF actor `ACTIVE` for a `MANUAL_APPROVAL` service too (no hold, `approvedByStaffId` = the actor, `approvedAt` set), and the use case then materializes the term in the same transaction exactly as for `AUTO_CONFIRM` — the same rule as UC-108's one-off booking, where nothing waits for approval because the staff member is the approver. The event is `RecurringBookingScheduleCreated` (the customer's e-mail of M23-S28 goes out), never `…ApprovalRequested` (no manager alert). A customer's request, and an `AUTO_CONFIRM` service for anyone, are unchanged; for an `AUTO_CONFIRM` service nobody approved anything, so `approvedByStaffId` stays null even when staff created it.

**Approval is atomic, like creation.** The approve use case takes the same locks as the request path (`lockService()`, then the union of the considered resources through `lockResources()`), re-reads the schedule and requires `PENDING_APPROVAL` with a hold still in the future, re-checks that the service is still eligible and still yields the schedule's assignment policy, then re-runs the hours-and-closures pass and the occupancy check over the whole term for every requirement. One failing occurrence refuses the whole approval with the creation-time `409` conflicts list; nothing is created, the schedule stays pending and staff can reject it or let it expire. There is deliberately no UC-073 worklist entry for this: an entry needs an existing booking (`affectedType = 'BOOKING'`), and no occurrence was created. A conflict discovered after the schedule is `ACTIVE` concerns a real booking and is UC-073's (today: a resource deactivation).

**Booking window and past occurrences (M23-S35).** Before anything is checked for conflicts, `RequestRecurringBookingScheduleUseCase.prepareRequest()` (after it loads the service under `findByIdForUpdate()`) takes the enumeration: an empty one is refused (`422 BOOKING_RECURRING_SCHEDULE_NO_OCCURRENCES`). For a **new schedule** the first occurrence — an instant, the first start the recurrence yields, never the `startsOn` date — goes through `assertWithinBookingWindow()` with the effective window of the service (the tenant is the ceiling, an override can only tighten it), so a customer gets `BOOKING_SCHEDULED_IN_PAST`, `BOOKING_TOO_SOON` or `BOOKING_TOO_FAR_AHEAD`; staff are exempt from the window but not from the past rule, and later occurrences are never window-checked (the term stays bounded by `recurringHorizonDays`, not by the maximum days ahead); the billing `bookableUntil` cap is the exception and applies to every actor over the whole term (§ The billing `bookableUntil` cap). A **renewal** is the request that names a previous schedule of the same customer in `renewsScheduleId` (unknown or someone else's → `404`, never an exemption) *and* keeps its `serviceId`, `daysOfWeek` (as a set), `startTime` and `durationMinutes` *and* starts no later than that schedule's `endsOn` plus one day; anything else is simply a new schedule, so the field can never be used to buy an exemption. A renewal skips the window; it keeps only the occurrences that start after `now` (one `now` per request), and fails with `BOOKING_SCHEDULED_IN_PAST` when none remain. The field is not stored. At **approval** the same drop of past occurrences happens first — before the conflict check, so a past occurrence on a since-closed day cannot refuse the whole approval, and so the resource plan (indexed by occurrence) stays aligned with what is materialized — and an approval with nothing left in the future fails with `BOOKING_SCHEDULED_IN_PAST` and leaves the schedule `PENDING_APPROVAL`. The window is not re-checked at approval (the manager's decision is theirs), and the stored `startsOn`/`endsOn` are never rewritten.

**Materialization** creates one booking per occurrence of `enumerateRecurrenceOccurrences()`, directly `APPROVED` (`Booking.materializeRecurringOccurrence()`), with `recurringScheduleId` set, in the same transaction as the status change. The resource of each occurrence is not resolved again: the same pass that accepted the term (`assertPatternConflictFree()`) returns a plan — `recurring-occurrence-resource-plan.helpers.ts` — with the chosen resource per occurrence (the customer's pick for `FIXED_ASSIGNMENT`, the first open and free unit by `resourceId` for `AUTO_FUNGIBLE_POOL` (no day-load sort), and for `AUTO_ANY` the least-loaded resource among those open (hours, closures) and free (occupancy) at that exact window, resourceId as the tie-break, where load is the `HOLD`/`COMMITTED` occupancy on the tenant-local day). Occurrences fall on different days, so none changes another's free set or day load and the whole term is planned from the state before anything is written. The plan costs at most one extra query (the day windows, `findActiveWindows()`, only when `AUTO_ANY` has more than one eligible resource). Persisting is three statements whatever the term length: `IBookingRepository.insertMany()` (bookings and lines), then `IResourceOccupancyRepository.assignMany()` (assignment rows and `COMMITTED` occupancy rows). `assignMany()` (and `assign()` for one line) write with one `INSERT ... SELECT FROM unnest(...)` per table — one array per column, a fixed number of bound parameters whatever the row count, guarded by a unit test that compares each statement's column list with its entity; the bookings insert is entity-driven and bounded by the term cap (at most 180 occurrences), far inside PostgreSQL's bound-parameter limit. A rerun cannot duplicate occurrences: approving an already-`ACTIVE` schedule is refused first, and the `(tenant_id, recurring_schedule_id, scheduled_at)` unique index is the database-level backstop. The bookings raise no `BookingRequested`/`BookingApproved`: the notification context sends one email per such event, so a term would send one pair per occurrence. The number of queries does not grow with the length of the term (measured against a local Postgres with no network latency: a 64-occurrence term, including the whole-term conflict check and the HTTP round trip, took about 550 ms when each occurrence was resolved and saved on its own and about 160 ms batched; with real database latency the gap widens, because the statement count is constant instead of roughly ten per occurrence).

**Expiry and end of term share one job** on the existing 30-minute `cron-reminders` trigger. It iterates active, operational tenants (a suspended tenant is skipped until reactivation; a tenant that lost `BOOKING` is still processed, so its stale requests are cleaned up) and queries each tenant-scoped (the `(tenant_id, status, approval_hold_expires_at)` index is enough; there is no cross-tenant index). Step 1 cancels `PENDING_APPROVAL` schedules past their hold (`APPROVAL_EXPIRED`), one transaction per schedule. Step 2 moves `ACTIVE` schedules whose `endsOn` is before the tenant-local date to `ENDED`, which is what keeps the `status = 'ACTIVE'` caps and list filter from counting an expired schedule; it raises no event and touches no booking. The 30-minute granularity affects only when cleanup happens: approve itself refuses a request whose hold has passed.

**Between the deadline and the job (M23-S13).** The job runs every 30 minutes, so a request can sit `PENDING_APPROVAL` past its hold for up to that long — and for good where the trigger does not run, such as local development. In that gap `approve()` is already refused (`409 BOOKING_RECURRING_SCHEDULE_NOT_PENDING_APPROVAL`: it checks the hold, not just the status), but `reject()` checks the status only and still works. The staff Agenda therefore marks such a request "Prazo encerrado", and its detail screen offers only **Recusar** instead of reading the refusal as someone else having decided. The hold length is the service's own `bookingPolicy.manualHoldMinutes` (30 when null; a recurring schedule's hold, unlike a one-off booking's, is not floored at 30 — `resolveApprovalStatus` uses `manualHoldMinutes ?? 30`), so screens must not hard-code it.

**A bundle schedule after approval (TD49 Story 1).** Every occurrence is one linked booking whose single line holds one `resource_occupancy` row per requirement (`isBundleMember` set), so the booking's own operations act on all of them: cancelling one occurrence (skip) and ending the schedule release every row of the line, and rescheduling one occurrence re-resolves the bundle with the pinned `CUSTOMER_CHOICE` pick and moves all rows together. The schedule's assignment row follows a bulk REASSIGN of its pick (UC-073) once **every** future occurrence's line holds the new resource; the other resources of a bundle booking (the room, an `AUTO_*` pick) are ignored by that comparison. A schedule read lists the stored picks as `resourceAssignments` (fields: `docs/API_CONTRACTS.md`, the recurring-schedule list); an `AUTO_*` requirement has no schedule-level resource because it varies per occurrence, so it is read from the occurrence bookings.

### Ending a schedule and the emails around it (M23-S28)

```mermaid
flowchart TD
  E[End: the customer, or staff on their behalf] --> A{schedule ACTIVE?}
  A -- no --> X[refused: a PENDING_APPROVAL request is withdrawn outright and sends nothing]
  A -- yes --> C[cancel every future occurrence: BookingCancelled with cancelledByScheduleEnd = true, occupancy released]
  C --> S[schedule CANCELLED: CUSTOMER_CANCELLED, or STAFF_CANCELLED when staff ended it]
  S --> V[RecurringBookingScheduleEnded with endedBy]
  V --> N[one customer email, template chosen by endedBy]
  C --> Q[Notification skips these BookingCancelled: no per-occurrence emails]
```

Ending is one transaction in `EndRecurringBookingScheduleUseCase`: the occurrences are cancelled through the same `Booking.cancel()` as any cancellation (so the audit rows and the availability-alert handler still see them), with `cancelledByScheduleEnd` set, and the schedule's `end()` raises the single `Ended` event. `SendBookingCancelledNotificationUseCase` returns before sending anything when that flag is set (the skip is in the use case, not the handler, so the handler stays one call). A single occurrence cancelled on its own is an ordinary cancellation and still emails the customer and the managers.

| Event | Recipient | Template (`NotificationTemplateKey`) |
| --- | --- | --- |
| `RecurringBookingScheduleCreated` (at creation for `AUTO_CONFIRM`, at approval for `MANUAL_APPROVAL`) | the schedule's customer, also when staff created it | `RECURRING_SCHEDULE_CREATED_CUSTOMER` |
| `RecurringBookingScheduleApprovalRequested` | the tenant's managers, never the customer | `RECURRING_SCHEDULE_APPROVAL_REQUESTED_ADMIN` |
| `RecurringBookingScheduleRejected`, `APPROVAL_REJECTED` | the customer | `RECURRING_SCHEDULE_REJECTED_CUSTOMER` |
| `RecurringBookingScheduleRejected`, `APPROVAL_EXPIRED` | the customer | `RECURRING_SCHEDULE_EXPIRED_CUSTOMER` |
| `RecurringBookingScheduleEnded`, `endedBy = CUSTOMER` | the customer | `RECURRING_SCHEDULE_ENDED_CUSTOMER` |
| `RecurringBookingScheduleEnded`, `endedBy = STAFF` | the customer | `RECURRING_SCHEDULE_ENDED_BY_STAFF_CUSTOMER` |

Two templates share an event when the copy differs (rejected/expired, ended by whom): `trigger_event` stores the enum value, so they are told apart by the `recipientType` label in `notifications.json`. The language is the tenant's (`settings.localization.language`), never the customer's. It is set once at provisioning from the tenant's country and is read-only in Settings, so it is always `pt-BR` or `en` (`docs/TENANTS_SETTINGS_SCHEMA.md` § Localization Settings); a tenant's template rows are one per `(tenant_id, trigger_event, channel)` in that language, and the migration that introduced these keys copied them to existing tenants by it. The copy is chosen at send time through `resolveSupportedLocale()` (`@ikaro/i18n`, shared with the web app). No email carries a staff name or an internal id; a customer or service that no longer exists is skipped with a warning, never retried.

### Renewal window and reminder (M23-S21)

One number, `settings.booking.recurringRenewalReminderDays` (N, default 7, `0` = off), drives two things that must agree: the single reminder e-mail and the `renewable` flag on the schedule list.

```mermaid
timeline
    title ACTIVE schedule, endsOn = D (N = 7)
    D-7 : reminder e-mail (one day only: endsOn = tenant-local today + N)
    D-7 .. D : renewable = true (list flag; "Renovar" / Início card)
    D+1 : job sets ENDED : renewable = true (always)
```

- **Reminder:** `RecurringScheduleRenewalReminderJob` runs on the `CRON_REMINDERS_TRIGGER` tick in each tenant's 06:00–06:29 local window and picks `ACTIVE` schedules with `endsOn = localToday + N` and `startsOn < endsOn − N` (a term not longer than N is never reminded). Exact-date matching is what makes it idempotent: the Command's dedup key is `(tenantId, scheduleId, localDate)`, so no "sent" column exists. A tenant's window holds exactly one cron tick a day, so a missed tick loses that day's reminder (same as booking reminders); a failure inside the run is not swallowed: every tenant is processed, then the run fails so the message is redelivered (the retry checks the window at redelivery time, so it can still miss a tenant if it arrives late; dedup keys keep a retry from double-sending).
- **Successor:** a schedule is skipped, and is not `renewable`, when the same customer already has an `ACTIVE` or `PENDING_APPROVAL` schedule for the same service starting on or after its `endsOn`. Detected by that heuristic; `renewsScheduleId` is not stored.
- **`renewable` (list item):** `ACTIVE` with `localToday ≤ endsOn ≤ localToday + N` (empty window when N = 0), or `ENDED`, and no successor; never for `PENDING_APPROVAL` or `CANCELLED`. Computed server-side because a customer cannot read tenant settings.
- **Link:** the e-mail opens `/{slug}/my-account/recurring-schedules/new?renewFrom=<id>`, built by a shared builder/parser pair in `@ikaro/types` that the web page also parses.

---

## Booking — Future-Commitment Worklist (M23-S08)

### Why this exists

Deactivating a resource (directly, or by deactivating the staff member behind it) can leave future bookings on something that no longer exists. Nothing may move a booking silently, so the system only **records** the impact and a manager decides. The algorithm spans the two deactivation use cases, the occupancy repository, the resolver, and the recurring-schedule aggregate, so it is described once here.

### Raise

```mermaid
flowchart TD
  A[DeactivateResourceUseCase or CascadeStaffDeactivationUseCase] --> B[save resource, inside the transaction]
  B --> C[RaiseFutureCommitmentExceptionsForResourceService: lockResources]
  C --> D[findFutureBookingImpactsByResource: BOOKING_LINE occupancy, lock state HOLD or COMMITTED, window ends in the future]
  D --> E[alternatives per booking: active, same type, inside the requirement pool, free at the exact window]
  E --> F{open entry for the same impact?}
  F -- yes --> G[update its alternatives]
  F -- no --> H[create entry, publish Raised]
  G --> I[publish ResourceDeactivationImpactRaised once, when raisedCount greater than 0]
  H --> I
```

One entry per affected booking, whatever its status (`PENDING`, `INFO_REQUESTED`, `APPROVED`); a `REQUESTED` lock state is never a real commitment. The `(tenant_id, source_type, source_id, affected_type, affected_id) WHERE status = 'OPEN'` partial unique index is the DB-level guarantee that a repeat trigger updates instead of duplicating. Recurring schedules get no entry of their own: each materialized occurrence is a booking and is covered like any other. A resource with no future bookings raises nothing.

**Manager alert (M23-S23).** The raise step also publishes one `ResourceDeactivationImpactRaised` (`{resourceId, resourceName, affectedCount}`, `affectedCount` = `raisedCount`, so a refreshed open entry counts) through `OUTBOX_PUBLISHER` inside the caller's transaction, only when `raisedCount > 0`. The Notification context consumes it and emails every manager once, the deactivating manager included, with a link to `${FRONTEND_URL}/dashboard` in the tenant's language. The per-entry `Raised` events keep the audit-log consumer only, so 11 affected bookings are one email, not 11.

### Read (the worklist and its badge, M23-S14)

`GET /scheduling-exceptions` returns the entries with a booking summary (`contactName`, `scheduledAt`, `serviceNames`, `resourceName`, `isCustomer`, `totalPrice`) built from the Booking context alone. For an **`OPEN`** entry the `alternatives` are **recomputed on every read**, not read from the stored snapshot: one `computeBookingAlternatives` call per deactivated resource (the same helper the raise step uses, in one read-only transaction), so a resource reactivated, or a slot freed by a cancellation, since the entry was raised shows up. A `RESOLVED`/`DISMISSED` entry keeps what was stored. A booking with no live occupancy left on the source gets no alternatives. The UI disables **Reatribuir** for an entry with none (the bulk bar, when no selected entry has one); Reagendar and Cancelar stay.

`findConflictingWindows` (the batched "which of these resource/time windows are taken" check behind the alternatives, REASSIGN and recurring-pattern checks) probes `EX_booking_resource_occupancy_locked_window` once per window through a `LATERAL ... LIMIT 1` subquery. As a plain join the planner could pick a sequential scan over every retained row: on 70k occupancy rows that took 0.3 s for 300 windows and 12 s for 6000, against 6 ms and 0.12 s with the per-window probe.

`GET /scheduling-exceptions/count` (`{ count }`, `OPEN` entries of the tenant, MANAGER only) feeds the sidebar badge and is served by the partial unique index over the `OPEN` rows (an Index Only Scan, pinned by an `EXPLAIN` test); the badge query never computes alternatives. The web client refreshes the list and the count after a resolve and after a resource or staff deactivation.

### Read — the marker on a booking, and the booking's own entries (M23-S46)

A booking that is the `affected_id` of an `OPEN` entry is **marked**: `GET /bookings` (staff items) and `GET /bookings/:id` (staff response) carry `hasOpenException`, looked up in one batched query per page (`findOpenAffectedBookingIds`, `WHERE tenant_id = $1 AND status = 'OPEN' AND affected_type = 'BOOKING' AND affected_id IN (…)`, answered from an index by an `EXPLAIN` test; none for an empty page and none for a customer-scoped list). The flag is a view of current data and is never stored. The booking stays in the staff queue with an orange "Precisa de decisão" pill and none of its normal quick actions (the queue and the Agenda share `GET /bookings`, so hiding it would have hidden a real commitment from STAFF, who cannot open the manager-only worklist).

On the booking detail the same marker shows a banner for every staff actor. A **manager** also gets a decision panel instead of the normal actions: **Reatribuir** (one button per open entry, each with its own resource, because a reassign target is valid for one source resource only), **Reagendar** (only for an `APPROVED` booking, since `RESCHEDULE` is refused otherwise) and **Cancelar** (every entry id of the booking in one `CANCEL` request). The panel reads `GET /scheduling-exceptions/by-booking/:bookingId` — that booking's `OPEN` entries with their alternatives recomputed, never the whole worklist, because the list is unpaginated and recomputes the alternatives of every open entry — and resolves through the same `POST /scheduling-exceptions/resolve` as the worklist. After a resolve the page refetches the booking (`GET /bookings/:id`) and shows what the server says; it never patches its own copy.

### Close with the booking change (M23-S48)

An entry means "this booking has a problem with this resource". It is obsolete the moment the booking no longer occupies that resource, so every change that releases or moves a booking's occupancy closes the booking's open entries **in the same transaction**, with one rule: dismiss every `OPEN` entry of the booking whose source resource the booking no longer occupies.

| Booking change | Entries closed |
|---|---|
| Cancel (customer, staff), reject, end of a recurring schedule, the worklist's CANCEL | Every entry, `BOOKING_NO_LONGER_ACTIVE`. The entry the manager selected in the worklist is **resolved** by that manager; only its siblings are dismissed |
| Reschedule (staff or customer), approve | The entries whose source resource the booking no longer occupies afterwards, `RESOURCE_NO_LONGER_USED`; an entry whose resource it still holds stays `OPEN` |
| Reassign of one resource (worklist) | Only the entry being resolved; the booking still holds the other resources, so their entries stay `OPEN` |

The dismissals are system actions (`resolvedByStaffId` is `null`; a customer cancelling has no staff id). Two helpers hold the rule, so a new path cannot skip it: `saveTerminalBookingsInTransaction` (cancel, reject, end-recurring, the worklist's CANCEL) and `dismissStaleExceptionsAfterMove` (approve and both reschedules). An `architecture-check` detector fails CI when `releaseBookingOccupancy` is called from anywhere else.

**Lock order** (`docs/LOCK_CATALOG.md` § 2): the resource locks of everything the booking occupies, in one sorted call (re-read and extended if the booking's resources changed in between) → the booking's open entries, one batched `FOR UPDATE` ordered by id → the booking row (`save`) → the occupancy rows. A deactivation's raise takes the resource lock first and inserts the entries, so a cancel that takes the same lock either sees the new entry and closes it, or the raise sees a booking that no longer occupies the resource. The worklist's own resolve takes the same order: CANCEL locks the booking's resources, then the entry; RESCHEDULE locks the booking's resources, the entry's source and the candidates for the new time in one call, then the entry, and resolves the new time from the set of resources it just locked, so a resource that becomes eligible in between is never locked after the entry.

A bulk CANCEL ticking several entries of one booking: the first id cancels the booking and dismisses its siblings, so a later id finds its entry closed on a cancelled booking; that is reported `RESOLVED` (nothing is left to do), not `STILL_OPEN`. A closed entry on a booking that is **not** cancelled is still `STILL_OPEN` with the already-resolved error.

When a booking moves (reschedule or approve), only an entry whose source type the code knows is closed by the occupancy rule; an entry of an unknown source type is left open. The rule is a table keyed by the source type (`ENDS_WHEN_SOURCE_RESOURCE_IS_FREE`), so a new source type does not compile until it is added there. A cancel or reject closes every entry whatever its source.

Not affected: complete and no-show (the staff queue hides those buttons while an entry is open), the worklist grouping, the badge count, and the manual `dismiss`. A reschedule that cannot re-resolve a `CUSTOMER_CHOICE` pinned to a deactivated resource still fails and leaves the entry `OPEN`.

### Resolve (best-effort per booking)

`resolve` takes 1–100 entry ids and one choice. **Each entry runs in its own transaction**, so a booking whose alternative was taken in the meantime stays `OPEN` and is reported (`STILL_OPEN`) while the rest resolve.

| Choice | Effect |
|---|---|
| KEEP | Entry resolved, booking unchanged |
| REASSIGN | Same window, another resource: validated (active, same type, inside the pool, free excluding the booking's own lines) then released and re-assigned; `AUTO` takes the least-loaded free candidate; a bundle's other resources are untouched; no `BookingRescheduled`. Each moved booking records `BookingResourceReassigned` (M23-S23) on the same `save()`, and the customer gets one email per booking saying the time is unchanged. The new resource's name is included only when **every** affected requirement is `CUSTOMER_CHOICE` or `AUTO_ANY` (`AUTO_FUNGIBLE_POOL`, `NONE` and a requirement the service no longer declares give `null`); the manager's reason is never included. **TD72:** the candidates come from the pool of the requirement the source resource filled (a row's own `requirement_id`; a row without one maps through its type only when the service holds one requirement of that type) and never include a resource already on the booking, so the booking's other same-type requirement keeps its own resource; the email line names the requirement ("<rótulo>: <recurso>") only when the name is disclosed and every affected row filled that one requirement |
| RESCHEDULE | One entry only, `APPROVED` booking only; `RescheduleBookingUseCase`'s logic (`rescheduleBookingInTransaction`) composed in the same transaction, the resource re-resolved fresh at the new time, and the new time held to the business hours and closures like any reschedule (no exemption: a closed or off-hours target leaves the entry `STILL_OPEN` with `BOOKING_SLOT_CLOSED` / `BOOKING_OUTSIDE_BUSINESS_HOURS`). A `CUSTOMER_CHOICE` booking whose chosen resource is the deactivated one cannot re-resolve and stays `OPEN` — REASSIGN or CANCEL it instead |
| CANCEL | The same staff cancellation `CancelBookingAsAdminUseCase` performs (`Booking.cancel` as staff, then `saveTerminalBookingsInTransaction`, which frees the occupancy and dismisses the booking's other open entries), in the entry's own transaction; the selected entry is resolved |

After a REASSIGN batch, a `FIXED_ASSIGNMENT` schedule's assignment row is swapped to the new resource only when no future non-terminal linked booking is left on the old one **and** every moved occurrence landed on the same new resource (an `AUTO` batch can scatter them); otherwise it stays as the record of what was requested. This step is best-effort and runs after the reassigns have committed — a failure is logged, never turned into a failed resolve.

### Close on reactivation (M23-S45)

Reactivating the resource (UC-049) closes the entries its deactivation raised, so a deactivation made by mistake leaves nothing to clear by hand. In the reactivation's transaction, after the STAFF-wrapper re-check: `lockResources([resourceId])` (the same primitive the raise step takes, so reactivate and a concurrent deactivate are ordered), then one `FOR UPDATE` read of the `OPEN` entries with `sourceType = 'RESOURCE_DEACTIVATION'` and that `sourceId`, ordered by `id`, then `dismiss(<reactivating manager>, 'RESOURCE_REACTIVATED')` and `save()` on each, then the resource `save()`.

- Entries already `RESOLVED` or `DISMISSED` are untouched; bookings are never changed.
- A reactivation rejected for an inactive Staff row closes nothing.
- No notification: the manager was alerted at deactivation and the badge simply drops. Each close records `FutureCommitmentExceptionDismissed`, which only the audit-log consumer reads.
- A later deactivation raises fresh entries, since the partial unique index covers `OPEN` only.

### Known limitation

A booking whose resolver read the resource as active just before its deactivation commits, and which inserts after the raise step ran, is not caught. `lockResources` narrows the window; it does not close it.

---

## Booking — Availability Alerts (M23-S06, M23-S07)

### Why this exists

An `AvailabilityAlert` is an expiring, non-reserving intent: "tell me when something I can book matches this". Capacity can open up in two different ways, and a notification is only useful when the customer can **act on it**, so the matching has three rules that are easy to get subtly wrong: what counts as "bookable", which dates a customer can actually select, and how a customer is kept from being told twice. The aggregate (`docs/DOMAIN_MODEL.md` § `AvailabilityAlert`), the table (`docs/DATABASE_SCHEMA.md`) and the event (`docs/DOMAIN_EVENTS.md` § `AvailabilityAlertMatched`) are canonical; this section is the algorithm that connects them.

### Two triggers, one use case

```mermaid
flowchart TD
  A["BookingCancelled / BookingRejected / BookingRescheduled"] --> B["handler: services + the freed day"]
  S["cron-reminders tick, tenant-local 06:30-06:59"] --> T["AvailabilityAlertSweepJob: every service with an ACTIVE alert, the whole selectable window"]
  B --> M["MatchAvailabilityAlertsUseCase"]
  T --> M
  M --> C["platform port: selectable days, business hours, granularity, buffer"]
  C --> D["per service: ACTIVE, unexpired alerts, grouped by preferred resource + duration"]
  D --> E["per group, per date: GetAvailabilityUseCase, keep slots that start after now"]
  E --> F["per alert: earliest slot whose START is inside its acceptable window"]
  F --> G{"match?"}
  G -- no --> H[alert stays ACTIVE]
  G -- yes --> I["own transaction: recordNotificationAttempt, save alert (version-checked) + attempt row, AvailabilityAlertMatched to the outbox"]
```

- **Fast path (event handlers).** A cancelled, rejected or rescheduled booking released a slot, so the handler re-checks only **that tenant-local day** for **that booking's services**. `BookingCancelled` carries `scheduledAt` and the line services; `BookingRescheduled` carries `previousSlot.startTime` (an ISO instant, whatever its name suggests); `BookingRejected` carries neither, so its handler resolves the booking and delegates (`MatchAvailabilityAlertsForBookingUseCase`). A freed day outside the selectable window is skipped — the sweep picks it up when the date enters the window.
- **Slow path (daily sweep).** Capacity can also appear with **no booking event at all**: the booking window rolls forward a day, a manager extends hours, adds an opening, or adds or reactivates a resource. Once a day per operational tenant that has `BOOKING` the sweep re-checks every service that has an `ACTIVE` alert over the whole selectable window. It rides the existing 30-minute `cron-reminders` trigger as its own consumer (`availability-alert-sweep`) and gates itself to the tenant-local 06:30–06:59 window (after `booking-reminder`'s 06:00–06:29), so exactly one tick per day lands in it and no "last run" state is stored. A tenant that fails never stops the others; after the last tenant the job throws so the message is nacked and redelivered while the window is still open (a re-run is a no-op for alerts already notified) — a swallowed error would otherwise wait a whole day.
- **Cost.** Alerts of one service that share a preferred resource and a duration share one availability read per day; the sweep never runs one availability query per alert. The `(tenant_id, service_id, status)` index serves the alert read.

### What "bookable" means

The use case does not compare an alert with a raw "freed window". It asks the **real availability engine** (`GetAvailabilityUseCase` — working hours, closures, openings, occupancy, resource rules — see § Availability computation algorithm) for the service on the date (at the alert's chosen duration for a `CUSTOMER_SELECTED` service). An alert's **preferred resource is only a further filter** on that result: the slot must also be free for that resource. The explicit-resource read is never used on its own, because it ignores the service's other requirements — used alone it would offer a bundle's slot while another required resource is occupied. A slot that has **already started** (the read still lists the earlier slots of today) is dropped. A domain error from the read (service or resource deactivated, duration no longer valid) means "nothing bookable"; it ends that group's read after one warning and never fails the run.

### What the customer can actually select

Only dates a customer can pick on the public booking page are considered, so an email is never sent about something the screen would not let them choose:

The window starts on the **tenant-local date** of the run (M23-S33; it was the UTC date before) and is at most `selectableDays` long — the contract of the availability read itself (it rejects any date before the tenant's today) and of the public calendar, so the three never disagree. Each service's own effective window narrows it further (see *Booking — Booking Window*): the sweep never looks past the service's own maximum, and it drops a slot that starts inside the service's minimum notice. A freed booking contributes the tenant-local day its slot is listed under; if that day is already behind the window it is left to the next sweep.

| Hotsite `BOOKING_CTA` date picker | Selectable window (days ahead, today included) |
|---|---|
| carousel (the default) | `min(carouselDays, maxBookingAdvanceDays)` — `carouselDays` defaults to 14 |
| calendar | `maxBookingAdvanceDays` |

The hotsite's `BOOKING_CTA` module is read whether or not it is enabled (the public page does the same), and a tenant with no hotsite config gets the carousel/14 default. The per-service `maxBookingAdvanceDaysOverride` narrows it for that service's alerts, as it does for booking (M23-S33). An alert for a date beyond the window simply waits — the sweep matches it the day it enters the window, which is why an alert may live up to 365 days (`ALERT_MAX_EXPIRY_DAYS`, the highest value `maxBookingAdvanceDays` can take; the default stays 30).

### Criteria matching

The customer states when they can **start**, so the slot's *start* is what is compared (a slot's own end includes the service buffer, which is not the customer's concern):

- `ONE_TIME_RANGE` — `acceptableStartAt <= slot start < acceptableEndAt`.
- `WEEKLY_PREFERENCE` — the slot's start date **in the alert's timezone** (always the tenant's) is one of the weekdays, and its local start time is in `[localStartTime, localEndTime)`.

Of the slots that match, the **earliest** becomes the alert's `matching_window`. `participantCount` is stored on the alert but is not part of matching: the availability engine has no notion of participants.

### One notification per alert

`recordNotificationAttempt()` moves the alert `ACTIVE → NOTIFIED`, so a notified alert is never matched again — one notification per alert, however many triggers see the same slot. The aggregate also refuses an alert that is cancelled, expired or already past its `expiresAt` (the expiry job runs on a coarse schedule). Two triggers racing on the same alert are serialized by the aggregate's **optimistic version check**: the loser gets `BookingConcurrentModificationError`, which the use case treats as "already handled" — the same primitive and outcome as `ExpireAvailabilityAlertsJob`, so no row lock is needed. The attempt row is inserted `ON CONFLICT (tenant_id, alert_id, matching_window, channel) DO NOTHING` in the same transaction as the status change and the outbox event, so a replayed event is a no-op. `outcome` is written as `PENDING`: `NOTIFIED` means "a match was found and handed off", not "an email was delivered".

### The email and its outcome (M23-S38)

The match event reaches Pub/Sub through the outbox relay, so the email follows the match by the relay's next run. The Notification consumer sends one email to the alert's customer (the service, the start of the window that opened, and a link to the hotsite booking page, `/{slug}/booking?serviceId=…&date=YYYY-MM-DD`, plus `durationMinutes` and `resourceId` when the alert has them; the date is the tenant-local day of the window, and the booking page seeds the service, duration, date and resource from it — M23-S44) and reports the result to the Booking context through a port, not an event: `PENDING → SENT`, or `FAILED` when a send throws. On a failure the consumer records it and rethrows, so Pub/Sub redelivers (5 deliveries, 10 s to 600 s backoff); every try increments `attempt_count`, a later success sets `SENT` and clears `last_error`, and the alert stays `NOTIFIED` throughout, so a failed email never causes a second match. `FAILED` with a count below 5 means still retrying; at 5 it was dead-lettered. A customer or service that no longer exists is logged and acknowledged, leaving the row `PENDING`.

### The customer's view of an alert (M23-S43)

The customer's "Meus avisos" pages (`/{slug}/my-account/alerts`) and the Agendamentos entry row follow three rules that the status column alone does not give:

- **A cancelled alert is gone.** The list, the Agendamentos row and its active count never show it, and its detail page is a `404`. The server keeps the row for 90 days like any finished alert.
- **`notifiedAt` is the match moment.** The backend sets it to the `attempted_at` of the alert's `SENT` EMAIL attempt (the latest one), `null` when there is none. That row is written when the match is recorded, so it is not the exact send time. A `NOTIFIED` alert with no `SENT` attempt shows "Avisado" without a time, never "Expirado".
- **An `ACTIVE` alert past its `expiresAt` reads as expired.** The aggregate refuses to cancel or edit it (`409 BOOKING_ALERT_NOT_EDITABLE`) while its stored status is still `ACTIVE`, until the expiry job runs. The web read resolves it to `EXPIRED` up front (`withEffectiveStatus`), so it sits under "Histórico" and offers no "Cancelar aviso". A `409` on cancel still sends the customer to the list, where the alert already shows as finished.

The list is the caller's 100 most recent alerts (`docs/API_CONTRACTS.md`). Service and resource names are read in one batched, tenant-scoped query per response (never per row).

### Known limitations

- A booking window shortened *after* an alert was created never un-notifies anything; an alert simply waits for the new, smaller window.
- Participant criteria are not matched (see above); the alert page does not send `participantCount` at all (M23-S31).
- An alert is for **one service**: there is no basket alert, so a multi-service booking attempt cannot create one. A legged or bundled service is matched as a whole (the service-level availability read applies every requirement), and the one `preferredResourceId` is only a further filter on it — an alert cannot carry per-leg resource picks (M23-S31 sends none for such services).
- The sweep applies the same effective window the backend enforces on booking (M23-S33), so it never notifies about a slot booking would reject.
- **A duration is required on a customer-selected-duration service (M23-S34).** Create and update apply `BookingQuoteService`'s rule — the same one `POST /bookings` and the availability read use, with no fallback to `Service.durationMinutes` — so a `CUSTOMER_SELECTED` alert is only ever stored with a duration inside the service's min/max/increment (`422 BOOKING_DURATION_OUT_OF_RANGE` otherwise, also when an update clears it). Not covered: a service whose duration policy or min/max/increment is edited *after* an alert exists can leave that alert unmatchable; the matching logs one warning per run and skips it.

---

## Booking — No-Show and Its Correction (M23-S09, S25, S26, S27)

### Why this exists

An appointment the customer never showed up for must not stay `APPROVED` forever, must not award loyalty points, and must be fixable when staff marked it by mistake. `NO_SHOW` is a terminal status with exactly one way out: a manager's correction to `COMPLETED`. UC-074 (`docs/USE_CASES.md`) holds the scenario; this section holds the rules the code enforces, so they need not be re-derived from `Booking.markNoShow()` / `correctNoShow()` (`booking.aggregate.ts`).

### Marking a no-show — `markNoShow(actor, correlationId, reason?, now)`

Checks run in this order, which fixes the error precedence:

1. The booking is already terminal (`COMPLETED`, `REJECTED`, `CANCELLED`, `NO_SHOW`) → `409` `BOOKING_ALREADY_TERMINAL`.
2. It is not `APPROVED` (`PENDING`, `INFO_REQUESTED`) → `422` `BOOKING_INVALID_TRANSITION`.
3. `now` is before the appointment's end, `scheduledAt + totalDurationMins` → `422` `BOOKING_NOT_YET_ENDED` (the error carries the end time).

On success the status moves to `NO_SHOW`, a `booking_status_transitions` row is appended (actor, optional free-text reason — M23-S26), and `BookingNoShow` is published. `STAFF` and `MANAGER` may mark; the optional `reason` is normalized (trimmed, blank → `null`) and is **never shown to the customer**.

### What the event does and does not trigger

- **Notification** (`notification` consumer, M23-S25): one retryable customer email in the tenant's locale. The payload carries what the email needs (`customerId`, `contactEmail`, `contactName`, `scheduledAt`, `lineSummary`).
- **Audit log** (shared `audit-log` consumer, M23-S36).
- **Loyalty: nothing.** No points are awarded for a no-show; `BookingNoShow` is not a `BookingCompleted`.
- **Availability alerts: nothing.** A no-show happens after the appointment's end, so no future window is released (only cancel, reject and reschedule feed `availability-alert-matching`).

### Correcting a no-show — `correctNoShow(actor, correlationId, reason)`

`MANAGER` only, and only to `COMPLETED`. The booking must currently be `NO_SHOW` (anything else → `InvalidBookingTransition`). It reuses the normal completion path (`applyCompletion`) with the **booked** prices, no after-photos, no admin notes and no loyalty discount, so the published `BookingCompleted` is a valid payload for Loyalty, which awards the service points **exactly once, here** (idempotent on the booking line). The correction appends its own transition row with the required reason; the earlier `NO_SHOW` row is never edited.

### The history the UI shows

`booking_status_transitions` is append-only; the dashboard's `BookingStatusHistory` card and the customer's no-show detail read it (`statusHistory` on the booking read). It is written for **every** status transition from M23-S26 on, with no backfill, so bookings that changed status earlier have no rows.

### Known limitations

- A no-show cannot be reverted to `APPROVED`; the only correction is to `COMPLETED`.
- Because the reason is staff-entered free text it is excluded from the customer email by design — do not add it to the template.

---

## Booking — Full Booking Detail (M23-S47)

**Why this section exists:** the detail read answers "which resource did this booking have, and who did what to it" from two tables with different lifetimes. Reading the wrong one shows a stale resource or nothing at all.

```mermaid
flowchart TD
    Booking["booking (aggregate)<br/>cancelledAt/By, cancellationReason,<br/>rejectedAt/By, rejectionReason,<br/>attendees, intake, createdByStaffId"] --> Detail
    Assign["booking_line_resource_assignments<br/>append-only, never deleted<br/>latest row per (line, type, leg, quantity)"] -->|"resources + itinerary ORDER<br/>every status"| Detail
    Occ["resource_occupancy<br/>deleted on cancel / reject,<br/>purged 90 days after ends_at"] -->|"leg TIMES only,<br/>null when the row is gone"| Detail
    Schema["service_booking_intake_schema<br/>versioned, never edited"] -->|"answer labels of the BOOKED version"| Detail
    Detail["GET /bookings/:id<br/>(includeDetailExtras)"] --> BFF{"BFF mapper"}
    BFF -->|staff| Staff["everything, incl. adminNotes,<br/>creator name, actor names"]
    BFF -->|customer| Cust["resources, participants, own answers,<br/>cancel: 'Você' / 'O estabelecimento' / 'Sistema' (expired),<br/>reason only if the establishment cancelled"]
```

### Rules

- **Resources and itinerary order: the latest assignment per slot.** The assignment table is append-only (a reassign or a reschedule onto another resource adds a row), so a raw read shows stale resources; the latest row per `(line, requirement — the resource type for a row written without one —, leg, quantity position)` is the resource the booking is on now, or was on when it ended. It is not deduplicated by resource: one van on legs 1 and 3 is two itinerary entries.
- **Leg times: only while the occupancy row exists.** A cancel or reject deletes the rows at once; a completed or no-show booking keeps them until the 90-day purge. A leg without a live row has `startsAt`/`endsAt` = `null` and the UI shows the order and the resource only. Times are never derived from the service's current leg durations, which may have changed.
- **Origin tag** (`CUSTOMER_CHOICE` / `SYSTEM_ASSIGNED`) comes from the service's *current* requirement for that resource type; a service that no longer declares it carries no tag. A `NONE` requirement, or the implicit `LOCATION` of a service that declares no requirement at all (the default single-location shape), shows nothing. For the customer, a named resource that carries no origin tag is hidden too (the service no longer declares that requirement), following the disclosure rule of UC-062/063: a customer sees a resource's identity only when they chose it or the system's automatic pick is shown. A fungible pool shows a quantity and never the unit.
- **Cancel and reject facts come from the aggregate**, not the status history (no backfill). A customer's own cancel stores no reason, so only a business cancel has one; the customer sees *who* only as "Você", "O estabelecimento" or, for a request the system cancelled after its hold ran out (TD51), "Sistema" with the card "Solicitação expirada". The BFF recognises that expiry by a null `cancelledBy` together with the `APPROVAL_EXPIRED` marker (`BookingTerminationDetail.byExpiry`), never by the free-text reason alone, and shows neither party's name nor the marker text.
- **Cost:** the extra reads sit behind `includeDetailExtras`, off by default (the loyalty adapter also calls this use case); staff names are resolved only for the staff-facing read.

### Known limitations

- A completed charge is not part of this section: it ships in the completed banner (`BookingCompletionSummary`).
- A booking cancelled by a recurring schedule ending has no reason of its own.

---

## Platform — Hotsite Template Catalogue (TD56-S04)

### Why this exists

A manager used to reach a different public site only by configuring modules one field at a time. The catalogue gives them six platform-owned compositions to start from. Applying one has to replace the **presentation** (palette, typography, module order, variants, images, sample copy) while keeping everything that is real tenant data, and it has to do so without a second set of rules for what "real tenant data" means. That rule is written down once, below, and implemented in one pure class (`HotsiteTemplateMaterializer`). The catalogue itself (definitions, per-locale copy, the asset manifest) lives in `packages/hotsite-templates/`; its day-to-day guide is that package's `README.md`.

### Hotsite template application

`POST /v1/tenants/hotsite/templates/:templateId/apply` is a **pure function** of three inputs: the request body (the manager's current draft, possibly unsaved), the tenant from the JWT and that tenant's own `tenants.settings.localization.language`. It persists nothing, never sets `isPublished`, creates no Service and calls no storage method other than the string-building `getPublicUrl`. The manager sees the returned draft as the live draft and publishes through the existing flow.

```mermaid
flowchart TD
    Body["request body:<br/>current draft (image fields as paths)"] --> Use["ApplyHotsiteTemplateUseCase"]
    JWT["JWT tenant"] --> Use
    Use -->|"read once"| Tenant["tenant: name, language,<br/>maxBookingAdvanceDays"]
    Tenant -->|"resolveSupportedLocale(language)<br/>(not 'en' → pt-BR)"| Catalogue["ITemplateCatalogue.materialize<br/>definition + locale copy + identity"]
    Catalogue -->|"unknown id"| NF["404 PLATFORM_HOTSITE_TEMPLATE_NOT_FOUND"]
    Catalogue --> Mat["HotsiteTemplateMaterializer<br/>(preservation matrix)"]
    Body --> Mat
    Mat --> Fit["fit to the tenant:<br/>carousel days, header lead-form button"]
    Fit --> Rules["assertValidLayoutStructure<br/>(same rules as a save)"]
    Rules --> Resolve["HotsiteImageUrlResolver → public URLs"]
    Resolve --> Out["{ content, appliedTemplate,<br/>appliedSampleTestimonials }"]
```

**Preservation matrix — what the draft keeps, what the template supplies:**

| Part | From | Rule |
|---|---|---|
| `brandName`, `brandTagline`, `logoUrl` | the draft | identity is never part of a template |
| Palette, fonts, shape, spacing, shadow, `heroBgStyle`, `alternateSectionBg`, `dividerStyle`, button colours | the template | presentation |
| SEO (`title`, `description`, `ogImageUrl`) | the draft, entirely | a definition carries no SEO |
| Module order, `enabled`, variants, `presentation`, copy, images | the template | the draft's layout is replaced, not merged |
| `LEAD_FORM` and `CHATBOT` `data` **and** `enabled` | the draft when it has the module | operational availability is the tenant's; with no such module in the draft the template's own default is used. The module's `presentation` stays the template's |
| `TRIAL_SIGNUP_CTA` (platform-owner tenant only) | the draft, only when the tenant is the platform owner and the draft has the module | a template never carries it: a template source holding it is rejected for every tenant (validated alone with the owner flag forced to false). The owner's own module keeps its `data`, `enabled` and `presentation` and is appended at the end; for any other tenant it is never kept, so a forged draft gains nothing (the draft comes from the request body) |
| `GALLERY.images` | the draft when it has any | the template still supplies the module's layout, title and `enabled`; with none, the template's sample images are used |
| `TESTIMONIALS.items` | the draft when it has any | with none, the template's sample testimonials are used and `appliedSampleTestimonials` is `true` |
| Services, booking model/policy/intake/resources, address, contacts, staff | untouched | they never live in the manifest; the `SERVICE_LIST`/`CONTACT` modules only hold display settings |

**Copy and identity.** Copy is chosen by the **tenant's** language (`en` and region-qualified `en-*` give English; anything else, Portuguese), not by the manager's UI language. The two placeholders `{{brandName}}` and `{{tagline}}` are filled from the draft's `brandName`/`brandTagline`; when the draft has no brand name the tenant's name fills `{{brandName}}` in the copy, and the returned branding still carries whatever the draft had (nothing is invented). No interpolation language is left in the result.

**Two fittings, because a template must never produce a draft the manager cannot save.**

- A booking carousel can show at most `maxBookingAdvanceDays`, a tenant setting. A template's `carouselDays` above it is lowered to it (the save would otherwise fail with `PLATFORM_HOTSITE_CAROUSEL_DAYS_EXCEEDS_MAX_ADVANCE`).
- The header button may point at the lead form only while `LEAD_FORM` is enabled. Enabling the lead form is the tenant's choice (preserved above), so when a template's button targets it and the tenant keeps it off, the button is pointed at `booking-form` instead (otherwise the save would fail with `PLATFORM_HOTSITE_NAVIGATION_TARGET_NOT_ENABLED`).

### Catalogue images

Images are platform-owned, public, immutable and versioned: `shared/hotsite-templates/<templateId>/v<n>/<file>.webp`. A manifest references the shared path directly; nothing is copied per tenant, so applying a template needs no rollback and leaves no orphan.

- **Saving accepts them by exact registration.** `HotsiteImagePromotionService` accepts a path only if it is in the catalogue's append-only `asset-manifest.json` (every released version, not just the current definitions, so a tenant that applied `v1` keeps saving after `v2` ships). There is **no** `shared/` wildcard and no storage existence call for these paths. Any other `shared/…` path is rejected like any unknown path.
- **They can never be deleted by a tenant.** `computeDeletions` only returns `tenants/<tenantId>/…` paths and `DeleteHotsiteImageUseCase` rejects anything whose path does not belong to the caller's tenant, so a shared object cannot go through a tenant save.
- **Applying replaces tenant-owned section images.** Hero, About, booking and lead images (and `presentation.background`) become the template's shared ones; a later save then deletes the tenant's superseded `tenants/<id>/…` uploads (irreversible once saved; the web warns before applying). Gallery images and testimonials the tenant already has are kept, so they are not deleted.
- **The web recovers the path before saving.** `GET /tenants/hotsite` returns every image as a public URL and a save sends paths, so `stripResolvedImageUrls` recovers `shared/hotsite-templates/…` from a resolved catalogue URL exactly as it recovers `tenants/<id>/…`; an applied draft cannot be saved without it.

### Delivery of the files

The image binaries reach the public bucket through the deploy pipelines, not Terraform: `sync-hotsite-template-assets` (`packages/infra-scripts`) runs in both `migrate-and-deploy` jobs before the migration. Per manifest entry: absent → upload create-only; present with the same bytes → skip; present with different bytes → fail the job ("a changed image must ship as a new `v<n>`"). `--verify` then fetches every path anonymously and compares status, content type, cache header and hash. Immutability is enforced by IAM (the deployer holds only a conditional `roles/storage.objectCreator` on the `shared/` prefix of its own environment's public bucket, which cannot overwrite or delete), and the staging job proves it each deploy with `--check-immutability`. The local emulator is seeded by `pnpm infra:up` / `pnpm hotsite-templates:seed` and by a step in the PR E2E job.

### Known limitations

- Applying has no per-change undo on the server: it persists nothing, so the editor's one-step "Undo template" (TD56-S05) is client-side and only works before Save.
- A template's sample testimonials are ordinary manifest data once applied; the sample-content label and the apply-time notice are the editor's (TD56-S05), driven by `appliedSampleTestimonials`.
- `capabilities` are derived from the enabled modules and their variants (a closed token set in `@ikaro/types`), not authored; a variant that no rule maps contributes no token.

---

## Loyalty — Completing a booking: earn and settle (M25-S21a)

### Why this exists

`BookingCompleted` has two effects on one customer balance: it **earns** points for the booked lines, and it **settles** the points a discount already spent (`discountByPoints`, applied to the booking when staff completed it, UC-003 A6). Both are one use case, one transaction and one write of the balance row. The tenant's access matters to only one of them, and the declarative event gate can skip a whole handler, not half of a transaction. This section records the decision so it is not re-derived (or "fixed" back into a gate).

### The decision

```mermaid
flowchart TD
  E["BookingCompleted (handler always runs: skipWhenSuspended false)"] --> G{"guest booking<br/>or already processed?"}
  G -- yes --> X["skip"]
  G -- no --> A{"may earn?<br/>operational AND LOYALTY entitled<br/>(a lookup error counts as yes)"}
  A -- no --> D{"discount spent?"}
  D -- no --> M["mark event processed, record nothing"]
  D -- yes --> S["one transaction: decrement balance, record LoyaltyRedemption, mark processed"]
  A -- yes --> T["one transaction: entries + increment, decrement and LoyaltyRedemption if a discount was spent, ServicePointsEarned, mark processed"]
```

### Rules worth not re-deriving

- **The handler is never gated by suspension.** `BookingCompletedHandler` declares `{ skipWhenSuspended: false, skipWhenPurging: true }`: a merely suspended tenant still runs it, while the event of a tenant with a purge requested is acknowledged and dropped by the gate (M27-S21), so a late completion cannot recreate loyalty rows the purge erased; `CompleteBookingLoyaltyEffectsUseCase` reads `TenantAccessPort` **before** `txManager.run()` (no cross-service call inside a transaction) and fails open, like the gate.
- **A discount larger than the balance is settled for what the balance covers.** `LoyaltyBalance.decrementUpTo` takes the points the balance still has (after this event's earn is added), the redemption records that amount (none is written when it is 0, `points_redeemed` must be positive), the earn is always recorded, the event is marked processed, and one `WARN` log carries tenant, customer, booking, points used, covered and shortfall. The customer keeps the discount and the business absorbs the difference. It never retries and never loses the earn. The manual redeem still refuses an amount above the balance (`decrement` is strict).
- **Settlement never depends on access.** The discount is already on the booking; dropping the settlement would leave the customer with the discount and the points. A delayed delivery is real, not a race of seconds: a failed inline dispatch stays in the outbox until the relay sweep retries it.
- **A failed settings read never earns or settles.** `getLoyaltySettings` is read before the transaction and fails closed (a missing tenant included): the handler nacks, nothing is written and no inbox mark exists. The redelivery then uses the tenant's real `expiryDays` and `pointsPerCurrencyUnit`, so an entry never gets a wrong expiry and a redemption never a zero rate.
- **A suppressed event is still marked processed**, so a duplicate delivered after access is restored cannot earn for an event that was suppressed.
- **`ServicePointsEarned` is emitted only when points were earned**, and its `currentBalance` is read after the same transaction's redemption, as before.
- **Why not two consumers (earn gated, settle ungated):** the balance is a read-modify-write of one row (locked since TD60-S00, `docs/LOCK_CATALOG.md` R6), and two consumers would each need that lock plus the inbox re-check; it would also need a new Pub/Sub subscription and a rule for `currentBalance`.

### Known limitations

- A suspended tenant's in-flight `BookingCompleted` earns nothing and is not replayed on reactivation.
- The server never re-checks the balance when a booking is completed (`validateDiscount` only reconciles `pointsUsed ÷ rate` with `amountDeducted`). The completion screen loads the balance with the booking and caps the discount to it, so a shortfall needs a balance that changed after the page opened (the sweep, another completion for the same customer) or a request that did not come from the screen. It is accepted: the business absorbs the difference and the shortfall is only logged, not persisted.
- The access answer comes from a per-instance cache, so a tenant suspended seconds ago can still earn for up to about five minutes on another instance.

---

## Billing — Subscription state, access and suspension (M25)

Only what M25 shipped: the operator-driven part. The charges, the payment-driven suspension and the `PAST_DUE` and trial sweeps are built by M26 and described in the sections below; the plan reads, the plan preview and the plan-save timeline rule are also built and described below; the plan save and trial confirm (M26-S19b) are built (summarized in § Other bounded contexts; the timeline rule is in § Billing — Plan save); cancel and reactivate (UC-133, UC-134) are built (M26-S20) and described in their own section below. Aggregate shape: `docs/DOMAIN_MODEL.md` § Context 7: Billing Context; tables: `docs/DATABASE_SCHEMA.md` § Schema: `billing`; use cases UC-110, UC-111, UC-120–UC-125, UC-137 in `docs/USE_CASES.md`.

**Status and "operational".** `Subscription.status` is `TRIALING | ACTIVE | PAST_DUE | SUSPENDED` (`subscription.types.ts`). A subscription is *operational* in every status except `SUSPENDED` (`subscription.aggregate.ts`, `operational`): a suspended tenant has nothing entitled and its hotsite is down. Features come from `entitledAt(now)`, the one entitlement formula; no caller re-derives it.

**Operator transitions** (each leaves one `billing.operator_audit` row with `actor` and `payload.reason`; actions `GRACE | SUSPEND | UNSUSPEND | SET_EXEMPT`; the purge flow adds `DELETE_TENANT` and `RETRY_PURGE` (M27-S15; a retry records no reason, its payload is `{}`), see `OPERATOR_AUDIT_ACTIONS` in `operator-audit.ts`):

| Transition | Rule |
|---|---|
| `suspendByOperator` | Refused for an exempt subscription (clear exempt first). A tenant already suspended, for any reason, is left exactly as is: no change, no event, no audit row. Otherwise `SUSPENDED`, reason `OPERATOR`, raises `SubscriptionSuspended`. |
| `discard` (the manager's own action, UC-141, M27-S16b; not an operator transition and no audit row) | Only for a tenant that never paid and is not exempt, `TRIALING` or `SUSPENDED` for `NON_PAYMENT` or `CANCELED`; `OPERATOR`, `PAYMENT_REVERSED`, ever paid, exempt, `ACTIVE` and `PAST_DUE` are refused (`409 BILLING_DISCARD_NOT_ALLOWED`), and a purge already requested is `409 BILLING_PURGE_IN_PROGRESS`. A `TRIALING` tenant becomes `SUSPENDED`, reason `SELF_DISCARD`, `suspended_at = now`, and raises `SubscriptionSuspended` carrying `purgeAt = suspended_at + 24 h` (`PURGE_MIN_SUSPENSION_HOURS`). A never-paid tenant already suspended keeps its `suspended_at`; only the reason changes. A second discard of a `SELF_DISCARD` tenant is a no-op with the same `purgeAt`. It requests no purge: the daily sweep (M27-S22) does, with reason `SELF_SERVICE_DISCARD`, once `suspended_at` is 24 h old. No suspension e-mail and no booking notice. Undo is the ordinary payment reactivation (UC-134). |
| `OperatorDeleteTenantUseCase` (UC-147, M27-S17; not an aggregate transition) | Requests a purge, reason `OPERATOR_REQUEST`, through `TenantPurgeRequesterService` (the admission the daily sweep shares). The typed slug is compared with the tenant's own first (`400 BILLING_SLUG_CONFIRMATION_MISMATCH`; a slug has no mutator, so the check sits before the transaction). Under B-R1 the requester refuses Ikaro's own tenant (`403 BILLING_PURGE_PROTECTED`, before any other rule), a tenant not `SUSPENDED` for at least `PURGE_MIN_SUSPENSION_HOURS` (24 h; active and exempt tenants too; `409 BILLING_PURGE_NOT_ALLOWED`, `params.availableAt` only for a suspension younger than 24 h) and a tenant with a job (`409 BILLING_PURGE_IN_PROGRESS`, which is also the outcome of a race with the sweep or a second delete). One transaction writes the job, `purge_requested_at`, the `TenantPurgeRequested` outbox row and the `DELETE_TENANT` audit row (actor = the staff uuid on the dashboard route, the typed operator name on the internal route; payload exactly `{ reason: 'OPERATOR_REQUEST' }`). The typed reason (1-500 characters) is validated and never stored, emitted or logged. Answers `202 { purgeJobId, status: 'REQUESTED' }`. |
| `ListOperatorAccountsUseCase` purge fields (UC-147, UC-149, M27-S18; a read, not a transition) | Each owner-list row carries the tenant's latest purge job (newest `(requested_at, id)`; `completedParticipants` of 9, the `PROVIDER` step's `warning` as `providerIncomplete`, `failedParticipant` / `failureCode` / `failureConstraint` parsed from `last_error`, `stalled` from `TenantPurgeJob.isStalled` with the work rows' latest activity), `providerCancellationPending` from the persisted charge flags, and `canDelete` / `deleteAvailableAt` from `operatorDeleteAvailability`, the pure function over the same `assertPurgeRequestable` the aggregate's `assertPurgeAdmissible` calls (own tenant, then purge already requested, then the reason's rule), so the offer can never differ from what the delete enforces; a row with no tenant identity never offers it. The ordinary list leaves out a tenant whose newest job is `COMPLETED` before pagination and the total; an exact `tenantId` lookup keeps it (the retained subscription row, `name` and `slug` null, `COMPLETED`), and a missing row never proves completion. The key-guarded internal list is unchanged. |
| `unsuspendOperator` | Lifts **only** an `OPERATOR` suspension (a payment-based one needs a payment, so it is refused). Returns to `TRIALING` when the trial window is still running, else `ACTIVE`. Raises `SubscriptionReactivated`. Not suspended: no-op. |
| `setExempt` | `ACTIVE`, exempt; clears every trial, period, due and grace field; ends the plan as it stands and opens every feature; raises `SubscriptionReactivated` when it ends a suspension. Already exempt: no-op. |
| `clearExempt` | Back to a fresh 14-day `TRIALING` window. Never for the platform-owner tenant (`PLATFORM_OWNER_TENANT_SLUG`): `ExemptProtectedError`, `403 BILLING_EXEMPT_PROTECTED`. |
| `extendGrace` | Only while `PAST_DUE`; never earlier than `pastDueSince` + 14 days or an already stored grace; it extends the window, never shortens it. |

**A tenant with a purge requested (`purge_requested_at` set, UC-134 A1).** `unsuspendOperator`, `setExempt` and `clearExempt` (and the manager's reactivate and the payment-link route) are refused before anything is written, by `assertNotPurging` under B-R1: `409 BILLING_PURGE_IN_PROGRESS` while the purge job is in flight or `FAILED`, `BILLING_REACTIVATE_NOT_ALLOWED` once it is `COMPLETED`. `suspendByOperator` and `extendGrace` need no refusal: a tenant that can be purged is already `SUSPENDED` (so the suspend is a no-op with no audit row, and a grace extension is refused outside `PAST_DUE`). The refusal on the exempt route keeps a free-text `SET_EXEMPT` audit row from landing after the BILLING purge step has blanked the audit payloads (M27-S12).

`SubscriptionSuspended` is raised by the operator suspend (`reason: OPERATOR`), by the manager's discard of a never-paid tenant (`reason: SELF_DISCARD`, see the `discard` row above) and by the payment-driven paths M26 added: `suspendForNonPayment` (`NON_PAYMENT`, the status sweep), `suspendCanceled` (`CANCELED`, a cancellation taking effect) and `reversePayment` (`PAYMENT_REVERSED`, a refund or lost chargeback of a charge that settled the current period). The operator reaches these routes only from the relay VM (`scripts/billing-operator.sh`; `docs/RUNBOOKS.md` § Operator cases).

**Purge sweep and the seven-day warning (UC-132, M27-S22).** `RunTenantPurgeSweepJob` pages suspended, non-exempt subscriptions with no purge requested by keyset `(suspended_at, tenant_id)` and runs `SweepTenantPurgeUseCase` once per tenant, reading an uncached snapshot. The nominal deadline is `suspended_at` + 90 days (never paid) or + 180 (paid at least once), or + 24 h for `SELF_DISCARD`. Once `now >= nominal − 7 days` and no mark exists, `markPurgeWarned` sets `purge_warning_7_sent_at` and raises `TenantPurgeWarning` in one transaction under B-R1 (mark and outbox row commit together); the one neutral e-mail is sent by Notification only while the tenant is still not operational. `purgeAt` = the nominal deadline before the mark and `max(nominal, mark + 7 days)` after it (a `SELF_DISCARD` tenant ignores the mark and is purged at 24 h with no e-mail). A purge is requested (reason `SUSPENSION_AGE` or `SELF_SERVICE_DISCARD`) only once `now >= purgeAt`, through `TenantPurgeRequesterService` outside the sweep's transaction; age alone never admits. Reactivation clears the mark, so a later suspension is warned again. The trigger handler, the `POST /cron/billing-tenant-purge` route and the scheduler job (`0 4 * * *` UTC) are M27-S23. The job runs daily in staging and is paused in production with the six M26 jobs until M26-S39 (production's backend is still the bootstrap image); every participant has shipped, and there is no rollout flag, so the daily run and a manual trigger both act at once.

**Access read (UC-120).** `GetTenantAccessUseCase` answers `{ status, suspensionReason, operational, features }`. A tenant with no subscription yet is a pending trial for `PROVISIONING_GRACE_MINUTES` (15) and a denial after that. A transient lookup error **fails open** (`degraded`, never cached). `BillingTenantAccessAdapter` holds no cache; the subscription repository it reads through, `CachingSubscriptionRepository`, caches per instance: operational answers for 300 s (`OPERATIONAL_TTL_MS`), suspended ones for 10 s (`SUSPENDED_TTL_MS`), so a tenant suspended seconds ago can still be served for up to about five minutes on another instance. The BFF holds no gate and no cache (M25-S33); it forwards the backend's typed `403`.

**Event gate (UC-125).** `GatedEventBus` wraps the transport when a handler is registered (`subscribe()`), so the pull path, the push path and the in-memory bus all apply it, and no handler contains access logic. A handler of a suspended tenant is skipped and logged unless its `subscribe()` declares `{ skipWhenSuspended: false }` (for example `BookingCompletedHandler`, which still runs so its own rule can decide); a third option, `skipWhenPurging: true` (M27-S21), acknowledges and drops the event of a tenant with a purge requested and, unlike every other rule of the gate, fails closed on a lookup error; every `subscribe()` declares it literally (CI: `event-handler-suspension-declaration`). A sender-side gate in Notification was designed and dropped (M25-S23): the one gate covers it. The full gate contract (options, fail-open rules, the `BookingCompleted` exception) is `docs/ENGINEERING_RULES_BACKEND.md` § Billing (partly built) — provider webhooks, the access port, gated subscriptions and trigger jobs.

**Suspension notice (S28).** `SubscriptionSuspended` makes Booking fan out one `TenantUnavailableNoticeDue` command per distinct logged-in customer with an upcoming `APPROVED` booking, de-duplicated by `TenantUnavailableNoticeDue:{tenantId}:{suspensionEventId}:{customerId}`; a guest booking, a pending one and `unsuspend` send nothing. The email is reason-neutral.

**Verified live on staging (2026-11-18):** the operator round trip, four audit rows, one event per transition, one email for one customer, empty DLQs (`plan/M25-TENANT-BILLING-FOUNDATION.md` § M25-S32 — Staging live verification).

---

## Billing — The Charge: status table, concurrent writers and the recovery rule (M26-S02)

The model: `Charge` (`charge.aggregate.ts`), `ChargeLine`, `RecoveryChargeFactory` and the two repositories. The provider webhook that drives it is built (M26-S04) and described in the next section; the issue job (UC-113) is built (M26-S05) and described in the section after the next; the status sweep (UC-115, M26-S06), reconcile (UC-116, M26-S07) and self-heal (UC-140, M26-S08) are built and have their own sections below; reactivate (UC-134) is built (M26-S20) and described in § Billing — Cancel and reactivate. Shape and field list: `docs/DOMAIN_MODEL.md` § Aggregate: Charge; columns and indexes: `docs/DATABASE_SCHEMA.md` § `billing.charges`.

**Status table.** One method per row, a repeat is a no-op, anything else throws `IllegalChargeTransitionError`. `FAILED` has no transition into it (reserved for M29).

```mermaid
stateDiagram-v2
    [*] --> PENDING: create (lines + amounts fixed here)
    PENDING --> OVERDUE: markOverdue (tenant-local due date passed)
    PENDING --> PAID: markPaid
    OVERDUE --> PAID: markPaid
    PENDING --> CANCELED: cancel
    OVERDUE --> CANCELED: cancel
    CANCELED --> PAID: markPaid (the provider could not cancel it, UC-114 step 4)
    PAID --> REFUNDED: markRefunded (the full amount)
    PAID --> PAID: markRefunded (partial, only raises refunded)
    PAID --> CHARGEBACK: markChargeback
```

`markPaid` is called **only with a provider-verified fact** (the re-read of `ApplyChargeFactService`), so it carries no provenance flag; it clears `providerCancelPending` and raises `ChargePaid` once (M26-S04; a repeated paid signal on a `PAID` charge is a no-op with no second event). It also takes the `exempt` flag of the subscription locked in the same transaction (M26-S20) and puts it on the event, so the receipt consumer can tell an exempt tenant's payment from a missing billing email. `markCreationReady` (provider, id, link, expiry) is legal on a charge of any status, a `PAID` or `CANCELED` one included, and never touches the status; `markProviderCancelPending` is legal only on a `CANCELED` charge.

**Two writers, one row: B-C1 and `version`.** The writes that follow a provider call (store `READY`, a creation failure, a cleared `provider_cancel_pending`) run without the subscription lock, so a webhook can mark the same charge `PAID` in between. Each such write is a short transaction that takes the charge row lock (`findByIdForUpdate`, `docs/LOCK_CATALOG.md` B-C1) and re-reads the charge; `charges.version` makes a stale `save()` fail with `ChargeConcurrentModificationError` if a caller forgot.

```mermaid
sequenceDiagram
    participant C as Creator (issue / retry)
    participant DB as billing.charges
    participant W as Webhook (ApplyCharge)
    C->>DB: insert PENDING, commit
    C->>DB: claimForProviderCreation (own statement, committed)
    C->>C: provider createCharge (no transaction open)
    W->>DB: B-R1, then B-C1, markPaid, commit (PAID)
    C->>DB: B-C1: re-read (sees PAID)
    C->>DB: markCreationReady (provider id + link), status stays PAID
```

**The creation lease.** `claimForProviderCreation(tenantId, chargeId, now)` is the single place `provider_creation_attempts` is incremented: one conditional `UPDATE` on the repository's own connection (never the caller's transaction), only for an open charge (`status` `PENDING` or `OVERDUE`, so a cancelled or paid one never gets a provider bill) whose `provider_creation_status` is `PENDING` with no provider id and whose last attempt is null or older than `PROVIDER_CREATION_LEASE_MINUTES` (10), `now` being the caller's `IClock`. It returns whether this caller owns the creation. The lease is not mutual exclusion past those 10 minutes: a provider call that outlasts it lets a second creator claim the charge, and `createCharge` being idempotent per charge id is what prevents a duplicate bill. A charge cancelled while the call was in flight and never answered is resolved by lookup, never by a second `createCharge` (§ Billing — Self-heal, TD64). `save()` never writes the two claim columns, so a stale aggregate cannot undo an increment.

**The recovery rule.** `RecoveryChargeFactory.build` is the single place it lives (UC-115 step 3, UC-134, UC-113 A2): a one-month `RECOVERY` charge, lines = the items it is given, each priced from the map the caller resolved for **that day** (a missing price throws, never a zero), due `RECOVERY_CHARGE_DUE_DAYS` (7) after the subscription-timezone date it is given, no period dates (the period lives on the subscription and starts at `paidAt`), `merchantProfileKey` copied from the subscription. At most one is open per subscription (`UQ_billing_charges_open_recovery`): the repository throws `RecoveryChargeAlreadyOpenError` and the caller re-reads the existing one; a second period charge for one period is `ChargeAlreadyExistsError` (`UQ_billing_charges_period`, a cancelled charge does not count).

---

## Billing — The provider webhook: applying a verified fact (M26-S04)

UC-114. Only what the code does is described here; the route contract is `docs/API_CONTRACTS.md` § Provider webhooks and the locks are `docs/LOCK_CATALOG.md` (B-R1 → B-C1).

```mermaid
flowchart TD
    A[BFF: asaas-access-token, timing-safe, 401 if wrong or unset] --> B[Backend: adapter.parseWebhook]
    B -->|unreadable body| Z1[200, logged, nothing stored]
    B --> C{event type}
    C -->|Ignored, auto-billing| Z2[200, nothing stored]
    C --> D{inbox row exists?}
    D -->|yes| Z3[200, no provider call]
    D -->|no| E["resolve tenant and charge: provider customer, else externalReference, else PaymentIntent lookup (a Stripe refund or dispute)"]
    E -->|unknown tenant or charge| Z4[200, nothing stored]
    E --> F{needs a re-read?}
    F -->|paid, refunded, chargeback, overdue| G[fetchChargeStatus BEFORE the transaction]
    G -->|state, amount or reference differ| Z5[200, not applied, nothing stored]
    G --> H[ApplyChargeFactService: one transaction]
    F -->|log-only types| I[inbox row only]
    H --> J[inbox insert, B-R1 subscription, B-C1 charge, apply, save, outbox rows]
```

**What is verified before anything is written.** The webhook is a hint, the re-read is the truth: a paid fact applies only when the provider says `PAID` (or partly refunded), the amount equals the local charge's, and, for a local charge that has no provider id yet (the webhook outran the `READY` write), the provider's own stored `externalReference` equals the local charge id. Resolution never crosses tenants: a charge of another tenant than the provider customer's, or one stored under a different provider id, is not used.

**Which events leave an inbox row.** An event that is processed: applied, or a log-only type (`PaymentCancelled`, `PaymentPartiallyRefunded`, `PaymentDisputeOpened`, the confirm-only `PaymentOverdue`) whose tenant and charge resolve. Ignored events, unknown targets and events the re-read does not confirm leave none, so the same event id is evaluated again if it is delivered again once the provider's state has caught up. The pre-check costs no provider call for an event already stored; two deliveries of one event in flight together can each cost one re-read, and the unique insert lets exactly one apply.

**What a paid fact writes** (`ApplyChargeFactService`, `Subscription.markPeriodPaid` / `reactivateOnPayment`):

| Charge | Subscription | Result |
|---|---|---|
| `PERIOD` | `TRIALING` | charge `PAID`, `has_ever_paid` set; period untouched (the sweep writes it at trial end) |
| `PERIOD` | `ACTIVE` | `current_period_end = max(end, charge end)`; the start moves **forward only** and only when the charge starts today or earlier; `anchor_day` and `next_due_date` untouched |
| `PERIOD` | `PAST_DUE` | `ACTIVE`, overdue and grace marks cleared, the charge's own period |
| `PERIOD` | payment-`SUSPENDED` | the stale charge is the payment: `ACTIVE`, `SubscriptionReactivated`, and the open `RECOVERY` charge is cancelled (flagged for the provider cancel when it already has a provider id) |
| `RECOVERY` | payment-`SUSPENDED` | `ACTIVE`; a month starting at the payment moment, `anchor_day` = the payment's tenant-local day clamped to 28, `next_due_date` the day after the month ends; the items that still wait for the trial's end (a trial that never paid, suspended before it) open at the payment (`Subscription.openWaitingItemsForTrialAt`), so the selection is entitled from then |
| any | `OPERATOR` suspension, exempt | charge `PAID`; the subscription is never changed by a payment |

**The second payment.** If both the stale charge and the recovery charge are ever paid, the second is recorded `REFUNDED` (the actual refund is made in the provider console): a `RECOVERY` paid for a tenant that is no longer suspended, or a `PERIOD` charge that starts on an earlier tenant-local day than the current period (`Subscription.hasMovedPast`), whose payment also never moves the period back. A cancelled `PERIOD` charge paid when another non-cancelled charge already holds its period is the exception: it stays `CANCELED` (see § Billing — Plan save: the timeline rule and the paid-while-cancelled alignment).

**Refund and chargeback.** A partial refund and an opened dispute change nothing (the dispute is logged as `billing_dispute_opened`). A full refund or a lost chargeback records `REFUNDED` / `CHARGEBACK` (for a tenant whose purge was requested it records the charge only: no suspension and no recovery charge, M27-S03b), and suspends with `PAYMENT_REVERSED` only when the charge **funded the current period** (`Subscription.reversePayment`): a `PERIOD` charge whose days cover today and that does not start before the current period; a `RECOVERY` charge whose payment moment is the current period's start. An older period, an invoice issued early, a stale charge, a `TRIALING`, already-suspended or exempt tenant never suspends. The suspension inserts the `RECOVERY` charge `PENDING` in the same transaction; creating it at the provider is the creation retry's job.

**Out of order.** A paid fact is legal for `PENDING`, `OVERDUE` and `CANCELED` charges and a no-op on `PAID`; for a `REFUNDED` / `CHARGEBACK` charge it is `ILLEGAL`, logged and left to reconcile. A refund that arrives before its payment is `ILLEGAL` too, and the later paid event then re-reads `REFUNDED` and is not applied, so the tenant is never reactivated by it.

---

## Billing — Issuing the next charge: due rule, period window and creation sequence (M26-S05)

UC-113. Code: `IssueNextChargesJob` (`application/jobs/`), `IssueChargeForSubscriptionUseCase` (a thin wrapper) over `PeriodChargeIssuer` (`application/services/`, M26-S19a), `RetryPendingChargeCreationUseCase`, `ProviderChargeCreationService` (`application/services/`), `Subscription.isDueForIssue` / `advanceToNextPeriod`, `issuedPeriodWindow`, `PeriodChargeFactory`. Locks are `docs/LOCK_CATALOG.md` (B-R1 then B-C1); the route and trigger contract is `docs/API_CONTRACTS.md` § Billing cron triggers.

```mermaid
flowchart TD
  J["Daily trigger cron-billing-issue-charges"] --> P["Page of due subscriptions (keyset, 500)"]
  P --> S{"Tenant active?<br/>Profile has an adapter?"}
  S -- no --> K["Skip: nothing inserted,<br/>subscription stays due"]
  S -- yes --> T1["Tx 1, B-R1: due in its own zone?<br/>identity billable? prices at period start?"]
  T1 -- no --> K
  T1 -- yes --> I["Insert PERIOD charge PENDING + lines,<br/>next_due_date advanced (same tx)"]
  I --> C["Creation service: exempt / inactive / held gates,<br/>claim the lease"]
  C --> X["ensureCustomer, then createCharge<br/>(externalReference = charge id)"]
  X --> T2["Tx 2, B-R1 then B-C1: exempt now?<br/>markCreationReady"]
  T2-- "open charge" --> E["ChargeIssued (after READY only)"]
  T2 -- "cancelled meanwhile" --> Z["Cancel at the provider,<br/>clear provider_cancel_pending"]
  P --> R["After the last page: creation retry<br/>(charges left PENDING)"]
```

**Selection.** `TRIALING` / `ACTIVE`, not exempt, `next_due_date <= UTC today + 10 + 1 day` (the extra day because the date is in each subscription's own zone), through the standalone partial index, in pages of `BILLING_JOB_PAGE_SIZE` ordered by `(next_due_date, tenant_id)`. The job pages on from the last row until a page is short: a subscription it skips keeps its due date, so asking for the head again would never get past it. The authoritative decision is `Subscription.isDueForIssue(today)` under B-R1, with `today` in the subscription's zone.

**The date the billing page shows (M26-S40).** The issue lead is one decision, `issueLeadDays(unconfirmedTrial)` (`domain/subscription-issue-window.ts`: 10 days, 3 for an unconfirmed trial plan), read by `isDueForIssue` and by `Subscription.nextInvoiceIssueDate`, so the summary's `nextInvoiceIssuesAt` is exactly the first day `isDueForIssue` turns true (a unit test pins it). The job runs once a day at 04:30 UTC; the date is exact for a UTC−3 zone and can be one day later for UTC−8.

| Case | Issued when the due date is within | Never issued |
|---|---|---|
| `ACTIVE`, or `TRIALING` with a confirmed plan | 10 days (`CHARGE_ISSUE_LEAD_DAYS`) | `PAST_DUE`, `SUSPENDED`, exempt, no due date |
| `TRIALING`, plan not confirmed | 3 days (`PLAN_CONFIRM_FALLBACK_DAYS`, default selection) | a period starting at or after `cancelAt` |

**Period window.** `dueDate = periodStart = next_due_date`; the next anchor is the same day of the next month set to `anchor_day` (at most 28, so every month has it); `periodEnd` is the day before it and `next_due_date` moves to it (a trial ending on the 31st runs Jan 31 to Feb 27 and renews on Feb 28; the arithmetic is shared with `recoveryPaymentWindow`). Each line's price is the version in force on `periodStart`, so an invoice issued early uses its future period's price. A subscription whose due date lags is caught up one period per run.

**Skips leave the subscription due** (the next run resumes by itself): a profile with no adapter yet, a missing renewable price (`billing_price_missing`, never a zero), and an identity that is not billable (no valid tax id, no full address or, for a US account, no billing email: `hasBillableIdentity()`): no charge row is inserted and `next_due_date` does not move. A `RECOVERY` charge held for the same reason is inserted `PENDING` and created at the provider later by the retry; a hold makes no provider call and counts no attempt.

**Creation sequence** (`ProviderChargeCreationService`, outside any transaction except the last two): `NOT_PENDING` / `EXEMPT` / `PURGING` (M27-S03b: the subscription is read fresh, never from the access cache) / `PROVIDER_UNSUPPORTED` / `HELD` stop before the lease (the claim SQL itself has no purge predicate); the lease (`claimForProviderCreation`) is the only place attempts are counted; the provider customer is saved with a single-column update (so it cannot overwrite an identity saved meanwhile) and a different customer already bound fails the attempt; a provider failure leaves the charge `PENDING` for the retry. The READY write re-reads the exemption under B-R1 and the charge under B-C1 (a purge requested meanwhile is not fenced: the pre-check above refuses a purge already visible, and a purge needs 24 hours of suspension first): a charge cancelled meanwhile keeps the provider fields, raises no `ChargeIssued`, and is cancelled at the provider right away (the pending flag stays set only if that call fails, for the reconcile retry).

**Retry.** Open charges still `PENDING` at the provider with a free lease, ordered like `IDX_billing_charges_creation_retry` (never attempted first, then last attempt, then id) and paged by that keyset; a suspended tenant's recovery charge is reached too.

**Failure isolation.** Each subscription (and each retried charge) runs on its own; a failure is kept, the rest of the page and the next pages still run, the run logs one `billing_issue_charges_run` line and then rethrows the first failure so the trigger is redelivered.

---

## Billing — The status sweep: rule order, margins, freeze and recovery path (M26-S06)

UC-115. Code: `SweepSubscriptionStatusesJob` (`application/jobs/`), `SweepOneSubscriptionUseCase`, `SubscriptionSweepRules`, `RecoveryChargePlanner`, `ProviderChargeCancellationService` and `ProviderChargeCreationService` (`application/services/`), the `Subscription` transitions `markPastDue` / `suspendForNonPayment` / `suspendCanceled` / `activateAfterTrial` and the pure date rules in `subscription-sweep-window.ts`. Locks are `docs/LOCK_CATALOG.md` (B-R1, then B-C1 on every charge the run may touch in one batched, ordered query); the trigger contract is `docs/API_CONTRACTS.md` § Billing cron triggers.

```mermaid
flowchart TD
  J["Hourly trigger cron-billing-status-sweep (minute 40)"] --> F["Read the frozen merchant keys once"]
  F --> P["Four selections, each paged by keyset:<br/>overdue charges, cancel-at, trial ended, grace over"]
  P --> V{"Already swept<br/>in this run?"}
  V -- yes --> N["Skip"]
  V -- no --> A["Before the transaction:<br/>trial past its margin, not frozen?<br/>ask the provider about the first charge"]
  A -- "paid (a missed webhook)" --> AP["Apply the payment (own transaction)"]
  A -- "unpaid / unreachable / unverified" --> T
  AP --> T["One transaction, B-R1: re-check every rule<br/>on the locked state, in order"]
  T --> R1["1 overdue: READY charge past its local due date<br/>→ OVERDUE (+ ACTIVE → PAST_DUE)"]
  R1 --> R4{"4 cancel-at reached?"}
  R4 -- yes --> C["SUSPENDED (CANCELED): no recovery charge,<br/>not held back by the freeze"]
  R4 -- no --> R25["5 trial paid → ACTIVE<br/>2 trial unpaid past the margin → SUSPENDED (NON_PAYMENT)"]
  R25 --> R3["3 PAST_DUE past its grace → SUSPENDED (NON_PAYMENT)"]
  R3 --> S["NON_PAYMENT: cancel the stale charge locally (flagged),<br/>insert the RECOVERY charge PENDING (same transaction)"]
  S --> AC["After commit: cancel the stale charge at the provider,<br/>make the recovery charge payable"]
```

**Selection.** Each rule has its own standalone index and a keyset page on `(instant, tenant_id)` of `BILLING_JOB_PAGE_SIZE`: overdue candidates are `PENDING` charges with a payment link (`provider_creation_status = 'READY'`) whose due date is on or before the UTC date (`IDX_billing_charges_open`); trials are `TRIALING` with `trial_ends_at <= now` (`IDX_billing_subscriptions_trial_ends_at`); grace is `PAST_DUE` with `past_due_since <= now - 14 days` and no later `grace_until` (`IDX_billing_subscriptions_status_past_due_since`); cancel-at is `cancel_at <= now` on a status that still has access (`IDX_billing_subscriptions_cancel_at`, the status a residual filter, so a suspended subscription never matches and its row stays in the index only for the clean-up delay of 90 to 180 days). Charges are due in the subscription's own zone, so the selection takes the UTC date and every subscription re-checks the local date; the instants need no slack. A subscription the sweep leaves unchanged (a trial inside its margin, a frozen profile) stays selected, so a head-only limit would starve the rows behind it. One tenant matched by two rules is swept once per run.

**One subscription, in this order** (the order settles every overlap):

| # | Rule | Fires when | Does |
|---|---|---|---|
| 1 | Overdue | a `PENDING` charge **with a payment link** has a tenant-local due date before today | `OVERDUE`; a `PERIOD` charge also moves an `ACTIVE` subscription to `PAST_DUE` (`past_due_since = now`, `SubscriptionPastDue` announcing the grace end). A charge with no link is neither: nobody could pay it |
| 4 | Cancel-at | `cancel_at` reached, status still has access | `SUSPENDED (CANCELED)`, no recovery charge, **not held back by a freeze** (the manager's own decision at a known date) |
| 5 | Trial → paid | trial over and the current trial's first charge is `PAID` (its period starts on the day the trial ends, so an older paid invoice of a subscription that was exempted and cleared never stands in for it) | `ACTIVE`: the period starts at `trial_ends_at` and is the first charge's own month, the anchor day is the trial-end local day clamped to 28, `next_due_date` stays where the issue job put it |
| 2 | Trial end | trial over, margin passed, first charge unpaid, none, or `REFUNDED` | straight to `SUSPENDED (NON_PAYMENT)`: there is no `PAST_DUE` after a trial |
| 3 | Past due | `now` is past `grace_until` when one is set (it replaces the 14 days and is never shorter), else past `past_due_since` + 14 days | `SUSPENDED (NON_PAYMENT)` |

Cancel-at runs before the non-payment rules, so a tenant that cancelled and lapsed in the same run is suspended `CANCELED` and is not asked to pay a month to reactivate. A suspended subscription never changes reason: a `NON_PAYMENT` suspension whose `cancel_at` arrives keeps its reason and its open recovery charge. A `CANCELED` suspension leaves any charge that was still open as it is (the story does not say otherwise): paying it later reactivates the tenant like any payment (UC-114), the same way paying a stale charge lifts a `NON_PAYMENT` suspension.

**Settlement margin (rule 2).** `now > trial_ends_at + 24 h` (`PAYMENT_SETTLEMENT_MARGIN_HOURS`, literal hours), or, when the manager already returned from the payment page while the first charge is still open (a boleto that has not compensated), the start of the tenant-local day three business days after the trial's last day (`PAYMENT_PENDING_MARGIN_BUSINESS_DAYS`, Monday to Friday of the tenant calendar, **no holiday calendar** — a known limitation; the days are counted on the local date, so a DST change never moves the boundary).

**The first charge is asked about before it is judged.** A trial whose margin has passed and whose first charge the provider knows is re-read at the provider **before** the transaction opens (provider I/O is never inside one). If the provider says it is paid (a webhook was missed), the payment is applied through `ApplyChargeFactService` and rule 5 then activates the subscription; if it says "not paid" the sweep records the charge id as verified; if the provider cannot be reached, or its answer does not describe the charge (amount or reference differ), nothing is suspended this run and the next hourly run tries again. The rules suspend such a trial only for a charge the provider has just said is unpaid, whatever the snapshot read earlier said.

**Suspension freeze.** `billing.provider_health` holds one platform-wide row per `merchant_profile_key`; the job reads the keys with `freeze_active` once per run. A frozen profile still gets `OVERDUE` / `PAST_DUE`, and its trials still activate, but no `NON_PAYMENT` suspension (rules 2 and 3) is applied and the provider is not asked. No row means not frozen; a frozen profile never freezes another. A freeze that cannot be read fails the run before anything is suspended.

**Recovery path.** Every `NON_PAYMENT` suspension, in the same transaction: the stale open charges (any kind but `RECOVERY`) are cancelled locally and, when the provider knows them, flagged `provider_cancel_pending`; the `RECOVERY` charge is built by `RecoveryChargePlanner` (the selected plan, each price in force on the subscription-timezone date, one price lookup per distinct item per run) and inserted `PENDING`. After commit: `ProviderChargeCancellationService` cancels the flagged charges at the provider and clears the flag; if the provider refuses because a charge was just paid, that charge is the payment and goes through `ApplyChargeFactService` (the tenant is reactivated and the recovery charge cancelled); any other failure leaves the flag for reconcile (M26-S07). `ProviderChargeCreationService` then makes the recovery charge payable, so the manager lands on "Pague 1 mês para reativar" within the same run; a tenant whose billing identity is incomplete keeps it `PENDING` (held, no provider call) until the identity is saved and S05's creation retry picks it up. A failing cancel or creation never undoes the suspension. A plan with no price in force on the local date is the opposite case: the suspension needs a payable recovery charge, so the tenant's transaction rolls back with a typed `FeaturePriceNotFoundError`, it keeps its status and access, the failure is counted and the run rethrows it (the price list is fixed by an operator; the next hourly run retries). Never a zero-priced charge.

**Failure isolation.** Each subscription runs in its own transaction; a failure is kept, the rest of the page and the next pages still run, the run logs one `billing_status_sweep_run` line with its counts per transition and then rethrows the first failure so the trigger is redelivered. Every transition is idempotent: a second run finds the statuses already moved.

## Billing — Reconcile: scopes, the run budget and the health write (M26-S07)

UC-116. Code: `ReconcileChargesJob` (`application/jobs/`), `ReconcileOneChargeUseCase`, `RecordReconcilePassUseCase`, `RetryProviderChargeCancelUseCase` (`application/use-cases/`) and `ChargeProviderSyncService` (`application/services/`), over `ApplyChargeFactService` (the webhook's apply) and the selectors of `typeorm-charge.reconcile-queries.ts`. A missed webhook must never leave a paying tenant locked out, so every hour (minute 10, before the sweep at minute 40) the job asks the provider about the charges that could be wrong.

```mermaid
flowchart TD
  J["Hourly trigger cron-billing-reconcile (minute 10)"] --> S{"At or past 04:00 UTC and some<br/>account has no complete full pass<br/>in the last 24 h?"}
  S -- no --> AR["AT_RISK: three selections, each paged by keyset:<br/>open charges due today or earlier,<br/>open RECOVERY charges,<br/>open charges of trials ending within 14 days"]
  S -- yes --> FU["FULL: the three above, plus every open charge<br/>and every charge paid in the last 35 days"]
  AR --> C["Cancels still pending at the provider"]
  FU --> C
  C --> R["Per charge, 10 at a time, within the run limit (1,500):<br/>read the provider, check it describes our charge,<br/>apply the fact through ApplyChargeFactService"]
  R --> T{"Reached the limit<br/>with rows left?"}
  T -- yes --> TR["Truncated: advance nothing,<br/>log truncated=true"]
  T -- no --> H["Per provider account: ask its health if nothing was read,<br/>then stamp last_reconcile_ok_at<br/>(and last_full_reconcile_at on a FULL pass)"]
```

**Scopes.** At-risk is a union of three selections, not one query: renewals are issued 10 days ahead (`CHARGE_ISSUE_LEAD_DAYS`), so "due within 14 days" would match about a third of every `ACTIVE` tenant's open charges. Each selection has its own index (`IDX_billing_charges_open`, `UQ_billing_charges_open_recovery`, the trial index into `UQ_billing_charges_period`) and a per-run `visited` set reads a charge two of them return once. A selection is paged by keyset because a charge the pass leaves open stays selected: the head asked for again would starve everything behind it.

**What a read can change.** The provider's state maps to a fact only for paid or partially refunded (`PAID`), refunded and charged back; overdue, pending and cancelled change nothing locally (the sweep owns overdue; an open charge the provider cancelled is logged as a drift). A read that does not describe our charge (another amount, another reference) is skipped and logged, never applied. A reversal suspends the tenant and inserts its recovery charge in the apply transaction; the sync then makes that charge payable at the provider after the commit, as the webhook does, and a failure there is logged and left to S05's creation retry.

**The run budget.** The push subscription's ack deadline is 60 s, so a run reads at most 1,500 charges, 10 at a time, and starts no read once 40 s (`RECONCILE_RUN_BUDGET_MS`) have passed, whatever the provider's latency (a count alone would outlast the deadline at 500 ms a read). A run that reaches either bound with rows left is truncated and advances nothing; there is no cursor between runs, so the next run selects again from the start, oldest first, and a charge leaves the set once it is settled. Past roughly 1,500 charges in one daily full pass the full pass could never finish, which is the point to add a cursor.

**The health write.** `last_reconcile_ok_at` advances per merchant profile key, only on a run that was not truncated and in which at least one provider read for that key succeeded (a failed charge read does not block it: one bad charge must not freeze every suspension); `last_full_reconcile_at` advances only when the full pass also read every charge and every selection page without a failure, or the redelivery would run as the at-risk scope and skip the rest of the day's pass; a key with nothing to read is asked for its account health first, so an empty at-risk set cannot report success while the provider is down (the freeze, M26-S08, reads that column). The write is a column-scoped upsert: it sets only the reconcile columns, so a freeze or webhook status another writer set while the run was in flight survives it. A key whose health read fails stays unstamped and fails the run (the trigger message is nacked and redelivered). The pending provider cancels run first, so a truncated read pass cannot starve them. An open local charge the provider has cancelled is logged as `billing_reconcile_drift_unapplied` and left alone. **Which accounts.** The provider accounts are the distinct `merchant_profile_key`s of the subscriptions that an adapter serves (`ProviderAccountsService`, shared with self-heal): a key with no adapter yet (a staging sandbox key before M26-S37, a US key before M28) is dropped and logged once per run as `billing_provider_not_supported: skipped` at `warn`, never a failure, so the message is acked instead of nacked and dead-lettered. A key the environment forbids stays in the list and fails its own account alone, loudly.

**On-demand refresh.** `ChargeProviderSyncService` is the same read and apply for one tenant's one charge, and `RecordPaymentReturnUseCase` (M26-S15) calls it when the manager returns from the payment page (UC-119): it never fails on a provider error and answers the charge unchanged, and another tenant's charge id is "not found" (`docs/BUSINESS_LOGIC_REFERENCE.md` § Billing — Paying a charge).

---

## Billing — Self-heal: repair, provider health and the suspension freeze (M26-S08)

UC-140. Code: `SelfHealJob` (`application/jobs/`), `RepairMissingSubscriptionsStep` (`repair-missing-subscriptions.helpers.ts`), `ReleaseStaleSignupRegistrationsUseCase`, `ResolveAmbiguousCreationsStep` and `AmbiguousCreationResolverService` (TD64), `CheckProviderHealthUseCase`, `EvaluateSuspensionFreezeUseCase` (`application/use-cases/`), over `IBillingPlatformPort.listTenantsCreatedBefore`, `ISubscriptionRepository.findExistingTenantIds`, `ISignupRegistrationRepository.releaseExpiredReservations`, `IProviderHealthRepository` and `IProviderEventRepository.existsProcessedAfter`. Hourly at minute 25 (`cron-billing-self-heal`).

```mermaid
flowchart TD
    A[hourly trigger] --> R[1 repair: page tenants older than 15 min by keyset]
    R --> R1{active and no subscription?}
    R1 -- yes --> R2[CreateTrialSubscriptionUseCase: no registration, no event, starts now]
    R1 -- no --> R3[skip]
    A --> L[1b release RESERVED registrations older than 1 hour]
    A --> M[1c page cancelled charges whose creation never completed, lease over]
    M --> M1[look the charge up at the provider by its reference]
    M1 --> M2{found?}
    M2 -- yes --> M3[cancel every payable duplicate, store the first, flag, cancel at the provider]
    M2 -- no --> M4{attempt older than lease plus 5 min?}
    M4 -- yes --> M5[creation FAILED, leaves the selection]
    M4 -- no --> M6[stays selected, looked up again next hour]
    A --> H[2 per provider account: read health]
    H --> H1{read failed?}
    H1 -- yes --> H2[health_read_failures + 1]
    H1 -- no --> H3{paused?}
    H3 -- yes --> H4[re-enable once, alert RAISED, stamp webhook_reenabled_at]
    H3 -- no --> H5{stored PAUSED?}
    H5 -- yes --> H6{processed delivery newer than webhook_reenabled_at?}
    H6 -- yes --> H7[alert CLOSED, status OK]
    H6 -- no --> H8[alert stays RAISED]
    A --> F[3 per provider account: freeze]
    F --> F1{row exists?}
    F1 -- no --> F2[not frozen]
    F1 -- yes --> F3{reconcile older than 24 h or 2 failed reads?}
    F3 -- yes --> F4[freeze_active and freeze_since set together]
    F3 -- no --> F5{frozen and a reconcile success after freeze_since and the last read ok?}
    F5 -- yes --> F6[cleared together, conditions re-checked in the statement]
```

**Repair.** Tenants come from Platform's keyset listing (`created_at ASC, id ASC`, served by `IDX_platform_tenants_created_at`), diffed per page against Billing's own `subscriptions`; no query joins across contexts. The trial starts at the injected clock's now (a full trial, never at the tenant's creation) with the tenant's country, timezone and slug; there is no `adminEmail`, `registrationId` or `eventId`, so the repaired subscription is a default (non-exempt, no tax id) trial and an operator fixes an exempt tenant with UC-137. A healthy tenant stays in the listing, so a run always walks from the oldest tenant and stops at a 40 s time budget (`SELF_HEAL_REPAIR_BUDGET_MS`), logging `truncated`: a page is two indexed reads, so the budget is reached only at hundreds of thousands of tenants, and no cursor is kept between runs.

**Ambiguous creations (TD64).** A charge cancelled while its provider creation call was in flight, whose process died before `storeReady`, is `CANCELED` with creation still `PENDING`, no provider id and a recorded attempt: the provider may hold a payable invoice nothing knows about. The selector (`listAmbiguousCreationForJob`, `IDX_billing_charges_ambiguous_creation`, keyset on `(last attempt, id)`) returns those whose lease is over; `AmbiguousCreationResolverService.resolve` looks each up with `findChargeByReference(chargeId, providerCustomerId)`, the account's stored provider customer id (a lookup hint: Stripe lists a customer's invoices, Asaas still searches by reference alone), and keeps only matches whose `externalReference` equals the id exactly. An account with no stored provider customer never reached the provider (the customer is stored before `createCharge`), so the resolver takes the nothing-found path without calling the adapter (M28-S02). **Found:** the match the charge keeps is the paid one when the provider reports one (the payment webhook finds the charge by its stored provider id, so a payable invoice kept beside a paid one would drop the payment), otherwise the first payable match. Every other payable match is cancelled first (a failure leaves the whole charge for the next run, so no duplicate is ever left unseen; a duplicate that turns out to be paid while it is cancelled becomes the kept match and the one kept so far is cancelled instead); then, under B-C1 alone, the kept match is stored (`markCreationResolved`: provider and id, no link, no event, status untouched) and, when it is still payable, flagged `provider_cancel_pending`, and `ProviderChargeCancellationService` cancels it and clears the flag (a paid match is never cancelled: the webhook settles the payment). **Not found:** trusted only once the attempt is older than `PROVIDER_CREATION_LEASE_MINUTES` + `AMBIGUOUS_CREATION_GRACE_MINUTES` (the provider's list may lag), then `markCreationAbandoned` sets `provider_creation_status = FAILED` and the charge leaves every selector. It never calls `createCharge`, so it cannot issue a second invoice. A replacement charge waits for this: `hasUnresolvedProviderCancel`'s in-flight clause now covers a predecessor that is `CANCELED`, creation `PENDING`, no provider id and attempted within `AMBIGUOUS_CREATION_WAIT_CAP_HOURS` (24) of now, so it holds the replacement until the resolver has settled it; past the cap the replacement proceeds and the resolver logs `billing_ambiguous_creation_unresolved` at `error`. The step has a time budget (`AMBIGUOUS_CREATION_RUN_BUDGET_MS`, 15 s) so the hourly run stays inside its ack deadline; the charges it did not reach stay selected.

**The alert is a log line, not a row.** `billing_provider_health` carries `webhookAlert` (`NONE`, `RAISED`, `CLOSED`) on every run. The stored `webhook_status` is `PAUSED` while the alert is open; it closes only when a `provider_events` row received after the re-enable (`provider_health.webhook_reenabled_at`, stamped after the re-enable call returned) exists, never because the provider's flag cleared (a wrong token keeps answering `401` and pauses the queue again). Only a re-enable writes that column, so reconcile's hourly `updated_at` write cannot move it.

**The freeze.** Set when `last_reconcile_ok_at` (or `updated_at` when it is NULL) is older than 24 h, or after two consecutive failed health reads (`health_read_failures`, reset by a successful read); cleared only by a reconcile success newer than `freeze_since` and a successful read. No row means not frozen. The status sweep reads `listFrozenKeys()` and the dunning job skips the day-12 reminder while a key is frozen. The health and freeze steps visit only the provider accounts an adapter serves (the same `ProviderAccountsService` list as reconcile's): a key with no adapter yet gets no health row, so it reads as not frozen.

---

## Billing — Provider events purge: retention and the per-run cap (M26-S10)

UC-114 retention. Code: `PurgeProviderEventsUseCase` (`billing/application/use-cases/`), `IProviderEventRepository.deleteOlderThanBatch`, the constants in `domain/billing-constants.ts` and the trigger `ProviderEventsPurgeTriggerHandler` (`infrastructure/events/`). The daily trigger `cron-billing-provider-events-purge` (`30 5 * * *`; manual publisher `POST /cron/billing-provider-events-purge`) deletes the webhook inbox rows (`billing.provider_events`) received more than `PROVIDER_EVENT_RETENTION_DAYS` (30) days before `now`, in batches of `PROVIDER_EVENTS_PURGE_BATCH_SIZE` (1000), at most `PROVIDER_EVENTS_PURGE_MAX_BATCHES` (20) batches a run, so one run deletes at most 20,000 rows and the next daily run continues. The run stops early at the first batch that is not full; `limitHit` is true when it stopped at the cap with a full last batch (more old rows may remain). The job is global (no tenant): a row carries its tenant id and event type but no payload or personal data. No lock: deleting an already deleted row is a no-op, purged rows leave the selection (a capped run cannot starve the rows behind it) and a rerun deletes nothing more. It logs the one `billing_provider_events_purge_run` line.

---

## Billing — Dunning reminders: milestones, anchors and dedup (M26-S09)

UC-139. Code: `PublishBillingRemindersJob` (`application/jobs/`), `PublishSubscriptionRemindersUseCase`, the pure table-driven `ReminderSchedule` (`domain/reminder-schedule.ts`), over `ISubscriptionRepository.findTrialEndingForJob`, `IChargeRepository.listOpenDueBetweenForJob`, `IBillingAccountRepository`, `IProviderHealthRepository.listFrozenKeys` and the outbox. Daily at 11:00 UTC, after the status sweep (`:40`) and the issue job (04:30). `BillingReminderDue` is a Command: its `dedup_key` (`BillingReminderDue:{tenant}:{subscription}:{kind}:{daysOffset}:{chargeId|trialEndsOn|none}`: a charge reminder is keyed on its charge, a trial reminder on the local trial end date, so a second trial on the same subscription is not silenced by the first one's keys) is the `UNIQUE` column of `shared.outbox`, so a rerun, a manual `POST /cron/billing-reminders` or a redelivery writes nothing twice; the date, amount, `recipientEmail` and `paymentUrl` fields are payload, not key. The milestone table, anchors and which fields each kind fills are in `docs/DOMAIN_EVENTS.md` § BillingReminderDue.

```mermaid
flowchart TD
    A[daily trigger] --> F[read frozen merchant keys once; a failed read fails the run]
    F --> S1[trial selector: TRIALING, non-exempt, trial_ends_at in a window]
    F --> S2[charge selector: open charges, due_date in a window]
    S1 --> U[per subscription: re-read subscription, account and charge in one short transaction]
    S2 --> U
    U --> X{exempt, or charge no longer open?}
    X -- yes --> N[publish nothing]
    X -- no --> M[ReminderSchedule: local date vs the kind's anchor]
    M --> E{exact offset today?}
    E -- no --> N
    E -- yes --> Z{day-12 overdue and the key is frozen?}
    Z -- yes --> N
    Z -- no --> P[write one outbox row per milestone, dedup_key ignores payload]
```

**Rules per kind.** Every kind needs a non-exempt subscription; the charge kinds also need a still-open charge. `PLAN_CONFIRMATION`: `TRIALING` and `plan_confirmed_at` NULL. `TRIAL_ENDING`: `TRIALING`. `CHARGE_DUE_SOON`: subscription not `TRIALING` (a trial's only open charge is its first, covered by `TRIAL_ENDING`) and the charge not `RECOVERY`. `CHARGE_OVERDUE`: subscription `PAST_DUE`. `RECOVERY_CHARGE_OPEN`: `SUSPENDED` with reason `NON_PAYMENT` or `PAYMENT_REVERSED` and a `RECOVERY` charge; the 3-days-since-issue reminder needs only an open charge, the two after the due date (8 and 14) need it `OVERDUE` (the sweep's mark), so a charge still `PENDING` past its due date gets neither; it stops when the charge is paid or cancelled.

**Selection and windows.** Two cross-tenant selectors, each on its own standalone index and paged by keyset to the end: trials with `trial_ends_at` in today−2 d … today+11 d (`IDX_billing_subscriptions_trial_ends_at`), and open charges with `due_date` in today−13 d … today+5 d (`IDX_billing_charges_open`; the constants `CHARGE_WINDOW_BEHIND_DAYS` and `CHARGE_WINDOW_AHEAD_DAYS` in `reminder-schedule.ts` are derived from the milestone table plus a day). Both are wider than the milestones by a day, because every subscription re-checks its own local date; a skipped row stays selected, so the job pages past it. The window is what keeps a never-paid charge from being read every day until the M27 clean-up.

**Exact days, no back-fill.** A milestone exists only on the one local day where the offset matches; a cron day that did not run loses it for good. The recovery charge's issue date is its due date minus 7 days (`RECOVERY_CHARGE_DUE_DAYS`), so all three recovery offsets (3, 8, 14 days since issue) derive from the due date and no created-at column is read.

**Freshness, no lock.** The re-read and the outbox write share one short transaction with no `FOR UPDATE`: a reminder moves no money or access and UC-139 accepts a small stale window (the copy says "Se você já pagou, desconsidere este aviso"), so no B-R1 path is added. A null payment link still publishes.

**Load, and why there is no per-run budget.** A run visits the tenants inside the two windows: trials ending in about 13 days and open charges due in about 19 days, which is a share of the active tenants rather than all of them. A visit costs two indexed reads (the committed subscription and the open charges) and, only when a milestone is due, one short transaction. At about 3 to 5 ms a visit that is roughly 1,000 visits in 5 seconds, so the push subscription's 60 s acknowledgement deadline is not reached before the tens of thousands of tenants; past it the failure is a redelivery that repeats the cheap read-only scan, and the `dedup_key` keeps every write single. A count or time cap is deliberately not added (unlike reconcile, which pays a provider call per charge, or self-heal, whose scan resumes next hour): a milestone is an exact day, so a run that stopped early would lose the reminders of the tenants it did not reach for good. The way to scale it past that point is to narrow the selection to the exact milestone dates in SQL, not to truncate the run.

**The freeze.** The day-12 reminder states `graceEndsAt(pastDueSince, graceUntil)` in the subscription's timezone as `suspendsOn`, and is not published while the subscription's merchant key is frozen (a frozen provider suspends nobody); days 1, 3 and 7 are unaffected, and a later run with the freeze cleared does not back-fill day 12.

---

## Billing — Manager emails: recipients, template keys and the suspended-tenant rule (M26-S12)

UC-124. Code: nine `Send<Event>NotificationUseCase` classes over `BaseBillingNotificationUseCase` (`notification/application/use-cases/`) and nine handlers (`notification/infrastructure/events/<event>-notification.handler.ts`, consumer `send-<event-kebab>-notification`), one per event of `ChargeIssued`, `ChargePaid`, `SubscriptionPastDue`, `SubscriptionSuspended`, `SubscriptionReactivated`, `SubscriptionCancelled`, `PlanChanged`, `BillingReminderDue` and `SubscriptionPriceChangeAnnounced`. Notification reads no Billing data: every value in the email is in the event.

- **Recipient:** the event's `recipientEmail` when set, else the tenant's managers (`INotificationStaffPort.getManagerEmails`); neither: nothing is sent (a `warn` log). A missing tenant, a missing platform template or an event field the kind needs throws, so the message is nacked and ends in the dead-letter topic; a blank email is never sent.
- **Template:** `findPlatformTemplate(key, tenantLocale)` (S11), then the text from `notifications.json` by `eventName.recipientType`. A missing row logs `event: "billing_template_missing"` (the field S36 alerts on) and rethrows.
- **Key by event data:** `ChargeIssued.kind` (`PERIOD` or `RECOVERY`), `SubscriptionCancelled.immediate`, `BillingReminderDue.kind` (five keys) and `SubscriptionSuspended.reason`: `NON_PAYMENT` and `PAYMENT_REVERSED` share the pay-one-month key, `OPERATOR` has its own key with no link, and `CANCELED` sends nothing (the cancellation email is the manager's one email).
- **Exempt:** a `SubscriptionReactivated` with `exempt = true` sends nothing and writes no log row, and so does a `ChargePaid` with `exempt = true` (a payment already in flight at the provider, found as the operator exempts the tenant, M26-S20: `recipientEmail` is `null` there, which alone would fall back to the managers, so the flag decides first). A `ChargePaid` with `purging = true` (a payment applied after the tenant's purge was requested, M27-S03b) is treated the same way: recorded, audited, never e-mailed. Billing never publishes the other seven for an exempt subscription.
- **Suspended tenants:** all nine subscriptions declare `skipWhenSuspended: false`, so a suspended tenant still gets its suspension and recovery-charge emails; all nine also declare `skipWhenPurging: true` (M27-S21), so a tenant with a purge requested gets none and no `notification_logs` row is written for it. The `SubscriptionSuspended` consumers are independent: this one, Booking's `fan-out-tenant-unavailable-notice` (customers) and Platform's hotsite revalidation.
- **The purge warning is a tenth manager email, not one of the nine (M27-S22):** `TenantPurgeWarning` → `TenantPurgeWarningHandler` (consumer `send-tenant-purge-warning-notification`, `skipWhenSuspended: false`, `skipWhenPurging: true`) → `SendTenantPurgeWarningNotificationUseCase`, template `TENANT_PURGE_WARNING`, one text for every suspension reason. It is the one Billing send that reads Billing's access answer: a `degraded` answer throws (retried, because the sweep's mark is already set and it will not warn again) and an operational tenant gets nothing. A failed send logs `event: "notification_purge_warning_failed"` (read by an alert).
- **Formats:** money from minor units with the currency's own decimals (`formatEmailMinorMoney`); calendar dates (`dueDate`, `trialEndsOn`) through the tenant's date format with no timezone shift; UTC instants (`paidAt`, `cancelAt`, `purgeAt`, `suspendsAt`) as the tenant-local day. The price-change rows use the `billingFeatures` labels (raw key when unlabelled).
- **Copy decisions:** the five charge keys end with "Se você já pagou, desconsidere este aviso" (Billing's freshness check is at publish time, a small stale window is accepted); `PLAN_CHANGED` states no date; `CHARGE_OVERDUE` says the subscription may be suspended and states no date (the date is in the `SubscriptionPastDue` email); `CHARGE_PAID` has no receipt link.
- **Operations:** the subscriptions and their DLQs come from `pubsub-catalog.json` through the Foundation apply (`BillingReminderDue`'s topic is created by its consumer); staging's `cron-billing-reminders` is un-paused by the same PR, production stays paused until the launch story.

## Billing — Manager reads: summary, charge history and the operator list (M26-S14)

UC-117 and UC-111. Code: `GetBillingSummaryUseCase`, `ListBillingChargesUseCase` and `ListTenantBillingStatusUseCase` (`billing/application/use-cases/`), the pure field mapping in `application/helpers/billing-summary.helper.ts`, the read getters on `Subscription` (`suspendsAt`, `planConfirmationRequired`, `planConfirmationFallbackDate`) and the operator query in `infrastructure/repositories/typeorm-charge.operator-summary.ts`. The contract is `docs/API_CONTRACTS.md` § Billing — Manager API; this section holds the rules behind it. The backend owns every rule here; the BFF validates and shapes the answer and computes nothing.

- **Freshness:** the summary reads the subscription with `findFreshByTenantId` (the committed row), never `findByTenantId`, which `CachingSubscriptionRepository` may serve for up to 300 s. The summary and the history are never cached. The subscription and the charges are separate, non-transactional reads, so a webhook landing between them can show one stale poll (accepted: the page polls every 5 s).
- **No subscription row:** the summary answers `200 { provisioning: true }` and the history an empty page. No error code: the provisioning window (UC-120 A1) is not a failure.
- **`items[]` and `totalMinor` by status** (items store no price, each is read from a `FeaturePrice` version): `ACTIVE` and `PAST_DUE` list `entitledAt(now)` priced at the version in force today; `TRIALING` lists `selection`, the plan invoiced first, priced on the first paid period's start (`firstInvoiceFrom`); `SUSPENDED` lists `selection`, the plan that paying reactivates, priced today (the amount due is the open `RECOVERY` charge's `amountMinor`, which can differ if a price changed after it was issued); an exempt tenant gets `items: []`, `totalMinor: 0`, no open charge and no price changes.
- **A missing price degrades, it never fails:** an item with no price, or no version in force on the reference date, gets `unitPriceMinor: null`, `totalMinor` becomes `null` (never a partial sum) and the use case logs at `error` with the tenant. The open charge and the payment keep working.
- **`upcomingPriceChanges`:** from the `FeaturePrice` aggregates already loaded for the item prices. A version is shown only when it starts after the reference date, `announcedAt` is set (the fan-out ran) and `supersededAt` is null; an item with no price in force contributes none. Ordered by `effectiveFrom`, then `featureKey`.
- **`openCharge`:** while `SUSPENDED`, the open `RECOVERY` charge; otherwise the oldest open `PERIOD` charge whose `periodStart` is on or after `firstInvoiceFrom`. That filter keeps a charge issued before an exemption was set and cleared (`setExempt` and `clearExempt` leave earlier charges open; paying one would not fund the new trial) from being offered as the current invoice. `hasPaymentLink` is `paymentUrl !== null && (paymentUrlExpiresAt === null || paymentUrlExpiresAt > now)` on the backend `IClock`, so a link is unusable at the expiry instant itself. The result has no URL field at all: `POST …/payment-link` is the only place a URL is returned. `paymentConfirmationPending` is true while the open charge has `paymentReturnSeenAt` set.
- **`firstChargePaid`:** the current trial's first `PERIOD` charge (`findFirstPeriodCharge(tenantId, subscriptionId, firstInvoiceFrom)`) is `PAID`. It is not `has_ever_paid`, which `clearExempt()` does not reset, so a re-trial after an exemption reads false until its own first charge is paid. It stays true after a later cancel.
- **Dates computed by the aggregate, never re-derived:** `suspendsAt` is `PAST_DUE` only (`graceEndsAt(pastDueSince, graceUntil)`); `purgeAt` is the aggregate's, `SUSPENDED` only and the earliest clean-up date (the daily purge sweep acts on it). `planConfirmationRequired` is a non-exempt `TRIALING` subscription with no `plan_confirmed_at`. `planConfirmationFallbackDate` is `firstInvoiceFrom` minus `PLAN_CONFIRM_FALLBACK_DAYS` (3), the lead `isDueForIssue` applies to an unconfirmed trial. It is anchored to the trial end because issuing that first invoice moves `nextDueDate` a cycle forward while the confirmation is still open, and the flag stays `true` after that automatic invoice until the manager confirms or the trial ends.
- **The five fields of the manager page (M26-S40):** `suspendedAt` is the aggregate's `suspended_at` (non-null exactly when `purgeAt` is, `clearSuspension()` nulls it); `hasEverPaid` is `has_ever_paid`. `nextInvoiceIssuesAt` comes from `Subscription.nextInvoiceIssueDate(today, { openInvoice, firstInvoicePaid })`, the facts being the `openCharge !== null` and `firstChargePaid` this use case already reads (the same shape as `nextPeriodStart(nextPeriodPaid)`): the due date minus `issueLeadDays(false)` (10), `null` for exempt, `PAST_DUE`, `SUSPENDED`, no due date, an unconfirmed trial plan, any scheduled cancel, an open invoice, a trial with its first invoice paid, and a day that is today or past. `canCancel` is the negation of `assertCancellable()` (one private refusal function serves both). `cancelEffectiveAt` is `readCancelAt(charges, subscription, now)`, the read the cancel itself uses, made only while `canCancel` (an exempt, suspended or already-cancelling subscription costs no query; a `PAST_DUE` one reads and answers `null`, which keeps "PAST_DUE is immediate" in `resolveCancelAt`). For the same stored state the summary's date equals the `cancelAt` the cancel schedules; a payment landing between the read and the click is the POST's to decide.
- **`canDiscard`** (M27-S16b, UC-141) is the aggregate's: never paid, not exempt, no purge requested, and `TRIALING` or `SUSPENDED` for `NON_PAYMENT` or `CANCELED`; `false` once discarded.
- **Constants in M26:** `cycle` is `MONTHLY`, `nextCycle` and `nextCycleFrom` are `null` (M30) and `autoBilling` is `NONE` / `INACTIVE`. `addressRequired` is `!account?.hasBillableIdentity()`: true until the billing account is billable (the tax id the country requires, the billing email where the country requires one, which is a US account's, and a full address), and for a tenant with no account row; an exempt subscription reads `false` (M28-S02: it was "a full address" alone before, so a US account with an address and no email, or an operator BR account with no tax id, now reads `true`).
- **Charge history:** Pattern A, newest due date first (`(tenant_id, due_date DESC)`, `IDX_billing_charges_history`), `limit` 1–100 (default 25) and `offset` ≥ 0 from the one shared `BillingChargesQuerySchema`. Each item carries its frozen `lines`, `taxMinor: 0` and `taxLines: []`; `receiptUrl` is whatever the provider stored and the BFF accepts only `https:`.
- **Operator list (UC-111):** `ListTenantBillingStatusUseCase` adds three Charge-derived fields to each row with one `tenant_id = ANY($1)` statement per page of at most 100 ids (`DISTINCT ON (tenant_id)`, three branches over `IDX_billing_charges_history`), so no row can read another tenant's charge and there is no per-row query. `lastCharge` is the latest non-`CANCELED` charge; `openRecovery` is the latest `RECOVERY` charge still `PENDING` or `OVERDUE`; `overdueDays` is the whole days from the oldest `OVERDUE` charge's due date to today in the subscription's own timezone (`null` when none is overdue), so a row near local midnight is not a day off.

---

## Billing — Paying a charge: payability, link regeneration and the return (M26-S15)

UC-119 (UC-116's on-demand path). Code: `GetOrRegenerateChargePaymentLinkUseCase` and `RecordPaymentReturnUseCase` (`billing/application/use-cases/`), the aggregate's `payability`, `renewPaymentLink` and `paymentConfirmationPending` (`domain/charge.aggregate.ts`), and `ChargeProviderSyncService` (`application/services/`) for the provider read. The contract is `docs/API_CONTRACTS.md` § Billing — Manager API; the lock is B-C1 (`docs/LOCK_CATALOG.md`). The backend owns every rule here; the BFF validates and shapes the answer (the payment URL only as `https:`).

```mermaid
flowchart TD
  A[POST payment-link] --> B{charge of this tenant?}
  B -- no --> N404[404 BILLING_CHARGE_NOT_FOUND]
  B -- yes --> C{payability of the status}
  C -- NOT_PAYABLE: CANCELED, REFUNDED, CHARGEBACK --> N409[409 BILLING_CHARGE_NOT_PAYABLE]
  C -- PAID --> P[200 status PAID, no link]
  C -- PAYABLE: PENDING, OVERDUE, FAILED --> D{stored link null expiry or ahead?}
  D -- yes --> L[200 the stored link, no provider call]
  D -- no --> E{provider id known?}
  E -- no, identity not billable --> N422[422 BILLING_ADDRESS_REQUIRED]
  E -- no, identity billable --> N503[503 BILLING_PROVIDER_UNAVAILABLE]
  E -- yes --> F[regeneratePaymentLink: no transaction, no lock]
  F -- no adapter, or the provider refuses --> N503
  F -- ok --> G[short transaction: B-C1 on a fresh read, store the link, save]
  G --> H{payability of the fresh read}
  H -- PAID --> P
  H -- NOT_PAYABLE --> N409
  H -- PAYABLE --> L2[200 the new link]
```

- **Payability is one exhaustive lookup on the status** (`Charge.payability`, a `Record<ChargeStatus, …>` table): `PAID` is the paid state (A4), `CANCELED`, `REFUNDED` and `CHARGEBACK` are not payable (A5), `PENDING`, `OVERDUE` and `FAILED` are payable. `FAILED` is unreachable in M26 (a failed creation attempt stays `PENDING`); it is listed so M29 needs no change here and a new status will not compile until it is placed.
- **A usable link is never regenerated:** `payment_url` set and `payment_url_expires_at` null or in the future (the rule `hasPaymentLink` applies in the summary). A null expiry is the provider giving none; the response carries `expiresAt: null` and never invents one.
- **Held versus outage, with no provider call in either:** a charge with no provider id is `PENDING` creation. If the billing account is not billable (`hasBillableIdentity()`, a missing account included) it is the recovery charge the sweep inserted and held, and the manager is sent to "Dados de cobrança" (`422`); otherwise the creation retry will make it (`503`). A held charge exists only as a `RECOVERY` charge: the issue job inserts no `PERIOD` charge for an incomplete identity.
- **Provider errors both answer the same retryable `503` `BILLING_PROVIDER_UNAVAILABLE`, mapped in two places:** `ProviderRequestError` (unreachable, refused, unknown charge) becomes `BillingProviderUnavailableError` in the use case, because what each `reason` means depends on the operation (for regenerating a link every reason is "unavailable"; a future cancel would not treat `NOT_CANCELLABLE` so). `ProviderNotSupportedError` (a merchant key with no adapter yet, such as `BRL_ASAAS_SANDBOX` before M26-S37) is not caught by the use case, which calls `registry.resolve()`: `mapBillingError` answers it with the same code and a fixed message that does not name the key, so every manager-facing route gets it. `MerchantProfileKeyNotAllowedError` (the fake in production) is deliberately not mapped: it is a deployment defect and stays a loud 500. Callers that must skip rather than fail (jobs, the sync service) use `tryResolve`.
- **The write after the provider call is B-C1 only.** The provider is called with no transaction and no lock held (M26-D3). The store (and the return's record) is one short transaction that takes the charge row (`findByIdForUpdate`) on a fresh read, writes charge columns only and reads nothing from the subscription, so it takes no B-R1: B-R1 would queue every manager click behind the tenant's webhook and sweep traffic. A webhook that paid the charge in between is serialised, not overwritten: the link is kept whatever the charge became, and the payability rule is applied again to the fresh read (paid in between answers the paid state, cancelled in between answers `409`). `charges.version` is the second line of defence: without the lock the manager would get `ChargeConcurrentModificationError` (`409`) instead of the paid state, which is what the mutation check of the two race tests proves.
- **`payment-return` records, then refreshes, and never fails because of the provider.** For an open charge it sets `payment_return_seen_at` once (a second return writes nothing, and a charge a webhook settled between the read and the lock records nothing and is not refreshed), which lengthens the status sweep's settlement margin for a boleto that has not compensated (UC-115). It then calls `ChargeProviderSyncService` outside any transaction (the shared provider read and `ApplyChargeFactService`, so a paid fact reactivates the tenant exactly as the webhook does). Any error from that read, a key with no adapter included (the sync skips it), is logged at `warn` and the answer is the unchanged state, so the page keeps polling the summary (UC-117 A3). A charge that is not open records and reads nothing. The answer is `{ status, paymentConfirmationPending }`, with `paymentConfirmationPending` the one rule `Charge.paymentConfirmationPending` (`open` and a return seen) that the summary also reads.
- **No use case calls another use case** (`no-billing-application-internal-imports`): `RecordPaymentReturnUseCase` composes the sync service, which is why the former `RefreshChargeFromProviderUseCase` (M26-S07, no other caller) was removed.

---

## Billing — The billing identity save: field semantics and the account row lock (M26-S16)

UC-118. Code: `UpdateBillingIdentityUseCase` and `GetBillingIdentityUseCase` (`billing/application/use-cases/`), `BillingAccount.updateIdentity` and the pure `applyBillingIdentityPatch` (`domain/billing-account.aggregate.ts`, `domain/billing-identity.ts`), `IBillingAccountRepository.findByTenantIdForUpdate` (the B-I1 lock). The contract is `docs/API_CONTRACTS.md` § Billing — Manager API (the Identity paragraph); the lock is `docs/LOCK_CATALOG.md` B-I1.

```mermaid
sequenceDiagram
  participant M as Manager PUT /billing/identity
  participant U as UpdateBillingIdentityUseCase
  participant A as billing_accounts row
  participant J as Issue job (assignProviderCustomer)
  M->>U: patch (only the sent fields)
  U->>A: txManager.run: findByTenantIdForUpdate (B-I1, FOR UPDATE)
  J->>A: UPDATE provider, provider_customer_id (waits for the lock)
  U->>U: updateIdentity: resolve every field first, assign only if all pass
  U->>A: save() the whole row, commit
  A-->>J: the lock is released: the UPDATE runs on the committed row
```

| Field | Left out | `null` or blank | A value |
|---|---|---|---|
| `taxId` | untouched | a country that requires one (BR): `422 BILLING_IDENTITY_TAX_ID_INVALID`, the stored id kept; an account that holds none: no-op; any other country: the id and its type are cleared | replaced; the type is the declared one, else inferred (BR by shape, US `EIN`); an id the country refuses is `422` |
| `legalName` | untouched | cleared | trimmed |
| `billingEmail` | untouched | cleared (the managers become the recipients) | lower-cased; invalid is `422 BILLING_IDENTITY_EMAIL_INVALID` |
| `address` | untouched | never cleared (`400` at the schema) | the sent sub-fields merge over the stored address and the merged whole is validated by the country's `AddressSpec`; still incomplete is `400 ADDRESS_FIELD_REQUIRED` and nothing is stored |

- **Why the row lock:** `billing_accounts` has no `version` and `save()` rewrites every column. The issue job stores the provider customer in its own column-scoped `UPDATE` before it creates the charge, so a save that read the account earlier and wrote after it would put `provider_customer_id` back to `NULL` (a second provider customer on the next charge), and two saves of different fields would overwrite each other. The lock is taken inside the transaction that saves, alone (no B-R1, the country is read from the immutable subscription row).
- **All or nothing:** `applyBillingIdentityPatch` resolves tax id, name, email and address before any is assigned, so one refused field leaves the aggregate unchanged and nothing is saved.
- **Saving never calls the provider.** The identity is synced to the provider customer the next time a charge is issued; a subscription held for a missing identity (UC-113 A8 / A9) stays due and is issued by the next job run, with no re-trigger.
- **Error ownership:** the shared `TaxId` and `Email` value objects keep their own codes for every other caller; the use case wraps them into Billing's two codes (the `Email` one with a fixed message, because the VO's message quotes the address). Address errors keep the shared mapper's `400`.
- **No account row yet** (the provisioning window): the read answers `{ provisioning: true }`, the save is a retryable `503 BILLING_PROVISIONING`. The tax id, name and email are PII and never reach a log line or an event.

---

## Billing — Plan reads: effective date, pricing and read-only states (M26-S17)

UC-136 main flow 1–2. Code: `GetPlanCatalogUseCase` and `PreviewPlanSelectionUseCase`, the helpers in `billing/application/helpers/` (`selectable-prices`, `priced-selection`, `plan-timing`, `plan-view`) and, on `Subscription`, `planReadOnlyReason`, `nextPeriodStart(nextPeriodPaid)` and `previewSelection`. The contract is `docs/API_CONTRACTS.md` § Billing — Manager API (`Plan shapes`); both reads save nothing and the BOOKING removal guard is not part of them (it runs at save only, M26-S18a / S19). The backend owns every rule here.

- **Effective date, `nextPeriodStart(nextPeriodPaid)`** (tenant-local `CalendarDate`): `TRIALING` is the first invoice's start (`firstInvoiceFrom`), or the period after it when that first invoice is already paid, the one status where the charge fact moves the date, because a trial has no `currentPeriodEnd`. `ACTIVE` and `PAST_DUE` are the day after `currentPeriodEnd` (the last millisecond of the last paid local day); a payment for a period paid ahead has already moved `currentPeriodEnd`, so shifting again would skip a period, and `nextPeriodPaid` there only sets `deferredBecauseNextInvoicePaid`. `SUSPENDED` and exempt are `null`: a payment suspension applies the plan at the reactivation payment (A14), an exempt tenant has no paid period.
- **`nextPeriodPaid`** is read, not stored: the next period's `PERIOD` charge from `findFirstPeriodCharge` is `PAID`. A `PENDING` or `CANCELED` next charge does not defer.
- **Read-only reason, in this precedence:** `EXEMPT`, `OPERATOR_SUSPENDED`, `PAST_DUE`, `CANCEL_SCHEDULED`; otherwise `null`. A suspension for payment (`NON_PAYMENT`, `PAYMENT_REVERSED`, `CANCELED`) is editable. Read-only is reported, never enforced here: the preview still runs.
- **Pricing, one way for the summary, the catalog and the preview** (`priceSelection`): each entry at the `FeaturePrice` version in force on the date it is priced (`versionInForceAt`, never the newest version). An unchanged item the tenant already holds is priced even when its price is no longer `selectable` (a hidden price still renews); only an ADD or TIER_CHANGE onto a non-selectable or unpriced tier is `422 BILLING_NO_PRICE_FOR_COUNTRY`. A missing price on a held item degrades the summary (logged at `error`, `null` price) instead of failing it.
- **`GET /plan` `features[]`** is `projectSelectablePrices`: every `selectable` price with a version in force on today's date in the tenant's timezone, plus `upcoming` (the earliest announced, non-superseded version after today). A tier with no such price is `available: false`. The public price list (`ListSelectablePricesUseCase`, M26-S23) uses the same function, so the two cannot differ; it has no tenant, so its "today" is the calendar date in the requested country's own timezone (`CountrySpec.defaultTimezone`), read from the `CLOCK` port, and it answers only for a country in `SIGNUP_SUPPORTED_COUNTRIES` (`{ offered: false }` otherwise).
- **Totals:** `GET /plan` `totalMinor` is the going-forward selection (`selection`, the items with no end date) priced at the next period start, so a no-op preview's `newTotalMinor` equals it, and it can differ from the Resumo total while a change is scheduled. The preview prices the proposed selection at the same date. While `SUSPENDED` for payment every `effectiveFrom` is `null` and the total is the one-month recovery charge the selection would issue; an exempt subscription answers `null` dates and a `0` total.
- **`current` / `scheduled`:** `current` is what is entitled now, with `endsAt` set while a removal or tier change is pending; in a trial it is every entitled feature, and while suspended for payment the plan that paying restores. `scheduled` is the items starting later plus `{ tier: null, startsAt }` for a removal that no later item replaces (only a later item of the same feature counts as a replacement); in a trial it is the difference to the first paid selection, dated at the trial end; `null` when nothing is pending.

## Billing — Self-signup: rule owners, the trial rule and the release policy (M26-S24)

UC-127. Code: `ValidateSignupUseCase`, `SignupTenantUseCase` and `TenantProvisioningService` (Platform), `ReserveSignupRegistrationUseCase`, `GetSignupEligibilityUseCase` and `ReleaseSignupRegistrationUseCase` (Billing), `SignupService` and `SignupSessionService` (BFF), `scripts/provision-tenant.sh`.

- **Order, fixed by the BFF (`SignupService`):** Platform `validate` (slug and Turnstile only) → Billing reserve → Platform `signup/tenant` (provision). The `TenantProvisioned` handler later completes the registration (`CreateTrialSubscriptionUseCase`), so `COMPLETED` is never set by the signup request.
- **Each rule is checked once, by its owner.** Platform: slug and Turnstile. Billing's reservation: country (`SIGNUP_SUPPORTED_COUNTRIES`, Brasil only until M28), the Terms version (`CURRENT_TERMS_VERSION`, a code constant in `@ikaro/types`) and the tax id, all **before** lock B-A1, then the trial rule. `SignupTenantUseCase` re-checks nothing (a spec passes it a bad tax id and it provisions).
- **Trial rule (under B-A1, keyed on the Google `sub`):** one more self-signup is allowed only when every earlier self-signup tenant of that `sub` has paid; an unpaid `COMPLETED` tenant or a live `RESERVED` row refuses with `SIGNUP_TRIAL_NOT_AVAILABLE` (`409`), and the same tax id held by a never-paid account or a live reservation is refused the same way. `GetSignupEligibilityUseCase` reads the same facts without reserving or locking and names the earliest unpaid tenant's slug (`existingTenantSlug`, through `getTenantInfo`).
- **Release policy:** the reservation is released (one conditional `DELETE ... WHERE status = 'RESERVED'`, idempotent, never matching `COMPLETED`) **only** after a **definitive 4xx** refusal of the provisioning call, so the visitor can correct and retry at once. The BFF validates and then reserves *before* the provisioning `try`, so a validate failure has reserved nothing and a `reserve()` failure (including the BFF's own `409 TRIAL_NOT_AVAILABLE` for an ineligible visitor) has no registration id to release. It is **never** released after a timeout, a network error or a `5xx`: the tenant may have committed, and deleting its `RESERVED` row would leave it without a subscription. The BFF and `provision-tenant.sh` follow the same rule; the one-hour sweep (M26-S08, `ReleaseStaleSignupRegistrationsUseCase`) is the backstop for the ambiguous case.
- **Cookies:** `signup_session` and `signup_resend`, JWTs with their own `aud`, 30 minutes, never a session JWT; the signup route never reads a session and issues no tenant JWT.

---

## Billing — Plan save: the timeline rule and the paid-while-cancelled alignment (M26-S19a)

UC-136 main flow 3 and A12 / A14, UC-114 step 4. Code: `Subscription.applySelectionFrom`, `alignToPaidCharge` and `confirmPlan` (`domain/subscription.aggregate.ts`), the pure rule in `domain/subscription-timeline.ts`, the paid-charge branch of `application/helpers/charge-fact.ts` and `ApplyChargeFactService`, and `PeriodChargeIssuer` (`application/services/`). The save use cases, the routes and the hotsite refresh are M26-S19b. Locks are `docs/LOCK_CATALOG.md` (B-R1 → B-C1).

**One rule, from an instant on.** `applySelectionFrom(from, selection)` makes the plan from `from` on exactly `selection` and never moves anything before it. Per feature, in this order:
- a row that **covers** `from` and already holds the tier stays (re-opened when it was set to end: a removal withdrawn), otherwise it ends at `from`;
- rows that start **at or after** `from` were scheduled by an earlier save and are dropped, except one open-ended row at `from` that already holds the tier, which stays (no churn);
- a tier no row covers gets a new open-ended row from `from` (a feature removed and re-added in one period leaves touching windows `[a,d) [d,∞)`, legal; `entitlementEndsAt` follows touching runs);
- rows that ended before `from` are history.

It is idempotent (the same selection at the same instant again changes nothing), and the repository writes only the rows whose id or window moved (`syncItems` diffs by id). `from` is the start of the next unpaid period (`nextPeriodStart`), or the save moment while suspended for payment, where nothing is entitled. **Why not "delete the not-yet-started rows of the changed features":** a trial's default rows all start at the trial end, so they count as not started, yet they also cover the first paid period; deleting them when that invoice is already paid (the change then starts one period later) would strip a paid month. The same holds for an `ACTIVE` tenant whose next period is paid and which holds a row scheduled earlier.

```mermaid
flowchart TD
    A[a provider-confirmed paid fact] --> B{charge was CANCELED?}
    B -->|no| N[applied as before: no alignment]
    B -->|yes, PERIOD| C{the same period start is held by a settled replacement, or by an open one while the subscription already moved past the period?}
    C -->|yes| X[second payment: the row stays CANCELED, its cancel flag is cleared, warned, refunded in the console]
    C -->|no| M{subscription already moved past this period?}
    M -->|yes| X3[existing double payment: REFUNDED, no alignment]
    M -->|no| D[mark PAID, markPeriodPaid]
    B -->|yes, RECOVERY| E{subscription already reactivated?}
    E -->|yes| X2[existing double payment: REFUNDED]
    E -->|no| F[mark PAID, reactivateOnPayment]
    D --> G[alignToPaidCharge: window = the period]
    F --> H[alignToPaidCharge: window = the month the payment began]
    G --> I{plan equals the charge lines throughout the window?}
    H --> I
    I -->|yes| J[no row moves, replacement still cancelled]
    I -->|no| K[call the rule at window start with the charge lines, then at window end with the plan going forward]
    J --> L[cancel the replacement while it is still open, and the stale recovery charge when this payment also ended a payment suspension; flag provider_cancel_pending when either has a provider id]
    K --> L
```

- **Where it lives.** `ApplyChargeFactService` is the one writer of paid facts, so a payment on a cancelled charge is handled the same way whether the webhook, the S07 cancel retry, a reconcile or the cancellation service's `ChargeAlreadyPaidError` brings it. The plan-save use case (S19b) does not re-date anything.
- **Save order is part of the rule.** `UQ_billing_charges_period` allows one non-cancelled charge per period, so the replacement is cancelled and saved **before** the revived charge becomes `PAID`. For the same reason a cancelled `PERIOD` charge paid when its period is already held by another non-cancelled charge (the replacement was paid, refunded or charged back, or it is still open while the subscription moved past the period) cannot be recorded `PAID` or `REFUNDED`: it stays `CANCELED` (a reversed replacement counts as holding the period: only one payment can be recorded against it) and `billing_double_payment` is logged for the provider-console refund (a recovery charge has no such index and keeps the `REFUNDED` record).
- **The plan must match the charge through the whole window, not only at its start.** A plan saved between a payment and its delayed webhook changes the plan in the middle of the paid window, so `alignToPaidCharge` compares at the window start and at every row boundary inside it. It rebuilds the plan going forward from the open-ended rows, which holds because a save schedules only the next unpaid period, so at most one scheduled step lies at or after the first unpaid period's start (earlier steps, before that start, are never touched); a second step further out would be collapsed to the window's end.
- **The window.** A `PERIOD` charge: its period start to the day after its period end, in the subscription's zone. A `RECOVERY` charge: the payment moment to the start of the next anchor day (`recoveryPaymentWindow`).
- **Read-only states are the save's, not the payment's.** `applySelectionFrom` refuses while `planReadOnlyReason` is set; the alignment skips an exempt or operator-suspended subscription instead: no payment changes its status, so its plan rows are left as they are. The charge is still recorded `PAID` and its replacement still cancelled (the period index allows one), so after `unsuspendOperator` the tenant holds the plan that was saved, not the one it paid for in that window; the `billing_charge_revived` log line (`realigned: false`) is the trail.
- **The payment path does not run the BOOKING removal guard.** The guard of UC-136 A11 governs a manager's save. A payment on a cancelled charge restores the plan the charge was issued for, so if that plan lacks `BOOKING` the window loses it: bookings already accepted stay, new ones past the window's end are capped, and the tenant never gets more than it paid for. Keeping `BOOKING` for a window that holds commitments would grant a feature that was not paid for.

---

## Billing — Cancel and reactivate: the paid-period end, the immediate cases and the recovery path (M26-S20)

UC-133, UC-134, UC-137 step 1. Code: `CancelSubscriptionUseCase`, `ReactivateSubscriptionUseCase`, `resolveCancelAt` (`application/helpers/cancel-at.helper.ts`), `Subscription.scheduleCancel` / `cancelNow` / `clearCancel` / `reactivationPath` / `cancelledPeriodStart`, `Charge.cancelLocally` (`domain/`), and the exempt hook in `SetTenantExemptUseCase`. Locks: `docs/LOCK_CATALOG.md` B-R1 → B-C1. Statuses and events: `docs/DOMAIN_EVENTS.md` § SubscriptionCancelled.

**One read, two callers (M26-S40).** `readCancelAt(charges, subscription, now)` (`application/helpers/cancel-at.helper.ts`) is the latest paid `PERIOD` end of the current lifecycle (`paidChargesFrom`) resolved by `resolveCancelAt`. `CancelSubscriptionUseCase.decide` and the billing summary's `cancelEffectiveAt` both call it, so for the same stored state the page's "acesso até" date is the date the POST schedules. `Subscription.canCancel` (the negation of `assertCancellable`) gates it.

**Where a cancel takes effect.** `resolveCancelAt` answers a future instant, or `null` for an immediate cancel:

```mermaid
flowchart TD
    A[manager cancels] --> B{exempt, SUSPENDED or already cancelling?}
    B -->|yes| R[409 CANCEL_NOT_ALLOWED / ALREADY_CANCELLING, nothing changes]
    B -->|no| C{PAST_DUE?}
    C -->|yes| I[immediate]
    C -->|no| D["paidThrough = later of current_period_end and the latest paid PERIOD charge's period end"]
    D --> E{paidThrough after now?}
    E -->|no: nothing paid, or the paid period already ended| I
    E -->|yes| S[scheduled: cancelAt = paidThrough]
    I --> I1[every open charge cancelled; SUSPENDED reason CANCELED; SubscriptionCancelled immediate + SubscriptionSuspended; no recovery charge]
    S --> S1[open PERIOD charges for a period starting after the paid one cancelled; SubscriptionCancelled; the status sweep suspends at cancelAt]
```

- **Why the later of two facts.** The paid `PERIOD` charges alone miss a paid `RECOVERY` month (it has no period: it lives only on `current_period_end`), so right after a reactivation by payment the charge side would put `cancelAt` in the past and the sweep would suspend a tenant that just paid. `current_period_end` alone misses a next period that is already paid (invoices issue 10 days early) and, for a trial, is empty because a trial payment does not touch it. `current_period_end` already follows a paid period forward (`markPeriodPaid` only ever moves it later), so for an `ACTIVE` subscription the two usually agree; the charge read matters for trials.
- **Only the current lifecycle's charges count.** The charge read is bounded by `Subscription.paidChargesFrom` (the day the trial ends while `TRIALING`, otherwise the day the current period starts): an exempted-then-cleared tenant starts a fresh trial and keeps its old paid charges, and one still running must not give the new unpaid trial a `cancelAt`.
- **The answer follows a payment the provider step finds.** An invoice the provider says was just paid is applied after the cancel committed and can undo it (an unpaid trial's first invoice reactivates the subscription the cancel had just suspended). The use case then re-reads the committed state: a cancel that stands is answered as committed, one the payment undid is asked once more against the now-known paid period, and a failed read fails the request instead of reporting a cancellation that may no longer exist.
- **The cancel stays correct when a payment lands afterwards.** `markPeriodPaid` moves `cancelAt` to the end of any paid period beyond it: the invoice a cancel closed can still be paid (the provider cancel failing, a racing payment, the `ChargeAlreadyPaidError` path), and the manager must keep what was paid for. The cancel stays scheduled; only its date moves.
- **Which charges a scheduled cancel closes.** Open `PERIOD` charges whose period starts on or after `cancelledPeriodStart` (the day after `cancelAt`, in the subscription's zone). An older unpaid period stays payable. An immediate cancel closes every open charge. The local cancel is `Charge.cancelLocally()` (also used by the plan save and the sweep): `CANCELED`, plus `provider_cancel_pending` when the provider knows the charge; the provider call follows after commit through `ProviderChargeCancellationService`, which never throws.

**Undoing a scheduled cancel.** `clearCancel(restorePeriod)` clears `cancelAt`. The cancel had closed the unpaid charge of the period starting at `cancelledPeriodStart`, but `next_due_date` had already moved past it when that charge was issued, so the issue job would never pick the period again. The due date moves back to that start, never forward, only when no live (non-cancelled) `PERIOD` charge holds the period (a late payment recorded on the closed charge would collide on `UQ_billing_charges_period` and the job would loop). After commit the use case calls `PeriodChargeIssuer` (the same step the plan confirm uses): it prices the period at its start, holds it while the billing address is missing, inserts nothing outside the 10-day issue lead (the issue job does it later), and runs the shared provider creation. No event, no email.

**The undo ends at `cancelAt`.** `reactivationPath(now)` refuses a scheduled cancel that `isCancelDue(now)` (the sweep's own `now >= cancelAt` boundary) with `ReactivateNotAllowedError('CANCELLATION_DUE')`, `409 BILLING_REACTIVATE_NOT_ALLOWED` (decided 2026-12-01, UC-134 A7). Between `cancelAt` and the sweep's next run the paid period is already over, so clearing the cancel would give the manager the grace for free; they reactivate through the recovery charge once the sweep has suspended the subscription (`CANCELED`). The check runs under B-R1 with the use case's clock, so it cannot race the sweep's suspension (which takes the same lock).

**Reactivating a payment suspension.** `reactivationPath()` is `RECOVERY` for `NON_PAYMENT`, `PAYMENT_REVERSED` and `CANCELED`; an `OPERATOR` suspension and a subscription with nothing to reactivate are `409 REACTIVATE_NOT_ALLOWED`. Under B-R1, then one batched B-C1 over every open charge: the billing identity must be billable (else `422`, nothing changes), every open `PERIOD` charge is cancelled, and the open `RECOVERY` charge is returned if one exists, otherwise one is inserted `PENDING` (`RecoveryChargePlanner`, priced today from the selected plan, which for a `CANCELED` suspension is the only moment it is priced). After commit `ProviderChargeReissueService` cancels the old charges and makes the recovery charge payable. Outcomes: payable, or already being created by another creator (`NOT_CLAIMED`: the charge comes back with `hasPaymentLink: false`), or closed meanwhile (a plan save re-issued it: the answer is the charge open now) are answers; a provider failure is the retryable `503` with the charge left `PENDING`; an old charge the provider says was just paid is the payment (no recovery charge remains). A plan save racing the reactivate re-issues the recovery charge it finds, whatever the suspension reason, so the surviving charge is priced from the plan that won.

## Billing — Operator price change: notice, rounding, the preview hash and the fan-out (M26-S38)

UC-112. Code: `AdjustFeaturePricesUseCase`, `ScheduleFeaturePriceVersionUseCase`, `CreateFeaturePriceUseCase` over `PriceChangeApplierService`, the pure `price-adjustment.helper.ts` and `subscription-price-change.ts`, and the `FeaturePrice` methods `scheduleVersion`, `supersedePending` and `setSelectable`. Routes: `docs/API_CONTRACTS.md` § `PUT /internal/billing/feature-prices` and the two below it. Lock: B-P1 (`docs/LOCK_CATALOG.md`).

- **What a change is:** a dated `feature_price_versions` row per changed price, never an edit of one in effect. A version already in force is immutable history. Writing a new one **supersedes every pending version of that price** (whatever its date), so there is at most one pending version per price.
- **"Today":** the country's own calendar day (`CountrySpec.defaultTimezone`), for the notice rule and for which version is in force.
- **Notice:** an increase (any price in the run goes up) needs `PRICE_CHANGE_MIN_NOTICE_DAYS` (30) plus `CHARGE_ISSUE_LEAD_DAYS` (10) = **40 days** between today and `effectiveFrom`, because the period's invoice is issued 10 days before it is due; a run that only lowers prices needs `effectiveFrom` after today. Exactly 40 passes, 39 is `422 BILLING_PRICE_NOTICE_TOO_SHORT` carrying `minNoticeDays`.
- **Percentage and rounding:** `percent` is held in basis points (at most 2 decimals), `roundToMinor` defaults to 1 (exact to the cent). `newAmount = floor((2n + d) / 2d) * roundToMinor` in integers (half-up, never a float): 4900 at +10% is 5390 with `roundToMinor` 1 and 5400 with 100. A price whose rounded amount equals its current one is listed under `unchanged` and left out; the run is `422 BILLING_PRICE_UNCHANGED` only when **nothing** changes. A result that rounds to zero is `400`.
- **When the notice is measured:** after B-P1 is taken, from the clock read inside the transaction, and asserted again after the fan-out with the commit-time day. A run that starts before local midnight and finishes after it is rolled back with `422 BILLING_PRICE_NOTICE_TOO_SHORT` instead of announcing less notice than promised.
- **Exact arithmetic and bounds:** the percentage is computed in `BigInt` and a result beyond `Number.MAX_SAFE_INTEGER`, or at zero or below, is a `400`; a subscription whose plan total would not be a safe integer is an invariant error, never a rounded number. `effectiveFrom` is capped at `2100-12-31` (`MAX_PRICE_EFFECTIVE_DATE`) on both price routes, so no date arithmetic ever leaves the supported calendar range.
- **Which prices a percentage run selects:** every price of the country with a version in force today that is `selectable`, or hidden but still held by a non-exempt subscription of the country (any status, so a hidden price keeps being adjusted for the people who still pay it), minus `exclude`, for the cycles asked (only `MONTHLY` is sold: another is `422 BILLING_CYCLE_NOT_AVAILABLE`).
- **The preview hash:** SHA-256 of the canonical request plus, per selected price sorted by id, its id, the version in force (id and amount), the new amount and the ids of the pending versions it would supersede. The apply takes B-P1, recomputes the plan and compares the hash **after the lock**; a difference is `409 BILLING_PRICE_BATCH_CHANGED` and nothing is written. The exact-price route has no hash: its guards are the lock and `UQ_billing_feature_price_versions_effective`.
- **Who is told:** non-exempt `TRIALING`, `ACTIVE` and `PAST_DUE` subscriptions of the country with an open-ended item (`ends_at IS NULL`) for a changed price. Suspended and exempt tenants are never told (`Subscription.previewPriceChange` returns null for both, besides the query). Each gets **one** `SubscriptionPriceChangeAnnounced` with only its own changed features, its own new monthly total, `firstAffectedDueDate` (the first period due on or after `effectiveFrom`, found in closed form from the next period start and the anchor day, not by walking period after period; a trial whose first invoice is already paid ahead skips to the following period, which is why the charge read happens only for a trial whose first invoice starts on or after `effectiveFrom`) and the billing email, else `null` so Notification falls back to the managers.
- **Atomicity and delivery:** versions, supersessions, `announced_at` (the apply instant, also for a price nobody holds, because the public list's `upcoming` reads it) and every announcement commit in **one** transaction; any failure rolls all of it back. The announcements go through `publishPendingMany` (`docs/ENGINEERING_RULES_BACKEND.md` § Aggregate domain events → outbox): one multi-row insert per page of 500 tenants, no inline dispatch, delivered by the sweep. Measured at 2000 tenants: the whole apply took about one second.
- **Create and hide:** a new price takes effect today (country timezone), is not announced and needs no notice; its currency must be the country's. A duplicate natural key is `409 BILLING_PRICE_ALREADY_EXISTS`, including a concurrent one (the unique key decides). Hiding takes B-P1 on that one row and keeps `versionInForceAt` working, so subscribers keep renewing at it.

## Billing — The purge job: admission, steps, completion and retry (M27)

UC-132, UC-141, UC-147, UC-149. Code: `purge-admission.ts`, `TenantPurgeRequesterService`, the `TenantPurgeJob` aggregate, `RecordTenantPurgeStepUseCase`, `RecordTenantPurgeFailureUseCase`, `RetryTenantPurgeUseCase` (all under `apps/backend/src/contexts/billing/`) and the participant kit (`apps/backend/src/shared/purge/`).

- **Admission.** Three reasons, each with its own rule, all preceded by two checks: never Ikaro's own tenant, and never a second request. `OPERATOR_REQUEST`: not exempt, `SUSPENDED` for at least 24 hours. `SELF_SERVICE_DISCARD`: `SUSPENDED` with `SELF_DISCARD` for at least 24 hours, never paid, not exempt. `SUSPENSION_AGE`: not exempt, `SUSPENDED` for another reason, warned, and `now` at or after the later of the nominal deadline (90 or 180 days) and the warning plus 7 days.
- **Request.** One transaction under B-R1 writes the job (`REQUESTED`), `purge_requested_at`, the `TenantPurgeRequested` outbox row and, for an operator's request, the `DELETE_TENANT` audit row.
- **Steps.** `BOOKING`, `CUSTOMER`, `STAFF`, `LOYALTY`, `NOTIFICATION`, `BILLING`, `STORAGE` and `PROVIDER` run on `TenantPurgeRequested`. Each completion is recorded on the job under its row lock; the first one moves the job to `IN_PROGRESS`, a duplicate changes nothing.
- **Root and completion.** The 8th step raises `TenantPurgeRootRequested`. `PLATFORM` then deletes its own tables and the tenant root (which releases the slug) and revalidates the hotsite. Recording that step makes the job `COMPLETED` and logs `tenant_purge_completed` with the per-table counts.
- **Failure.** A participant error is classified. A permanent one (PostgreSQL classes 22, 23 and 42, or a kit shape error) marks a `REQUESTED` or `IN_PROGRESS` job `FAILED`, stores `[PARTICIPANT] CODE constraint` in `last_error`, logs `billing_purge_job_failed` and acknowledges the message. Every other error, or a failure that could not be recorded, is rethrown for redelivery.
- **Retry (UC-149).** Allowed for a `FAILED` job, or a `REQUESTED` / `IN_PROGRESS` one with no progress for more than 60 minutes (`PURGE_STALL_MINUTES`, computed on read). It writes a `RETRY_PURGE` audit row and republishes the pending phase: `TenantPurgeRootRequested` once the eight non-root steps are recorded, else `TenantPurgeRequested`.
- **The rest of Billing stops for a purge-requested tenant** (`purge_requested_at` set, never cleared). Its access answer is the denied `SUSPENDED` shape (`GetTenantAccessUseCase`); the status-sweep, dunning-reminder and price-change selections and the charge issue/reconcile selections (`excludePurgeRequested`) skip it; `ProviderChargeCreationService` creates nothing at the provider; a verified payment is still recorded on the charge but changes no subscription, keeps no receipt link and sends no e-mail; reactivate, unsuspend, exempt and the payment link are refused (see § Billing — Subscription state, access and suspension).

---

## Billing — The purge PROVIDER step: passes, the checkpoint and the warning (M27-S11)

UC-132 A3. Code: `PurgeProviderTenantDataUseCase` (`billing/application/use-cases/`; consumer `purge-tenant-provider` on `TenantPurgeRequested`), `PurgeProviderChargeSettler`, `PurgeProviderCheckpoint` (`domain/purge-provider-checkpoint.ts`) and the `PURGE_PROVIDER_*` constants in `domain/billing-constants.ts`, run through `TenantPurgeWorkService` (the participant kit: lease, delivery budget, checkpoint, replay).

- **What it does and keeps:** it cancels every open charge of the tenant at the payment provider. It keeps the provider customer, the paid payments and the NFS-e (fiscal retention; Ikaro keeps the opaque ids) and deletes nothing at the provider.
- **The unresolved set is re-read from the database on every pass** (open charges, charges flagged `providerCancelPending`, ambiguous creations). A charge is resolved only when its persisted state says so, never by a call's return value.
- **No adapter serves the merchant profile** (`PurgeProviderChargeSettler.hasAdapter` is false): no provider call can succeed, so no retry is made. The open charges are cancelled locally (B-R1, then the batched B-C1 with `ORDER BY id`) so nobody can pay them, and the step completes with the warning.
- **Passes:** up to `PURGE_PROVIDER_MAX_ATTEMPTS` (5) complete passes over keyset pages of `PURGE_PROVIDER_PAGE_SIZE` (50), waiting 2, 4, 8 and 16 s between them (`PURGE_PROVIDER_RETRY_DELAY_MS` doubled). The pass counter, the cursor and the wait are saved in the checkpoint before the wait, so a replay, a crash or a continuation never resets the budget and never starts a pass over. `PURGE_PROVIDER_OUTAGE_STREAK` (3) consecutive `UNAVAILABLE` calls end a pass early. A wait longer than the delivery has left ends the delivery with a continuation. Provider calls and waits run outside any transaction.
- **One attempt on one charge** (the settler, reusing `ProviderChargeCancellationService` and `AmbiguousCreationResolverService`): a flagged cancel is cancelled at the provider; an ambiguous creation goes through the resolver, and a resolved one is re-checked (`verifyResolved`): it is flagged and put through the one cancel path, so a paid match or a failed local cancel never ends as a clean cancellation. A failure that is not the provider's is rethrown and never counted as an outage.
- **A payment landing during the purge:** the charge being settled is stored as `inFlightId` before its attempt, so a resume that finds it `PAID` counts the payment a crash would have lost. A charge paid at the provider is recorded as paid and counted in `paid`; Ikaro does not refund. A paid fact the local state refuses (`PAID_UNAPPLIED`) is tracked as a distinct id (cap `PURGE_PROVIDER_UNVERIFIED_TRACK_CAP` 150, with a lower-bound flag), logged once (`billing_purge_payment_unverified`) and listed in the warning (the first `PURGE_PROVIDER_UNVERIFIED_ID_CAP` 50). A payment a webhook recorded meanwhile logs `billing_payment_during_purge` and counts as resolved.
- **Completion never blocks the erasure (decision 18):** after the last pass the step completes without throwing. The counts are assigned once, from durable facts: `found` (checkpoint), `paid` (the payments this step recorded), `unresolved` (re-read from the database) and `cancelled = max(0, found − unresolved − paid)`. When `unresolved > 0` the result carries `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'` with the first `PURGE_PROVIDER_WARNING_ID_CAP` (100) charge ids, `totalUnresolved` and the unverified ids, and `billing_purge_provider_incomplete` is logged. The operator cancels by hand (`docs/RUNBOOKS.md` § Purge).
- **The provider client underneath** retries connection errors and caps its connections per process (`docs/ENGINEERING_RULES_BACKEND.md` § OpenRouter chatbot outbound HTTP resilience); the step's own passes sit above it and are what bounds a long outage. Lock order: `docs/LOCK_CATALOG.md` (the PROVIDER participant).

---

## Other bounded contexts

Billing has the sections above: its M25 (operator-driven) part and the M26 charge, webhook, issue, sweep, reconcile, self-heal, purge, reminders, emails, reads, payment, identity, plan-read, signup and plan-save-rule sections, and the M27 purge job and PROVIDER step sections (the M27 warning sweep and admission facts are also in § Billing — Subscription state, access and suspension). The plan save itself has no section of its own (built, M26-S19b: `SavePlanUseCase` validates in the order read-only states, graph, identity, prices, BOOKING guard, schedules the selection through `Subscription.applySelectionFrom`, replaces the unpaid next-period or recovery charge in the same transaction through `PlanChangeChargePlanner`, then cancels and re-creates it at the provider through `ProviderChargeReissueService`; `ConfirmPlanUseCase` confirms a trial). Cancel and reactivate are built too and have their own section (§ Billing — Cancel and reactivate). The other contexts are not yet written as sections in this doc. **Loyalty is not logic-free** — points earning and redemption on `BookingCompleted` (the section above), the expiry cron, the weekly expiring-points warning and manual redemption are implemented; until a section is written here, read them from `docs/BOUNDED_CONTEXTS.md` § 2. Loyalty Context, `docs/DOMAIN_MODEL.md` § Loyalty Context (and § Expiration window), `docs/USE_CASES.md` UC-009 / UC-016 / UC-016b, and the code under `apps/backend/src/contexts/loyalty/`. Likewise there is no booking status-machine section here: the transition table is CLAUDE.md §5 / `.copilot/context.md` §5 and the aggregate (`booking.aggregate.ts`). Platform has one section above (the hotsite template catalogue); add another here the next time a story in Customer, Staff, Loyalty, Notification, or Platform introduces business logic complex enough to earn one — see this doc's own header for the "incremental, not upfront" rule, and `/story-discovery`'s checklist item that flags the decision at discovery time.
