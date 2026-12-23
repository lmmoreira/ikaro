import { TenantPurgeWarningEventBuilder } from '../../../../test/builders/billing';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import {
  BILLING_FIXTURE_TENANT_ID,
  BillingNotificationFixture,
} from '../../../../test/utils/billing-notification-fixture';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { SendTenantPurgeWarningNotificationUseCase } from '../../application/use-cases/send-tenant-purge-warning-notification/send-tenant-purge-warning-notification.use-case';
import { TenantPurgeWarningHandler } from './tenant-purge-warning.handler';

describe('TenantPurgeWarningHandler', () => {
  let fixture: BillingNotificationFixture;
  let useCase: SendTenantPurgeWarningNotificationUseCase;
  let eventBus: InMemoryEventBus;
  let handler: TenantPurgeWarningHandler;

  const event = (): TenantPurgeWarningEventBuilder =>
    new TenantPurgeWarningEventBuilder().withTenantId(BILLING_FIXTURE_TENANT_ID);

  beforeEach(() => {
    fixture = new BillingNotificationFixture();
    fixture.access.seedSuspended(BILLING_FIXTURE_TENANT_ID);
    // The use case reads Billing's access answer through property injection, so the spec sets it.
    useCase = Object.assign(fixture.build(SendTenantPurgeWarningNotificationUseCase), {
      tenantAccess: fixture.access,
    });
    eventBus = new InMemoryEventBus();
    handler = new TenantPurgeWarningHandler(useCase, eventBus);
  });

  it('hands_the_event_to_its_use_case_once_with_the_event_id_and_the_correlation_id', async () => {
    const executeSpy = jest.spyOn(useCase, 'execute');
    const received = event().withCorrelationId('corr-from-event').build();

    await handler.handle(received);

    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(executeSpy).toHaveBeenCalledWith({
      tenantId: BILLING_FIXTURE_TENANT_ID,
      eventId: received.eventId,
      correlationId: 'corr-from-event',
      purgeAt: received.data.purgeAt,
      daysBefore: 7,
      recipientEmail: received.data.recipientEmail,
    });
  });

  it('logs_notification_purge_warning_failed_without_the_address_and_rethrows_so_pub_sub_retries', async () => {
    jest.spyOn(useCase, 'execute').mockRejectedValueOnce(new Error('smtp down'));
    const warn = jest.spyOn(AppLogger.prototype, 'warn');
    const received = event().withRecipientEmail('secret@example.test').build();

    await expect(handler.handle(received)).rejects.toThrow('smtp down');

    const [, context] = warn.mock.calls.find(([message]) =>
      String(message).startsWith('notification_purge_warning_failed'),
    )!;
    expect(context).toEqual(
      expect.objectContaining({
        event: 'notification_purge_warning_failed',
        tenantId: BILLING_FIXTURE_TENANT_ID,
        eventId: received.eventId,
      }),
    );
    expect(JSON.stringify(context)).not.toContain('secret@example.test');
  });

  it('subscribes_to_TenantPurgeWarning_under_its_own_consumer_name_with_the_gate_flags', () => {
    handler.onModuleInit();

    expect(eventBus.subscriptions).toEqual([
      expect.objectContaining({
        eventName: 'TenantPurgeWarning',
        consumerName: 'send-tenant-purge-warning-notification',
        options: { skipWhenSuspended: false, skipWhenPurging: true },
      }),
    ]);
  });
});
