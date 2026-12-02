import 'server-only';
import type { BillingSummaryResponse } from '@ikaro/types';
import { bffServerFetch } from '@/shared/lib/api/bff-server';

// `ok: false` is "no usable answer". It never throws: the billing page renders its own loading and
// error states from the client query, so a failed server read hands the page no initial data and the
// page shows the retry (UC-117 A1). A throw here would escape every layout above the page, and
// `app/dashboard` has no error boundary of its own.
export type BillingSummaryRead =
  { readonly ok: true; readonly summary: BillingSummaryResponse } | { readonly ok: false };

const FAILED: BillingSummaryRead = { ok: false };

export async function fetchBillingSummary(token: string): Promise<BillingSummaryRead> {
  try {
    // The billing page's own reads are never cached (UC-117): a payment shows up on the next read.
    const res = await bffServerFetch(token, '/billing/summary', { cache: 'no-store' });
    if (!res.ok) return FAILED;
    return { ok: true, summary: (await res.json()) as BillingSummaryResponse };
  } catch {
    return FAILED;
  }
}

// What the page hands the client as its first answer: the summary of a good read, nothing for a failed
// one, so the page then reads it itself and shows its retry (a failed read never throws out of the
// route).
export function initialSummaryOf(read: BillingSummaryRead): BillingSummaryResponse | undefined {
  return read.ok ? read.summary : undefined;
}
