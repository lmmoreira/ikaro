import {
  OWNER_ONLY_HOTSITE_MODULE_TYPES,
  type HotsiteModuleResponse,
  type HotsiteModuleType,
} from '@ikaro/types';

// Canonical order of the module types every tenant may hold (packages/types/src/enums.ts),
// NAVIGATION first — the page chrome the layout editor pins above every section. The platform
// owner's extra types (OWNER_ONLY_HOTSITE_MODULE_TYPES) are added by moduleOrderFor(); manifest-
// schema.ts validates a pasted layout's `type` values and its length against that same list.
export const MODULE_ORDER: readonly HotsiteModuleType[] = [
  'NAVIGATION',
  'HERO',
  'SERVICE_LIST',
  'GALLERY',
  'TESTIMONIALS',
  'BOOKING_CTA',
  'ABOUT',
  'CONTENT_BLOCK',
  'CONTACT',
  'FOOTER',
  'CHATBOT',
  'LEAD_FORM',
];

// What a layout builder needs to know about the caller: whether the platform-owner-only types
// exist for this tenant, and the valid starting texts of the owner's disabled call-to-action row
// (its schema needs a non-empty title and label, so unlike every other default it cannot be empty).
// Required wherever a layout is built, so a call site that forgets it fails `tsc`.
export interface LayoutOwnerContext {
  readonly isPlatformOwner: boolean;
  readonly trialSignupCtaDefault: { readonly title: string; readonly ctaLabel: string };
}

const OWNER_ONLY_TYPES: ReadonlySet<HotsiteModuleType> = new Set(OWNER_ONLY_HOTSITE_MODULE_TYPES);

export function moduleOrderFor(
  ctx: Pick<LayoutOwnerContext, 'isPlatformOwner'>,
): readonly HotsiteModuleType[] {
  return ctx.isPlatformOwner ? [...MODULE_ORDER, ...OWNER_ONLY_HOTSITE_MODULE_TYPES] : MODULE_ORDER;
}

function defaultDataFor(type: HotsiteModuleType, ctx: LayoutOwnerContext): Record<string, unknown> {
  if (type === 'TRIAL_SIGNUP_CTA') return { ...ctx.trialSignupCtaDefault };
  return DEFAULT_MODULE_DATA[type] ?? {};
}

// Minimal data satisfying each module data type's required fields (module-schemas.ts) — used
// only to materialize a type not yet present in a tenant's saved layout (new tenants start with
// layout: [] — HotsiteConfig.create() on the backend). Kept in sync with module-schemas.ts.
export const DEFAULT_MODULE_DATA: Partial<Record<HotsiteModuleType, Record<string, unknown>>> = {
  HERO: { variant: 'centered', title: '', ctaLabel: '', ctaTarget: 'booking-form' },
  SERVICE_LIST: { showPrices: true, showPoints: true, layout: 'grid' },
  GALLERY: { images: [], layout: 'grid', maxVisible: 6 },
  TESTIMONIALS: { items: [], layout: 'grid' },
  BOOKING_CTA: { title: '', ctaLabel: '' },
  ABOUT: { title: '', body: '', imagePosition: 'left' },
  CONTACT: {
    showAddress: true,
    showPhone: true,
    showWhatsapp: true,
    showEmail: true,
    showMap: true,
  },
  NAVIGATION: { items: [] },
  CONTENT_BLOCK: { variant: 'image-statement', title: '' },
  FOOTER: {},
  // Every ChatbotModuleData field is optional (packages/types/src/hotsite.ts) — {} is already a
  // minimal valid value, unlike every other type above.
  CHATBOT: {},
  // LeadFormModuleData has two required fields (title, ctaLabel), same as BookingCtaModuleData —
  // {} would fail LeadFormModuleDataSchema validation, unlike CHATBOT above.
  LEAD_FORM: { title: '', ctaLabel: '' },
};

// Adds any module type missing from `existing` (disabled, with minimal default data) — never
// reorders what's already there, so a tenant's saved custom order is preserved. Ensures
// LayoutTab always has a row for every module type regardless of what was saved. NAVIGATION is
// page chrome the backend requires first, so a missing one goes in front; the rest are appended.
//
// A type only the platform owner may hold is dropped from `existing` for any other tenant: the
// server never lets one be saved, so the editor must never carry one into a save either.
export function materializeLayout(
  existing: readonly HotsiteModuleResponse[],
  ctx: LayoutOwnerContext,
): HotsiteModuleResponse[] {
  const kept = ctx.isPlatformOwner
    ? existing
    : existing.filter((module) => !OWNER_ONLY_TYPES.has(module.type));
  const existingTypes = new Set(kept.map((module) => module.type));
  const missing = moduleOrderFor(ctx)
    .filter((type) => !existingTypes.has(type))
    .map((type): HotsiteModuleResponse => ({
      type,
      enabled: false,
      data: defaultDataFor(type, ctx),
    }));
  const pinned = missing.filter((module) => module.type === 'NAVIGATION');
  const appended = missing.filter((module) => module.type !== 'NAVIGATION');
  return [...pinned, ...kept, ...appended];
}
