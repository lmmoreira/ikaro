import { Type } from '@nestjs/common';
import { BillingAccountEntity } from './infrastructure/entities/billing-account.entity';
import { ChargeLineEntity } from './infrastructure/entities/charge-line.entity';
import { ChargeEntity } from './infrastructure/entities/charge.entity';
import { ProviderEventEntity } from './infrastructure/entities/provider-event.entity';
import { FeaturePriceVersionEntity } from './infrastructure/entities/feature-price-version.entity';
import { FeaturePriceEntity } from './infrastructure/entities/feature-price.entity';
import { SubscriptionItemEntity } from './infrastructure/entities/subscription-item.entity';
import { SubscriptionEntity } from './infrastructure/entities/subscription.entity';
import { SignupRegistrationEntity } from './infrastructure/entities/signup-registration.entity';
import { ProviderHealthEntity } from './infrastructure/entities/provider-health.entity';
import { billingOperatorPersistence } from './billing-operator-persistence.module-providers';

// Every entity `BillingModule` registers with `TypeOrmModule.forFeature`. Split out of
// `billing.module.ts` to keep that file under the lint file-length cap, the way
// `billingOperatorPersistence` is.
export const billingEntities: Type<unknown>[] = [
  FeaturePriceEntity,
  FeaturePriceVersionEntity,
  SubscriptionEntity,
  SubscriptionItemEntity,
  BillingAccountEntity,
  SignupRegistrationEntity,
  ...billingOperatorPersistence.entities,
  ChargeEntity,
  ChargeLineEntity,
  ProviderEventEntity,
  ProviderHealthEntity,
];
