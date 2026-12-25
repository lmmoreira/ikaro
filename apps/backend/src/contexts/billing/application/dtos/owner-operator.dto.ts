import {
  AdjustFeaturePricesSchema,
  ScheduleFeaturePriceVersionSchema,
} from './feature-price-admin.dto';
import {
  OwnerDeleteTenantSchema,
  OwnerExtendGraceSchema,
  OwnerOperatorActionSchema,
  OwnerSetExemptSchema,
} from '@ikaro/validation';
import { z } from 'zod';
import { CountryCodeSchema } from '../../../../shared/schemas/country-code.schema';

// The owner's dashboard routes (M26-S42, UC-111 / UC-112 / UC-137): the key-guarded bodies of the
// same use cases, minus `operator`. The audit actor is never a request field: the controller sets
// it from the signed-in manager's `RequestContext.actorId`, and a body that still carries one has it
// stripped by these schemas (an object schema drops unknown keys).
export { OwnerOperatorActionSchema };
export type OwnerOperatorActionDto = z.infer<typeof OwnerOperatorActionSchema>;

export { OwnerDeleteTenantSchema };
export type OwnerDeleteTenantDto = z.infer<typeof OwnerDeleteTenantSchema>;

export { OwnerExtendGraceSchema };
export type OwnerExtendGraceDto = z.infer<typeof OwnerExtendGraceSchema>;

export { OwnerSetExemptSchema };
export type OwnerSetExemptDto = z.infer<typeof OwnerSetExemptSchema>;

export const OwnerAdjustFeaturePricesSchema = AdjustFeaturePricesSchema.omit({ operator: true });
export type OwnerAdjustFeaturePricesDto = z.infer<typeof OwnerAdjustFeaturePricesSchema>;

export const OwnerScheduleFeaturePriceVersionSchema = ScheduleFeaturePriceVersionSchema.omit({
  operator: true,
});
export type OwnerScheduleFeaturePriceVersionDto = z.infer<
  typeof OwnerScheduleFeaturePriceVersionSchema
>;

// The price list of one country (`GET /billing/operator/prices?countryCode=`).
export const ListPricesQuerySchema = z.object({ countryCode: CountryCodeSchema });
