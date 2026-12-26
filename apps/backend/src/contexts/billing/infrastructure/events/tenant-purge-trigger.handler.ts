import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { ITriggerBus, TRIGGER_BUS } from '../../../../shared/ports/trigger-bus.port';
import { RunTenantPurgeSweepJob } from '../../application/jobs/run-tenant-purge-sweep.job';
import { CRON_BILLING_TENANT_PURGE_TRIGGER } from './cron-trigger-names.constants';

/**
 * The daily `cron-billing-tenant-purge` trigger (UC-132): calls exactly one job and rethrows, so a
 * failed run is nacked and redelivered. The trigger carries no payload and no tenant: the job
 * chooses its own scope from the clock, and a fresh correlation id is minted for the run. Its
 * scheduler job is created paused (M27-S23); a manual trigger is a deliberate operator action.
 */
@Injectable()
export class TenantPurgeTriggerHandler implements OnModuleInit {
  static readonly CONSUMER_NAME = 'billing-tenant-purge';

  private readonly logger = new AppLogger(TenantPurgeTriggerHandler.name);

  constructor(
    @Inject(RunTenantPurgeSweepJob)
    private readonly sweep: Pick<RunTenantPurgeSweepJob, 'run'>,
    @Inject(TRIGGER_BUS) private readonly triggerBus: ITriggerBus,
  ) {}

  onModuleInit(): void {
    this.triggerBus.registerTrigger(
      CRON_BILLING_TENANT_PURGE_TRIGGER,
      () => this.handle(),
      TenantPurgeTriggerHandler.CONSUMER_NAME,
    );
  }

  async handle(): Promise<void> {
    const correlationId = uuidv7();
    this.logger.log(`${CRON_BILLING_TENANT_PURGE_TRIGGER} trigger received`, { correlationId });
    try {
      await this.sweep.run({ correlationId });
    } catch (err) {
      this.logger.error(
        'TenantPurgeTriggerHandler failed, will nack for retry',
        err instanceof Error ? err.stack : String(err),
        { correlationId },
      );
      throw err;
    }
  }
}
