import type { BillingSummaryReadyResponse } from '@ikaro/types';

// Which wording the cancel confirmation shows (UC-133), chosen from the summary read BEFORE the click so
// the page states exactly what will happen. The cancel POST's own answer stays authoritative if a
// payment lands between the read and the click (the Resumo the page returns to shows the real state).
//
// The rule is combined (decided at story-discovery, 2026-12-08): `cancelEffectiveAt` and
// `firstChargePaid` are different facts, a future paid-through date and a payment history, so neither
// alone is complete.
//  - `cancelEffectiveAt` set: the cancel is scheduled and that instant is the date the page prints
//    (`SCHEDULED` for an ACTIVE subscription, `SCHEDULED_TRIAL` for a trial whose first month is paid).
//  - no date and a trial whose first charge is unpaid: nothing was ever charged (`IMMEDIATE_TRIAL`).
//  - every other immediate case (`PAST_DUE`, an ACTIVE subscription whose paid period ended, a paid
//    trial whose date is somehow missing) gets the neutral copy "no paid period in progress", which
//    makes no claim about whether anything was paid (`IMMEDIATE_NEUTRAL`).
export type CancelWording =
  'SCHEDULED' | 'SCHEDULED_TRIAL' | 'IMMEDIATE_TRIAL' | 'IMMEDIATE_NEUTRAL';

type WordingFacts = Pick<
  BillingSummaryReadyResponse,
  'status' | 'firstChargePaid' | 'cancelEffectiveAt'
>;

export function cancelWordingOf(summary: WordingFacts): CancelWording {
  if (summary.cancelEffectiveAt !== null) {
    return summary.status === 'TRIALING' ? 'SCHEDULED_TRIAL' : 'SCHEDULED';
  }
  if (summary.status === 'TRIALING' && !summary.firstChargePaid) return 'IMMEDIATE_TRIAL';
  return 'IMMEDIATE_NEUTRAL';
}

export function isScheduledWording(wording: CancelWording): boolean {
  return wording === 'SCHEDULED' || wording === 'SCHEDULED_TRIAL';
}
