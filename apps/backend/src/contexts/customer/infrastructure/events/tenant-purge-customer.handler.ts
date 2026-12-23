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
  PurgeCustomerTenantDataUseCase,
  type PurgeCustomerTenantDataUseCaseInput,
} from '../../application/use-cases/purge-customer-tenant-data.use-case';

/**
 * The CUSTOMER participant (UC-132, M27-S07). It answers `TenantPurgeRequested` only: the customer
 * schema holds no row another participant needs, so it runs with the other seven, never with the
 * root. `skipWhenSuspended: false` because the tenant is denied for the whole purge.
 */
@Injectable()
export class TenantPurgeCustomerHandler extends TenantPurgeParticipantHandler<PurgeCustomerTenantDataUseCaseInput> {
  protected readonly participant: PurgeParticipant = 'CUSTOMER';

  constructor(
    // Explicit `@Inject`: the base class's own `@Inject(EVENT_BUS)` sits at index 0 of the same
    // inherited metadata array and would win over the reflected type of this parameter.
    @Inject(PurgeCustomerTenantDataUseCase)
    private readonly purgeCustomerTenantData: PurgeCustomerTenantDataUseCase,
    @Inject(EVENT_BUS) eventBus: IEventBus,
    @Inject(TENANT_PURGE_FAILURE_RECORDER) failureRecorder: ITenantPurgeFailureRecorder,
  ) {
    super(eventBus, failureRecorder);
  }

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeRequested>(
      TenantPurgeRequested.name,
      (event) => this.handle(event),
      PurgeCustomerTenantDataUseCase.CONSUMER_NAME,
      { skipWhenSuspended: false },
    );
  }

  protected toInput(event: TenantPurgePhaseEvent): PurgeCustomerTenantDataUseCaseInput {
    // A delivery is the parsed JSON of the envelope (a plain object, never a class instance), so
    // the event is recognised by its name and payload, not by `instanceof`.
    const reason = PURGE_REASONS.find(
      (candidate) =>
        event.eventName === TenantPurgeRequested.name &&
        candidate === (event.data as { reason?: unknown }).reason,
    );
    if (reason === undefined) {
      throw new TypeError(`TenantPurgeCustomerHandler cannot run ${event.eventName}`);
    }
    return {
      tenantId: event.tenantId,
      purgeJobId: event.data.purgeJobId,
      correlationId: event.correlationId,
      reason,
    };
  }

  protected execute(input: PurgeCustomerTenantDataUseCaseInput): Promise<unknown> {
    return this.purgeCustomerTenantData.execute(input);
  }
}
