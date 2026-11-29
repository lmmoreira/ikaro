import { PlanChangedEventBuilder } from '../../../../test/builders/billing';
import { TenantBuilder } from '../../../../test/builders/platform';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryFrontendRevalidationPort } from '../../../../test/infrastructure/in-memory-frontend-revalidation.port';
import { InMemoryTenantRepository } from '../../../../test/repositories/platform/in-memory-tenant.repository';
import { RevalidateTenantHotsiteUseCase } from '../../application/use-cases/revalidate-tenant-hotsite.use-case';
import { PlanChangedHotsiteRevalidationHandler } from './plan-changed-hotsite-revalidation.handler';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';
const OTHER_TENANT_ID = '00000000-0000-7000-8000-000000000002';
const CORRELATION_ID = '00000000-0000-7000-8000-000000000099';

describe('PlanChangedHotsiteRevalidationHandler', () => {
  let revalidation: InMemoryFrontendRevalidationPort;
  let eventBus: InMemoryEventBus;
  let handler: PlanChangedHotsiteRevalidationHandler;

  beforeEach(async () => {
    const tenantRepo = new InMemoryTenantRepository();
    await tenantRepo.save(new TenantBuilder().withId(TENANT_ID).withSlug('lava-rapido').build());
    await tenantRepo.save(
      new TenantBuilder().withId(OTHER_TENANT_ID).withSlug('lava-outro').build(),
    );
    revalidation = new InMemoryFrontendRevalidationPort();
    eventBus = new InMemoryEventBus();
    handler = new PlanChangedHotsiteRevalidationHandler(
      new RevalidateTenantHotsiteUseCase(tenantRepo, revalidation),
      eventBus,
    );
  });

  it('subscribes to PlanChanged with its own consumer name and skipWhenSuspended: false', () => {
    const spy = jest.spyOn(eventBus, 'subscribe');

    handler.onModuleInit();

    expect(spy).toHaveBeenCalledWith(
      'PlanChanged',
      expect.any(Function),
      'revalidate-hotsite-on-plan-change',
      { skipWhenSuspended: false },
    );
  });

  it("revalidates the saving tenant's hotsite, and only that tenant's", async () => {
    const event = new PlanChangedEventBuilder()
      .withTenantId(TENANT_ID)
      .withCorrelationId(CORRELATION_ID)
      .build();

    await handler.handle(event);

    expect(revalidation.revalidatedSlugs).toEqual(['lava-rapido']);
  });

  it('refreshes for a change that touches no BOOKING item too (no feature filter)', async () => {
    const event = new PlanChangedEventBuilder()
      .withTenantId(TENANT_ID)
      .withAdded([{ featureKey: 'CHATBOT', tier: 'PLUS' }])
      .withRemoved([{ featureKey: 'CHATBOT', tier: 'BASIC' }])
      .build();

    await handler.handle(event);

    expect(revalidation.revalidatedSlugs).toEqual(['lava-rapido']);
  });
});
