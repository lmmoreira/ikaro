// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LogDomainEventUseCase } from '../../../../shared/application/use-cases/log-domain-event.use-case';
import { Envelope } from '../../../../shared/domain/envelope';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IInboxRepository, INBOX_REPOSITORY } from '../../../../shared/ports/inbox.port';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import {
  BillingReminderDueCommandBuilder,
  ChargeIssuedEventBuilder,
  ChargePaidEventBuilder,
  PlanChangedEventBuilder,
  SubscriptionCancelledEventBuilder,
  SubscriptionPastDueEventBuilder,
  SubscriptionPriceChangeAnnouncedEventBuilder,
} from '../../../../test/builders/billing';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';

// M26-S03: the new Billing events travel through the real outbox (committed with the business
// write) to the audit-log consumer, and the reminder Command collapses on its business dedup key.
describe('Billing events through the outbox (integration)', () => {
  let dataSource: DataSource;
  let app: INestApplication;
  let txManager: ITransactionManager;
  let publisher: IOutboxPublisher;
  // The real inbox the app's own `BillingAuditLogHandler` claims into (shared.inbox).
  let auditInbox: IInboxRepository;
  const tenants: string[] = [];

  const newTenant = (): string => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    return tenantId;
  };

  beforeAll(async () => {
    ({ app, ds: dataSource } = await createBillingIntegrationApp({
      useRealOutbox: true,
      outboxConfig: { OUTBOX_INLINE_DISPATCH_ENABLED: true },
    }));
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    publisher = app.get<IOutboxPublisher>(OUTBOX_PUBLISHER);
    auditInbox = app.get<IInboxRepository>(INBOX_REPOSITORY, { strict: false });
  });

  afterEach(async () => {
    if (tenants.length > 0) {
      await deleteOutboxRows(dataSource, tenants);
      tenants.length = 0;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('publishes each new domain event after commit and the audit-log consumer claims it', async () => {
    const tenantA = newTenant();
    const tenantB = newTenant();
    const events: Envelope[] = [
      new ChargeIssuedEventBuilder().withTenantId(tenantA).build(),
      new ChargePaidEventBuilder().withTenantId(tenantA).build(),
      new SubscriptionPastDueEventBuilder().withTenantId(tenantA).build(),
      new SubscriptionCancelledEventBuilder().withTenantId(tenantA).build(),
      new PlanChangedEventBuilder().withTenantId(tenantA).build(),
      new SubscriptionPriceChangeAnnouncedEventBuilder().withTenantId(tenantB).build(),
    ];

    await txManager.run(async () => {
      for (const event of events) await publisher.publish(event);
    });

    for (const event of events) {
      expect(
        await auditInbox.hasBeenProcessed(event.eventId, LogDomainEventUseCase.CONSUMER_NAME),
      ).toBe(true);
    }
    const rows = await findOutboxRows(dataSource, { tenantIds: [tenantA] });
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.publishedAt !== null)).toBe(true);
    expect(await findOutboxRows(dataSource, { tenantIds: [tenantB] })).toHaveLength(1);
  });

  it('leaves no outbox row and no audit-log call when the transaction rolls back', async () => {
    const tenantId = newTenant();

    const event = new ChargeIssuedEventBuilder().withTenantId(tenantId).build();

    await expect(
      txManager.run(async () => {
        await publisher.publish(event);
        throw new Error('a later step failed');
      }),
    ).rejects.toThrow('a later step failed');

    expect(await findOutboxRows(dataSource, { tenantIds: [tenantId] })).toHaveLength(0);
    expect(
      await auditInbox.hasBeenProcessed(event.eventId, LogDomainEventUseCase.CONSUMER_NAME),
    ).toBe(false);
  });

  it('collapses two BillingReminderDue commands with the same business key into one outbox row, whatever the recipient', async () => {
    const tenantId = newTenant();
    const build = (recipientEmail: string | null) =>
      new BillingReminderDueCommandBuilder()
        .withTenantId(tenantId)
        .withSubscriptionId('sub-1')
        .withKind('CHARGE_DUE_SOON')
        .withDaysOffset(3)
        .withChargeId('charge-1')
        .withRecipientEmail(recipientEmail)
        .build();

    await txManager.run(() => publisher.publish(build('a@example.test')));
    await txManager.run(() => publisher.publish(build(null)));

    const rows = await findOutboxRows(dataSource, { tenantIds: [tenantId] });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.dedupKey).toBe(
      'BillingReminderDue:' + tenantId + ':sub-1:CHARGE_DUE_SOON:3:charge-1',
    );
  });

  it('keeps reminders for different milestones apart (another offset is another row)', async () => {
    const tenantId = newTenant();
    const build = (daysOffset: number) =>
      new BillingReminderDueCommandBuilder()
        .withTenantId(tenantId)
        .withSubscriptionId('sub-1')
        .withDaysOffset(daysOffset)
        .build();

    await txManager.run(() => publisher.publish(build(3)));
    await txManager.run(() => publisher.publish(build(1)));

    expect(await findOutboxRows(dataSource, { tenantIds: [tenantId] })).toHaveLength(2);
  });
});
