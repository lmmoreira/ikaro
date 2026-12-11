# PLATFORM — Use Case Inventory

Source: `docs/USE_CASES.md`. Journeys here are for the **MANAGER of Ikaro's own tenant** (`isPlatformOwner`): the people who run the platform, not a tenant's own staff. Everything is hidden from every other tenant. The role is still `MANAGER`; what makes a journey belong here is the tenant, not a new role.

| UC | Title | Notes | Journey file |
|---|---|---|---|
| UC-111 | Operator Extends Grace or Suspends a Tenant | Routes built (M25-S15b, script only). The dashboard way in is a proposed story (M26-S42), Draft | `platform/accounts.md` |
| UC-137 | Operator Sets or Clears a Tenant's `exempt` Flag | Same as UC-111 | `platform/accounts.md` |
| UC-112 | Operator Maintains the List Prices (`FeaturePrice`) | Routes are M26-S38 (not built); the screens are the proposed M26-S42, Draft | `platform/prices.md` |
