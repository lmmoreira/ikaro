import MockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it } from 'vitest';
import { bffClient } from '@/shared/lib/api/bff-client';
import { ApiError } from '@/shared/lib/api/errors';
import { makeBillingCharge, makeBillingSummary } from '../test/billing-test-data';
import {
  cancelBillingSubscription,
  createPaymentLink,
  discardTrial,
  getBillingCharges,
  getBillingIdentity,
  getBillingPlan,
  getBillingSummary,
  previewBillingPlan,
  reactivateBillingSubscription,
  reportPaymentReturn,
  saveBillingPlan,
  updateBillingIdentity,
} from './billing';

const mock = new MockAdapter(bffClient);

afterEach(() => {
  mock.reset();
});

describe('getBillingSummary', () => {
  it('reads GET /billing/summary', async () => {
    const summary = makeBillingSummary();
    mock.onGet('/billing/summary').reply(200, summary);

    await expect(getBillingSummary()).resolves.toEqual(summary);
  });

  it('answers the provisioning window as data, not as an error', async () => {
    mock.onGet('/billing/summary').reply(200, { provisioning: true });

    await expect(getBillingSummary()).resolves.toEqual({ provisioning: true });
  });

  it('rejects with an ApiError on a server failure', async () => {
    mock.onGet('/billing/summary').reply(500);

    await expect(getBillingSummary()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('getBillingCharges', () => {
  it('sends limit and offset', async () => {
    const page = {
      items: [makeBillingCharge()],
      pagination: { limit: 5, offset: 5, total: 8, hasMore: false },
    };
    mock.onGet('/billing/charges').reply(200, page);

    await expect(getBillingCharges({ limit: 5, offset: 5 })).resolves.toEqual(page);
    expect(mock.history.get[0]?.params).toEqual({ limit: 5, offset: 5 });
  });
});

describe('createPaymentLink', () => {
  it('posts to the charge payment-link route with no body', async () => {
    const link = { status: 'PENDING', paymentUrl: 'https://pay.example/c1', expiresAt: null };
    mock.onPost('/billing/charges/c-1/payment-link').reply(200, link);

    await expect(createPaymentLink('c-1')).resolves.toEqual(link);
    expect(mock.history.post[0]?.data).toBeUndefined();
  });

  it('answers an already-paid charge as data, not as an error', async () => {
    const paid = { status: 'PAID', paymentUrl: null, expiresAt: null };
    mock.onPost('/billing/charges/c-1/payment-link').reply(200, paid);

    await expect(createPaymentLink('c-1')).resolves.toEqual(paid);
  });

  it('url-encodes the charge id', async () => {
    mock.onPost('/billing/charges/a%2Fb/payment-link').reply(200, {});

    await createPaymentLink('a/b');

    expect(mock.history.post[0]?.url).toBe('/billing/charges/a%2Fb/payment-link');
  });

  it('rejects with an ApiError carrying the problem body', async () => {
    mock
      .onPost('/billing/charges/c-1/payment-link')
      .reply(409, { code: 'BILLING_CHARGE_NOT_PAYABLE' });

    await expect(createPaymentLink('c-1')).rejects.toBeInstanceOf(ApiError);
  });
});

describe('reportPaymentReturn', () => {
  it('posts to the charge payment-return route with no body', async () => {
    const answer = { status: 'PENDING', paymentConfirmationPending: true };
    mock.onPost('/billing/charges/c-1/payment-return').reply(200, answer);

    await expect(reportPaymentReturn('c-1')).resolves.toEqual(answer);
    expect(mock.history.post[0]?.data).toBeUndefined();
  });
});

describe('getBillingIdentity', () => {
  it('reads GET /billing/identity', async () => {
    const identity = { provisioning: false, taxIdType: 'CNPJ', taxId: '12345678000195' };
    mock.onGet('/billing/identity').reply(200, identity);

    await expect(getBillingIdentity()).resolves.toEqual(identity);
  });

  it('answers the provisioning window as data, not as an error', async () => {
    mock.onGet('/billing/identity').reply(200, { provisioning: true });

    await expect(getBillingIdentity()).resolves.toEqual({ provisioning: true });
  });
});

describe('updateBillingIdentity', () => {
  it('sends PUT /billing/identity with the patch and returns the saved identity', async () => {
    const saved = { provisioning: false, legalName: 'Novo Nome' };
    mock.onPut('/billing/identity').reply(200, saved);

    await expect(updateBillingIdentity({ legalName: 'Novo Nome' })).resolves.toEqual(saved);
    expect(JSON.parse(mock.history.put[0].data)).toEqual({ legalName: 'Novo Nome' });
  });

  it('rejects with an ApiError carrying the problem body on a refusal', async () => {
    mock.onPut('/billing/identity').reply(422, { code: 'BILLING_IDENTITY_TAX_ID_INVALID' });

    await expect(updateBillingIdentity({ taxId: '1' })).rejects.toBeInstanceOf(ApiError);
  });
});

describe('the plan calls (UC-136)', () => {
  const body = { items: [{ featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const }] };

  it('reads GET /billing/plan and answers the provisioning window as data', async () => {
    mock.onGet('/billing/plan').reply(200, { provisioning: true });

    await expect(getBillingPlan()).resolves.toEqual({ provisioning: true });
  });

  it('posts the selection to /billing/plan/preview and returns the quote', async () => {
    const quote = {
      changes: [],
      newTotalMinor: 4900,
      effectiveFrom: null,
      deferredBecauseNextInvoicePaid: false,
    };
    mock.onPost('/billing/plan/preview', body).reply(200, quote);

    await expect(previewBillingPlan(body)).resolves.toEqual(quote);
  });

  it('puts the selection to /billing/plan and returns the save answer', async () => {
    const saved = {
      planConfirmedAt: null,
      effectiveFrom: '2026-11-10',
      deferredBecauseNextInvoicePaid: false,
      newTotalMinor: 4900,
      openCharge: null,
    };
    mock.onPut('/billing/plan', body).reply(200, saved);

    await expect(saveBillingPlan(body)).resolves.toEqual(saved);
  });

  it('rejects the preview with an ApiError carrying the problem body (a 422 code)', async () => {
    mock.onPost('/billing/plan/preview').reply(422, { code: 'BILLING_PLAN_EMPTY' });

    await expect(previewBillingPlan(body)).rejects.toMatchObject({ status: 422 });
  });
});

describe('cancelBillingSubscription', () => {
  it('posts to /billing/cancel with no body and returns a scheduled cancel', async () => {
    mock.onPost('/billing/cancel').reply(200, { cancelAt: '2026-11-10T02:59:59.999Z' });

    await expect(cancelBillingSubscription()).resolves.toEqual({
      cancelAt: '2026-11-10T02:59:59.999Z',
    });
    expect(mock.history.post[0]?.data).toBeUndefined();
  });

  it('returns an immediate cancel as data', async () => {
    mock.onPost('/billing/cancel').reply(200, { status: 'SUSPENDED', cancelAt: null });

    await expect(cancelBillingSubscription()).resolves.toEqual({
      status: 'SUSPENDED',
      cancelAt: null,
    });
  });

  it('rejects a 409 with an ApiError', async () => {
    mock.onPost('/billing/cancel').reply(409, { code: 'BILLING_ALREADY_CANCELLING' });

    await expect(cancelBillingSubscription()).rejects.toMatchObject({ status: 409 });
  });
});

describe('reactivateBillingSubscription', () => {
  it('posts to /billing/reactivate with no body and returns the open recovery charge', async () => {
    const answer = { cancelAt: null, openCharge: { id: 'c1', kind: 'RECOVERY' } };
    mock.onPost('/billing/reactivate').reply(200, answer);

    await expect(reactivateBillingSubscription()).resolves.toEqual(answer);
    expect(mock.history.post[0]?.data).toBeUndefined();
  });

  it('answers an undone scheduled cancel with no charge', async () => {
    mock.onPost('/billing/reactivate').reply(200, { cancelAt: null, openCharge: null });

    await expect(reactivateBillingSubscription()).resolves.toEqual({
      cancelAt: null,
      openCharge: null,
    });
  });
});

describe('discardTrial', () => {
  it('posts the typed slug to /billing/discard and returns the earliest erase instant', async () => {
    mock.onPost('/billing/discard').reply(200, { purgeAt: '2026-12-23T14:30:00.000Z' });

    await expect(discardTrial('lavacar')).resolves.toEqual({ purgeAt: '2026-12-23T14:30:00.000Z' });
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual({ confirmSlug: 'lavacar' });
  });

  it('rejects a refusal with an ApiError', async () => {
    mock.onPost('/billing/discard').reply(409, { code: 'BILLING_DISCARD_NOT_ALLOWED' });

    await expect(discardTrial('lavacar')).rejects.toBeInstanceOf(ApiError);
  });
});
