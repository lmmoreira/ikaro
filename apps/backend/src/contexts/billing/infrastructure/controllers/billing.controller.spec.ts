import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { NO_FEATURE_GATE_KEY, SUSPENSION_ACCESS_KEY } from '@ikaro/nestjs-http';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { RequestContext } from '../../../../shared/request/request-context';
import {
  BillingAccountBuilder,
  ChargeBuilder,
  SubscriptionBuilder,
} from '../../../../test/builders/billing';
import { AddressBuilder } from '../../../../test/builders/shared';
import { createCancelHarness } from '../../../../test/infrastructure/billing-cancel-harness';
import { createPlanHarness } from '../../../../test/infrastructure/billing-plan-harness';
import { createReconcileHarness } from '../../../../test/infrastructure/billing-reconcile-harness';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import type { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { GetBillingIdentityUseCase } from '../../application/use-cases/get-billing-identity.use-case';
import { GetBillingSummaryUseCase } from '../../application/use-cases/get-billing-summary.use-case';
import { GetPlanCatalogUseCase } from '../../application/use-cases/get-plan-catalog.use-case';
import { ListBillingChargesUseCase } from '../../application/use-cases/list-billing-charges.use-case';
import { PreviewPlanSelectionUseCase } from '../../application/use-cases/preview-plan-selection.use-case';
import { UpdateBillingIdentityUseCase } from '../../application/use-cases/update-billing-identity.use-case';
import { BillingController } from './billing.controller';

const TENANT_ID = '0197b0a0-0000-7000-8000-0000000000a1';
const OTHER_TENANT_ID = '0197b0a0-0000-7000-8000-0000000000b2';

// The controller is wired to the real use cases over in-memory repositories: what it returns is
// what the manager would get, not what a mock was told to say.
describe('BillingController', () => {
  const reflector = new Reflector();
  const context = { tenantId: TENANT_ID, correlationId: 'corr-controller' } as RequestContext;
  let charges: InMemoryChargeRepository;
  let accounts: InMemoryBillingAccountRepository;
  let pay: ReturnType<typeof createReconcileHarness>;
  // Only the two plan use cases come from here; they are the real ones over their own harness.
  let plan: ReturnType<typeof createPlanHarness>;
  // The cancel and reactivate use cases, the real ones over their own harness.
  let lifecycle: ReturnType<typeof createCancelHarness>;
  let controller: BillingController;

  beforeEach(() => {
    // The two payment use cases come composed over the reconcile harness's repositories and fake
    // provider; the reads are wired by hand over the same charge repository.
    pay = createReconcileHarness();
    plan = createPlanHarness();
    lifecycle = createCancelHarness();
    charges = pay.charges;
    const subscriptions = new InMemorySubscriptionRepository();
    accounts = new InMemoryBillingAccountRepository();
    const prices = new InMemoryFeaturePriceRepository();
    const clock = new FixedClock(new Date('2026-11-12T15:00:00.000Z'));
    controller = new BillingController(
      new GetBillingSummaryUseCase(subscriptions, accounts, charges, prices, clock),
      new ListBillingChargesUseCase(charges),
      new GetPlanCatalogUseCase(subscriptions, charges, prices, clock),
      new PreviewPlanSelectionUseCase(subscriptions, charges, prices, clock),
      plan.savePlan,
      plan.confirmPlan,
      lifecycle.cancel,
      lifecycle.discard,
      lifecycle.reactivate,
      pay.paymentLink,
      pay.recordReturn,
      new GetBillingIdentityUseCase(accounts),
      new UpdateBillingIdentityUseCase(accounts, new InMemoryTransactionManager()),
      context,
    );
  });

  describe('tenant-access metadata (the routes a suspended manager must reach)', () => {
    it('declares the manager-billing suspension policy and skips the entitlement gate on the class', () => {
      expect(reflector.get(SUSPENSION_ACCESS_KEY, BillingController)).toBe('MANAGER_BILLING');
      expect(reflector.get(NO_FEATURE_GATE_KEY, BillingController)).toBe(true);
    });

    it('guards every route with the manager role guard', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, BillingController)).toEqual([ManagerRoleGuard]);
    });
  });

  it('answers the summary of the caller’s own tenant, provisioning when it has no subscription', async () => {
    await expect(controller.summary()).resolves.toEqual({ provisioning: true });
  });

  it('answers the plan of the caller’s own tenant, provisioning when it has no subscription', async () => {
    await expect(controller.plan()).resolves.toEqual({ provisioning: true });
  });

  it('answers a plan preview for a tenant with no subscription as not found, through the error mapper', async () => {
    await expect(
      controller.previewPlan({ items: [{ featureKey: 'HOTSITE', tier: 'STANDARD' }] }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('answers a plan save and a confirm for a tenant with no subscription as not found, through the error mapper', async () => {
    await expect(
      controller.savePlan({ items: [{ featureKey: 'HOTSITE', tier: 'STANDARD' }] }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(controller.confirmPlan()).rejects.toMatchObject({ status: 404 });
  });

  it('answers a cancel and a reactivate for a tenant with no subscription as not found, through the error mapper', async () => {
    await expect(controller.cancel()).rejects.toMatchObject({ status: 404 });
    await expect(controller.reactivate()).rejects.toMatchObject({ status: 404 });
  });

  describe('discard (UC-141)', () => {
    const slugOf = (tenantId: string): string => `tenant-${tenantId.slice(-6)}`;

    it('answers_not_found_for_a_tenant_with_no_subscription_through_the_error_mapper', async () => {
      lifecycle.platform.seed({
        tenantId: TENANT_ID,
        slug: slugOf(TENANT_ID),
        countryCode: 'BR',
        timezone: 'America/Sao_Paulo',
        createdAt: new Date('2026-11-01T00:00:00Z'),
      });
      await expect(controller.discard({ confirmSlug: slugOf(TENANT_ID) })).rejects.toMatchObject({
        status: 404,
      });
    });

    it('answers_400_with_the_slug_mismatch_code_and_409_for_an_ever_paid_tenant', async () => {
      lifecycle.platform.seed({
        tenantId: TENANT_ID,
        slug: slugOf(TENANT_ID),
        countryCode: 'BR',
        timezone: 'America/Sao_Paulo',
        createdAt: new Date('2026-11-01T00:00:00Z'),
      });
      await expect(controller.discard({ confirmSlug: 'wrong' })).rejects.toMatchObject({
        status: 400,
        response: { code: 'BILLING_SLUG_CONFIRMATION_MISMATCH' },
      });
      await lifecycle.subscriptions.save(
        new SubscriptionBuilder()
          .withTenantId(TENANT_ID)
          .withStatus('TRIALING')
          .withHasEverPaid(true)
          .build(),
      );
      await expect(controller.discard({ confirmSlug: slugOf(TENANT_ID) })).rejects.toMatchObject({
        status: 409,
        response: { code: 'BILLING_DISCARD_NOT_ALLOWED' },
      });
    });

    it('discards_the_callers_own_tenant_and_answers_the_purgeAt', async () => {
      lifecycle.platform.seed({
        tenantId: TENANT_ID,
        slug: slugOf(TENANT_ID),
        countryCode: 'BR',
        timezone: 'America/Sao_Paulo',
        createdAt: new Date('2026-11-01T00:00:00Z'),
      });
      await lifecycle.subscriptions.save(
        new SubscriptionBuilder().withTenantId(TENANT_ID).withStatus('TRIALING').build(),
      );

      const result = await controller.discard({ confirmSlug: slugOf(TENANT_ID) });

      expect(result.purgeAt).toBe(
        new Date(lifecycle.clock.now().getTime() + 24 * 60 * 60 * 1000).toISOString(),
      );
    });

    it('never discards another tenant: tenant B typing tenant A’s slug is refused and both subscriptions stay as they were', async () => {
      for (const tenantId of [TENANT_ID, OTHER_TENANT_ID]) {
        lifecycle.platform.seed({
          tenantId,
          slug: slugOf(tenantId),
          countryCode: 'BR',
          timezone: 'America/Sao_Paulo',
          createdAt: new Date('2026-11-01T00:00:00Z'),
        });
        await lifecycle.subscriptions.save(
          new SubscriptionBuilder().withTenantId(tenantId).withStatus('TRIALING').build(),
        );
      }

      // The controller's caller is tenant A (the JWT tenant); the typed slug is tenant B's.
      await expect(
        controller.discard({ confirmSlug: slugOf(OTHER_TENANT_ID) }),
      ).rejects.toMatchObject({
        status: 400,
      });

      for (const tenantId of [TENANT_ID, OTHER_TENANT_ID]) {
        expect((await lifecycle.subscriptions.findByTenantId(tenantId))!.status).toBe('TRIALING');
      }
    });

    it('is_a_POST_route_on_the_manager_billing_class_so_a_suspended_manager_can_still_call_it', () => {
      expect(Reflect.getMetadata('path', BillingController.prototype.discard)).toBe('discard');
      expect(Reflect.getMetadata('method', BillingController.prototype.discard)).toBe(1); // RequestMethod.POST
      expect(reflector.get(SUSPENSION_ACCESS_KEY, BillingController)).toBe('MANAGER_BILLING');
    });
  });

  it('lists the caller’s own charges for the requested page, never another tenant’s', async () => {
    const september = new ChargeBuilder()
      .withTenantId(TENANT_ID)
      .withPeriod('2026-09-01', '2026-09-30')
      .withDueDate('2026-09-10')
      .build();
    const october = new ChargeBuilder()
      .withTenantId(TENANT_ID)
      .withPeriod('2026-10-01', '2026-10-31')
      .withDueDate('2026-10-10')
      .build();
    for (const charge of [september, october]) await charges.save(charge);
    await charges.save(new ChargeBuilder().withTenantId(OTHER_TENANT_ID).build());

    const page = await controller.charges({ limit: 1, offset: 1 });

    expect(page.items.map((item) => item.id)).toEqual([september.id]);
    expect(page.pagination).toEqual({ limit: 1, offset: 1, total: 2, hasMore: false });
  });

  // The page bounds are `BillingChargesQuerySchema`'s (specified in `packages/validation`); the
  // controller integration spec proves the route answers 400 for an out-of-range page.

  describe('the billing identity (UC-118)', () => {
    it('answers provisioning on a read and a retryable 503 on a save when the tenant has no account', async () => {
      await expect(controller.identity()).resolves.toEqual({ provisioning: true });
      await expect(controller.saveIdentity({ legalName: 'Acme' })).rejects.toMatchObject({
        status: 503,
        response: { code: 'BILLING_PROVISIONING' },
      });
    });

    it('saves for the caller’s own tenant only and reads it back', async () => {
      await accounts.save(new BillingAccountBuilder().withTenantId(TENANT_ID).build());
      const other = new BillingAccountBuilder().withTenantId(OTHER_TENANT_ID).build();
      await accounts.save(other);

      await controller.saveIdentity({ taxId: '529.982.247-25', legalName: 'Acme Ltda' });

      await expect(controller.identity()).resolves.toMatchObject({
        taxId: '52998224725',
        legalName: 'Acme Ltda',
      });
      expect(other.taxId).toBeNull();
      expect(other.legalName).toBeNull();
    });

    it.each([
      ['an invalid tax id', { taxId: '123' }, 422, 'BILLING_IDENTITY_TAX_ID_INVALID'],
      ['an invalid email', { billingEmail: 'nope' }, 422, 'BILLING_IDENTITY_EMAIL_INVALID'],
      ['an invalid postal code', { address: { zipCode: '1' } }, 400, 'ADDRESS_POSTAL_CODE_INVALID'],
    ])('answers %s with its documented status and code', async (_label, body, status, code) => {
      await accounts.save(
        new BillingAccountBuilder()
          .withTenantId(TENANT_ID)
          .withAddress(new AddressBuilder().build())
          .build(),
      );

      await expect(controller.saveIdentity(body)).rejects.toMatchObject({
        status,
        response: { code },
      });
    });
  });

  describe('paying a charge (UC-119)', () => {
    const seedCharge = async (tenantId: string, options: { status?: 'CANCELED' } = {}) => {
      const subscription = new SubscriptionBuilder()
        .withTenantId(tenantId)
        .withStatus('ACTIVE')
        .withItems([pay.hotsiteItem()])
        .build();
      await pay.seedTenant(subscription);
      return pay.seedCharge(subscription, {
        dueDate: '2026-03-10',
        period: ['2026-03-01', '2026-03-31'],
        paymentUrlExpiresAt: new Date('2027-01-01T00:00:00Z'),
        ...options,
      });
    };

    it('gives the caller the link of their own charge', async () => {
      const charge = await seedCharge(TENANT_ID);

      await expect(controller.getPaymentLink(charge.id)).resolves.toEqual({
        status: 'PENDING',
        paymentUrl: charge.paymentUrl,
        expiresAt: '2027-01-01T00:00:00.000Z',
      });
    });

    it('answers another tenant’s charge as not found, through the error mapper', async () => {
      const other = await seedCharge(OTHER_TENANT_ID);

      await expect(controller.getPaymentLink(other.id)).rejects.toMatchObject({ status: 404 });
      await expect(controller.recordPaymentReturn(other.id)).rejects.toMatchObject({ status: 404 });
    });

    it('answers a charge that can no longer be paid as a conflict', async () => {
      const closed = await seedCharge(TENANT_ID, { status: 'CANCELED' });

      await expect(controller.getPaymentLink(closed.id)).rejects.toMatchObject({ status: 409 });
    });

    it('records the return of the caller’s own charge and answers its state', async () => {
      const charge = await seedCharge(TENANT_ID);

      await expect(controller.recordPaymentReturn(charge.id)).resolves.toEqual({
        status: 'PENDING',
        paymentConfirmationPending: true,
      });
    });
  });
});
