import { z } from 'zod';
import { PlanSelectionItemSchema } from '@ikaro/validation';
import { CountryCodeSchema } from '../../../../shared/schemas/country-code.schema';
import { OPERATOR_NAME_MAX_LENGTH, OPERATOR_REASON_MAX_LENGTH } from './operator-billing.dto';

// The operator's price routes (M26-S38, UC-112). Every body carries `operator` and `reason` with the
// bounds of the other operator routes; `operator` is stored as `feature_price_versions.created_by`.
// The cycles a request may name: `ANNUAL` is parsed so the use case can answer it with the typed
// `422 BILLING_CYCLE_NOT_AVAILABLE` (A3) instead of an untyped `400`, until slice H sells it.
export const PRICE_CYCLE_VALUES = ['MONTHLY', 'ANNUAL'] as const;

const operatorFields = {
  operator: z.string().trim().min(1).max(OPERATOR_NAME_MAX_LENGTH),
  reason: z.string().trim().min(1).max(OPERATOR_REASON_MAX_LENGTH),
};

// The latest date a price change can take effect: far past any real notice, and short of the
// calendar's own limit so the first affected period of a tenant is always a representable date.
export const MAX_PRICE_EFFECTIVE_DATE = '2100-12-31';
const effectiveFromField = z.iso.date().refine((date) => date <= MAX_PRICE_EFFECTIVE_DATE, {
  message: `effectiveFrom must not be after ${MAX_PRICE_EFFECTIVE_DATE}`,
});
const amountMinorField = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

// Percent is held in basis points, so it keeps at most two decimals; the bounds are the contract's.
export const PRICE_PERCENT_MIN_EXCLUSIVE = -90;
export const PRICE_PERCENT_MAX = 100;
export const PRICE_ROUND_TO_MINOR_MAX = 1_000_000;

const percentField = z
  .number()
  .gt(PRICE_PERCENT_MIN_EXCLUSIVE)
  .max(PRICE_PERCENT_MAX)
  .refine((value) => value !== 0, { message: 'percent must not be zero' })
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: 'percent allows at most 2 decimals',
  });

const createFeaturePriceFields = {
  countryCode: CountryCodeSchema,
  cycle: z.enum(PRICE_CYCLE_VALUES),
  amountMinor: amountMinorField,
  currency: z.string().trim().length(3).toUpperCase(),
};
const hideFeaturePriceFields = {
  countryCode: CountryCodeSchema,
  cycle: z.enum(PRICE_CYCLE_VALUES),
  selectable: z.literal(false),
};

/** `PUT /internal/billing/feature-prices`, create shape: a new price with its first amount. */
const CreateFeaturePriceBodySchema = PlanSelectionItemSchema.and(
  z.object({ ...createFeaturePriceFields, ...operatorFields }),
);

/** `PUT /internal/billing/feature-prices`, hide shape: `selectable: false` on an existing price. */
const HideFeaturePriceBodySchema = PlanSelectionItemSchema.and(
  z.object({ ...hideFeaturePriceFields, ...operatorFields }),
);

/** The owner's dashboard bodies (M26-S42): the same two shapes without `operator`, which the controller sets. */
export const OwnerCreateFeaturePriceBodySchema = PlanSelectionItemSchema.and(
  z.object({ ...createFeaturePriceFields, reason: operatorFields.reason }),
);
export const OwnerHideFeaturePriceBodySchema = PlanSelectionItemSchema.and(
  z.object({ ...hideFeaturePriceFields, reason: operatorFields.reason }),
);

// A body with `selectable` is a hide; anything else is a create (so a malformed create reports its
// own missing fields, not a hide's).
export const PutFeaturePriceSchema = z.union([
  HideFeaturePriceBodySchema,
  CreateFeaturePriceBodySchema,
]);
export type PutFeaturePriceDto = z.infer<typeof PutFeaturePriceSchema>;

export const OwnerPutFeaturePriceSchema = z.union([
  OwnerHideFeaturePriceBodySchema,
  OwnerCreateFeaturePriceBodySchema,
]);
export type OwnerPutFeaturePriceDto = z.infer<typeof OwnerPutFeaturePriceSchema>;

export const AdjustFeaturePricesSchema = z.object({
  countryCode: CountryCodeSchema,
  percent: percentField,
  roundToMinor: z.number().int().min(1).max(PRICE_ROUND_TO_MINOR_MAX).default(1),
  effectiveFrom: effectiveFromField,
  cycles: z.array(z.enum(PRICE_CYCLE_VALUES)).min(1).max(PRICE_CYCLE_VALUES.length).optional(),
  exclude: z.array(PlanSelectionItemSchema).max(20).optional(),
  // Required to apply (the dry run's `previewHash`); the controller refuses its absence on an apply.
  expectedPreviewHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  ...operatorFields,
});
export type AdjustFeaturePricesDto = z.infer<typeof AdjustFeaturePricesSchema>;

export const ScheduleFeaturePriceVersionSchema = z.object({
  amountMinor: amountMinorField,
  effectiveFrom: effectiveFromField,
  ...operatorFields,
});
export type ScheduleFeaturePriceVersionDto = z.infer<typeof ScheduleFeaturePriceVersionSchema>;

/** The path of the exact route: `{featureKey}/{countryCode}/{tier}` (the tier is checked against the feature). */
export const FeaturePricePathSchema = PlanSelectionItemSchema.and(
  z.object({ countryCode: CountryCodeSchema }),
);
export type FeaturePricePathDto = z.infer<typeof FeaturePricePathSchema>;

/** `?dryRun=true` previews and saves nothing; anything else applies. */
export const DryRunQuerySchema = z.object({
  dryRun: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
export type DryRunQueryDto = z.infer<typeof DryRunQuerySchema>;
