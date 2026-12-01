// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBillingSummary } from '@/features/billing/test/billing-test-data';
import BillingRoute from './page';

const fetchBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing.server', () => ({ fetchBillingSummary }));
vi.mock('@/features/auth/get-access-token', () => ({ getAccessToken: async () => 'token' }));
vi.mock('@/features/billing/components/BillingPage', () => ({ BillingPage: () => null }));

interface PageProps {
  readonly initialSummary?: unknown;
  readonly talkToUsHref: string | null;
}

async function propsOfRoute(): Promise<PageProps> {
  const element = await BillingRoute();
  return element.props as PageProps;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BillingRoute', () => {
  it('hands the page the server read as its first answer', async () => {
    const summary = makeBillingSummary();
    fetchBillingSummary.mockResolvedValue({ ok: true, summary });

    const props = await propsOfRoute();

    expect(fetchBillingSummary).toHaveBeenCalledWith('token');
    expect(props.initialSummary).toBe(summary);
  });

  // The failure never throws out of the route: the page reads the summary itself and shows a retry,
  // for an operational and a suspended manager alike (the route cannot tell them apart and needs not).
  it('hands the page no initial data when the read failed, and does not throw', async () => {
    fetchBillingSummary.mockResolvedValue({ ok: false });

    const props = await propsOfRoute();

    expect(props.initialSummary).toBeUndefined();
  });

  it('passes the provisioning answer through as data', async () => {
    fetchBillingSummary.mockResolvedValue({ ok: true, summary: { provisioning: true } });

    expect((await propsOfRoute()).initialSummary).toEqual({ provisioning: true });
  });

  it('hides "Falar com a gente" until the owner slug is configured (S33)', async () => {
    fetchBillingSummary.mockResolvedValue({ ok: false });

    expect((await propsOfRoute()).talkToUsHref).toBeNull();
  });
});
