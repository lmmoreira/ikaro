import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBillingSummary } from '../test/billing-test-data';

const bffServerFetch = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/api/bff-server', () => ({ bffServerFetch }));

import { fetchBillingSummary, initialSummaryOf } from './billing.server';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  bffServerFetch.mockReset();
});

describe('fetchBillingSummary', () => {
  it('returns the summary, read uncached', async () => {
    const summary = makeBillingSummary();
    bffServerFetch.mockResolvedValue(answer(200, summary));

    const read = await fetchBillingSummary('token');

    expect(read).toEqual({ ok: true, summary });
    expect(bffServerFetch).toHaveBeenCalledWith('token', '/billing/summary', {
      cache: 'no-store',
    });
  });

  it('returns the provisioning answer as a successful read', async () => {
    bffServerFetch.mockResolvedValue(answer(200, { provisioning: true }));

    await expect(fetchBillingSummary('token')).resolves.toEqual({
      ok: true,
      summary: { provisioning: true },
    });
  });

  it.each([401, 403, 500])('returns a failed read on a %i, never throws', async (status) => {
    bffServerFetch.mockResolvedValue(answer(status, { code: 'X' }));

    await expect(fetchBillingSummary('token')).resolves.toEqual({ ok: false });
  });

  it('returns a failed read when the request itself throws', async () => {
    bffServerFetch.mockRejectedValue(new Error('network down'));

    await expect(fetchBillingSummary('token')).resolves.toEqual({ ok: false });
  });
});

describe('initialSummaryOf', () => {
  it('hands the page the summary of a good read', () => {
    const summary = makeBillingSummary();

    expect(initialSummaryOf({ ok: true, summary })).toBe(summary);
  });

  it('passes the provisioning answer through as data', () => {
    expect(initialSummaryOf({ ok: true, summary: { provisioning: true } })).toEqual({
      provisioning: true,
    });
  });

  // The page then reads the summary itself and shows its retry: a failed read hands it no data.
  it('hands the page nothing for a failed read', () => {
    expect(initialSummaryOf({ ok: false })).toBeUndefined();
  });
});
