# Dev Notes — CUSTOMER: Reservar Aula (Turmas)

**Journey:** CUSTOMER — Reservar Aula (Turmas)
**UCs:** UC-085 (browse), UC-086/087 (book), UC-090 (waitlist), UC-093 (enroll)
**Prototype:** `customer/prototypes/reservar-aula/`
**Status:** ❓ Gap — M24 Cluster 4, stories `M24-S17`, `M24-S18`. Relocated from `docs/discovery/multivertical-booking/prototype/customer-reservaraula-*.html`.

## File map (❓ none exist yet)

Story: `M24-S17` plans `app/[slug]/aulas/page.tsx` + `aulas/[serviceId]/page.tsx`, `ClassAgendaPage`, `ClassBookingConfirm` and `features/booking/api/class-session-bookings.ts` (booking slice). The page-component names below are the prototype's working labels; `/story-discovery` for M24-S17 settles the final tree (see `reservar-aula.md` § Pages referenced).

| Prototype file | Production route | Page component |
|---|---|---|
| `01-lista-aulas.html` | `/{slug}/aulas` | `ClassCatalogPage` |
| `00-tipo-reserva.html` | `/{slug}/aulas/[serviceId]/reservar` | `ReservaTypePicker` |
| `02-dropin.html` | `/{slug}/aulas/[serviceId]/reservar/avulsa` | `DropInSessionPicker` |
| `03-dropin-confirmar.html` | `/{slug}/aulas/[serviceId]/reservar/avulsa/confirmar` | `DropInConfirmPage` |
| `03b-serie-dias.html` | `/{slug}/aulas/[serviceId]/reservar/serie` | `SeriesBuilderPage` |
| `04-serie-confirmar.html` | `/{slug}/aulas/[serviceId]/reservar/serie/confirmar` | `SeriesConfirmPage` |
| `05-success-ativo.html` / `05b-success-waitlist.html` | `/{slug}/aulas/[serviceId]/reservar/sucesso` | `EnrollmentSuccessPage` |

## BFF calls (endpoints not yet implemented — authoritative contract: `docs/API_CONTRACTS.md` § Classes & Sessions; the discovery-era `/v1/class-types*` names are superseded or unconfirmed where marked)

```
GET /class-sessions?serviceId=&from=
  -- Authoritative customer/guest browse read (UC-085): `docs/API_CONTRACTS.md` Sessions + plan/M24 S04
  -- (ListClassSessionsUseCase, the one read model shared with S06 staff and S17/S19 browse). Replaces the
  -- discovery-era GET /v1/class-types/:classTypeId/sessions?from=&limit=. The web route segment [serviceId]
  -- is the SESSION service's serviceId.
  -- Discovery-era item shape { sessionId, startTime, endTime, capacity, reservedCount, remainingSpots } and the
  -- `limit` param are not in the contract: contract to confirm in M24-S17.

GET /v1/class-types   -- contract to confirm in M24-S17
  Response (discovery-era shape): { items: [{ classTypeId, name, color, description, allowsDropIn, allowsSeries, nextSessionAt }] }
  -- Composed by the BFF from Service + ClassScheduleTemplate + next-session projection. Never a persistence endpoint.
  -- No M24 story or API_CONTRACTS entry defines this route yet.

GET /v1/class-types/:classTypeId/recurring-slots   -- contract to confirm in M24-S17
  Response (discovery-era shape): { items: [{ templateId, recurrence, startDate, remainingSpots }] }
  -- Not in API_CONTRACTS or in M24 S04/S11; how the series builder reads schedule templates is undecided.

POST /v1/class-session-bookings   -- contract: API_CONTRACTS Class Session Bookings, M24-S07
  Body: { sessionId, quantity: 1 }   -- contract (UC-086) or pay-per-class (UC-087), resolved server-side by contract lookup
  Response 201: { classSessionBookingId, status: 'CONFIRMED'|'PENDING_APPROVAL'|'WAITLISTED' }
  -- Body and response are the discovery-era shape; API_CONTRACTS says the body varies by path (see each UC's Main Flow).

POST /v1/recurring-enrollments   -- contract: API_CONTRACTS Recurring Enrollments, M24-S11
  Body: { templateId, startDate }   -- matches API_CONTRACTS
  Response 201: { enrollmentId, status: 'ACTIVE', firstOccurrenceStatus: 'CONFIRMED'|'WAITLISTED' }   -- discovery-era shape
```

## Screen notes

- **`00-tipo-reserva.html`** — only shown when `classType.allowsDropIn && classType.allowsSeries` are both true; otherwise the catalog links directly to `02-dropin.html` or `03b-serie-dias.html`.
- **`02-dropin.html` / `02b-dropin-lotada.html`** — capacity badge (`remainingSpots`) drives whether "Reservar" or "Entrar na fila" renders; the lotada variant routes into UC-090's waitlist creation, not a dead end.
- **`03-dropin-confirmar.html` / `04-serie-confirmar.html`** — must branch the confirmation copy on the resulting `status` (`CONFIRMED` vs `PENDING_APPROVAL`, the latter per UC-087's `trialSlots` threshold) — never assume instant confirmation.
- **`05-success-ativo.html` / `05b-success-waitlist.html`** — the waitlist variant must show queue position (computed client-side from a value the BFF returns at read time, never a stored field — see `docs/DOMAIN_MODEL.md` § `ClassSessionBooking`) and link into `minha-conta.md`'s Turmas section for ongoing management.

## Known limitations

- No `index.html`/`dev-notes.md` existed in the discovery folder for this flow — both added fresh as part of this promotion (the discovery folder's own dev-notes only covered the discovery-illustrative screens, not this already-implementation-grade set).
- `01-lista-aulas.html`'s "Ver agenda" style cross-links to other Turmas screens were already correct relative paths at discovery time and required no fixing during relocation.

## Open questions / gaps

- [x] Stories exist: `M24-S17`, `M24-S18` — each still begins with `/story-discovery`.
- [ ] Whether `ReservaTypePicker` is a real intermediate page or a client-side branch within `ClassCatalogPage` is a routing decision for the implementing story.
