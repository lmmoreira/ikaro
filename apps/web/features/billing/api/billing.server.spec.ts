import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBillingSummary } from '../test/billing-test-data';

const bffServerFetch = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/api/bff-server', () => ({ bffServerFetch }));

import { fetchBillingSummary } from './billing.server';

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
