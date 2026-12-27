import { backendCall } from './backend';

// `POST /internal/dev/billing/provider/simulate` (UC-138, M26-S13): fires one provider event at the
// fake and hands it, in-process, to the same webhook processor the real route uses, so everything
// behind it runs for real. It works only for a subscription whose profile is a `*_FAKE` one (every
// local and CI tenant). With `tenantId` the tenant's single open charge answers the `PAID_*` and
// `OVERDUE` events and its most recent paid charge the `REFUND_*` and `CHARGEBACK_*` ones.
export type SimulatedEvent =
  | 'PAID_PIX'
  | 'PAID_BOLETO'
  | 'PAID_CARD'
  | 'OVERDUE'
  | 'REFUND_FULL'
  | 'REFUND_PARTIAL'
  | 'CHARGEBACK_OPENED'
  | 'CHARGEBACK_LOST';

export type SimulatedDelivery = 'NORMAL' | 'DUPLICATE' | 'DELAYED' | 'OUT_OF_ORDER';

export interface SimulatedProviderEvent {
  readonly tenantId: string;
  readonly chargeId: string;
  readonly providerChargeId: string;
  readonly event: SimulatedEvent;
}

export interface SimulateInput {
  readonly tenantId: string;
  readonly event: SimulatedEvent;
  readonly delivery?: SimulatedDelivery;
}

export function simulateProviderEvent(input: SimulateInput): Promise<SimulatedProviderEvent> {
  return backendCall<SimulatedProviderEvent>(
    'POST',
    '/internal/dev/billing/provider/simulate',
    'operator',
    { tenantId: input.tenantId, event: input.event, delivery: input.delivery ?? 'NORMAL' },
  );
}

// The Billing cron publishers (`cron-billing.controller.ts`): each only PUBLISHES the trigger, the job
// runs afterwards in the backend, so a caller waits for its effect with `expect.poll`, never with a
// fixed timeout. Behind the internal key only. A job acts on every due tenant, not only the caller's.
export type BillingCron =
  | 'billing-issue-charges'
  | 'billing-status-sweep'
  | 'billing-reconcile'
  | 'billing-self-heal'
  | 'billing-reminders'
  | 'billing-provider-events-purge'
  | 'billing-tenant-purge';

export async function publishBillingCron(cron: BillingCron): Promise<void> {
  await backendCall<{ ok: boolean }>('POST', `/cron/${cron}`, 'internal', {});
}
