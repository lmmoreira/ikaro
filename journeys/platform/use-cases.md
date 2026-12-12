# PLATFORM — Use Case Inventory

Source: `docs/USE_CASES.md`. Journeys here are for the **MANAGER of Ikaro's own tenant** (`isPlatformOwner`): the people who run the platform, not a tenant's own staff. Everything is hidden from every other tenant. The role is still `MANAGER`; what makes a journey belong here is the tenant, not a new role.

| UC | Title | Notes | Journey file |
|---|---|---|---|
| UC-111 | Operator Extends Grace or Suspends a Tenant | Routes built (M25-S15b, script only). The dashboard way in is M26-S42 (discovery 2026-12-12), Draft | `platform/accounts.md` |
| UC-137 | Operator Sets or Clears a Tenant's `exempt` Flag | Same as UC-111 | `platform/accounts.md` |
| UC-112 | Operator Maintains the List Prices (`FeaturePrice`) | Routes are built (M26-S38); the screens are M26-S42 (discovery 2026-12-12), Draft | `platform/prices.md` |
