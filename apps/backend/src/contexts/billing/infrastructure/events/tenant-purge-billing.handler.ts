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
  PurgeBillingTenantDataUseCase,
  type PurgeBillingTenantDataUseCaseInput,
} from '../../application/use-cases/purge-billing-tenant-data.use-case';

/**
 * The BILLING participant (UC-132, M27-S12). It answers `TenantPurgeRequested` only: the billing
 * rows it changes are needed by no other participant, so it runs with the other seven, never with
 * the root. `skipWhenSuspended: false` because the tenant is denied for the whole purge. It is not
 * `TenantPurgeContextCompletedHandler` (the coordinator that records each completion).
 */
@Injectable()
export class TenantPurgeBillingHandler extends TenantPurgeParticipantHandler<PurgeBillingTenantDataUseCaseInput> {
  protected readonly participant: PurgeParticipant = 'BILLING';

  constructor(
    // Explicit `@Inject`: the base class's own `@Inject(EVENT_BUS)` sits at index 0 of the same
    // inherited metadata array and would win over the reflected type of this parameter.
    @Inject(PurgeBillingTenantDataUseCase)
    private readonly purgeBillingTenantData: PurgeBillingTenantDataUseCase,
    @Inject(EVENT_BUS) eventBus: IEventBus,
    @Inject(TENANT_PURGE_FAILURE_RECORDER) failureRecorder: ITenantPurgeFailureRecorder,
  ) {
    super(eventBus, failureRecorder);
  }

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeRequested>(
      TenantPurgeRequested.name,
      (event) => this.handle(event),
      PurgeBillingTenantDataUseCase.CONSUMER_NAME,
      { skipWhenSuspended: false },
    );
  }

  protected toInput(event: TenantPurgePhaseEvent): PurgeBillingTenantDataUseCaseInput {
    // A delivery is the parsed JSON of the envelope (a plain object, never a class instance), so
    // the event is recognised by its name and payload, not by `instanceof`.
    const reason = PURGE_REASONS.find(
      (candidate) =>
        event.eventName === TenantPurgeRequested.name &&
        candidate === (event.data as { reason?: unknown }).reason,
    );
    if (reason === undefined) {
      throw new TypeError(`TenantPurgeBillingHandler cannot run ${event.eventName}`);
    }
    return {
      tenantId: event.tenantId,
      purgeJobId: event.data.purgeJobId,
      correlationId: event.correlationId,
      reason,
    };
  }

  protected execute(input: PurgeBillingTenantDataUseCaseInput): Promise<unknown> {
    return this.purgeBillingTenantData.execute(input);
  }
}
