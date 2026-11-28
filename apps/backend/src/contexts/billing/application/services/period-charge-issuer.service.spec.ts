import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { createIssueHarness } from '../../../../test/infrastructure/billing-issue-harness';

// The harness clock is 12:00 São Paulo on 2026-03-10, so a 10-day lead reaches a due date of 03-20.
const DUE_IN_LEAD = '2026-03-20';

describe('PeriodChargeIssuer (UC-113, the service M26-S19b confirm shares with the issue job)', () => {
  let h: ReturnType<typeof createIssueHarness>;

  beforeEach(() => {
    h = createIssueHarness();
  });

  const due = () =>
    new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withAnchorDay(20)
      .withNextDueDate(DUE_IN_LEAD)
      .withItems([h.hotsiteItem()])
      .build();

  it('issues the period charge, advances the due date and makes it payable', async () => {
    const subscription = due();
    await h.seedTenant(subscription);

    await expect(
      h.issuer.execute({ tenantId: subscription.tenantId, correlationId: 'corr-1' }),
    ).resolves.toEqual({ outcome: 'ISSUED', creation: 'READY' });

    expect(subscription.nextDueDate?.value).toBe('2026-04-20');
    expect(h.charges.saved.filter((c) => c.tenantId === subscription.tenantId)).toHaveLength(1);
  });

  it('answers NOT_FOUND for a tenant with no subscription and NOT_DUE once issued, writing nothing the second time', async () => {
    const subscription = due();
    await h.seedTenant(subscription);

    await expect(h.issuer.execute({ tenantId: 'nobody', correlationId: 'c' })).resolves.toEqual({
      outcome: 'NOT_FOUND',
    });
    await h.issuer.execute({ tenantId: subscription.tenantId, correlationId: 'c1' });
    await expect(
      h.issuer.execute({ tenantId: subscription.tenantId, correlationId: 'c2' }),
    ).resolves.toEqual({ outcome: 'NOT_DUE' });
    expect(h.charges.saved.filter((c) => c.tenantId === subscription.tenantId)).toHaveLength(1);
  });

  it('the use case is only a wrapper: it returns what the service answers', async () => {
    const subscription = due();
    await h.seedTenant(subscription);
    const spy = jest.spyOn(h.issuer, 'execute');

    const result = await h.issueOne.execute({
      tenantId: subscription.tenantId,
      correlationId: 'corr-1',
    });

    expect(spy).toHaveBeenCalledWith({ tenantId: subscription.tenantId, correlationId: 'corr-1' });
    expect(result).toEqual({ outcome: 'ISSUED', creation: 'READY' });
  });
});
