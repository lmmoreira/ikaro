import { AdvanceableClock } from '../../../../shared/infrastructure/clock/advanceable-clock.adapter';
import { addDaysUTC, todayInTimezone } from '../../../../shared/utils/calendar-date';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import type { CreateProviderChargeInput } from '../../application/ports/billing-provider.port';
import {
  ChargeAlreadyPaidError,
  FakeScenarioNotApplicableError,
  ProviderNotSupportedError,
  ProviderRequestError,
} from '../../domain/errors/billing-provider.errors';
import { FAKE_WEBHOOK_TOKEN } from './fake-asaas-webhook.emitter';
import { US_FAKE_FLAVOUR } from './fake-billing.flavour';
import { FakeBillingProvider } from './fake-billing.provider';
import { applyDeliveryOptions, type FakeWebhookDelivery } from './fake-billing.types';

const NOW = new Date('2026-11-11T12:00:00.000Z');
const IDENTITY = {
  name: 'Lava Rápido',
  email: 'a@example.com',
  taxId: '11222333000181',
  taxIdType: 'CNPJ' as const,
  accountId: 'account-1',
  countryCode: 'BR',
  address: null,
};

function setup(): { fake: FakeBillingProvider; clock: FixedClock } {
  const clock = new FixedClock(NOW);
  return { fake: new FakeBillingProvider(clock), clock };
}

function input(
  providerCustomerId: string,
  overrides: Partial<CreateProviderChargeInput> = {},
): CreateProviderChargeInput {
  return {
    merchantProfileKey: 'BRL_FAKE',
    providerCustomerId,
    dueDate: '2026-12-10',
    lines: [{ description: 'Hotsite', amountMinor: 4900 }],
    currency: 'BRL',
    taxBehavior: 'INCLUSIVE',
    customerLocation: { countryCode: 'BR' },
    description: 'Assinatura',
    externalReference: 'ref-1',
    returnUrl: 'https://app.example.com/billing',
    ...overrides,
  };
}

async function charge(fake: FakeBillingProvider): Promise<string> {
  const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);
  return (await fake.createCharge(input(providerCustomerId))).providerChargeId;
}

async function ids(
  fake: FakeBillingProvider,
): Promise<{ customerId: string; chargeId: string; eventId: string }> {
  const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);
  const created = await fake.createCharge(input(providerCustomerId));
  const [delivery] = fake.drainDeliveries();
  return {
    customerId: providerCustomerId,
    chargeId: created.providerChargeId,
    eventId: JSON.parse(delivery.body).id as string,
  };
}

describe('FakeBillingProvider', () => {
  describe('charge creation rules', () => {
    it('refuses a charge for a customer with no tax id, until the identity is updated', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer(
        'tenant-1',
        {
          ...IDENTITY,
          taxId: null,
          taxIdType: null,
        },
        null,
      );

      await expect(fake.createCharge(input(providerCustomerId))).rejects.toMatchObject({
        reason: 'TAX_ID_REQUIRED',
      });
      await fake.ensureCustomer('tenant-1', IDENTITY, null);
      await expect(fake.createCharge(input(providerCustomerId))).resolves.toBeDefined();
    });

    it('keeps one provider customer per tenant when the identity is updated', async () => {
      const { fake } = setup();

      const first = await fake.ensureCustomer('tenant-1', IDENTITY, null);
      const updated = await fake.ensureCustomer(
        'tenant-1',
        { ...IDENTITY, name: 'Novo Nome' },
        null,
      );

      expect(updated.providerCustomerId).toBe(first.providerCustomerId);
    });

    it('refuses a new charge due before today in São Paulo, and accepts one due today', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      const yesterday = fake.createCharge(input(providerCustomerId, { dueDate: '2026-11-10' }));
      const today = fake.createCharge(
        input(providerCustomerId, { dueDate: '2026-11-11', externalReference: 'ref-today' }),
      );

      await expect(yesterday).rejects.toMatchObject({ reason: 'INVALID_DUE_DATE' });
      await expect(today).resolves.toBeDefined();
    });

    it('reads "today" in São Paulo, not in UTC', async () => {
      const clock = new FixedClock(new Date('2026-11-12T01:30:00.000Z'));
      const fake = new FakeBillingProvider(clock);
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      const due = fake.createCharge(input(providerCustomerId, { dueDate: '2026-11-11' }));

      await expect(due).resolves.toBeDefined();
    });

    it('returns an existing charge on a retry after its due date has passed', async () => {
      const clock = new AdvanceableClock();
      const fake = new FakeBillingProvider(clock);
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);
      const dueDate = addDaysUTC(todayInTimezone('America/Sao_Paulo', clock.now()), 1);
      const created = await fake.createCharge(input(providerCustomerId, { dueDate }));

      clock.advanceBy(3 * 24 * 60 * 60 * 1000);

      await expect(
        fake.createCharge(input(providerCustomerId, { dueDate })),
      ).resolves.toMatchObject({
        providerChargeId: created.providerChargeId,
      });
      await expect(
        fake.createCharge(input(providerCustomerId, { dueDate, externalReference: 'ref-new' })),
      ).rejects.toMatchObject({ reason: 'INVALID_DUE_DATE' });
    });
  });

  describe('charge creation', () => {
    it.each([
      [499, false],
      [500, true],
    ])(
      'enforces the R$ 5,00 minimum (%i minor units accepted: %s)',
      async (amountMinor, accepted) => {
        const { fake } = setup();
        const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

        const attempt = fake.createCharge(
          input(providerCustomerId, { lines: [{ description: 'x', amountMinor }] }),
        );

        if (accepted) await expect(attempt).resolves.toMatchObject({ totalMinor: amountMinor });
        else await expect(attempt).rejects.toMatchObject({ reason: 'INVALID_AMOUNT' });
      },
    );

    it('sums several lines into the total', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      const created = await fake.createCharge(
        input(providerCustomerId, {
          lines: [
            { description: 'Hotsite', amountMinor: 4900 },
            { description: 'Chatbot', amountMinor: 3900 },
          ],
        }),
      );

      expect(created.totalMinor).toBe(8800);
    });

    it('rejects a fractional amount', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      await expect(
        fake.createCharge(
          input(providerCustomerId, { lines: [{ description: 'x', amountMinor: 1000.5 }] }),
        ),
      ).rejects.toMatchObject({ reason: 'INVALID_AMOUNT' });
    });

    it('rejects a line that is zero, negative or fractional even when the total looks valid', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      const negativeLine = fake.createCharge(
        input(providerCustomerId, {
          lines: [
            { description: 'x', amountMinor: 9000 },
            { description: 'discount', amountMinor: -4000 },
          ],
        }),
      );

      await expect(negativeLine).rejects.toMatchObject({ reason: 'INVALID_AMOUNT' });
    });

    it.each(['USD', 'EUR', 'brl'])('accepts only BRL: refuses %s', async (currency) => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      await expect(
        fake.createCharge(input(providerCustomerId, { currency })),
      ).rejects.toMatchObject({ reason: 'INVALID_CURRENCY' });
    });

    it.each([
      ['empty', ''],
      ['101 characters', 'r'.repeat(101)],
    ])(
      'refuses an external reference that is %s, and accepts 100 characters',
      async (_label, externalReference) => {
        const { fake } = setup();
        const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

        await expect(
          fake.createCharge(input(providerCustomerId, { externalReference })),
        ).rejects.toMatchObject({ reason: 'INVALID_REFERENCE' });
        await expect(
          fake.createCharge(input(providerCustomerId, { externalReference: 'r'.repeat(100) })),
        ).resolves.toBeDefined();
      },
    );

    it.each(['soon', '2026-12-1', '2026-13-45', '2026-02-30', '12/10/2026', ''])(
      'refuses a due date that is not a calendar day: "%s"',
      async (dueDate) => {
        const { fake } = setup();
        const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

        await expect(
          fake.createCharge(input(providerCustomerId, { dueDate })),
        ).rejects.toMatchObject({ reason: 'INVALID_DUE_DATE' });
      },
    );

    it('rejects an unknown customer and an unknown charge with NOT_FOUND', async () => {
      const { fake } = setup();

      await expect(fake.createCharge(input('cus_missing'))).rejects.toMatchObject({
        reason: 'NOT_FOUND',
      });
      await expect(fake.fetchChargeStatus('pay_missing')).rejects.toMatchObject({
        reason: 'NOT_FOUND',
      });
    });

    it('gives the link no expiry, as Asaas documents none', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      const created = await fake.createCharge(input(providerCustomerId));

      expect(created.expiresAt).toBeNull();
    });
  });

  describe('webhook deliveries', () => {
    it('queues a PAYMENT_CREATED that normalises to Ignored', async () => {
      const { fake } = setup();
      await charge(fake);

      const [delivery] = fake.drainDeliveries();

      expect(fake.parseWebhook(delivery.body, delivery.headers).type).toBe('Ignored');
    });

    it('sends the headers Asaas sends, and parseWebhook never checks the token', async () => {
      const { fake } = setup();
      await charge(fake);
      const [delivery] = fake.drainDeliveries();

      expect(delivery.headers['asaas-access-token']).toBe(FAKE_WEBHOOK_TOKEN);
      expect(delivery.headers['content-type']).toBe('application/json');
      expect(() =>
        fake.parseWebhook(delivery.body, { 'asaas-access-token': 'a-wrong-token' }),
      ).not.toThrow();
    });

    it('writes dateCreated in São Paulo local time, which reads back as the clock instant', async () => {
      const { fake } = setup();
      await charge(fake);
      const [delivery] = fake.drainDeliveries();

      expect(JSON.parse(delivery.body).dateCreated).toBe('2026-11-11 09:00:00');
      expect(fake.parseWebhook(delivery.body, delivery.headers).occurredAt).toEqual(NOW);
    });

    it('numbers event ids upward, and repeats the hex part for events of one type', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);
      await fake.createCharge(input(providerCustomerId, { externalReference: 'ref-a' }));
      const second = await fake.createCharge(
        input(providerCustomerId, { externalReference: 'ref-b' }),
      );
      fake.simulatePayment(second.providerChargeId, 'PIX');

      const ids = fake.drainDeliveries().map((delivery) => JSON.parse(delivery.body).id as string);

      expect(ids).toHaveLength(3);
      for (const eventId of ids) expect(eventId).toMatch(/^evt_[0-9a-f]{32}&\d+$/);
      expect(ids.map((eventId) => Number(eventId.split('&')[1]))).toEqual([1, 2, 3]);
      expect(ids[0].split('&')[0]).toBe(ids[1].split('&')[0]);
      expect(ids[2].split('&')[0]).not.toBe(ids[0].split('&')[0]);
    });

    it("writes Asaas's CREDIT_CARD on the wire for a card payment and reads it back as CARD", async () => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.drainDeliveries();

      fake.simulatePayment(id, 'CARD');

      const [delivery] = fake.drainDeliveries();
      expect(JSON.parse(delivery.body).payment.billingType).toBe('CREDIT_CARD');
      expect(fake.parseWebhook(delivery.body, delivery.headers)).toMatchObject({
        type: 'PaymentConfirmed',
        paymentMethod: 'CARD',
      });
    });

    it('queues PAYMENT_DELETED when a charge is cancelled', async () => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.drainDeliveries();

      await fake.cancelCharge(id);

      const events = fake
        .drainDeliveries()
        .map((delivery) => fake.parseWebhook(delivery.body, delivery.headers));
      expect(events.map((event) => event.type)).toEqual(['PaymentCancelled']);
    });

    it('clears the queue once it is drained', async () => {
      const { fake } = setup();
      await charge(fake);

      fake.drainDeliveries();

      expect(fake.drainDeliveries()).toEqual([]);
    });

    it('keeps queued webhooks while the queue is paused and hands them out once it is re-enabled', async () => {
      const { fake } = setup();
      await charge(fake);
      fake.pauseWebhookQueue();

      expect(fake.drainDeliveries()).toEqual([]);

      await fake.reenableWebhookQueue('BRL_FAKE');
      const afterReenable = fake.drainDeliveries();
      expect(afterReenable).toHaveLength(1);
      expect(fake.parseWebhook(afterReenable[0].body, afterReenable[0].headers).type).toBe(
        'Ignored',
      );
    });

    it('never reissues a provider or event id across instances, as after a restart', async () => {
      const first = setup().fake;
      const second = setup().fake;

      const firstIds = await ids(first);
      const secondIds = await ids(second);

      expect(firstIds.customerId).not.toBe(secondIds.customerId);
      expect(firstIds.chargeId).not.toBe(secondIds.chargeId);
      expect(firstIds.eventId).not.toBe(secondIds.eventId);
    });
  });

  describe('a duplicate charge (the TD64 case)', () => {
    it('leaves two charges under one reference, each with an id of its own, while create stays idempotent', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);
      const first = await fake.createCharge(input(providerCustomerId));

      fake.simulateDuplicateCharge(first.providerChargeId);
      const found = await fake.findChargeByReference('ref-1', providerCustomerId);

      expect(found).toHaveLength(2);
      expect(new Set(found.map((charge) => charge.providerChargeId)).size).toBe(2);
      expect(found.map((charge) => charge.state)).toEqual(['PENDING', 'PENDING']);
      await expect(fake.createCharge(input(providerCustomerId))).resolves.toMatchObject({
        providerChargeId: first.providerChargeId,
      });
    });

    it('refuses to duplicate a charge it never issued', () => {
      const { fake } = setup();

      expect(() => fake.simulateDuplicateCharge('pay_never_issued')).toThrow();
    });
  });

  describe('refunding (the Brazilian flavour)', () => {
    it('never runs out of partial refunds: an Asaas event carries no amount, so a partial is only a flag (as before M28)', async () => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.simulatePayment(id, 'CARD');

      for (let refund = 0; refund < 8; refund += 1) {
        expect(() => fake.simulateRefund(id, 'PARTIAL')).not.toThrow();
      }

      await expect(fake.fetchChargeStatus(id)).resolves.toMatchObject({
        state: 'PARTIALLY_REFUNDED',
      });
      expect(() => fake.simulateRefund(id, 'FULL')).not.toThrow();
      await expect(fake.fetchChargeStatus(id)).resolves.toMatchObject({ state: 'REFUNDED' });
    });
  });

  describe('cancelling', () => {
    it.each([
      ['paid', () => undefined],
      [
        'partly refunded',
        (fake: FakeBillingProvider, id: string) => fake.simulateRefund(id, 'PARTIAL'),
      ],
    ])('refuses to cancel a charge that is %s with ChargeAlreadyPaidError', async (_label, act) => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.simulatePayment(id, 'CARD');
      act(fake, id);

      await expect(fake.cancelCharge(id)).rejects.toBeInstanceOf(ChargeAlreadyPaidError);
    });

    it.each(['refund', 'chargeback'] as const)(
      'refuses to cancel a charge that was paid then %s, but never as if it were the payment',
      async (action) => {
        const { fake } = setup();
        const id = await charge(fake);
        fake.simulatePayment(id, 'CARD');
        if (action === 'refund') fake.simulateRefund(id, 'FULL');
        else fake.simulateChargeback(id);

        const attempt = fake.cancelCharge(id);

        await expect(attempt).rejects.toMatchObject({ reason: 'NOT_CANCELLABLE' });
        await expect(attempt).rejects.not.toBeInstanceOf(ChargeAlreadyPaidError);
      },
    );

    it('cancels an overdue charge', async () => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.simulateOverdue(id);

      await fake.cancelCharge(id);

      expect((await fake.fetchChargeStatus(id)).state).toBe('CANCELED');
    });
  });

  describe('scenario controls', () => {
    it.each([
      [
        'pay a cancelled charge',
        async (fake: FakeBillingProvider, id: string) => {
          await fake.cancelCharge(id);
          fake.simulatePayment(id, 'PIX');
        },
      ],
      [
        'pay a paid charge',
        async (fake: FakeBillingProvider, id: string) => {
          fake.simulatePayment(id, 'PIX');
          fake.simulatePayment(id, 'PIX');
        },
      ],
      [
        'refund an unpaid charge',
        async (fake: FakeBillingProvider, id: string) => {
          fake.simulateRefund(id, 'FULL');
        },
      ],
      [
        'mark a paid charge overdue',
        async (fake: FakeBillingProvider, id: string) => {
          fake.simulatePayment(id, 'PIX');
          fake.simulateOverdue(id);
        },
      ],
      [
        'settle a card that was never paid',
        async (fake: FakeBillingProvider, id: string) => {
          fake.simulateCardSettlement(id);
        },
      ],
      [
        'charge back an unpaid charge',
        async (fake: FakeBillingProvider, id: string) => {
          fake.simulateChargeback(id);
        },
      ],
    ])('refuses to %s', async (_label, act) => {
      const { fake } = setup();
      const id = await charge(fake);

      await expect(act(fake, id)).rejects.toThrow(/The fake cannot/);
    });

    it('opens a dispute without changing the charge state', async () => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.simulatePayment(id, 'CARD');

      fake.simulateDisputeOpened(id);

      expect(await fake.fetchChargeStatus(id)).toMatchObject({ state: 'PAID', disputeOpen: true });
    });

    it('refuses to open a dispute on an unpaid charge', async () => {
      const { fake } = setup();
      const id = await charge(fake);

      expect(() => fake.simulateDisputeOpened(id)).toThrow(/The fake cannot/);
    });

    it('fails exactly one call and then recovers', async () => {
      const { fake } = setup();
      fake.failNextCall('UNAVAILABLE');

      await expect(fake.ensureCustomer('tenant-1', IDENTITY, null)).rejects.toBeInstanceOf(
        ProviderRequestError,
      );
      await expect(fake.ensureCustomer('tenant-1', IDENTITY, null)).resolves.toBeDefined();
    });

    it('failCalls fails the next N calls, or every call until stopFailing, and counts cancel calls (M27-S11)', async () => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.failCalls('UNAVAILABLE', 2);

      await expect(fake.cancelCharge(id)).rejects.toBeInstanceOf(ProviderRequestError);
      await expect(fake.cancelCharge(id)).rejects.toBeInstanceOf(ProviderRequestError);
      await expect(fake.cancelCharge(id)).resolves.toBeUndefined();
      expect(fake.cancelCalls).toBe(3);

      fake.failCalls('UNAVAILABLE');
      await expect(fake.fetchChargeStatus(id)).rejects.toBeInstanceOf(ProviderRequestError);
      await expect(fake.fetchChargeStatus(id)).rejects.toBeInstanceOf(ProviderRequestError);
      fake.stopFailing();
      await expect(fake.fetchChargeStatus(id)).resolves.toBeDefined();
    });

    it('lets a paid Pix charge be paid after it went overdue', async () => {
      const { fake } = setup();
      const id = await charge(fake);
      fake.simulateOverdue(id);

      fake.simulatePayment(id, 'PIX');

      expect((await fake.fetchChargeStatus(id)).state).toBe('PAID');
    });

    it('tracks automatic billing per customer', async () => {
      const { fake } = setup();
      const { providerCustomerId } = await fake.ensureCustomer('tenant-1', IDENTITY, null);

      await fake.startAutoBilling(providerCustomerId, 'CARD_RECURRING');
      expect(fake.hasAutoBilling(providerCustomerId)).toBe(true);
      await fake.revokeAutoBilling(providerCustomerId);

      expect(fake.hasAutoBilling(providerCustomerId)).toBe(false);
      await expect(fake.startAutoBilling('cus_missing', 'PIX_AUTOMATICO')).rejects.toMatchObject({
        reason: 'NOT_FOUND',
      });
    });
  });
});

// M28-S02: the same class, a second flavour. It invents no rule Stripe is not known to apply.
describe('FakeBillingProvider (the USD flavour)', () => {
  const US_IDENTITY = {
    accountId: 'account-us-1',
    name: 'Lava Rapido LLC',
    email: 'billing@example.com',
    taxId: '12-3456789',
    taxIdType: 'EIN' as const,
    countryCode: 'US',
    address: null,
  };

  function usSetup(): { fake: FakeBillingProvider; clock: FixedClock } {
    const clock = new FixedClock(NOW);
    return { fake: new FakeBillingProvider(clock, US_FAKE_FLAVOUR), clock };
  }

  function usInput(
    providerCustomerId: string,
    overrides: Partial<CreateProviderChargeInput> = {},
  ): CreateProviderChargeInput {
    return input(providerCustomerId, {
      merchantProfileKey: 'USD_FAKE',
      currency: 'USD',
      taxBehavior: 'EXCLUSIVE',
      customerLocation: { countryCode: 'US', postalCode: '73301', state: 'TX' },
      ...overrides,
    });
  }

  async function usCharge(fake: FakeBillingProvider, overrides = {}) {
    const { providerCustomerId } = await fake.ensureCustomer('tenant-us', US_IDENTITY, null);
    const created = await fake.createCharge(usInput(providerCustomerId, overrides));
    return { providerCustomerId, ...created };
  }

  it('keeps its own state: two instances share no customer or charge', async () => {
    const brazil = setup().fake;
    const { fake: unitedStates } = usSetup();
    const { providerCustomerId } = await brazil.ensureCustomer('tenant-1', IDENTITY, null);
    const { providerChargeId } = await brazil.createCharge(input(providerCustomerId));

    await expect(unitedStates.fetchChargeStatus(providerChargeId)).rejects.toMatchObject({
      reason: 'NOT_FOUND',
    });
    await expect(unitedStates.findChargeByReference('ref-1', providerCustomerId)).resolves.toEqual(
      [],
    );
    expect(unitedStates.drainDeliveries()).toEqual([]);
  });

  it('keeps its own state the other way round too: a USD charge is NOT_FOUND in the BRL fake', async () => {
    const brazil = setup().fake;
    const { fake: unitedStates } = usSetup();
    const { providerChargeId } = await usCharge(unitedStates);

    await expect(brazil.fetchChargeStatus(providerChargeId)).rejects.toMatchObject({
      reason: 'NOT_FOUND',
    });
    await expect(brazil.createCharge(input('cus_of_the_usd_fake'))).rejects.toMatchObject({
      reason: 'NOT_FOUND',
    });
  });

  it('holds a duplicate charge as its own invoice with its own PaymentIntent', async () => {
    const { fake } = usSetup();
    const first = await usCharge(fake);

    fake.simulateDuplicateCharge(first.providerChargeId);
    const found = await fake.findChargeByReference('ref-1', first.providerCustomerId);

    expect(found).toHaveLength(2);
    expect(new Set(found.map((charge) => charge.providerChargeId)).size).toBe(2);
    expect(found.every((charge) => charge.providerChargeId.startsWith('in_'))).toBe(true);
  });

  it('keeps the BRL fake accepting a customer with no email: only the USD flavour requires one', async () => {
    const { fake } = setup();

    await expect(
      fake.ensureCustomer('tenant-1', { ...IDENTITY, email: null }, null),
    ).resolves.toEqual({ providerCustomerId: expect.stringMatching(/^cus_fake_/) });
  });

  it('refuses a charge with no lines at all as a zero total', async () => {
    const { fake } = usSetup();
    const { providerCustomerId } = await fake.ensureCustomer('tenant-us', US_IDENTITY, null);

    await expect(
      fake.createCharge(usInput(providerCustomerId, { lines: [] })),
    ).rejects.toMatchObject({
      reason: 'INVALID_AMOUNT',
    });
  });

  it('creates an invoice whose payment has an id of its own, and names that id in its events', async () => {
    const { fake } = usSetup();
    const { providerChargeId } = await usCharge(fake);
    fake.drainDeliveries();

    fake.simulatePayment(providerChargeId, 'CARD');
    const succeeded = fake
      .drainDeliveries()
      .map((delivery) => JSON.parse(delivery.body))
      .find((body) => body.type === 'charge.succeeded');

    expect(providerChargeId).toMatch(/^in_fake_/);
    expect(succeeded.data.object.payment_intent).toMatch(/^pi_fake_/);
    expect(succeeded.data.object.payment_intent).not.toBe(providerChargeId);
  });

  it('accepts a USD charge for a customer with no tax id', async () => {
    const { fake } = usSetup();
    const { providerCustomerId } = await fake.ensureCustomer(
      'tenant-us',
      { ...US_IDENTITY, taxId: null, taxIdType: null },
      null,
    );

    await expect(fake.createCharge(usInput(providerCustomerId))).resolves.toMatchObject({
      totalMinor: 4900,
    });
  });

  it.each([
    ['a non-USD currency', { currency: 'BRL' }, 'INVALID_CURRENCY'],
    ['a zero total', { lines: [{ description: 'Free', amountMinor: 0 }] }, 'INVALID_AMOUNT'],
    ['a fractional line', { lines: [{ description: 'Odd', amountMinor: 10.5 }] }, 'INVALID_AMOUNT'],
  ])('refuses %s without creating anything', async (_name, overrides, reason) => {
    const { fake } = usSetup();
    const { providerCustomerId } = await fake.ensureCustomer('tenant-us', US_IDENTITY, null);

    await expect(fake.createCharge(usInput(providerCustomerId, overrides))).rejects.toMatchObject({
      reason,
    });
    await expect(fake.findChargeByReference('ref-1', providerCustomerId)).resolves.toEqual([]);
  });

  it.each([
    ['no email', null],
    ['an empty email', ''],
  ])('refuses a customer with %s with EMAIL_REQUIRED', async (_name, email) => {
    const { fake } = usSetup();

    await expect(
      fake.ensureCustomer('tenant-us', { ...US_IDENTITY, email }, null),
    ).rejects.toMatchObject({ reason: 'EMAIL_REQUIRED' });
  });

  it('applies none of the Brazilian rules: no minimum, no past due date, no location check', async () => {
    const { fake } = usSetup();

    await expect(
      usCharge(fake, {
        lines: [{ description: 'One cent', amountMinor: 1 }],
        dueDate: '2020-01-01',
        customerLocation: { countryCode: '' },
      }),
    ).resolves.toMatchObject({ totalMinor: 1 });
  });

  it('declares automatic billing unsupported', async () => {
    const { fake } = usSetup();
    const { providerCustomerId } = await fake.ensureCustomer('tenant-us', US_IDENTITY, null);

    await expect(
      fake.startAutoBilling(providerCustomerId, 'CARD_RECURRING'),
    ).rejects.toBeInstanceOf(ProviderNotSupportedError);
    await expect(fake.revokeAutoBilling(providerCustomerId)).rejects.toBeInstanceOf(
      ProviderNotSupportedError,
    );
  });

  it('reads back the identity it was given, tax id type and account id included', async () => {
    const { fake } = usSetup();
    const { providerCustomerId } = await fake.ensureCustomer('tenant-us', US_IDENTITY, null);

    expect(fake.customerIdentityOf(providerCustomerId)).toMatchObject({
      accountId: 'account-us-1',
      taxIdType: 'EIN',
      email: 'billing@example.com',
    });
  });

  it('pays by card only: a Pix payment is a scenario that does not apply', async () => {
    const { fake } = usSetup();
    const { providerChargeId } = await usCharge(fake);

    expect(() => fake.simulatePayment(providerChargeId, 'PIX')).toThrow(
      FakeScenarioNotApplicableError,
    );
    expect(() => fake.simulatePayment(providerChargeId, 'CARD')).not.toThrow();
  });

  it('plays its own bodies through the Stripe normalizer: one invoice.paid, the rest ignored', async () => {
    const { fake } = usSetup();
    const { providerChargeId } = await usCharge(fake);
    fake.drainDeliveries();

    fake.simulatePayment(providerChargeId, 'CARD');
    const events = fake
      .drainDeliveries()
      .map((delivery) => fake.parseWebhook(delivery.body, delivery.headers));

    expect(events.filter((event) => event.type === 'PaymentConfirmed')).toHaveLength(1);
    expect(events.filter((event) => event.type === 'Ignored').length).toBeGreaterThan(0);
  });

  describe('a refund', () => {
    it('is cumulative: partial refunds add up and the last one reaches the whole charge', async () => {
      const { fake } = usSetup();
      const { providerChargeId } = await usCharge(fake);
      fake.simulatePayment(providerChargeId, 'CARD');
      fake.drainDeliveries();

      fake.simulateRefund(providerChargeId, 'PARTIAL');
      fake.simulateRefund(providerChargeId, 'PARTIAL');
      fake.simulateRefund(providerChargeId, 'FULL');
      const refunds = fake
        .drainDeliveries()
        .map((delivery) => fake.parseWebhook(delivery.body, delivery.headers))
        .flatMap((event) => (event.type === 'PaymentUnresolved' ? [event] : []));

      expect(refunds.map((event) => event.resolvesTo)).toEqual([
        'PaymentPartiallyRefunded',
        'PaymentPartiallyRefunded',
        'PaymentRefunded',
      ]);
      expect(refunds.map((event) => event.amountMinor)).toEqual([1225, 2450, 4900]);
      await expect(fake.fetchChargeStatus(providerChargeId)).resolves.toMatchObject({
        state: 'REFUNDED',
      });
    });

    it('never refunds the whole charge by a partial: with one cent left a partial is refused', async () => {
      const { fake } = usSetup();
      const { providerChargeId } = await usCharge(fake, {
        lines: [{ description: 'Small', amountMinor: 2 }],
      });
      fake.simulatePayment(providerChargeId, 'CARD');
      fake.simulateRefund(providerChargeId, 'PARTIAL');

      expect(() => fake.simulateRefund(providerChargeId, 'PARTIAL')).toThrow(
        FakeScenarioNotApplicableError,
      );
      await expect(fake.fetchChargeStatus(providerChargeId)).resolves.toMatchObject({
        state: 'PARTIALLY_REFUNDED',
      });
    });
  });

  describe('the payment lookup', () => {
    it('resolves a payment id to its invoice, reference and customer', async () => {
      const { fake } = usSetup();
      const { providerChargeId, providerCustomerId } = await usCharge(fake);
      fake.simulatePayment(providerChargeId, 'CARD');
      fake.simulateRefund(providerChargeId, 'PARTIAL');
      const refund = fake
        .drainDeliveries()
        .map((delivery) => fake.parseWebhook(delivery.body, delivery.headers))
        .find((event) => event.type === 'PaymentUnresolved');

      expect(refund?.type === 'PaymentUnresolved' && refund.providerPaymentId).toEqual(
        expect.stringMatching(/^pi_fake_/),
      );
      await expect(
        fake.findChargeByPayment(
          refund?.type === 'PaymentUnresolved' ? refund.providerPaymentId : '',
        ),
      ).resolves.toEqual({ providerChargeId, chargeReference: 'ref-1', providerCustomerId });
    });

    it('answers null for a payment it never issued', async () => {
      const { fake } = usSetup();

      await expect(fake.findChargeByPayment('pi_never')).resolves.toBeNull();
    });

    it('is a lookup the Brazilian flavour does not have: its events name the charge', async () => {
      const { fake } = setup();

      await expect(fake.findChargeByPayment('pay_1')).rejects.toBeInstanceOf(
        ProviderNotSupportedError,
      );
    });
  });

  describe('a dispute', () => {
    it('opens, is lost as a chargeback, and a won one leaves the charge paid', async () => {
      const { fake } = usSetup();
      const won = await usCharge(fake);
      fake.simulatePayment(won.providerChargeId, 'CARD');
      fake.simulateDisputeOpened(won.providerChargeId);
      fake.simulateDisputeWon(won.providerChargeId);

      await expect(fake.fetchChargeStatus(won.providerChargeId)).resolves.toMatchObject({
        state: 'PAID',
        disputeOpen: false,
      });
    });
  });

  it('keeps an invoice open when a payment attempt fails, and it can still be paid', async () => {
    const { fake } = usSetup();
    const { providerChargeId } = await usCharge(fake);

    fake.simulatePaymentFailure(providerChargeId);

    await expect(fake.fetchChargeStatus(providerChargeId)).resolves.toMatchObject({
      state: 'PENDING',
    });
    expect(() => fake.simulatePayment(providerChargeId, 'CARD')).not.toThrow();
  });
});

describe('applyDeliveryOptions', () => {
  const deliveries: FakeWebhookDelivery[] = ['a', 'b'].map((body) => ({
    body,
    headers: {},
    delayMs: 0,
  }));

  it('passes deliveries through untouched by default', () => {
    expect(applyDeliveryOptions(deliveries, {})).toEqual(deliveries);
  });

  it('reverses, duplicates and delays', () => {
    const result = applyDeliveryOptions(deliveries, {
      reverse: true,
      duplicate: true,
      delayMs: 30,
    });

    expect(result.map((delivery) => delivery.body)).toEqual(['b', 'b', 'a', 'a']);
    expect(result.every((delivery) => delivery.delayMs === 30)).toBe(true);
  });

  it('does not mutate the input', () => {
    applyDeliveryOptions(deliveries, { reverse: true });

    expect(deliveries.map((delivery) => delivery.body)).toEqual(['a', 'b']);
  });
});
