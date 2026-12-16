import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { EVENT_BUS, IEventBus } from '../../../../shared/ports/event-bus.port';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { RecordTenantPurgeStepUseCase } from '../../application/use-cases/record-tenant-purge-step.use-case';

/**
 * Billing's purge coordinator: records each participant's completion (UC-132 steps 3 and 4). It is
 * not a participant, so it does not use `TenantPurgeParticipantHandler` (that base prefixes errors
 * with `[PARTICIPANT]`). It declares `{ skipWhenSuspended: false }` and never `skipWhenPurging`: the
 * tenant is denied for the whole purge, and a completion is exactly the event that must still run.
 * The event only names the participant; the use case reads the durable result itself. The class
 * name is unique across the codebase on purpose: the Pub/Sub catalog generator keys by bare class name.
 */
@Injectable()
export class TenantPurgeContextCompletedHandler implements OnModuleInit {
  static readonly CONSUMER_NAME = 'billing-tenant-purge-step-recorder';

  private readonly logger = new AppLogger(TenantPurgeContextCompletedHandler.name);

  constructor(
    @Inject(EVENT_BUS) private readonly eventBus: IEventBus,
    private readonly recordStep: RecordTenantPurgeStepUseCase,
  ) {}

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeContextCompleted>(
      TenantPurgeContextCompleted.name,
      (event) => this.handle(event),
      TenantPurgeContextCompletedHandler.CONSUMER_NAME,
      { skipWhenSuspended: false },
    );
  }

  async handle(event: TenantPurgeContextCompleted): Promise<void> {
    try {
      await this.recordStep.execute({
        tenantId: event.tenantId,
        jobId: event.data.purgeJobId,
        participant: event.data.participant,
        correlationId: event.correlationId,
      });
    } catch (err) {
      this.logger.error(
        'TenantPurgeContextCompletedHandler failed, will nack for retry',
        err instanceof Error ? err.stack : String(err),
        { tenantId: event.tenantId, correlationId: event.correlationId },
      );
      throw err;
    }
  }
}
