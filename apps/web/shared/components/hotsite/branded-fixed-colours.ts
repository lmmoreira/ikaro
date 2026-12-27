/**
 * The colours the branded pages fix on purpose: they do not come from the tenant's branding. Each one
 * is a brand or a safety colour that must read the same on any palette (the WhatsApp green, an amber
 * notice, a white label on a photo, a hairline between two surfaces). They live here, in one place,
 * so a reviewer sees every colour a tenant cannot change, and so the catalog's generated HTML (which
 * forbids a colour literal) can tell a decided colour from a stray one (`inline-style-rule.ts`,
 * `docs/DESIGN_SYSTEM.md` § 15). The feedback box and field message have their own module,
 * `branded-feedback-palette.ts`.
 */
export const BRANDED_FIXED_COLOURS = {
  /** The WhatsApp brand green: the chatbot's "talk to us on WhatsApp" button. */
  whatsappGreen: '#25D366',
  /** The amber notice the chatbot shows when a conversation was interrupted (surface and text). */
  interruptedNoticeSurface: '#fef3c7',
  interruptedNoticeText: '#92400e',
  /** The before/after label on a gallery photo: white over the tenant's primary colour. */
  galleryBadgeText: '#ffffff',
  /** The close button of the gallery lightbox, over a dark scrim. */
  galleryCloseButtonSurface: 'rgba(255,255,255,0.9)',
  /** The hairline around a contact card's icon, neutral on any card colour. */
  contactIconBorder: '1px solid rgba(128,128,128,0.25)',
  /**
   * The shadow of the selected day in the public booking date strip: a fixed blue on every tenant,
   * not derived from the tenant's primary colour. Kept as it was (changing it moves hotsite pixels);
   * deriving it from `--ba-primary` is an open question for the owner (TD78 Story 10).
   */
  selectedDayShadow: '0 1px 2px rgba(37, 99, 235, 0.18)',
} as const;
