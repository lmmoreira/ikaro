import { localDateEndUTC } from '../../../../shared/utils/calendar-date';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import type { Subscription } from '../../domain/subscription.aggregate';
import type { IChargeRepository } from '../ports/charge-repository.port';

/**
 * Where the manager's cancel takes effect (UC-133): the end of the last **paid** period, or `null`
 * when nothing paid reaches beyond `now` and the cancel is immediate.
 *
 * The end is the later of two facts, because neither alone is enough: the paid `PERIOD` charges
 * (invoices are issued 10 days early, so the next period may already be paid) and the
 * subscription's own `current_period_end` (a paid `RECOVERY` month has no charge period, it lives
 * only there, and a trial payment leaves it empty). A `PAST_DUE` subscription is always immediate
 * (A3: its unpaid period is not owed access), and so is one whose paid period already ended.
 */
export function resolveCancelAt(
  subscription: Subscription,
  latestPaidPeriodEnd: CalendarDate | null,
  now: Date,
): Date | null {
  if (subscription.status === 'PAST_DUE') return null;
  const ends: Date[] = [];
  if (latestPaidPeriodEnd !== null) {
    ends.push(localDateEndUTC(latestPaidPeriodEnd.value, subscription.timezone.value));
  }
  if (subscription.currentPeriodEnd !== null) ends.push(subscription.currentPeriodEnd);
  if (ends.length === 0) return null;
  const paidThrough = Math.max(...ends.map((end) => end.getTime()));
  return paidThrough > now.getTime() ? new Date(paidThrough) : null;
}

/**
 * `resolveCancelAt` with its one read: the latest paid `PERIOD` end of the subscription's current
 * lifecycle (`paidChargesFrom` keeps a period paid before an exemption out of it). The one path
 * both the cancel (UC-133) and the billing summary's `cancelEffectiveAt` (UC-117) take, so for the
 * same stored state the page shows the date the cancel then schedules.
 */
export async function readCancelAt(
  charges: IChargeRepository,
  subscription: Subscription,
  now: Date,
): Promise<Date | null> {
  const latestPaidEnd = await charges.findLatestPaidPeriodEnd(
    subscription.tenantId,
    subscription.id,
    subscription.paidChargesFrom,
  );
  return resolveCancelAt(subscription, latestPaidEnd, now);
}
