export const BOOKING_STATUS = {
  PENDING: 'PENDING',
  INFO_REQUESTED: 'INFO_REQUESTED',
  APPROVED: 'APPROVED',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
} as const;

export type BookingStatus = (typeof BOOKING_STATUS)[keyof typeof BOOKING_STATUS];

export type BookingType = 'GUEST' | 'CUSTOMER';

export type StaffRole = 'MANAGER' | 'STAFF';

// The full set of actor kinds a request can be authenticated as — CUSTOMER, or either Staff
// role. Broader than StaffRole (which only describes the Staff aggregate's own role field);
// this is the request/session-level classification carried in the JWT (BFF) and forwarded via
// the X-Actor-Role header (backend), so both apps compare against one canonical set.
export const ACTOR_ROLES = ['CUSTOMER', 'STAFF', 'MANAGER'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

export type ClosureReason = 'STAFF_DAY_OFF' | 'MAINTENANCE' | 'HOLIDAY';

export type ResourceType = 'LOCATION' | 'STAFF' | 'ROOM' | 'EQUIPMENT';

// Mirror of FEATURE_KEYS / CHATBOT_TIERS in packages/validation/src/billing.ts (the canonical,
// backend/BFF-importable constant arrays); the closedEnumRegistry entries keep them identical.
export type FeatureKey = 'HOTSITE' | 'BOOKING' | 'LOYALTY' | 'CHATBOT' | 'LEAD_FORM';

// The features a customer's account has a surface for. A customer's role-reduced access answer
// lists only these (UC-125): a new customer-facing module is one more entry here.
export const CUSTOMER_FEATURE_KEYS = [
  'BOOKING',
  'LOYALTY',
] as const satisfies readonly FeatureKey[];

export type CustomerFeatureKey = (typeof CUSTOMER_FEATURE_KEYS)[number];

export type ChatbotTier = 'BASIC' | 'PLUS';

export type HotsiteModuleType =
  | 'NAVIGATION'
  | 'HERO'
  | 'SERVICE_LIST'
  | 'GALLERY'
  | 'TESTIMONIALS'
  | 'BOOKING_CTA'
  | 'ABOUT'
  | 'CONTENT_BLOCK'
  | 'CONTACT'
  | 'FOOTER'
  | 'CHATBOT'
  | 'LEAD_FORM'
  | 'TRIAL_SIGNUP_CTA';

// The hotsite modules that need a Billing feature of their own. Every other module type rides on
// the page's `HOTSITE` feature, so it has no entry. A tenant without the feature gets the module
// omitted from the manifest layout (its stored settings are kept); the backend manifest use case
// is the one reader today (docs/HOTSITE_DYNAMIC_ARCHITECTURE.md § Unpublished state).
export const HOTSITE_MODULE_FEATURE: Readonly<Partial<Record<HotsiteModuleType, FeatureKey>>> = {
  SERVICE_LIST: 'BOOKING',
  BOOKING_CTA: 'BOOKING',
  LEAD_FORM: 'LEAD_FORM',
  CHATBOT: 'CHATBOT',
};
