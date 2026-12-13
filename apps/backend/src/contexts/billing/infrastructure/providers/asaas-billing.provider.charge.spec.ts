import type { CreateProviderChargeInput } from '../../application/ports/billing-provider.port';
import { CHARGE_ID, AsaasStub, list, ok, paymentPayload, refused } from './asaas-recorded-fixtures';

const INPUT: CreateProviderChargeInput = {
  merchantProfileKey: 'BRL_ASAAS_SANDBOX',
  providerCustomerId: 'cus_000007',
  dueDate: '2026-12-30',
  lines: [
    { description: 'Hotsite', amountMinor: 4000 },
    { description: 'Chatbot', amountMinor: 900 },
  ],
  currency: 'BRL',
  taxBehavior: 'INCLUSIVE',
  customerLocation: { countryCode: 'BR' },
  description: 'Assinatura Ikaro',
  externalReference: CHARGE_ID,
  returnUrl: 'https://app.example.com/dashboard/billing?payment=return',
};

describe('AsaasBillingProvider.createCharge', () => {
  it('posts one UNDEFINED charge for the summed lines with the charge id as reference and idempotency key', async () => {
    const stub = new AsaasStub().on('POST', '/payments', ok(paymentPayload()));

    const created = await stub.provider().createCharge(INPUT);

    expect(created).toEqual({
      providerChargeId: 'pay_0000000000000001',
      paymentUrl: 'https://sandbox.asaas.com/i/0000000000000001',
      // Asaas documents no expiry for the hosted invoice (G17).
      expiresAt: null,
      totalMinor: 4900,
      tax: { totalTaxMinor: 0, lines: [] },
    });
    const [call] = stub.callsTo('POST', '/payments');
    expect(call.headers['Idempotency-Key']).toBe(CHARGE_ID);
    expect(call.body).toMatchObject({
      customer: 'cus_000007',
      billingType: 'UNDEFINED',
      value: 49,
      dueDate: '2026-12-30',
      externalReference: CHARGE_ID,
      // The tenant owes the list price only: no default interest or fine on top.
      interest: { value: 0 },
      fine: { value: 0 },
      callback: { successUrl: INPUT.returnUrl, autoRedirect: true },
    });
  });

  it('sends a reference longer than 48 characters as a stable 48-character hashed idempotency key', async () => {
    const stub = new AsaasStub().on('POST', '/payments', ok(paymentPayload()));
    const longReference = 'r'.repeat(100);

    await stub.provider().createCharge({ ...INPUT, externalReference: longReference });
    await stub.provider().createCharge({ ...INPUT, externalReference: longReference });

    const [first, second] = stub.callsTo('POST', '/payments');
    expect(first.headers['Idempotency-Key']).toMatch(/^[0-9a-f]{48}$/);
    expect(second.headers['Idempotency-Key']).toBe(first.headers['Idempotency-Key']);
    expect(first.body).toMatchObject({ externalReference: longReference });
  });

  it('creates the charge without the callback when Asaas refuses it for want of a registered site', async () => {
    const stub = new AsaasStub().on(
      'POST',
      '/payments',
      refused('invalid_object', 'callback refused'),
      ok(paymentPayload()),
    );

    const created = await stub.provider().createCharge(INPUT);

    expect(created.providerChargeId).toBe('pay_0000000000000001');
    const calls = stub.callsTo('POST', '/payments');
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toHaveProperty('callback');
    expect(calls[1].body).not.toHaveProperty('callback');
    expect(calls[1].headers['Idempotency-Key']).toBe(CHARGE_ID);
  });

  it.each([
    [1999, 19.99],
    [4990, 49.9],
    [100000, 1000],
  ])(
    'sends %i minor units as the decimal value %d, with no binary drift, and reads the same total back',
    async (amountMinor, value) => {
      const stub = new AsaasStub().on('POST', '/payments', ok(paymentPayload({ value })));

      const created = await stub
        .provider()
        .createCharge({ ...INPUT, lines: [{ description: 'x', amountMinor }] });

      expect(stub.callsTo('POST', '/payments')[0].body).toMatchObject({ value });
      expect(created.totalMinor).toBe(amountMinor);
    },
  );

  it('answers with the charge already created when Asaas reports the key as seen (409, no body)', async () => {
    const stub = new AsaasStub()
      .on('POST', '/payments', { status: 409 })
      .on(
        'GET',
        '/payments',
        list([
          paymentPayload({ id: 'pay_newer', dateCreated: '2026-11-10' }),
          paymentPayload({ id: 'pay_first', dateCreated: '2026-11-09' }),
          paymentPayload({ id: 'pay_other', externalReference: 'another' }),
        ]),
      );

    const created = await stub.provider().createCharge(INPUT);

    expect(created.providerChargeId).toBe('pay_first');
    expect(stub.callsTo('GET', '/payments')[0].query).toMatchObject({
      externalReference: CHARGE_ID,
    });
  });

  it('fails retryably when the key was seen but no charge can be found', async () => {
    const stub = new AsaasStub()
      .on('POST', '/payments', { status: 409 })
      .on('GET', '/payments', list([]));

    await expect(stub.provider().createCharge(INPUT)).rejects.toMatchObject({
      reason: 'UNAVAILABLE',
    });
  });

  it.each([
    [{ ...INPUT, currency: 'USD' }, 'INVALID_CURRENCY'],
    [{ ...INPUT, customerLocation: { countryCode: 'US' } }, 'INVALID_LOCATION'],
    [{ ...INPUT, lines: [] }, 'INVALID_AMOUNT'],
    [{ ...INPUT, lines: [{ description: 'x', amountMinor: 0 }] }, 'INVALID_AMOUNT'],
  ])('refuses %# before calling Asaas', async (input, reason) => {
    const stub = new AsaasStub();

    await expect(stub.provider().createCharge(input)).rejects.toMatchObject({ reason });
    expect(stub.calls).toHaveLength(0);
  });

  it.each([
    ['invalid_dueDate', 'INVALID_DUE_DATE'],
    ['invalid_externalReference', 'INVALID_REFERENCE'],
    ['invalid_value', 'INVALID_AMOUNT'],
    ['invalid_customer', 'NOT_FOUND'],
    ['something_new', 'UNAVAILABLE'],
  ])('maps an Asaas %s refusal to %s', async (code, reason) => {
    const stub = new AsaasStub().on('POST', '/payments', refused(code));

    await expect(stub.provider().createCharge(INPUT)).rejects.toMatchObject({ reason });
  });

  it('reads a generic invalid_object refusal as a missing tax id when the customer has none', async () => {
    const stub = new AsaasStub()
      .on('POST', '/payments', refused('invalid_object'))
      .on('GET', '/customers/cus_000007', ok({ id: 'cus_000007', cpfCnpj: null }));

    await expect(stub.provider().createCharge(INPUT)).rejects.toMatchObject({
      reason: 'TAX_ID_REQUIRED',
    });
  });

  it('reads a generic invalid_object refusal as an invalid location when the customer has a tax id', async () => {
    const stub = new AsaasStub()
      .on('POST', '/payments', refused('invalid_object'))
      .on('GET', '/customers/cus_000007', ok({ id: 'cus_000007', cpfCnpj: '11222333000181' }));

    await expect(stub.provider().createCharge(INPUT)).rejects.toMatchObject({
      reason: 'INVALID_LOCATION',
    });
  });

  it('fails when the answer carries no hosted invoice URL', async () => {
    const stub = new AsaasStub().on('POST', '/payments', ok(paymentPayload({ invoiceUrl: null })));

    await expect(stub.provider().createCharge(INPUT)).rejects.toMatchObject({
      reason: 'UNAVAILABLE',
    });
  });
});

describe('AsaasBillingProvider.regeneratePaymentLink', () => {
  it('reads the stable invoice URL again, with no expiry', async () => {
    const stub = new AsaasStub().on('GET', '/payments/pay_1', ok(paymentPayload({ id: 'pay_1' })));

    await expect(stub.provider().regeneratePaymentLink('pay_1')).resolves.toEqual({
      paymentUrl: 'https://sandbox.asaas.com/i/0000000000000001',
      expiresAt: null,
    });
  });

  it('reports a charge Asaas does not know as NOT_FOUND', async () => {
    const stub = new AsaasStub().on('GET', '/payments/pay_gone', { status: 404 });

    await expect(stub.provider().regeneratePaymentLink('pay_gone')).rejects.toMatchObject({
      reason: 'NOT_FOUND',
    });
  });
});
