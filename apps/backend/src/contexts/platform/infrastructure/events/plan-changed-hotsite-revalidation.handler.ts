import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { PlanChanged } from '../../../billing/domain/events/plan-changed.event';
import { EVENT_BUS, IEventBus } from '../../../../shared/ports/event-bus.port';
import { RevalidateTenantHotsiteUseCase } from '../../application/use-cases/revalidate-tenant-hotsite.use-case';

// Platform reacts to a saved plan by refreshing the tenant's public pages: a save that sets or
// clears a BOOKING cap changes the booking window the manifest carries (UC-136 A11, M26-S19b).
// There is no feature filter on purpose: the refresh is best effort and cheap, and a feature check
// would be billing logic inside a handler. It declares `skipWhenSuspended: false`: a tenant
// suspended for payment can still save its plan (UC-136 A14), and the page must follow.
@Injectable()
export class PlanChangedHotsiteRevalidationHandler implements OnModuleInit {
  constructor(
    private readonly revalidateTenantHotsite: RevalidateTenantHotsiteUseCase,
    @Inject(EVENT_BUS) private readonly eventBus: IEventBus,
  ) {}

  onModuleInit(): void {
    this.eventBus.subscribe<PlanChanged>(
      PlanChanged.name,
      (event) => this.handle(event),
      RevalidateTenantHotsiteUseCase.CONSUMER_NAME_ON_PLAN_CHANGE,
      { skipWhenSuspended: false },
    );
  }

  async handle(event: PlanChanged): Promise<void> {
    await this.revalidateTenantHotsite.execute({
      tenantId: event.tenantId,
      correlationId: event.correlationId,
    });
  }
}
