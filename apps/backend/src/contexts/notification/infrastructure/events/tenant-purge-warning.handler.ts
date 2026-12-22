import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { EVENT_BUS, IEventBus } from '../../../../shared/ports/event-bus.port';
import { TenantPurgeWarning } from '../../../billing/domain/events/tenant-purge-warning.event';
import { SendTenantPurgeWarningNotificationUseCase } from '../../application/use-cases/send-tenant-purge-warning-notification/send-tenant-purge-warning-notification.use-case';

// Declares skipWhenSuspended: false (the warning exists for a suspended tenant, UC-132) and
// skipWhenPurging: true (the gate drops it once a purge is requested and fails closed when it cannot
// tell). It never sets `skipWhenSuspended: true`, which would drop every warning.
@Injectable()
export class TenantPurgeWarningHandler implements OnModuleInit {
  static readonly CONSUMER_NAME = 'send-tenant-purge-warning-notification';

  private readonly logger = new AppLogger(TenantPurgeWarningHandler.name);

  constructor(
    private readonly sendTenantPurgeWarningNotification: SendTenantPurgeWarningNotificationUseCase,
    @Inject(EVENT_BUS) private readonly eventBus: IEventBus,
  ) {}

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeWarning>(
      TenantPurgeWarning.name,
      (event) => this.handle(event),
      TenantPurgeWarningHandler.CONSUMER_NAME,
      { skipWhenSuspended: false, skipWhenPurging: true },
    );
  }

  async handle(event: TenantPurgeWarning): Promise<void> {
    this.logger.log('TenantPurgeWarning received', {
      tenantId: event.tenantId,
      correlationId: event.correlationId,
      eventId: event.eventId,
    });
    const d = event.data;
    try {
      await this.sendTenantPurgeWarningNotification.execute({
        tenantId: event.tenantId,
        eventId: event.eventId,
        correlationId: event.correlationId,
        purgeAt: d.purgeAt,
        daysBefore: d.daysBefore,
        recipientEmail: d.recipientEmail,
      });
    } catch (err) {
      // The fixed `event` field is what S23's log-based metric and alert read: do not rename it.
      this.logger.warn('notification_purge_warning_failed: will nack for retry', {
        event: 'notification_purge_warning_failed',
        tenantId: event.tenantId,
        eventId: event.eventId,
        correlationId: event.correlationId,
      });
      throw err;
    }
  }
}
