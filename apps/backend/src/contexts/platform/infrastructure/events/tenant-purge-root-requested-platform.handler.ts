import { Inject, Injectable } from '@nestjs/common';
import { EVENT_BUS, IEventBus } from '../../../../shared/ports/event-bus.port';
import {
  ITenantPurgeFailureRecorder,
  TENANT_PURGE_FAILURE_RECORDER,
} from '../../../../shared/ports/tenant-purge-failure-recorder.port';
import type { PurgeParticipant } from '../../../../shared/purge/purge-participants';
import { TenantPurgeRootRequested } from '../../../../shared/purge/events/tenant-purge-root-requested.event';
import {
  TenantPurgeParticipantHandler,
  type TenantPurgePhaseEvent,
} from '../../../../shared/purge/tenant-purge-participant.handler';
import {
  PurgeTenantRootUseCase,
  type PurgeTenantRootUseCaseInput,
} from '../../application/use-cases/purge-tenant-root.use-case';

/**
 * Platform's only purge handler (UC-132, M27-S14): it answers `TenantPurgeRootRequested`, never
 * `TenantPurgeRequested`, so nothing in Platform is deleted before the other eight participants
 * finish. `skipWhenSuspended: false` because the tenant is denied for the whole purge.
 */
@Injectable()
export class TenantPurgeRootRequestedPlatformHandler extends TenantPurgeParticipantHandler<PurgeTenantRootUseCaseInput> {
  protected readonly participant: PurgeParticipant = 'PLATFORM';

  constructor(
    // Explicit `@Inject`: the base class's own `@Inject(EVENT_BUS)` sits at index 0 of the same
    // inherited metadata array and would win over the reflected type of this parameter (without
    // it Nest injected the event bus here and the first real delivery threw `execute is not a function`).
    @Inject(PurgeTenantRootUseCase)
    private readonly purgeTenantRoot: PurgeTenantRootUseCase,
    @Inject(EVENT_BUS) eventBus: IEventBus,
    @Inject(TENANT_PURGE_FAILURE_RECORDER) failureRecorder: ITenantPurgeFailureRecorder,
  ) {
    super(eventBus, failureRecorder);
  }

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeRootRequested>(
      TenantPurgeRootRequested.name,
      (event) => this.handle(event),
      PurgeTenantRootUseCase.CONSUMER_NAME,
      { skipWhenSuspended: false },
    );
  }

  protected toInput(event: TenantPurgePhaseEvent): PurgeTenantRootUseCaseInput {
    return {
      tenantId: event.tenantId,
      purgeJobId: event.data.purgeJobId,
      correlationId: event.correlationId,
    };
  }

  protected execute(input: PurgeTenantRootUseCaseInput): Promise<unknown> {
    return this.purgeTenantRoot.execute(input);
  }
}
