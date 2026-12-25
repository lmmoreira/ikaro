import { Inject, Injectable } from '@nestjs/common';
import { EVENT_BUS, IEventBus } from '../../../../shared/ports/event-bus.port';
import {
  ITenantPurgeFailureRecorder,
  TENANT_PURGE_FAILURE_RECORDER,
} from '../../../../shared/ports/tenant-purge-failure-recorder.port';
import { TenantPurgeRequested } from '../../../../shared/purge/events/tenant-purge-requested.event';
import type { PurgeParticipant } from '../../../../shared/purge/purge-participants';
import { PURGE_REASONS } from '../../../../shared/purge/purge-reason';
import {
  TenantPurgeParticipantHandler,
  type TenantPurgePhaseEvent,
} from '../../../../shared/purge/tenant-purge-participant.handler';
import {
  PurgeProviderTenantDataUseCase,
  type PurgeProviderTenantDataUseCaseInput,
} from '../../application/use-cases/purge-provider-tenant-data.use-case';

/**
 * The PROVIDER participant (UC-132, M27-S11). It answers `TenantPurgeRequested` only: it cancels the
 * tenant's open charges at the payment provider and needs no other participant's result, so it runs
 * with the other seven, never with the root. `skipWhenSuspended: false` because the tenant is denied
 * for the whole purge. It is not `TenantPurgeContextCompletedHandler` (the coordinator that records
 * each completion).
 */
@Injectable()
export class TenantPurgeProviderHandler extends TenantPurgeParticipantHandler<PurgeProviderTenantDataUseCaseInput> {
  protected readonly participant: PurgeParticipant = 'PROVIDER';

  constructor(
    // Explicit `@Inject`: the base class's own `@Inject(EVENT_BUS)` sits at index 0 of the same
    // inherited metadata array and would win over the reflected type of this parameter.
    @Inject(PurgeProviderTenantDataUseCase)
    private readonly purgeProviderTenantData: Pick<PurgeProviderTenantDataUseCase, 'execute'>,
    @Inject(EVENT_BUS) eventBus: IEventBus,
    @Inject(TENANT_PURGE_FAILURE_RECORDER) failureRecorder: ITenantPurgeFailureRecorder,
  ) {
    super(eventBus, failureRecorder);
  }

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeRequested>(
      TenantPurgeRequested.name,
      (event) => this.handle(event),
      PurgeProviderTenantDataUseCase.CONSUMER_NAME,
      { skipWhenSuspended: false },
    );
  }

  protected toInput(event: TenantPurgePhaseEvent): PurgeProviderTenantDataUseCaseInput {
    // A delivery is the parsed JSON of the envelope (a plain object, never a class instance), so
    // the event is recognised by its name and payload, not by `instanceof`.
    const reason = PURGE_REASONS.find(
      (candidate) =>
        event.eventName === TenantPurgeRequested.name &&
        candidate === (event.data as { reason?: unknown }).reason,
    );
    if (reason === undefined) {
      throw new TypeError(`TenantPurgeProviderHandler cannot run ${event.eventName}`);
    }
    return {
      tenantId: event.tenantId,
      purgeJobId: event.data.purgeJobId,
      correlationId: event.correlationId,
      reason,
    };
  }

  protected execute(input: PurgeProviderTenantDataUseCaseInput): Promise<unknown> {
    return this.purgeProviderTenantData.execute(input);
  }
}
