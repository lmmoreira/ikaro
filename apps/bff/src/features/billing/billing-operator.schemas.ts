import {
  CHATBOT_TIERS,
  FEATURE_KEYS,
  OperatorAccountsQuerySchema,
  OwnerDeleteTenantSchema,
  OwnerExtendGraceSchema,
  OwnerOperatorActionSchema,
  OwnerSetExemptSchema,
  PlanSelectionItemSchema,
} from '@ikaro/validation';
import { BILLING_SUSPENSION_REASONS } from '@ikaro/types';
import { z } from 'zod';
import { FEATURE_KEY, MINOR, TIER } from './billing.schemas';

// The owner's "Somente Ikaro" routes (M26-S42, UC-111 / UC-112 / UC-137).
//
// REQUESTS check the SHAPE only (a missing or mistyped field is a 400 here, before any hop). The
// rules (reason length, grace bounds, percent range, notice days, the preview hash) belong to the
// backend, which repeats the same bodies and answers its typed errors; this layer forwards them.
// No body carries `operator`: the backend takes the audit actor from the signed-in session, and
// zod strips any `operator` a caller sends.

const REASON = z.string().trim().min(1).max(500);
const CYCLE = z.enum(['MONTHLY', 'ANNUAL']);
const CALENDAR_DAY = z.iso.date();

export const OperatorActionBodySchema = OwnerOperatorActionSchema;
export const OperatorGraceBodySchema = OwnerExtendGraceSchema;
export const OperatorExemptBodySchema = OwnerSetExemptSchema;
export const OperatorDeleteBodySchema = OwnerDeleteTenantSchema;
export type OperatorActionBody = z.infer<typeof OperatorActionBodySchema>;
export type OperatorDeleteBody = z.infer<typeof OperatorDeleteBodySchema>;
export type OperatorGraceBody = z.infer<typeof OperatorGraceBodySchema>;
export type OperatorExemptBody = z.infer<typeof OperatorExemptBodySchema>;

export { OperatorAccountsQuerySchema };
export type OperatorAccountsQuery = z.infer<typeof OperatorAccountsQuerySchema>;

export const OperatorPricesQuerySchema = z.object({ countryCode: z.string().trim().length(2) });
export type OperatorPricesQuery = z.infer<typeof OperatorPricesQuerySchema>;

export const OperatorDryRunQuerySchema = z.object({
  dryRun: z.enum(['true', 'false']).optional(),
});
export type OperatorDryRunQuery = z.infer<typeof OperatorDryRunQuerySchema>;

const PricePathFields = {
  countryCode: z.string().trim().length(2),
  cycle: CYCLE,
};

// A body with `selectable: false` hides an existing price; anything else creates one.
export const OperatorPutPriceBodySchema = z.union([
  PlanSelectionItemSchema.and(
    z.object({ ...PricePathFields, selectable: z.literal(false), reason: REASON }),
  ),
  PlanSelectionItemSchema.and(
    z.object({
      ...PricePathFields,
      amountMinor: z.number().int().min(1),
      currency: z.string().trim().length(3),
      reason: REASON,
    }),
  ),
]);
export type OperatorPutPriceBody = z.infer<typeof OperatorPutPriceBodySchema>;

export const OperatorAdjustBodySchema = z.object({
  countryCode: z.string().trim().length(2),
  percent: z.number(),
  roundToMinor: z.number().int().min(1).optional(),
  effectiveFrom: CALENDAR_DAY,
  cycles: z.array(CYCLE).min(1).optional(),
  exclude: z.array(PlanSelectionItemSchema).optional(),
  expectedPreviewHash: z.string().optional(),
  reason: REASON,
});
export type OperatorAdjustBody = z.infer<typeof OperatorAdjustBodySchema>;

export const OperatorScheduleBodySchema = z.object({
  amountMinor: z.number().int().min(1),
  effectiveFrom: CALENDAR_DAY,
  reason: REASON,
});
export type OperatorScheduleBody = z.infer<typeof OperatorScheduleBodySchema>;

export const OperatorPricePathSchema = PlanSelectionItemSchema.and(
  z.object({ countryCode: z.string().trim().length(2) }),
);
export type OperatorPricePath = z.infer<typeof OperatorPricePathSchema>;

// ── RESPONSES, parsed at the BFF boundary: every object is declared field by field, so nothing the
// backend adds later (a provider reference, a payment URL) can reach the web by accident.

const STATUS = z.enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED']);
const SUSPENSION_REASON = z.enum(BILLING_SUSPENSION_REASONS);

export const BackendOperatorContextSchema = z.object({ isPlatformOwner: z.boolean() });

const ChargeFactSchema = z.object({
  id: z.string(),
  kind: z.enum(['PERIOD', 'RECOVERY']),
  status: z.enum(['PENDING', 'PAID', 'OVERDUE', 'FAILED', 'CANCELED', 'REFUNDED', 'CHARGEBACK']),
  amountMinor: MINOR,
  currency: z.string(),
  dueDate: z.string(),
});

const PurgeJobSchema = z.object({
  id: z.string(),
  status: z.enum(['REQUESTED', 'IN_PROGRESS', 'FAILED', 'COMPLETED']),
  reason: z.string(),
  requestedAt: z.string(),
  completedParticipants: z.number().int(),
  totalParticipants: z.number().int(),
  steps: z.array(z.object({ participant: z.string(), completedAt: z.string() })),
  failedParticipant: z.string().optional(),
  failureCode: z.string().optional(),
  failureConstraint: z.string().optional(),
  stalled: z.boolean(),
  providerIncomplete: z.boolean(),
});

export const BackendOperatorAccountsSchema = z.object({
  items: z.array(
    z.object({
      tenantId: z.string(),
      name: z.string().nullable(),
      slug: z.string().nullable(),
      status: STATUS,
      suspensionReason: SUSPENSION_REASON.nullable(),
      exempt: z.boolean(),
      trialEndsAt: z.string().nullable(),
      graceUntil: z.string().nullable(),
      pastDueSince: z.string().nullable(),
      suspendedAt: z.string().nullable(),
      hasEverPaid: z.boolean(),
      overdueDays: z.number().int().nullable(),
      lastCharge: ChargeFactSchema.nullable(),
      openRecovery: ChargeFactSchema.nullable(),
      // Defaults so a backend rolled back to the version before these fields (a per-service rollback)
      // still answers a page the BFF can parse: no purge job, and no delete offered.
      purgeJob: PurgeJobSchema.nullable().default(null),
      canDelete: z.boolean().default(false),
      deleteAvailableAt: z.string().nullable().default(null),
      providerCancellationPending: z.boolean().default(false),
    }),
  ),
  pagination: z.object({
    limit: z.number().int(),
    offset: z.number().int(),
    total: z.number().int(),
    hasMore: z.boolean(),
  }),
});

export const BackendOperatorPurgeRequestedSchema = z.object({
  purgeJobId: z.string(),
  status: z.literal('REQUESTED'),
});

export const BackendOperatorPurgeRetrySchema = z.object({
  purgeJobId: z.string(),
  phase: z.enum(['REQUESTED', 'ROOT']),
});

export const BackendOperatorStateSchema = z.object({
  status: STATUS,
  suspensionReason: SUSPENSION_REASON.nullable(),
  exempt: z.boolean(),
  graceUntil: z.string().nullable(),
});

export const BackendOperatorPricesSchema = z.object({
  countryCode: z.string(),
  currency: z.string(),
  items: z.array(
    z.object({
      featureKey: FEATURE_KEY,
      tier: TIER,
      cycle: CYCLE,
      currency: z.string(),
      amountMinor: MINOR.nullable(),
      selectable: z.boolean(),
      upcoming: z
        .object({
          amountMinor: MINOR,
          effectiveFrom: z.string(),
          announcedAt: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
});

export const BackendOperatorPutPriceSchema = z.union([
  z.object({ priceId: z.string(), versionId: z.string() }),
  z.object({ priceId: z.string(), selectable: z.literal(false) }),
]);

export const BackendOperatorAdjustPreviewSchema = z.object({
  batchPreview: z.array(
    z.object({
      featureKey: z.enum(FEATURE_KEYS),
      tier: z.enum(['STANDARD', ...CHATBOT_TIERS]),
      cycle: z.string(),
      oldAmountMinor: MINOR,
      newAmountMinor: MINOR,
    }),
  ),
  unchanged: z.array(
    z.object({
      featureKey: z.enum(FEATURE_KEYS),
      tier: z.enum(['STANDARD', ...CHATBOT_TIERS]),
      cycle: z.string(),
      amountMinor: MINOR,
    }),
  ),
  affectedTenants: z.number().int(),
  sampleTenantTotals: z.array(
    z.object({ tenantId: z.string(), oldTotalMinor: MINOR, newTotalMinor: MINOR }),
  ),
  minNoticeDays: z.number().int(),
  effectiveFrom: z.string(),
  previewHash: z.string(),
});

export const BackendOperatorAdjustAppliedSchema = z.object({
  batchId: z.string(),
  versions: z.number().int(),
  affectedTenants: z.number().int(),
  announced: z.literal(true),
});

export const BackendOperatorSchedulePreviewSchema = z.object({
  affectedTenants: z.number().int(),
  currency: z.string(),
  oldAmountMinor: MINOR,
  newAmountMinor: MINOR,
  minNoticeDays: z.number().int(),
  effectiveFrom: z.string(),
});

export const BackendOperatorScheduleAppliedSchema = z.object({
  versionId: z.string(),
  affectedTenants: z.number().int(),
  announced: z.literal(true),
});
