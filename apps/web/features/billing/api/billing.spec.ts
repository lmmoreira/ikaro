import MockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it } from 'vitest';
import { bffClient } from '@/shared/lib/api/bff-client';
import { ApiError } from '@/shared/lib/api/errors';
import { makeBillingCharge, makeBillingSummary } from '../test/billing-test-data';
import { getBillingCharges, getBillingSummary } from './billing';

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
