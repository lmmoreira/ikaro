import { HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StubExecutionContext, SuspensionAccess } from '@ikaro/nestjs-http';
import { BillingErrorCode, SUSPENSION_ACCESS_POLICIES, type ActorRole } from '@ikaro/types';
import { TenantJobRunner } from '../../../../shared/application/jobs/tenant-job-runner';
import { InMemoryTenantDirectoryPort } from '../../../../test/infrastructure/in-memory-tenant-directory.port';
import { TenantAccessGuard } from '../../../../shared/guards/tenant-access.guard';
import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { GetBookableUntilUseCase } from '../../application/use-cases/get-bookable-until.use-case';
import { GetTenantAccessUseCase } from '../../application/use-cases/get-tenant-access.use-case';
import { ListPurgingTenantIdsUseCase } from '../../application/use-cases/list-purging-tenant-ids.use-case';
import { ListSuspendedTenantIdsUseCase } from '../../application/use-cases/list-suspended-tenant-ids.use-case';
import { ListTenantIdsNotEntitledToUseCase } from '../../application/use-cases/list-tenant-ids-not-entitled-to.use-case';
import { BillingTenantAccessAdapter } from './billing-tenant-access.adapter';

const NOW = new Date('2026-12-14T12:00:00.000Z');
const ROLES: Array<ActorRole | undefined> = ['MANAGER', 'STAFF', 'CUSTOMER', undefined];

function routeWith(policy: (typeof SUSPENSION_ACCESS_POLICIES)[number]) {
  class Route {
    handler(): void {}
  }
  const descriptor = Object.getOwnPropertyDescriptor(Route.prototype, 'handler')!;
  SuspensionAccess(policy)(Route.prototype, 'handler', descriptor);
  return new StubExecutionContext(Route.prototype.handler, Route, { headers: {} });
}

function contextFor(
  policy: (typeof SUSPENSION_ACCESS_POLICIES)[number],
  tenantId: string,
  role: ActorRole | undefined,
): StubExecutionContext {
  class Route {
    handler(): void {}
  }
  const descriptor = Object.getOwnPropertyDescriptor(Route.prototype, 'handler')!;
  SuspensionAccess(policy)(Route.prototype, 'handler', descriptor);
  return new StubExecutionContext(Route.prototype.handler, Route, {
    headers: { 'x-tenant-id': tenantId, ...(role ? { 'x-actor-role': role } : {}) },
  });
}

// The real guard over the real Billing access answer (in-memory repositories): what a request sees
// once a purge was requested, including after the tenant root is gone (UC-134 A1, M27-S03).
describe('TenantAccessGuard over a tenant with a purge requested', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let guard: TenantAccessGuard;
  let adapter: BillingTenantAccessAdapter;

  beforeEach(() => {
    subscriptions = new InMemorySubscriptionRepository();
    const clock = new AdvanceableClock(NOW);
    // The platform knows no tenant: the root is deleted, and asking for it would throw not-found.
    adapter = new BillingTenantAccessAdapter(
      new GetTenantAccessUseCase(subscriptions, new InMemoryBillingPlatformPort(), clock),
      new GetBookableUntilUseCase(subscriptions, clock),
      new ListSuspendedTenantIdsUseCase(subscriptions),
      new ListTenantIdsNotEntitledToUseCase(subscriptions, clock),
      new ListPurgingTenantIdsUseCase(subscriptions),
    );
    guard = new TenantAccessGuard(new Reflector(), adapter);
  });

  const refusal = async (promise: Promise<unknown>): Promise<{ status: number; code: unknown }> => {
    try {
      await promise;
    } catch (err) {
      const e = err as HttpException;
      return { status: e.getStatus(), code: (e.getResponse() as Record<string, unknown>)['code'] };
    }
    throw new Error('expected the guard to reject');
  };

  it('guard_returns_403_after_root_deleted: a customer session gets TENANT_SUSPENDED, never a 500 and never a pass', async () => {
    const subscription = new SubscriptionBuilder().withPurgeRequestedAt(new Date()).build();
    await subscriptions.save(subscription);

    const result = await refusal(
      guard.canActivate(contextFor('CUSTOMER_HISTORY', subscription.tenantId, 'CUSTOMER')),
    );

    expect(result).toEqual({ status: 403, code: BillingErrorCode.TENANT_SUSPENDED });
  });

  it.each(SUSPENSION_ACCESS_POLICIES)(
    'denies every role under %s, the unauthenticated included',
    async (policy) => {
      const subscription = new SubscriptionBuilder().withPurgeRequestedAt(new Date()).build();
      await subscriptions.save(subscription);

      for (const role of ROLES) {
        const result = await refusal(
          guard.canActivate(contextFor(policy, subscription.tenantId, role)),
        );
        expect(result).toEqual({ status: 403, code: BillingErrorCode.TENANT_SUSPENDED });
      }
    },
  );

  it('denies the manager of a purging tenant on the billing routes (MANAGER_BILLING)', async () => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 1000))
      .withPurgeRequestedAt(new Date())
      .build();
    await subscriptions.save(subscription);

    const result = await refusal(
      guard.canActivate(contextFor('MANAGER_BILLING', subscription.tenantId, 'MANAGER')),
    );

    expect(result.code).toBe(BillingErrorCode.TENANT_SUSPENDED);
  });

  it('still admits the manager of a merely suspended tenant (no purge), and a request with no tenant', async () => {
    const suspended = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 1000))
      .build();
    await subscriptions.save(suspended);

    await expect(
      guard.canActivate(contextFor('MANAGER_BILLING', suspended.tenantId, 'MANAGER')),
    ).resolves.toBe(true);
    await expect(guard.canActivate(routeWith('MANAGER_BILLING'))).resolves.toBe(true);
  });

  it("does not deny tenant B because tenant A's purge was requested", async () => {
    const purged = new SubscriptionBuilder().withPurgeRequestedAt(new Date()).build();
    const other = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(purged);
    await subscriptions.save(other);

    await expect(
      guard.canActivate(contextFor('ANY_AUTHENTICATED', other.tenantId, 'MANAGER')),
    ).resolves.toBe(true);
  });

  // The cron runner reads the same marker through the suspended-ids list (M27-S03).
  describe('TenantJobRunner over the real access answer', () => {
    it('skips a purge-requested tenant in the operational scope and keeps it in includingSuspended', async () => {
      const purged = new SubscriptionBuilder().withPurgeRequestedAt(new Date()).build();
      const live = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await subscriptions.save(purged);
      await subscriptions.save(live);
      const directory = new InMemoryTenantDirectoryPort();
      directory.seed([
        { id: purged.tenantId, timezone: 'UTC' },
        { id: live.tenantId, timezone: 'UTC' },
      ]);
      const runner = new TenantJobRunner(directory, adapter);
      const seen: string[] = [];
      const collect = async (tenant: { id: string }) => {
        seen.push(tenant.id);
      };

      await runner.forEachTenant({ label: 'purge-skip' }, NOW, collect);
      expect(seen).toEqual([live.tenantId]);

      seen.length = 0;
      await runner.forEachTenant({ label: 'purge-all', scope: 'includingSuspended' }, NOW, collect);
      expect(seen).toEqual([purged.tenantId, live.tenantId]);
    });
  });
});
