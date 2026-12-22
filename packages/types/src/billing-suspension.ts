/**
 * The reasons a subscription is suspended, in one place. The backend (domain, access port,
 * Notification DTO), the BFF's Zod enums and the web's reason map all derive from this list; the
 * database CHECK is the one copy that cannot (an integration spec inserts every member).
 *
 * `SELF_DISCARD`: the manager discarded a never-paid tenant (UC-141); the daily sweep erases it
 * 24 hours after `suspended_at`.
 */
export const BILLING_SUSPENSION_REASONS = [
  'NON_PAYMENT',
  'CANCELED',
  'PAYMENT_REVERSED',
  'OPERATOR',
  'SELF_DISCARD',
] as const;

export type BillingSuspensionReason = (typeof BILLING_SUSPENSION_REASONS)[number];
