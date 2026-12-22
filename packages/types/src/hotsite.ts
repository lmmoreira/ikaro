import type { FeatureKey, HotsiteModuleType, ResourceType } from './enums';
import type { Money, MoneyAmount } from './money';
import type {
  ResourceRequirementSelectionMode,
  ServiceBookingModel,
  ServiceDurationPolicy,
  ServicePricingPolicy,
  ServicePublicProfileItem,
} from './service.dto';
import type { LeadFormAudienceMode, LeadFormQuestion, TenantInfoResponse } from './tenant.dto';

export type { HotsiteModuleType };

// ─── Module data contracts (docs/HOTSITE_DYNAMIC_ARCHITECTURE.md §4) ──────

// Shared by HeroModuleData/BookingCtaModuleData's backgroundImagePosition, contentPositionX, and
// contentPositionY fields — a single source of truth for this repeated union shape rather than
// spelling it out at every field (SonarCloud S4323 precedent, M18-S05).
export type HorizontalPosition = 'left' | 'center' | 'right';
export type VerticalPosition = 'top' | 'center' | 'bottom';

export interface HeroModuleData {
  variant: 'centered' | 'left-aligned' | 'immersive';
  title: string;
  subtitle?: string;
  eyebrow?: string;
  // Nullable, not just optional: HotsiteImageUrlResolver (backend) and
  // stripResolvedImageUrls/mapHotsiteImageFields (web) all pass an explicit `null` through
  // unchanged rather than normalizing it — a module saved via a direct API write (not the
  // config panel, which only ever writes '' or a real path) can legitimately have this as
  // literal `null` on read.
  backgroundImageUrl?: string | null;
  // Horizontal focal-point preset for backgroundImageUrl's object-position — the crop axis that
  // loses content when the container goes from a wide desktop shape to a taller mobile one is
  // horizontal, not vertical (M18-S04).
  backgroundImagePosition?: HorizontalPosition;
  // Content-block anchor, independent of backgroundImagePosition (which only moves the image's
  // focal point). Both default to 'center', a no-op against this module's pre-M18-S05 hardcoded
  // centering — absent/undefined renders identically to before this field existed. contentPositionX
  // only has a rendering effect when variant === 'centered' (M18-S05).
  contentPositionX?: HorizontalPosition;
  contentPositionY?: VerticalPosition;
  ctaLabel: string;
  ctaTarget: 'booking-form' | 'service-list' | 'gallery' | 'testimonials' | 'about' | 'contact';
  secondaryCtaLabel?: string;
  secondaryCtaTarget?:
    'booking-form' | 'service-list' | 'gallery' | 'testimonials' | 'about' | 'contact';
  rightPanel?: 'none' | 'image' | 'brand-card';
}

// What a service card does when clicked. Omitted ⇒ 'none', today's behaviour.
export type ServiceListItemAction = 'details' | 'booking' | 'none';

// Look of every public service detail page (/{slug}/services/{serviceSlug}). Omitted ⇒
// SERVICE_DETAIL_PAGE_DEFAULTS in the renderer, so a legacy manifest is unchanged.
export interface ServiceDetailPageSettings {
  heroStyle: 'cover' | 'compact';
  galleryLayout: 'grid' | 'featured';
  showPrice: boolean;
  showDuration: boolean;
  showLoyaltyPoints: boolean;
  bookingCtaLabel?: string;
}

export interface ServiceListModuleData {
  title?: string;
  eyebrow?: string;
  showPrices: boolean;
  showPoints: boolean;
  layout: 'grid' | 'list' | 'numbered' | 'feature-cards';
  itemAction?: ServiceListItemAction;
  itemCtaLabel?: string;
  detailPage?: ServiceDetailPageSettings;
  cardColumns?: 2 | 3;
  cardTone?: 'plain' | 'tinted' | 'ruled';
}

export interface GalleryImage {
  url: string;
  caption?: string;
  source: 'booking' | 'upload';
  bookingId?: string;
  photoType?: 'before' | 'after';
  width?: number;
  height?: number;
}

export interface GalleryModuleData {
  title?: string;
  eyebrow?: string;
  images: GalleryImage[];
  layout: 'grid' | 'masonry' | 'featured' | 'portfolio';
  maxVisible: number;
  /** Only meaningful when layout === 'featured' — which side the large tile (images[0]) renders on. Default 'left'. */
  featuredPosition?: 'left' | 'right';
}

export interface Testimonial {
  authorName: string;
  text: string;
  rating?: 1 | 2 | 3 | 4 | 5;
  // Nullable — see HeroModuleData.backgroundImageUrl's comment above for why.
  avatarUrl?: string | null;
}

export interface TestimonialsModuleData {
  title?: string;
  eyebrow?: string;
  items: Testimonial[];
  layout: 'grid' | 'carousel' | 'editorial-quote';
}

export interface BookingCtaModuleData {
  variant?: 'centered' | 'left-aligned' | 'immersive';
  title: string;
  subtitle?: string;
  eyebrow?: string;
  ctaLabel: string;
  // Nullable — see HeroModuleData.backgroundImageUrl's comment above for why.
  backgroundImageUrl?: string | null;
  // Same field/default/rendering rule as HeroModuleData.backgroundImagePosition — M18-S05
  // follow-up, applying the M18-S04 responsive-crop treatment to this module too.
  backgroundImagePosition?: HorizontalPosition;
  carouselDays?: number;
  datePickerType?: 'carousel' | 'calendar';
  bgStyle?: 'primary' | 'background';
  rightPanel?: 'none' | 'brand-card';
  // See HeroModuleData.contentPositionX/Y's comment above — same field, same default, same
  // variant-scoping rule, applied to this module (M18-S05).
  contentPositionX?: HorizontalPosition;
  contentPositionY?: VerticalPosition;
}

export interface AboutModuleData {
  title: string;
  body: string;
  eyebrow?: string;
  // Nullable — see HeroModuleData.backgroundImageUrl's comment above for why.
  imageUrl?: string | null;
  imagePosition: 'left' | 'right';
  // Omitted ⇒ 'split', today's behaviour (image beside the copy; imagePosition applies inside it).
  variant?: 'split' | 'editorial' | 'bleed';
}

export interface FooterModuleData {
  tagline?: string;
  copyrightNote?: string;
  showWhatsapp?: boolean;
}

export interface ContactModuleData {
  title?: string;
  eyebrow?: string;
  showAddress: boolean;
  showPhone: boolean;
  showWhatsapp: boolean;
  showEmail: boolean;
  showMap: boolean;
  showInstagram?: boolean;
  showFacebook?: boolean;
  displayStyle?: 'list' | 'icon-cards';
  whatsappCtaLabel?: string;
}

// Only fields rendered verbatim to every visitor — see docs/HOTSITE_DYNAMIC_ARCHITECTURE.md
// § CHATBOT for why knowledgeText and the volume/cost caps are deliberately excluded here and
// fetched separately, never shipped into the cached public manifest.
export interface ChatbotModuleData {
  variant?: 'bubble' | 'inline';
  accentColor?: 'primary' | 'secondary';
  botName?: string;
  welcomeMessage?: string;
}

// Teaser-only — see docs/HOTSITE_DYNAMIC_ARCHITECTURE.md § LEAD_FORM for why the manager-
// authored question catalog (up to 20 questions) stays out of this manifest-embedded shape and is
// fetched separately, only when a visitor actually reaches /[slug]/lead-form. Deliberately
// excludes audienceMode/questions, which live behind their own endpoints, not the cached manifest.
export interface LeadFormModuleData {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  ctaLabel: string;
  variant?: 'centered' | 'left-aligned' | 'immersive';
  // Nullable — see HeroModuleData.backgroundImageUrl's comment above for why.
  backgroundImageUrl?: string | null;
  backgroundImagePosition?: HorizontalPosition;
  bgStyle?: 'primary' | 'background';
}

// A call to action on the platform owner's own hotsite only (UC-131, docs/HOTSITE_DYNAMIC_ARCHITECTURE.md
// § TRIAL_SIGNUP_CTA). Same vocabulary as BookingCtaModuleData; the link target is fixed to
// /ikaro-trial and is deliberately not a field. The section background is the section-level
// `presentation.surface`, not module data.
// The one list of modules only the platform-owner tenant may hold: the backend layout rules, the
// editor's layout registry and the template catalogue spec all read it, so a second owner-only type
// is one entry here.
export const OWNER_ONLY_HOTSITE_MODULE_TYPES = [
  'TRIAL_SIGNUP_CTA',
] as const satisfies readonly HotsiteModuleType[];

export interface TrialSignupCtaModuleData {
  variant?: 'centered' | 'left-aligned';
  title: string;
  subtitle?: string;
  ctaLabel: string;
}

// ─── NAVIGATION and CONTENT_BLOCK modules ─────────────────────────────

// Same-page section anchors (#service-list, #gallery, …) plus `home`, the hotsite's root page —
// the one target that is not a section, so it needs no module and is always available. Booking is
// never a navigation item and the separate /lead-form route is not an anchor.
export type HotsiteNavigationTarget =
  'home' | 'service-list' | 'gallery' | 'testimonials' | 'about' | 'contact';

export interface HotsiteNavigationItem {
  label: string;
  target: HotsiteNavigationTarget;
}

export interface NavigationModuleData {
  items: HotsiteNavigationItem[];
  cta?: { label: string; target: 'booking-form' | 'lead-form' };
}

// Same target set as HeroModuleData.ctaTarget — not cross-checked against enabled modules.
export type ContentBlockCtaTarget =
  'booking-form' | 'service-list' | 'gallery' | 'testimonials' | 'about' | 'contact';

export interface ContentBlockCta {
  label: string;
  target: ContentBlockCtaTarget;
}

// The target of the navigation module's header button.
export type NavigationCtaTarget = NonNullable<NavigationModuleData['cta']>['target'];

// Every target a link or button on the hotsite can have, taken from the data fields that carry one
// (the hero's two buttons, a navigation item, a content-block button and the header button), not
// from hand-named unions: a target added to any of those fields is a compile error in the maps
// below until it is mapped.
export type HotsiteLinkTarget =
  | HeroModuleData['ctaTarget']
  | NonNullable<HeroModuleData['secondaryCtaTarget']>
  | HotsiteNavigationItem['target']
  | ContentBlockCta['target']
  | NavigationCtaTarget;

// The section a link or button leads to, by target. `HOTSITE_MODULE_FEATURE` then says which
// feature that section needs, so a button is dropped (and a navigation item refused) when its
// section is unavailable. `null` means the target needs no section (`home`, the hotsite root). One
// map for the backend layout rule and every web reader.
export const HOTSITE_LINK_TARGET_MODULE: Readonly<
  Record<HotsiteLinkTarget, HotsiteModuleType | null>
> = {
  home: null,
  'booking-form': 'BOOKING_CTA',
  'lead-form': 'LEAD_FORM',
  'service-list': 'SERVICE_LIST',
  gallery: 'GALLERY',
  testimonials: 'TESTIMONIALS',
  about: 'ABOUT',
  contact: 'CONTACT',
};

// The module that must be ENABLED for the header button to be valid. A different question from the
// map above: `booking-form` leads to the BOOKING_CTA section (so that map names it for the feature
// gate), yet the header button to it is valid with BOOKING_CTA off, so it needs no module here.
// Merging the two would make the backend start requiring BOOKING_CTA.
export const NAVIGATION_CTA_REQUIRED_MODULE: Readonly<
  Record<NavigationCtaTarget, HotsiteModuleType | null>
> = {
  'booking-form': null,
  'lead-form': 'LEAD_FORM',
};

export interface ContentBlockCommon {
  align?: 'left' | 'center' | 'right';
  eyebrow?: string;
  title: string;
  /** Restricted Markdown (paragraphs, emphasis, lists, links) — never HTML. */
  body?: string;
  cta?: ContentBlockCta;
}

export interface ContentBlockTrustGridData extends ContentBlockCommon {
  variant: 'trust-grid';
  appearance?: 'rule' | 'tiles';
  items: { label: string; description?: string }[];
}

export interface ContentBlockProcessStepsData extends ContentBlockCommon {
  variant: 'process-steps';
  appearance?: 'plain' | 'ruled';
  items: { title: string; body: string; label?: string }[];
}

export interface ContentBlockCollageCalloutData extends ContentBlockCommon {
  variant: 'collage-callout';
  /** An empty `alt` means the image is decorative. */
  images: { url: string; alt?: string }[];
}

export interface ContentBlockTechnicalCalloutData extends ContentBlockCommon {
  variant: 'technical-callout';
  facts?: { value: string; label: string }[];
  factsPlacement?: 'side' | 'kicker';
}

export interface ContentBlockImageStatementData extends ContentBlockCommon {
  variant: 'image-statement';
}

export interface ContentBlockImmersiveStatementData extends ContentBlockCommon {
  variant: 'immersive-statement';
}

export type ContentBlockModuleData =
  | ContentBlockTrustGridData
  | ContentBlockProcessStepsData
  | ContentBlockCollageCalloutData
  | ContentBlockTechnicalCalloutData
  | ContentBlockImageStatementData
  | ContentBlockImmersiveStatementData;

// ─── Section presentation (sibling of `data` on a module entry) ──────────────

export type HotsiteSectionSurface = 'background' | 'secondary' | 'primary' | 'custom';
export type HotsiteSectionContentWidth = 'narrow' | 'standard' | 'wide' | 'full';
export type HotsiteSectionMinHeight = 'auto' | 'sm' | 'md' | 'lg' | 'viewport';
export type HotsiteSectionPadding = 'none' | 'compact' | 'comfortable' | 'spacious';
export type HotsiteOverlayDirection = 'to-right' | 'to-left' | 'to-bottom' | 'to-top';

export type HotsiteSectionOverlay =
  | { type: 'none' }
  | { type: 'solid'; color: string; opacity: number }
  | {
      type: 'linear-gradient';
      direction: HotsiteOverlayDirection;
      fromColor: string;
      fromOpacity: number;
      toColor: string;
      toOpacity: number;
    };

export interface HotsiteSectionBackground {
  imageUrl: string | null;
  position?: HorizontalPosition;
}

/**
 * Optional semantic presentation of a module's full-width section. Omitted fields resolve to the
 * current renderer defaults, so a module without it renders exactly as it did before it existed.
 */
export interface HotsiteModulePresentation {
  surface?: HotsiteSectionSurface;
  /** Required when `surface` is 'custom', rejected otherwise. Strict #RRGGBB. */
  customColor?: string;
  contentWidth?: HotsiteSectionContentWidth;
  minHeight?: HotsiteSectionMinHeight;
  padding?: HotsiteSectionPadding;
  background?: HotsiteSectionBackground;
  overlay?: HotsiteSectionOverlay;
}

// The controlled font registry: the keys a manifest may store in branding.headingFontFamily /
// bodyFontFamily. apps/web preloads exactly these through next/font (font-config.ts, whose spec
// pins the two lists together) and @ikaro/validation rejects anything else at the request boundary.
// A new font is added here AND in font-config.ts — never as a free-form string in a manifest.
export const HOTSITE_FONT_FAMILIES = [
  'Inter',
  'Poppins',
  'Playfair Display',
  'Montserrat',
  'Raleway',
  'Oswald',
  'Lato',
  'Roboto',
  'Manrope',
  'DM Sans',
] as const;

export type HotsiteFontFamily = (typeof HOTSITE_FONT_FAMILIES)[number];

// What HotsiteConfig.create() stores for a brand-new tenant. It is not a registry key — the
// renderer falls back to Inter for it — but it is already persisted for every tenant that has not
// picked a font, and the editor sends the whole branding back on save, so it must stay accepted.
export const HOTSITE_LEGACY_DEFAULT_FONT_FAMILY = 'Inter, sans-serif';

// ─── BFF response types ───────────────────────────────────────────────────────

export interface HotsiteModuleResponse {
  type: HotsiteModuleType;
  enabled: boolean;
  data: Record<string, unknown>;
  presentation?: HotsiteModulePresentation;
}

export interface HotsiteBrandingResponse {
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  headingFontFamily: string;
  bodyFontFamily: string;
  logoUrl: string;
  borderRadius: 'sharp' | 'rounded' | 'pill' | 'soft';
  buttonRadius?: 'sharp' | 'rounded' | 'pill';
  headingWeight?: 400 | 500 | 600 | 700 | 800 | 900;
  headingTransform?: 'none' | 'uppercase';
  buttonStyle: 'filled' | 'outline' | 'ghost';
  spacing: 'compact' | 'comfortable' | 'spacious';
  shadowStyle: 'none' | 'subtle' | 'strong';
  buttonBackgroundColor?: string;
  buttonTextColor?: string;
  // Visual rhythm
  heroBgStyle?: 'primary' | 'background';
  alternateSectionBg?: boolean;
  dividerStyle?: 'none' | 'gradient' | 'solid';
  // Brand identity (used by brand-card rightPanel in hero/booking-cta)
  brandName?: string;
  brandTagline?: string;
}

export interface HotsiteSeoResponse {
  title: string | null;
  description: string | null;
  ogImageUrl: string;
}

export interface HotsiteResponse {
  branding: HotsiteBrandingResponse;
  layout: HotsiteModuleResponse[];
  seo: HotsiteSeoResponse;
  isPublished: boolean;
}

export interface HotsiteBusinessInfoAddress {
  street: string;
  number: string;
  complement?: string;
  neighborhood?: string;
  city: string;
  state: string;
  zipCode: string;
}

export interface HotsiteBusinessInfoSocialLinks {
  whatsapp: string | null;
  instagram: string | null;
  facebook: string | null;
}

export interface HotsiteBusinessInfoResponse {
  phone: string | null;
  email: string | null;
  address: HotsiteBusinessInfoAddress | null;
  socialLinks: HotsiteBusinessInfoSocialLinks | null;
}

export interface HotsiteAddressSpec {
  postalLabel: string;
  postalPlaceholder: string;
  stateLabel: string;
  requireNeighborhood: boolean;
  neighborhoodLabel: string | null;
  streetLabel: string;
  numberLabel: string;
  complementLabel: string;
  cityLabel: string;
  lookupService: 'viacep' | 'none';
}

export interface HotsiteLocalizationResponse {
  language: string;
  currency: string;
  timezone: string;
  phonePrefix: string;
  dateFormat: string;
  timeFormat: '24h' | '12h';
  numberFormat: string;
  firstDayOfWeek: 0 | 1;
  address: HotsiteAddressSpec;
}

export interface HotsiteBookingSettingsResponse {
  maxBookingAdvanceDays: number;
}

export interface HotsiteManifestResponse extends HotsiteResponse {
  tenant: TenantInfoResponse;
  business: HotsiteBusinessInfoResponse;
  localization: HotsiteLocalizationResponse;
  // Optional, not required: this is a shared @ikaro/types response contract — a required field
  // added here would be a breaking change for any producer/consumer/cached response still on the
  // prior shape (see .coderabbit.yaml's packages/** path instructions).
  booking?: HotsiteBookingSettingsResponse;
  /**
   * The features the hotsite has a surface for (a module, a page, a link) that the tenant does not
   * hold; the page shows none of them. Absent or empty means every one is available, so a producer
   * or a cached response on the prior shape changes nothing, and a failed access lookup fails open.
   */
  unavailableFeatures?: FeatureKey[];
}

export interface HotsiteAdminContentResponse extends HotsiteResponse {
  updatedAt: string;
  /** Whether the calling tenant is the platform owner: the editor offers OWNER_ONLY_HOTSITE_MODULE_TYPES only then. */
  isPlatformOwner: boolean;
}

export interface PublishHotsiteResponse {
  isPublished: boolean;
}

export interface UnpublishHotsiteResponse {
  isPublished: boolean;
}

// Groups an uploaded hotsite asset by what it's for; also encoded into the staging path so
// promotion can rebuild the permanent path without a second lookup. The one closed list: the
// backend DTO and the BFF schema build their Zod enum from this tuple (like
// ALLOWED_IMAGE_CONTENT_TYPES), and apps/web (SingleImageUploadField.tsx, tenant-settings.ts) types
// against the derived union — adding a purpose here reaches all four consumers at once.
export const HOTSITE_IMAGE_PURPOSES = [
  'branding',
  'hero',
  'gallery',
  'about',
  'booking-cta',
  'testimonials',
  'seo-og-image',
  'lead-form',
  'content-block',
  'section-background',
  'service-profile',
] as const;

export type HotsiteImagePurpose = (typeof HOTSITE_IMAGE_PURPOSES)[number];

export interface GenerateHotsiteImageSignedUrlResponse {
  signedUrl: string;
  filePath: string;
  expiresAt: string;
}

export interface GenerateHotsiteImageReadSignedUrlResponse {
  signedUrl: string;
  expiresAt: string;
}

export interface FeatureBookingPhotoResponse {
  filePath: string;
  url: string;
  photoType: 'before' | 'after';
}

// ─── Public service list (consumed by SERVICE_LIST module + future hotsite modules) ──

// Public counterpart of ResourceRequirementItem — never carries resourcePoolIds (which resources a
// tenant restricts a requirement to is not a public fact; see HotsiteServiceResourceOptionsResponse
// for what a customer may actually pick). The id and the tenant-entered label (null when none) say
// which requirement a pick or a recap line is about when a service holds several of one type.
export interface HotsiteServiceResourceRequirement {
  requirementId: string;
  label: string | null;
  type: ResourceType;
  selectionMode: ResourceRequirementSelectionMode;
  requiredQuantity: number;
}

export interface HotsiteServiceLeg {
  legIndex: number;
  name: string;
  durationMinutes: number;
  resourceRequirements: HotsiteServiceResourceRequirement[];
  transitionGapAfterMinutes: number;
}

// The subset of the service's booking policy the booking flow reads — no raw override, approval,
// hold or class-slot fields. The effective booking window is the service's own override already
// clamped to the tenant window, so the page never recomputes it. `availabilityAlertEligible` is the
// one availability-alert field: the calendar step reads it to decide whether to offer "Avise-me
// quando abrir" (M23-S31).
export interface HotsiteServiceBookingPolicy {
  effectiveMinBookingAdvanceHours: number;
  effectiveMaxBookingAdvanceDays: number;
  durationPolicy: ServiceDurationPolicy;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  durationIncrementMinutes: number | null;
  pricingPolicy: ServicePricingPolicy;
  pricingIncrementMinutes: number | null;
  pricePerIncrementAmount: number | null;
  minimumChargeAmount: number | null;
  recurrenceEligible: boolean;
  recurringHorizonDays: number | null;
  availabilityAlertEligible: boolean;
}

export interface HotsiteServiceResponse {
  id: string;
  name: string;
  description: string | null;
  price: Money;
  durationMinutes: number;
  loyaltyPointsValue: number;
  requiresPickupAddress: boolean;
  isActive: boolean;
  createdAt: string;
  bookingModel: ServiceBookingModel;
  resourceRequirements: HotsiteServiceResourceRequirement[];
  legs: HotsiteServiceLeg[] | null;
  bookingPolicy: HotsiteServiceBookingPolicy;
  // TD56-S03 — the address segment of the service's public page, non-null only while the page is
  // published (an unpublished service exposes nothing, so a "Ver detalhes" card can never dead-end).
  publicSlug: string | null;
}

// GET /public/services/by-slug/:publicSlug (UC-109) — profile-facing fields only, never the booking
// configuration. A page that is unpublished, or whose service is inactive, answers 404.
export interface HotsiteServiceDetailResponse {
  id: string;
  name: string;
  description: string | null;
  price: Money;
  durationMinutes: number;
  loyaltyPointsValue: number;
  // CUSTOMER_SELECTED: the length and price are chosen while booking, so the page shows neither.
  durationPolicy: ServiceDurationPolicy;
  publicSlug: string;
  profile: ServicePublicProfileItem;
}

export interface HotsiteServiceListResponse {
  items: HotsiteServiceResponse[];
}

// GET /public/services/:id/resource-options — the CUSTOMER_CHOICE requirements of a service and
// the active resources a customer may pick for each (id and name only).
export interface HotsiteServiceResourceOption {
  resourceId: string;
  name: string;
}

export interface HotsiteServiceResourceOptionsRequirement {
  // The requirement's id and its tenant-entered label (null when none): what a pick names (TD72).
  requirementId: string;
  label: string | null;
  serviceId: string;
  legIndex: number | null;
  resourceType: ResourceType;
  selectionMode: 'CUSTOMER_CHOICE';
  requiredQuantity: number;
  options: HotsiteServiceResourceOption[];
}

export interface HotsiteServiceResourceOptionsResponse {
  requirements: HotsiteServiceResourceOptionsRequirement[];
}

// GET /public/services/:id/quote — what booking creation would persist for the chosen duration.
export interface HotsiteServiceQuoteResponse {
  durationMinutes: number;
  price: MoneyAmount;
}

// ─── Published hotsites listing (sitemap.xml — M12-S09) ───────────────────────

export interface HotsiteSitemapEntryResponse {
  slug: string;
  updatedAt: string;
}

export interface HotsiteSitemapEntryListResponse {
  items: HotsiteSitemapEntryResponse[];
}

// ─── Chatbot widget (Public — UC-033, UC-034, M19-S09) ─────────────────────────

export interface HotsiteChatbotStatusResponse {
  available: boolean;
}

export interface HotsiteChatbotMessageResponse {
  sessionId: string;
  reply: string;
}

// ─── Lead Form widget (Public — UC-038, UC-039, UC-040, M20-S05) ───────────────

export interface HotsiteLeadFormConfigResponse {
  audienceMode: LeadFormAudienceMode;
  questions: LeadFormQuestion[];
}

export interface HotsiteLeadFormAnswerRequest {
  questionId: string;
  value: string | string[];
}

export interface HotsiteLeadFormSubmissionResponse {
  submissionId: string;
}

// ─── Template catalogue (Manager — TD56-S04) ──────────────────────────────────

// The one closed list of catalogue template ids. @ikaro/hotsite-templates' catalogue list must
// equal it (a package test pins that), and the web keys its picker names/descriptions by id.
export const HOTSITE_TEMPLATE_IDS = [
  'beloauto',
  'casa47',
  'mimo-pet',
  'origem',
  'clinica-lume',
  'lume-studio',
] as const;
export type HotsiteTemplateId = (typeof HOTSITE_TEMPLATE_IDS)[number];

// Where every catalogue image lives in the public bucket: platform-owned, shared by all tenants,
// immutable and versioned (`<prefix><templateId>/v<n>/<file>`). A stored image path outside this
// prefix and a tenant's own `tenants/<id>/` prefix is never a catalogue asset.
export const HOTSITE_TEMPLATE_ASSET_PREFIX = 'shared/hotsite-templates/';

// Closed set of capability tokens a template definition can derive from its enabled modules and
// variants; the Story 5 gallery renders localized chips from an exhaustive map of it and never
// prints a raw token. The exact derivation lives in @ikaro/hotsite-templates (pinned per template).
export const HOTSITE_TEMPLATE_CAPABILITIES = [
  'navigation',
  'split-hero',
  'immersive-hero',
  'feature-card-services',
  'numbered-services',
  'trust-grid',
  'process-steps',
  'collage',
  'image-statement',
  'immersive-statement',
  'technical-callout',
  'editorial-quote',
  'icon-card-contact',
  'lead-form',
  'chatbot',
] as const;
export type HotsiteTemplateCapability = (typeof HOTSITE_TEMPLATE_CAPABILITIES)[number];

export interface HotsiteTemplateSummaryResponse {
  id: HotsiteTemplateId;
  version: number;
  thumbnailUrl: string;
  capabilities: HotsiteTemplateCapability[];
}

// The editable part of the hotsite draft. Applying a template is a pure function of this value,
// so it carries neither isPublished nor updatedAt (the editor keeps those from its own draft).
export type HotsiteTemplateDraftContent = Pick<
  HotsiteAdminContentResponse,
  'branding' | 'layout' | 'seo'
>;

export interface ApplyHotsiteTemplateRequest {
  content: HotsiteTemplateDraftContent;
}

export interface ApplyHotsiteTemplateResponse {
  content: HotsiteTemplateDraftContent;
  appliedTemplate: { id: HotsiteTemplateId; version: number };
  appliedSampleTestimonials: boolean;
}
