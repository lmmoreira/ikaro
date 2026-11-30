import { localDateEndUTC } from '../../../../shared/utils/calendar-date';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import type { Subscription } from '../../domain/subscription.aggregate';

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
  const paidThrough = ends.reduce((latest, end) =>
    end.getTime() > latest.getTime() ? end : latest,
  );
  return paidThrough.getTime() > now.getTime() ? paidThrough : null;
}
