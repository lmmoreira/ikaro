import { localDateEndUTC } from '../../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { ChargeBuilder, SubscriptionBuilder } from '../../../../test/builders/billing';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import type { Subscription } from '../../domain/subscription.aggregate';
import { readCancelAt, resolveCancelAt } from './cancel-at.helper';

// Subscription timezone is America/Sao_Paulo (UTC-3, no DST): the end of a day is 02:59:59.999 UTC next day.
const NOW = new Date('2026-03-10T15:00:00Z');
const endOf = (day: string): Date => localDateEndUTC(day, 'America/Sao_Paulo');
const date = (day: string): CalendarDate => CalendarDate.reconstitute(day);

describe('resolveCancelAt (UC-133)', () => {
  const active = (periodEnd: string | null) =>
    new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withTrialEndsAt(null)
      .withCurrentPeriod(
        periodEnd === null ? null : new Date('2026-03-01T03:00:00Z'),
        periodEnd === null ? null : endOf(periodEnd),
      )
      .build();

  it('is the current period end for an active subscription with nothing paid ahead', () => {
    expect(resolveCancelAt(active('2026-03-31'), date('2026-03-31'), NOW)).toEqual(
      endOf('2026-03-31'),
    );
  });

  it('is the end of a next period that is already paid, not the current one (invoices issue 10 days early)', () => {
    expect(resolveCancelAt(active('2026-03-31'), date('2026-04-30'), NOW)).toEqual(
      endOf('2026-04-30'),
    );
  });

  it('keeps a paid recovery month: its end lives only on the period, older paid charges must not win', () => {
    // The subscription was suspended after the paid period of January, then reactivated by a
    // recovery payment that began a month ending on 2026-04-05: no charge carries that end.
    expect(resolveCancelAt(active('2026-04-05'), date('2026-01-31'), NOW)).toEqual(
      endOf('2026-04-05'),
    );
  });

  it('for a trial whose first invoice is paid, is that first period end (the period end is still empty)', () => {
    const trial = new SubscriptionBuilder().withStatus('TRIALING').build();

    expect(resolveCancelAt(trial, date('2026-04-30'), NOW)).toEqual(endOf('2026-04-30'));
  });

  it('is immediate (null) for an unpaid trial', () => {
    const trial = new SubscriptionBuilder().withStatus('TRIALING').build();

    expect(resolveCancelAt(trial, null, NOW)).toBeNull();
  });

  it('is immediate (null) for PAST_DUE, even when an older period is paid (A3)', () => {
    const pastDue = new SubscriptionBuilder()
      .withStatus('PAST_DUE')
      .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), endOf('2026-03-31'))
      .build();

    expect(resolveCancelAt(pastDue, date('2026-03-31'), NOW)).toBeNull();
  });

  it('is immediate (null) when the paid period already ended: a cancelAt in the past would be a suspension anyway', () => {
    expect(resolveCancelAt(active('2026-03-09'), date('2026-03-09'), NOW)).toBeNull();
  });

  it('is immediate (null) when no period is known at all', () => {
    expect(resolveCancelAt(active(null), null, NOW)).toBeNull();
  });
});

describe('readCancelAt (M26-S40: the one read the cancel and the billing summary share)', () => {
  const paid = (subscription: Subscription, from: string, to: string) =>
    new ChargeBuilder()
      .withTenantId(subscription.tenantId)
      .withSubscriptionId(subscription.id)
      .withPeriod(from, to)
      .withDueDate(from)
      .withPaid('PIX', new Date('2026-03-01T12:00:00Z'))
      .build();

  it('reads the latest paid period end with the lifecycle bound and resolves it', async () => {
    const charges = new InMemoryChargeRepository();
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withTrialEndsAt(null)
      .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), endOf('2026-03-31'))
      .build();
    await charges.save(paid(subscription, '2026-04-01', '2026-04-30'));
    const read = jest.spyOn(charges, 'findLatestPaidPeriodEnd');

    const cancelAt = await readCancelAt(charges, subscription, NOW);

    expect(cancelAt).toEqual(endOf('2026-04-30'));
    expect(read).toHaveBeenCalledWith(
      subscription.tenantId,
      subscription.id,
      subscription.paidChargesFrom,
    );
  });

  // Negative guarantee: a period paid before an exemption was set and cleared is not this trial's.
  it('ignores a paid period of an earlier lifecycle: a fresh unpaid trial is immediate', async () => {
    const charges = new InMemoryChargeRepository();
    const subscription = new SubscriptionBuilder()
      .withStatus('TRIALING')
      .withTrialEndsAt(new Date('2026-03-24T03:00:00Z'))
      .build();
    await charges.save(paid(subscription, '2026-03-01', '2026-03-31'));

    expect(await readCancelAt(charges, subscription, NOW)).toBeNull();
  });
});
