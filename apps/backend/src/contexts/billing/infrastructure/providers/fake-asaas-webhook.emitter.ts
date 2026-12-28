import { createHash, randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import type { IClock } from '../../../../shared/ports/clock.port';
import { ASAAS_DATE_FORMAT, ASAAS_ZONE, asaasBillingTypeOf } from './asaas-event-normalizer';
import {
  receiptUrlOf,
  type FakeCharge,
  type FakeChargeEvent,
  type FakeWebhookDelivery,
  type FakeWebhookEmitter,
} from './fake-billing.types';

export const FAKE_WEBHOOK_TOKEN = 'fake-asaas-access-token';
/** The fake's own name for a lost dispute: the Asaas event that finalises one is unobserved (G5). */
export const FAKE_CHARGEBACK_LOST_EVENT = 'FAKE_PAYMENT_CHARGEBACK_LOST';

// The shape and the id format are the ones the sandbox run observed (docs/ASAAS_PROVIDER.md § 2,
// check 11, and § 1 item 8): `evt_<32 hex>&<n>` where the hex part repeats for events of one type
// and `n` increases, and a `dateCreated` in São Paulo local time with no offset. The hex part also
// carries a per-instance salt, so a restarted process never reissues an id the inbox already holds.
export class FakeAsaasWebhookEmitter implements FakeWebhookEmitter {
  private sequence = 0;
  private readonly salt = randomUUID();

  constructor(
    private readonly clock: IClock,
    private readonly accessToken: string = FAKE_WEBHOOK_TOKEN,
  ) {}

  supports(kind: FakeChargeEvent['kind']): boolean {
    // Asaas has no event for a dispute the merchant won or for a failed payment attempt.
    return kind !== 'DISPUTE_WON' && kind !== 'PAYMENT_FAILED';
  }

  /** Pix emits `RECEIVED` only; boleto `CONFIRMED` then `RECEIVED`; a card `CONFIRMED` (`RECEIVED` comes with the settlement). */
  build(event: FakeChargeEvent, charge: FakeCharge): FakeWebhookDelivery[] {
    switch (event.kind) {
      case 'CREATED':
        return [this.deliver('PAYMENT_CREATED', charge, 'PENDING')];
      case 'PAID':
        return [
          ...(event.method === 'PIX'
            ? []
            : [this.deliver('PAYMENT_CONFIRMED', charge, 'CONFIRMED')]),
          ...(event.method === 'CARD'
            ? []
            : [this.deliver('PAYMENT_RECEIVED', charge, 'RECEIVED')]),
        ];
      case 'CARD_SETTLED':
        return [this.deliver('PAYMENT_RECEIVED', charge, 'RECEIVED')];
      case 'OVERDUE':
        return [this.deliver('PAYMENT_OVERDUE', charge, 'OVERDUE')];
      case 'CANCELED':
        return [this.deliver('PAYMENT_DELETED', charge, 'PENDING')];
      case 'REFUNDED':
        return [
          event.full
            ? this.deliver('PAYMENT_REFUNDED', charge, 'REFUNDED')
            : this.deliver('PAYMENT_PARTIALLY_REFUNDED', charge, 'RECEIVED'),
        ];
      case 'DISPUTE_OPENED':
        return [this.deliver('PAYMENT_CHARGEBACK_REQUESTED', charge, 'CHARGEBACK_REQUESTED')];
      case 'CHARGEBACK':
        return [this.deliver(FAKE_CHARGEBACK_LOST_EVENT, charge, 'CHARGEBACK_DONE')];
      case 'DISPUTE_WON':
      case 'PAYMENT_FAILED':
        throw new Error(`Asaas has no ${event.kind} event: the caller checks \`supports\` first`);
    }
  }

  private deliver(eventName: string, charge: FakeCharge, asaasStatus: string): FakeWebhookDelivery {
    this.sequence += 1;
    const body = {
      id: `evt_${this.hexFor(eventName)}&${this.sequence}`,
      event: eventName,
      dateCreated: DateTime.fromJSDate(this.clock.now(), { zone: ASAAS_ZONE }).toFormat(
        ASAAS_DATE_FORMAT,
      ),
      account: { id: 'fake-account', ownerId: 'fake-owner' },
      payment: this.paymentOf(charge, asaasStatus),
    };
    return {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Asaas_Hmlg/3.0',
        'asaas-access-token': this.accessToken,
      },
      delayMs: 0,
    };
  }

  private hexFor(eventName: string): string {
    return createHash('sha256').update(`${this.salt}:${eventName}`).digest('hex').slice(0, 32);
  }

  private paymentOf(charge: FakeCharge, asaasStatus: string): Record<string, unknown> {
    return {
      object: 'payment',
      id: charge.id,
      customer: charge.customerId,
      value: charge.amountMinor / 100,
      billingType: asaasBillingTypeOf(charge.paymentMethod),
      status: asaasStatus,
      dueDate: charge.dueDate,
      externalReference: charge.externalReference,
      invoiceUrl: charge.paymentUrl,
      deleted: charge.state === 'CANCELED',
      paymentDate: charge.paidAt?.toISOString() ?? null,
      transactionReceiptUrl: receiptUrlOf(charge),
    };
  }
}
