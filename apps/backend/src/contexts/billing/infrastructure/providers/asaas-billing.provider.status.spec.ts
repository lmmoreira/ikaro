import {
  ChargeAlreadyPaidError,
  ProviderNotSupportedError,
} from '../../domain/errors/billing-provider.errors';
import { AsaasStub, CHARGE_ID, list, ok, paymentPayload, refused } from './asaas-recorded-fixtures';

describe('AsaasBillingProvider.fetchChargeStatus', () => {
  it.each([
    ['PENDING', 'PENDING', false],
    ['AWAITING_RISK_ANALYSIS', 'PENDING', false],
    ['OVERDUE', 'OVERDUE', false],
    ['DUNNING_REQUESTED', 'OVERDUE', false],
    ['CONFIRMED', 'PAID', false],
    ['RECEIVED', 'PAID', false],
    ['RECEIVED_IN_CASH', 'PAID', false],
    ['REFUND_REQUESTED', 'PAID', false],
    ['REFUND_IN_PROGRESS', 'PAID', false],
    ['REFUNDED', 'REFUNDED', false],
    ['CHARGEBACK_REQUESTED', 'PAID', true],
    ['CHARGEBACK_DISPUTE', 'PAID', true],
    ['AWAITING_CHARGEBACK_REVERSAL', 'PAID', true],
  ])('maps the Asaas status %s to %s (dispute open: %s)', async (status, state, disputeOpen) => {
    const stub = new AsaasStub().on(
      'GET',
      '/payments/p1',
      ok(paymentPayload({ id: 'p1', status })),
    );

    const result = await stub.provider().fetchChargeStatus('p1');

    expect(result).toMatchObject({ providerChargeId: 'p1', state, disputeOpen });
  });

  it('reports a deleted payment as CANCELED whatever its status says, and never as a dispute', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/payments/p1',
      ok(paymentPayload({ id: 'p1', status: 'CHARGEBACK_REQUESTED', deleted: true })),
    );

    await expect(stub.provider().fetchChargeStatus('p1')).resolves.toMatchObject({
      state: 'CANCELED',
      disputeOpen: false,
    });
  });

  it('fails on a status it does not know instead of calling the charge pending', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/payments/p1',
      ok(paymentPayload({ status: 'NEW_ONE' })),
    );

    await expect(stub.provider().fetchChargeStatus('p1')).rejects.toMatchObject({
      reason: 'UNAVAILABLE',
    });
  });

  it('carries the method, receipt, amount and reference of a paid charge, and never a paidAt it cannot know', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/payments/p1',
      ok(
        paymentPayload({
          id: 'p1',
          status: 'RECEIVED',
          billingType: 'CREDIT_CARD',
          transactionReceiptUrl: 'https://receipt.example/p1',
          paymentDate: '2026-11-09',
        }),
      ),
    );

    await expect(stub.provider().fetchChargeStatus('p1')).resolves.toEqual({
      providerChargeId: 'p1',
      state: 'PAID',
      paymentMethod: 'CARD',
      paidAt: null,
      receiptUrl: 'https://receipt.example/p1',
      amountMinor: 4900,
      disputeOpen: false,
      externalReference: CHARGE_ID,
    });
  });

  it('falls back to the invoice URL as the receipt, and carries no method or receipt while unpaid', async () => {
    const paid = new AsaasStub().on(
      'GET',
      '/payments/p1',
      ok(paymentPayload({ status: 'RECEIVED', billingType: 'PIX', transactionReceiptUrl: null })),
    );
    const unpaid = new AsaasStub().on(
      'GET',
      '/payments/p2',
      ok(paymentPayload({ billingType: 'PIX', transactionReceiptUrl: 'https://r.example/x' })),
    );

    await expect(paid.provider().fetchChargeStatus('p1')).resolves.toMatchObject({
      paymentMethod: 'PIX',
      receiptUrl: 'https://sandbox.asaas.com/i/0000000000000001',
    });
    await expect(unpaid.provider().fetchChargeStatus('p2')).resolves.toMatchObject({
      paymentMethod: null,
      receiptUrl: null,
    });
  });

  it('reports a payment with an undefined billing type as having no method', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/payments/p1',
      ok(paymentPayload({ status: 'RECEIVED', billingType: 'UNDEFINED' })),
    );

    await expect(stub.provider().fetchChargeStatus('p1')).resolves.toMatchObject({
      paymentMethod: null,
    });
  });
});

describe('AsaasBillingProvider.findChargeByReference', () => {
  it('returns the normalised status of every payment whose reference is exactly the one asked', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/payments',
      list([
        paymentPayload({ id: 'p1' }),
        paymentPayload({ id: 'p2', externalReference: `${CHARGE_ID}-suffix` }),
      ]),
    );

    const found = await stub.provider().findChargeByReference(CHARGE_ID, 'cus_unused');

    expect(found.map((charge) => charge.providerChargeId)).toEqual(['p1']);
  });

  it('fails retryably instead of returning a partial list when Asaas never stops paging', async () => {
    const stub = new AsaasStub().on('GET', '/payments', list([paymentPayload({ id: 'p1' })], true));

    await expect(
      stub.provider().findChargeByReference(CHARGE_ID, 'cus_unused'),
    ).rejects.toMatchObject({
      reason: 'UNAVAILABLE',
    });
    expect(stub.callsTo('GET', '/payments').length).toBeGreaterThan(1);
  });

  it('follows the pages until Asaas reports no more', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/payments',
      list([paymentPayload({ id: 'p1' })], true),
      list([paymentPayload({ id: 'p2' })], false),
    );

    const found = await stub.provider().findChargeByReference(CHARGE_ID, 'cus_unused');

    expect(found.map((charge) => charge.providerChargeId)).toEqual(['p1', 'p2']);
    expect(stub.callsTo('GET', '/payments').map((call) => call.query['offset'])).toEqual([
      '0',
      '100',
    ]);
  });

  it('queries by reference alone: the customer id is a hint Asaas does not use', async () => {
    const stub = new AsaasStub().on('GET', '/payments', list([paymentPayload({ id: 'p1' })]));

    await stub.provider().findChargeByReference(CHARGE_ID, 'cus_a_hint');

    const [call] = stub.callsTo('GET', '/payments');
    expect(call.query['externalReference']).toBe(CHARGE_ID);
    expect(JSON.stringify(call.query)).not.toContain('cus_a_hint');
  });

  it('returns none for an unknown reference', async () => {
    const stub = new AsaasStub().on('GET', '/payments', list([]));

    await expect(stub.provider().findChargeByReference('unknown', 'cus_unused')).resolves.toEqual(
      [],
    );
  });

  it('fails retryably on an answer that is not a list', async () => {
    const stub = new AsaasStub().on('GET', '/payments', ok({ unexpected: true }));

    await expect(
      stub.provider().findChargeByReference(CHARGE_ID, 'cus_unused'),
    ).rejects.toMatchObject({
      reason: 'UNAVAILABLE',
    });
  });
});

describe('AsaasBillingProvider.cancelCharge', () => {
  it('deletes the charge', async () => {
    const stub = new AsaasStub().on('DELETE', '/payments/p1', ok({ deleted: true, id: 'p1' }));

    await expect(stub.provider().cancelCharge('p1')).resolves.toBeUndefined();
    expect(stub.calls).toHaveLength(1);
  });

  it('treats a refusal on a charge already deleted as done, decided by a re-read', async () => {
    const stub = new AsaasStub()
      .on('DELETE', '/payments/p1', refused('invalid_action'))
      .on('GET', '/payments/p1', ok(paymentPayload({ id: 'p1', deleted: true })));

    await expect(stub.provider().cancelCharge('p1')).resolves.toBeUndefined();
  });

  it('refuses a paid charge with ChargeAlreadyPaidError, decided by a re-read and not by the error text', async () => {
    const stub = new AsaasStub()
      .on('DELETE', '/payments/p1', refused('invalid_action', 'qualquer texto'))
      .on('GET', '/payments/p1', ok(paymentPayload({ id: 'p1', status: 'RECEIVED' })));

    await expect(stub.provider().cancelCharge('p1')).rejects.toBeInstanceOf(ChargeAlreadyPaidError);
  });

  // Recorded from the sandbox (a test card payment: status CONFIRMED, credit date 32 days out): the
  // delete is refused with the message below and the payment is untouched.
  it('refuses a card payment that is paid but still clearing (CONFIRMED) as already paid', async () => {
    const stub = new AsaasStub()
      .on(
        'DELETE',
        '/payments/p1',
        refused(
          'invalid_action',
          'A cobrança [25268473] não pode ser removida: Só é possível remover cobranças pendentes ou vencidas.',
        ),
      )
      .on(
        'GET',
        '/payments/p1',
        ok(paymentPayload({ id: 'p1', status: 'CONFIRMED', billingType: 'CREDIT_CARD' })),
      );

    await expect(stub.provider().cancelCharge('p1')).rejects.toBeInstanceOf(ChargeAlreadyPaidError);
  });

  it('reports a charge that is neither deleted nor paid as not cancellable', async () => {
    const stub = new AsaasStub()
      .on('DELETE', '/payments/p1', refused('invalid_action'))
      .on('GET', '/payments/p1', ok(paymentPayload({ id: 'p1', status: 'PENDING' })));

    await expect(stub.provider().cancelCharge('p1')).rejects.toMatchObject({
      reason: 'NOT_CANCELLABLE',
    });
  });
});

describe('AsaasBillingProvider account health', () => {
  const webhook = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'wh_1',
    enabled: true,
    interrupted: false,
    ...overrides,
  });

  it('reports UNKNOWN while no webhook is configured (a sandbox account before the staging wiring)', async () => {
    const stub = new AsaasStub().on('GET', '/webhooks', list([]));

    await expect(stub.provider().readAccountHealth('BRL_ASAAS_SANDBOX')).resolves.toEqual({
      webhookStatus: 'UNKNOWN',
      queuePaused: false,
    });
  });

  it('reports OK when every webhook is enabled and running', async () => {
    const stub = new AsaasStub().on('GET', '/webhooks', list([webhook()]));

    await expect(stub.provider().readAccountHealth('BRL_ASAAS_SANDBOX')).resolves.toEqual({
      webhookStatus: 'OK',
      queuePaused: false,
    });
  });

  it.each([{ interrupted: true }, { enabled: false }])(
    'reports PAUSED when a webhook is %j',
    async (overrides) => {
      const stub = new AsaasStub().on('GET', '/webhooks', list([webhook(overrides)]));

      await expect(stub.provider().readAccountHealth('BRL_ASAAS_SANDBOX')).resolves.toEqual({
        webhookStatus: 'PAUSED',
        queuePaused: true,
      });
    },
  );

  it('re-enables only the paused webhooks', async () => {
    const stub = new AsaasStub()
      .on('GET', '/webhooks', list([webhook(), webhook({ id: 'wh_2', interrupted: true })]))
      .on('PUT', '/webhooks/wh_2', ok(webhook({ id: 'wh_2' })));

    await stub.provider().reenableWebhookQueue('BRL_ASAAS_SANDBOX');

    expect(stub.callsTo('PUT', '/webhooks/wh_1')).toHaveLength(0);
    expect(stub.callsTo('PUT', '/webhooks/wh_2')[0].body).toEqual({
      enabled: true,
      interrupted: false,
    });
  });

  it('leaves a healthy queue alone', async () => {
    const stub = new AsaasStub().on('GET', '/webhooks', list([webhook()]));

    await stub.provider().reenableWebhookQueue('BRL_ASAAS_SANDBOX');

    expect(stub.calls.map((call) => call.method)).toEqual(['GET']);
  });
});

describe('AsaasBillingProvider automatic billing', () => {
  it('is not built yet: both calls refuse without reaching Asaas', async () => {
    const stub = new AsaasStub();
    const provider = stub.provider();

    await expect(provider.startAutoBilling('cus_1', 'PIX_AUTOMATICO')).rejects.toThrow();
    await expect(provider.revokeAutoBilling('cus_1')).rejects.toThrow();
    expect(stub.calls).toHaveLength(0);
  });
});

describe('AsaasBillingProvider.findChargeByPayment', () => {
  it('is not supported, and makes no call: an Asaas event names the charge itself', async () => {
    const stub = new AsaasStub();

    await expect(stub.provider().findChargeByPayment('pi_1')).rejects.toBeInstanceOf(
      ProviderNotSupportedError,
    );
    expect(stub.calls).toHaveLength(0);
  });
});
