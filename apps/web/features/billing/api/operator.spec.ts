import MockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it } from 'vitest';
import { bffClient } from '@/shared/lib/api/bff-client';
import { ApiError } from '@/shared/lib/api/errors';
import {
  applyOperatorAdjust,
  applyOperatorSchedule,
  createOperatorPrice,
  deleteOperatorAccount,
  getOperatorAccounts,
  getOperatorPrices,
  hideOperatorPrice,
  previewOperatorAdjust,
  previewOperatorSchedule,
  retryOperatorPurge,
  writeOperatorAccount,
} from './operator';

const mock = new MockAdapter(bffClient);
afterEach(() => mock.reset());

const lastRequest = () => {
  const all = [...mock.history.get, ...mock.history.post, ...mock.history.put];
  return all[all.length - 1];
};

describe('getOperatorAccounts', () => {
  it('reads the page with its status filter and window', async () => {
    mock.onGet('/billing/operator/accounts').reply(200, { items: [] });

    await getOperatorAccounts({ status: 'SUSPENDED', limit: 25, offset: 50 });

    expect(lastRequest()?.params).toEqual({ status: 'SUSPENDED', limit: 25, offset: 50 });
  });

  it('narrows the read to one account by its tenant id', async () => {
    mock.onGet('/billing/operator/accounts').reply(200, { items: [] });

    await getOperatorAccounts({ tenantId: 'abc', limit: 1, offset: 0 });

    expect(lastRequest()?.params).toMatchObject({ tenantId: 'abc', limit: 1, offset: 0 });
  });

  it('rejects with an ApiError when the backend refuses', async () => {
    mock.onGet('/billing/operator/accounts').reply(404, { title: 'Not found' });

    await expect(getOperatorAccounts({ limit: 25, offset: 0 })).rejects.toBeInstanceOf(ApiError);
  });
});

describe('writeOperatorAccount', () => {
  const url = (action: string) => `/billing/operator/accounts/t%2F1/${action}`;

  it.each(['suspend', 'unsuspend'] as const)('POSTs %s with the reason only', async (action) => {
    mock.onPost(url(action)).reply(200, { ok: true });

    await writeOperatorAccount(action, { tenantId: 't/1', reason: 'why', graceUntil: 'ignored' });

    expect(JSON.parse(lastRequest()?.data as string)).toEqual({ reason: 'why' });
  });

  it('POSTs grace with the instant it runs to', async () => {
    mock.onPost(url('grace')).reply(200, { ok: true });

    await writeOperatorAccount('grace', {
      tenantId: 't/1',
      reason: 'why',
      graceUntil: '2027-01-05T02:59:59.999Z',
    });

    expect(JSON.parse(lastRequest()?.data as string)).toEqual({
      reason: 'why',
      graceUntil: '2027-01-05T02:59:59.999Z',
    });
  });

  it('PUTs exempt with the value to set', async () => {
    mock.onPut(url('exempt')).reply(200, { ok: true });

    await writeOperatorAccount('exempt', { tenantId: 't/1', reason: 'why', exempt: false });

    expect(JSON.parse(lastRequest()?.data as string)).toEqual({ reason: 'why', exempt: false });
  });
});

describe('deleteOperatorAccount', () => {
  it('POSTs the reason and the typed slug, and nothing about who acts', async () => {
    mock
      .onPost('/billing/operator/accounts/t%2F1/delete')
      .reply(202, { purgeJobId: 'job-1', status: 'REQUESTED' });

    const answer = await deleteOperatorAccount({
      tenantId: 't/1',
      reason: 'LGPD',
      confirmSlug: 'garage-lux',
    });

    expect(answer).toEqual({ purgeJobId: 'job-1', status: 'REQUESTED' });
    expect(JSON.parse(lastRequest()?.data as string)).toEqual({
      reason: 'LGPD',
      confirmSlug: 'garage-lux',
    });
  });

  it('rejects with an ApiError when the backend refuses', async () => {
    mock
      .onPost('/billing/operator/accounts/t1/delete')
      .reply(409, { code: 'BILLING_PURGE_NOT_ALLOWED' });

    await expect(
      deleteOperatorAccount({ tenantId: 't1', reason: 'x', confirmSlug: 'y' }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe('retryOperatorPurge', () => {
  it('POSTs to the purge retry route with an empty body', async () => {
    mock
      .onPost('/billing/operator/accounts/t%2F1/purge/retry')
      .reply(202, { purgeJobId: 'job-1', phase: 'REQUESTED' });

    expect(await retryOperatorPurge('t/1')).toEqual({ purgeJobId: 'job-1', phase: 'REQUESTED' });
    expect(JSON.parse(lastRequest()?.data as string)).toEqual({});
  });
});

describe('prices', () => {
  const target = { featureKey: 'CHATBOT' as const, tier: 'PLUS', countryCode: 'BR' };

  it('reads one country', async () => {
    mock.onGet('/billing/operator/prices').reply(200, { items: [] });

    await getOperatorPrices('US');

    expect(lastRequest()?.params).toEqual({ countryCode: 'US' });
  });

  const adjust = {
    countryCode: 'BR',
    percent: 5,
    roundToMinor: 1,
    effectiveFrom: '2027-02-01',
    reason: 'x',
  };

  it('previews an adjustment with dryRun and applies it with the hash and no dryRun', async () => {
    mock.onPost('/billing/operator/prices/adjust').reply(200, {});

    await previewOperatorAdjust(adjust);
    expect(lastRequest()?.params).toEqual({ dryRun: true });

    await applyOperatorAdjust({ ...adjust, expectedPreviewHash: 'h' });
    expect(lastRequest()?.params).toBeUndefined();
    expect(JSON.parse(lastRequest()?.data as string)).toMatchObject({ expectedPreviewHash: 'h' });
  });

  it('schedules one price on its own path, sending only the schedule fields', async () => {
    mock.onPost('/billing/operator/prices/CHATBOT/BR/PLUS/versions').reply(200, {});
    const request = { ...target, amountMinor: 7900, effectiveFrom: '2027-02-01', reason: 'x' };

    await previewOperatorSchedule(request);
    expect(lastRequest()?.params).toEqual({ dryRun: true });
    await applyOperatorSchedule(request);

    expect(JSON.parse(lastRequest()?.data as string)).toEqual({
      amountMinor: 7900,
      effectiveFrom: '2027-02-01',
      reason: 'x',
    });
  });

  it('creates a price without selectable and hides one with selectable false', async () => {
    mock.onPut('/billing/operator/prices').reply(200, {});
    const body = { ...target, cycle: 'MONTHLY' as const, reason: 'x' };

    await createOperatorPrice({ ...body, amountMinor: 7900, currency: 'BRL' });
    expect(JSON.parse(lastRequest()?.data as string)).not.toHaveProperty('selectable');

    await hideOperatorPrice(body);
    expect(JSON.parse(lastRequest()?.data as string)).toMatchObject({ selectable: false });
  });
});
