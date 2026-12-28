import type { ProviderCustomerIdentity } from '../../application/ports/billing-provider.port';
import {
  AsaasStub,
  TENANT_ID,
  customerPayload,
  list,
  ok,
  refused,
} from './asaas-recorded-fixtures';

const IDENTITY: ProviderCustomerIdentity = {
  name: 'Lava Rápido Ltda',
  email: 'cobranca@lavarapido.test',
  taxId: '11.222.333/0001-81',
  taxIdType: 'CNPJ',
  accountId: 'account-1',
  countryCode: 'BR',
  address: {
    street: 'Rua das Flores',
    number: '100',
    complement: 'Sala 2',
    neighborhood: 'Centro',
    city: 'Belo Horizonte',
    state: 'MG',
    postalCode: '30130-110',
  },
};

describe('AsaasBillingProvider.ensureCustomer', () => {
  it('creates the customer with the full identity when none exists, then reads the reference once more', async () => {
    const stub = new AsaasStub()
      .on('GET', '/customers', list([]), list([customerPayload({ id: 'cus_new' })]))
      .on('POST', '/customers', ok(customerPayload({ id: 'cus_new' })));

    const result = await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, null);

    expect(result).toEqual({ providerCustomerId: 'cus_new' });
    expect(stub.callsTo('GET', '/customers')[0].query).toMatchObject({
      externalReference: TENANT_ID,
    });
    expect(stub.callsTo('POST', '/customers')[0].body).toEqual({
      name: 'Lava Rápido Ltda',
      cpfCnpj: '11222333000181',
      email: 'cobranca@lavarapido.test',
      address: 'Rua das Flores',
      addressNumber: '100',
      complement: 'Sala 2',
      province: 'Centro',
      postalCode: '30130110',
      externalReference: TENANT_ID,
      // Ikaro sends its own receipt: Asaas never mails the payer.
      notificationDisabled: true,
    });
  });

  it('sends no address fields while the identity has none, and no email when the account holds none', async () => {
    const stub = new AsaasStub()
      .on('GET', '/customers', list([]), list([customerPayload()]))
      .on('POST', '/customers', ok(customerPayload()));

    await stub
      .provider()
      .ensureCustomer(TENANT_ID, { ...IDENTITY, address: null, email: null }, null);

    const body = stub.callsTo('POST', '/customers')[0].body as Record<string, unknown>;
    expect(body).not.toHaveProperty('address');
    expect(body).not.toHaveProperty('postalCode');
    expect(body).not.toHaveProperty('email');
  });

  it('finds the tenant customer by reference and leaves an unchanged one alone', async () => {
    const stub = new AsaasStub().on('GET', '/customers', list([customerPayload()]));

    const result = await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, null);

    expect(result.providerCustomerId).toBe('cus_000007');
    expect(stub.callsTo('POST', '/customers')).toHaveLength(0);
    expect(stub.callsTo('PUT', '/customers/cus_000007')).toHaveLength(0);
  });

  it('updates the existing customer once when the identity changed', async () => {
    const stub = new AsaasStub()
      .on('GET', '/customers', list([customerPayload({ email: 'old@lavarapido.test' })]))
      .on('PUT', '/customers/cus_000007', ok(customerPayload()));

    const result = await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, null);

    expect(result.providerCustomerId).toBe('cus_000007');
    expect(stub.callsTo('PUT', '/customers/cus_000007')).toHaveLength(1);
    expect(stub.callsTo('PUT', '/customers/cus_000007')[0].body).toMatchObject({
      email: 'cobranca@lavarapido.test',
    });
  });

  it('updates the stored customer by id and never looks one up', async () => {
    const stub = new AsaasStub()
      .on('GET', '/customers/cus_stored', ok(customerPayload({ id: 'cus_stored', name: 'Old' })))
      .on('PUT', '/customers/cus_stored', ok(customerPayload({ id: 'cus_stored' })));

    const result = await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, 'cus_stored');

    expect(result.providerCustomerId).toBe('cus_stored');
    expect(stub.callsTo('GET', '/customers')).toHaveLength(0);
    expect(stub.callsTo('POST', '/customers')).toHaveLength(0);
    expect(stub.callsTo('PUT', '/customers/cus_stored')).toHaveLength(1);
  });

  it('leaves the stored customer alone when nothing changed', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/customers/cus_stored',
      ok(customerPayload({ id: 'cus_stored' })),
    );

    await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, 'cus_stored');

    expect(stub.calls.map((call) => call.method)).toEqual(['GET']);
  });

  it('restores a stored customer that was deleted at the provider and keeps its id', async () => {
    const stub = new AsaasStub()
      .on('GET', '/customers/cus_stored', ok(customerPayload({ id: 'cus_stored', deleted: true })))
      .on('POST', '/customers/cus_stored/restore', ok(customerPayload({ id: 'cus_stored' })))
      .on('PUT', '/customers/cus_stored', ok(customerPayload({ id: 'cus_stored' })));

    const result = await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, 'cus_stored');

    expect(result.providerCustomerId).toBe('cus_stored');
    expect(stub.callsTo('POST', '/customers/cus_stored/restore')).toHaveLength(1);
    expect(stub.callsTo('GET', '/customers')).toHaveLength(0);
    expect(stub.callsTo('POST', '/customers')).toHaveLength(0);
  });

  it('fails retryably, creating nothing, when a deleted stored customer cannot be restored', async () => {
    const stub = new AsaasStub()
      .on('GET', '/customers/cus_stored', ok(customerPayload({ id: 'cus_stored', deleted: true })))
      .on('POST', '/customers/cus_stored/restore', { status: 500 });

    await expect(
      stub.provider().ensureCustomer(TENANT_ID, IDENTITY, 'cus_stored'),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
    expect(stub.callsTo('POST', '/customers')).toHaveLength(0);
  });

  it('sends an alphanumeric CNPJ with its letters and without its punctuation (G17)', async () => {
    const stub = new AsaasStub()
      .on('GET', '/customers', list([]), list([customerPayload()]))
      .on('POST', '/customers', ok(customerPayload()));

    await stub
      .provider()
      .ensureCustomer(TENANT_ID, { ...IDENTITY, taxId: '12.abc.345/01de-35' }, null);

    expect(stub.callsTo('POST', '/customers')[0].body).toMatchObject({ cpfCnpj: '12ABC34501DE35' });
  });

  it('fails closed when the stored customer is unknown to Asaas: no lookup, no new customer', async () => {
    const stub = new AsaasStub().on('GET', '/customers/cus_gone', { status: 404 });

    await expect(
      stub.provider().ensureCustomer(TENANT_ID, IDENTITY, 'cus_gone'),
    ).rejects.toMatchObject({
      reason: 'NOT_FOUND',
    });
    expect(stub.callsTo('GET', '/customers')).toHaveLength(0);
    expect(stub.callsTo('POST', '/customers')).toHaveLength(0);
  });

  it('picks the oldest customer of the reference, then the lowest id, and skips a deleted one', async () => {
    const stub = new AsaasStub().on(
      'GET',
      '/customers',
      list([
        customerPayload({ id: 'cus_b', dateCreated: '2026-11-10' }),
        customerPayload({ id: 'cus_z', dateCreated: '2026-11-09' }),
        customerPayload({ id: 'cus_a', dateCreated: '2026-11-09' }),
        customerPayload({ id: 'cus_deleted', dateCreated: '2026-01-01', deleted: true }),
        customerPayload({ id: 'cus_foreign', externalReference: 'another-tenant' }),
      ]),
    );

    const result = await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, null);

    expect(result.providerCustomerId).toBe('cus_a');
  });

  it('settles on the older customer when a concurrent first call created one too', async () => {
    const stub = new AsaasStub()
      .on(
        'GET',
        '/customers',
        list([]),
        list([
          customerPayload({ id: 'cus_winner', dateCreated: '2026-11-09' }),
          customerPayload({ id: 'cus_mine', dateCreated: '2026-11-10' }),
        ]),
      )
      .on('POST', '/customers', ok(customerPayload({ id: 'cus_mine', dateCreated: '2026-11-10' })));

    const result = await stub.provider().ensureCustomer(TENANT_ID, IDENTITY, null);

    expect(result.providerCustomerId).toBe('cus_winner');
  });

  it('refuses a customer outside Brazil before calling Asaas', async () => {
    const stub = new AsaasStub();

    await expect(
      stub.provider().ensureCustomer(TENANT_ID, { ...IDENTITY, countryCode: 'US' }, null),
    ).rejects.toMatchObject({ reason: 'INVALID_LOCATION' });
    expect(stub.calls).toHaveLength(0);
  });

  it.each([
    ['invalid_cpfCnpj', 'TAX_ID_REQUIRED'],
    ['invalid_postalCode', 'INVALID_LOCATION'],
    ['invalid_anything_else', 'UNAVAILABLE'],
  ])('maps an Asaas %s refusal to %s', async (code, reason) => {
    const stub = new AsaasStub()
      .on('GET', '/customers', list([]))
      .on('POST', '/customers', refused(code));

    await expect(stub.provider().ensureCustomer(TENANT_ID, IDENTITY, null)).rejects.toMatchObject({
      reason,
    });
  });

  it('carries no name, tax id, email, key or provider text in the error of a refused customer', async () => {
    const echoed = `${IDENTITY.name} ${IDENTITY.taxId} ${IDENTITY.email}`;
    const stub = new AsaasStub()
      .on('GET', '/customers', list([]))
      .on('POST', '/customers', refused('invalid_cpfCnpj', echoed));

    const failure = await stub
      .provider()
      .ensureCustomer(TENANT_ID, IDENTITY, null)
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(Error);
    const text = `${(failure as Error).message} ${JSON.stringify(failure)}`;
    for (const secret of [
      IDENTITY.name,
      IDENTITY.taxId,
      '11222333000181',
      IDENTITY.email,
      'test-api-key',
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
