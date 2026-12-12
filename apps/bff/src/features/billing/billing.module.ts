import { Module } from '@nestjs/common';
import { BackendHttpModule } from '../../shared/http/backend-http.module';
import { BillingController } from './billing.controller';
import { BillingOperatorController } from './billing-operator.controller';
import { BillingPublicController } from './billing.public.controller';
import { BillingWebhookPublicController } from './billing.webhook.public.controller';

@Module({
  imports: [BackendHttpModule],
  controllers: [
    BillingController,
    BillingOperatorController,
    BillingPublicController,
    BillingWebhookPublicController,
  ],
})
export class BillingModule {}
