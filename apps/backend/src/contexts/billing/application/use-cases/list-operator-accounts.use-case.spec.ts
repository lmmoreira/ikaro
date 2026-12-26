import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { ChargeBuilder } from '../../../../test/builders/billing';
import { TenantPurgeJobBuilder } from '../../../../test/builders/billing/tenant-purge-job.builder';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { PURGE_MIN_SUSPENSION_HOURS } from '../../domain/billing-constants';
import { PURGE_STALL_MINUTES } from '../../domain/tenant-purge-job.types';
import { ListOperatorAccountsUseCase } from './list-operator-accounts.use-case';

const NOW = new Date('2026-11-12T12:00:00.000Z');

function seedTenant(platform: InMemoryBillingPlatformPort, tenantId: string, slug: string): void {
  platform.seed({
    tenantId,
    slug,
    countryCode: 'BR',
    timezone: 'America/Sao_Paulo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  });
}

describe('ListOperatorAccountsUseCase', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let platform: InMemoryBillingPlatformPort;
  let charges: InMemoryChargeRepository;
  let jobs: InMemoryTenantPurgeJobRepository;
  let work: InMemoryTenantPurgeWorkRepository;
  let useCase: ListOperatorAccountsUseCase;

  beforeEach(() => {
    subscriptions = new InMemorySubscriptionRepository();
    platform = new InMemoryBillingPlatformPort();
    charges = new InMemoryChargeRepository();
    jobs = new InMemoryTenantPurgeJobRepository();
    work = new InMemoryTenantPurgeWorkRepository();
    useCase = new ListOperatorAccountsUseCase(
      subscriptions,
      charges,
      platform,
      jobs,
      work,
      new FixedClock(NOW),
    );
  });

  it('adds the tenant name and slug to each billing row with ONE Platform read for the page', async () => {
    const first = new SubscriptionBuilder().withStatus('ACTIVE').build();
    const second = new SubscriptionBuilder().withStatus('PAST_DUE').build();
    await subscriptions.save(first);
    await subscriptions.save(second);
    seedTenant(platform, first.tenantId, 'first-wash');
    seedTenant(platform, second.tenantId, 'second-wash');
    platform.setName(first.tenantId, 'First Wash');

    const result = await useCase.execute({ limit: 25, offset: 0 });

    expect(platform.identityReads).toHaveLength(1);
    expect(platform.identityReads[0]).toEqual(
      expect.arrayContaining([first.tenantId, second.tenantId]),
    );
    const byTenant = new Map(result.items.map((item) => [item.tenantId, item]));
    expect(byTenant.get(first.tenantId)).toMatchObject({
      name: 'First Wash',
      slug: 'first-wash',
      status: 'ACTIVE',
    });
    expect(byTenant.get(second.tenantId)).toMatchObject({
      slug: 'second-wash',
      status: 'PAST_DUE',
    });
    expect(result.pagination).toEqual({ limit: 25, offset: 0, total: 2, hasMore: false });
  });

  it('leaves name and slug null for an id Platform does not know instead of failing the page', async () => {
    const orphan = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(orphan);

    const result = await useCase.execute({ limit: 25, offset: 0 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ tenantId: orphan.tenantId, name: null, slug: null });
  });

  it('asks Platform only for the ids of the requested page', async () => {
    for (let i = 0; i < 3; i += 1) {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await subscriptions.save(subscription);
      seedTenant(platform, subscription.tenantId, `wash-${i}`);
    }

    const page = await useCase.execute({ limit: 2, offset: 0 });

    expect(page.items).toHaveLength(2);
    expect(platform.identityReads[0]).toHaveLength(2);
    expect(page.pagination).toMatchObject({ total: 3, hasMore: true });
  });

  it('narrows the page to one tenant and reads only that tenant from Platform', async () => {
    const wanted = new SubscriptionBuilder().withStatus('ACTIVE').build();
    const other = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(wanted);
    await subscriptions.save(other);
    seedTenant(platform, wanted.tenantId, 'wanted');
    seedTenant(platform, other.tenantId, 'other');

    const page = await useCase.execute({ tenantId: wanted.tenantId, limit: 1, offset: 0 });

    expect(page.items.map((item) => item.tenantId)).toEqual([wanted.tenantId]);
    expect(page.pagination.total).toBe(1);
    expect(platform.identityReads[0]).toEqual([wanted.tenantId]);
  });

  it('NEGATIVE: a tenant with no subscription answers an empty page, not another tenant', async () => {
    await subscriptions.save(new SubscriptionBuilder().withStatus('ACTIVE').build());

    const page = await useCase.execute({
      tenantId: '00000000-0000-4000-8000-000000000999',
      limit: 1,
      offset: 0,
    });

    expect(page.items).toEqual([]);
    expect(page.pagination.total).toBe(0);
  });
  describe('the purge job of a row (UC-149)', () => {
    const HOUR = 60 * 60 * 1000;
    const suspendedFor = (hours: number) =>
      new SubscriptionBuilder().withSuspension('OPERATOR', new Date(NOW.getTime() - hours * HOUR));

    async function itemOf(tenantId: string) {
      const page = await useCase.execute({ tenantId, limit: 1, offset: 0 });
      return page.items[0];
    }

    it('purgeJob_is_null_when_the_tenant_never_had_a_job', async () => {
      const subscription = suspendedFor(48).build();
      await subscriptions.save(subscription);
      expect((await itemOf(subscription.tenantId)).purgeJob).toBeNull();
    });

    it('shows_the_latest_of_two_jobs_with_its_steps_and_the_nine_participant_total', async () => {
      const subscription = suspendedFor(48).withPurgeRequestedAt(NOW).build();
      await subscriptions.save(subscription);
      const older = new TenantPurgeJobBuilder()
        .withTenantId(subscription.tenantId)
        .withStatus('COMPLETED')
        .withRequestedAt(new Date(NOW.getTime() - 10 * HOUR))
        .build();
      const newer = new TenantPurgeJobBuilder()
        .withTenantId(subscription.tenantId)
        .withStatus('IN_PROGRESS')
        .withRequestedAt(new Date(NOW.getTime() - HOUR))
        .withUpdatedAt(new Date(NOW.getTime() - 60_000))
        .withSteps(['BOOKING', 'CUSTOMER'])
        .build();
      jobs.saved.push(older, newer);

      const { purgeJob } = await itemOf(subscription.tenantId);

      expect(purgeJob).toMatchObject({
        id: newer.id,
        status: 'IN_PROGRESS',
        reason: 'OPERATOR_REQUEST',
        completedParticipants: 2,
        totalParticipants: 9,
        stalled: false,
        providerIncomplete: false,
      });
      expect(purgeJob?.steps.map((step) => step.participant)).toEqual(['BOOKING', 'CUSTOMER']);
    });

    it('parses_the_failed_participant_code_and_constraint_from_last_error', async () => {
      const subscription = suspendedFor(48).withPurgeRequestedAt(NOW).build();
      await subscriptions.save(subscription);
      jobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('FAILED')
          .withLastError('[LOYALTY] FK_VIOLATION fk_loyalty_entry_customer')
          .build(),
      );

      expect((await itemOf(subscription.tenantId)).purgeJob).toMatchObject({
        status: 'FAILED',
        failedParticipant: 'LOYALTY',
        failureCode: 'FK_VIOLATION',
        failureConstraint: 'fk_loyalty_entry_customer',
      });
    });

    it('NEGATIVE: a last_error that is not the safe format reaches no failure field', async () => {
      const subscription = suspendedFor(48).withPurgeRequestedAt(NOW).build();
      await subscriptions.save(subscription);
      jobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('FAILED')
          .withLastError('duplicate key for ana@example.com')
          .build(),
      );

      const { purgeJob } = await itemOf(subscription.tenantId);

      expect(purgeJob).not.toHaveProperty('failedParticipant');
      expect(JSON.stringify(purgeJob)).not.toContain('ana@example.com');
    });

    it.each([
      ['59:59 after the last progress', PURGE_STALL_MINUTES * 60_000 - 1000, false],
      ['0.001 s past the stall limit', PURGE_STALL_MINUTES * 60_000 + 1, true],
    ])('stalled_for_an_in_flight_job_%s', async (_name, sinceMs, stalled) => {
      const subscription = suspendedFor(48).withPurgeRequestedAt(NOW).build();
      await subscriptions.save(subscription);
      jobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('IN_PROGRESS')
          .withUpdatedAt(new Date(NOW.getTime() - sinceMs))
          .build(),
      );

      expect((await itemOf(subscription.tenantId)).purgeJob?.stalled).toBe(stalled);
    });

    it('a_work_row_that_committed_recently_keeps_an_old_job_from_being_stalled', async () => {
      const subscription = suspendedFor(48).withPurgeRequestedAt(NOW).build();
      await subscriptions.save(subscription);
      const job = new TenantPurgeJobBuilder()
        .withTenantId(subscription.tenantId)
        .withStatus('IN_PROGRESS')
        .withUpdatedAt(new Date(NOW.getTime() - 5 * HOUR))
        .build();
      jobs.saved.push(job);
      const key = {
        tenantId: subscription.tenantId,
        jobId: job.id,
        participant: 'BOOKING' as const,
      };
      await work.createIfAbsent(key, new Date(NOW.getTime() - 60_000));

      expect((await itemOf(subscription.tenantId)).purgeJob?.stalled).toBe(false);
    });

    it('providerIncomplete_follows_the_PROVIDER_steps_warning_and_survives_completion', async () => {
      const subscription = suspendedFor(48).withPurgeRequestedAt(NOW).build();
      await subscriptions.save(subscription);
      const step = (metadata: Record<string, unknown> | null) => ({
        participant: 'PROVIDER' as const,
        completedAt: new Date(NOW.getTime() - 1000),
        counts: {},
        metadata,
      });
      jobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('COMPLETED')
          .withStepProps([step({ warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c1'] })])
          .build(),
      );
      expect((await itemOf(subscription.tenantId)).purgeJob?.providerIncomplete).toBe(true);

      jobs.saved.length = 0;
      jobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('COMPLETED')
          .withStepProps([step(null)])
          .build(),
      );
      expect((await itemOf(subscription.tenantId)).purgeJob?.providerIncomplete).toBe(false);
    });

    it('providerCancellationPending_only_for_the_tenant_whose_charge_is_pending_a_cancel', async () => {
      const flagged = suspendedFor(48).build();
      const clean = suspendedFor(48).build();
      await subscriptions.save(flagged);
      await subscriptions.save(clean);
      await charges.save(
        new ChargeBuilder()
          .withTenantId(flagged.tenantId)
          .withSubscriptionId(flagged.id)
          .withProviderCancelPending()
          .build(),
      );

      const page = await useCase.execute({ limit: 25, offset: 0 });
      const byTenant = new Map(page.items.map((item) => [item.tenantId, item]));

      expect(byTenant.get(flagged.tenantId)?.providerCancellationPending).toBe(true);
      expect(byTenant.get(clean.tenantId)?.providerCancellationPending).toBe(false);
    });
  });

  describe('canDelete and deleteAvailableAt (UC-147)', () => {
    const HOUR = 60 * 60 * 1000;

    it('offers_a_tenant_suspended_for_24h_and_dates_a_younger_one', async () => {
      const ready = new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date(NOW.getTime() - PURGE_MIN_SUSPENSION_HOURS * HOUR))
        .build();
      const young = new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date(NOW.getTime() - HOUR))
        .build();
      await subscriptions.save(ready);
      await subscriptions.save(young);
      seedTenant(platform, ready.tenantId, 'ready-wash');
      seedTenant(platform, young.tenantId, 'young-wash');

      const page = await useCase.execute({ limit: 25, offset: 0 });
      const byTenant = new Map(page.items.map((item) => [item.tenantId, item]));

      expect(byTenant.get(ready.tenantId)).toMatchObject({
        canDelete: true,
        deleteAvailableAt: null,
      });
      expect(byTenant.get(young.tenantId)).toMatchObject({
        canDelete: false,
        deleteAvailableAt: new Date(
          NOW.getTime() + (PURGE_MIN_SUSPENSION_HOURS - 1) * HOUR,
        ).toISOString(),
      });
    });

    it('refuses_the_own_tenant_through_the_owner_flag_read_with_the_identity_batch', async () => {
      const own = new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date(NOW.getTime() - 48 * HOUR))
        .build();
      await subscriptions.save(own);
      seedTenant(platform, own.tenantId, 'ikaro');
      platform.ownerSlugs.add('ikaro');

      const page = await useCase.execute({ limit: 25, offset: 0 });

      expect(page.items[0]).toMatchObject({ canDelete: false, deleteAvailableAt: null });
      expect(platform.identityReads).toHaveLength(1);
    });

    it('offers_no_delete_for_a_subscription_whose_tenant_identity_is_missing', async () => {
      const orphan = new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date(NOW.getTime() - 48 * HOUR))
        .build();
      await subscriptions.save(orphan);

      const page = await useCase.execute({ limit: 25, offset: 0 });

      expect(page.items[0]).toMatchObject({
        name: null,
        slug: null,
        canDelete: false,
        deleteAvailableAt: null,
      });
    });

    it('refuses_a_tenant_whose_purge_is_already_requested', async () => {
      const requested = new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date(NOW.getTime() - 48 * HOUR))
        .withPurgeRequestedAt(NOW)
        .build();
      await subscriptions.save(requested);

      const page = await useCase.execute({ limit: 25, offset: 0 });

      expect(page.items[0]).toMatchObject({ canDelete: false, deleteAvailableAt: null });
    });
  });

  describe('a completed purge', () => {
    it('leaves_the_ordinary_list_and_its_total_but_answers_an_exact_lookup_with_null_identity', async () => {
      const done = new SubscriptionBuilder()
        .withStatus('SUSPENDED')
        .withPurgeRequestedAt(NOW)
        .build();
      const live = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await subscriptions.save(done);
      await subscriptions.save(live);
      seedTenant(platform, live.tenantId, 'live');
      subscriptions.completedPurgeTenantIds.add(done.tenantId);
      jobs.saved.push(
        new TenantPurgeJobBuilder().withTenantId(done.tenantId).withStatus('COMPLETED').build(),
      );

      const list = await useCase.execute({ limit: 25, offset: 0 });
      expect(list.items.map((item) => item.tenantId)).toEqual([live.tenantId]);
      expect(list.pagination.total).toBe(1);

      const exact = await useCase.execute({ tenantId: done.tenantId, limit: 1, offset: 0 });
      expect(exact.items[0]).toMatchObject({
        tenantId: done.tenantId,
        name: null,
        slug: null,
        purgeJob: { status: 'COMPLETED' },
      });
    });
  });
});
