import { InMemoryNotificationDispatcher } from '../../../../../test/infrastructure/in-memory-notification-dispatcher';
import { InMemoryNotificationLogRepository } from '../../../../../test/repositories/notification/in-memory-notification-log.repository';
import { InMemoryInboxRepository } from '../../../../../test/infrastructure/in-memory-inbox.repository';
import { InMemoryNotificationPlatformPort } from '../../../../../test/infrastructure/in-memory-notification-platform.port';
import { InMemoryNotificationTemplateRepository } from '../../../../../test/repositories/notification/in-memory-notification-template.repository';
import { JsonLocalizationAdapter } from '../../../infrastructure/adapters/json-localization.adapter';
import { SendBookingApprovedNotificationDtoBuilder } from '../../../../../test/builders/notification/index';
import { NotificationTemplate } from '../../../domain/notification-template.aggregate';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import { SendBookingApprovedNotificationUseCase } from './send-booking-approved-notification.use-case';
import { InMemoryTenantAdmittedTransaction } from '../../../../../test/infrastructure/in-memory-tenant-admitted-transaction';

const TENANT_ID = 'aaaaaaaa-0001-4000-8000-000000000001';
const EVENT_ID = 'cccccccc-0001-4000-8000-000000000001';

const dto = new SendBookingApprovedNotificationDtoBuilder()
  .withTenantId(TENANT_ID)
  .withEventId(EVENT_ID)
  .build();

describe('SendBookingApprovedNotificationUseCase', () => {
  let logRepo: InMemoryNotificationLogRepository;
  let inboxRepo: InMemoryInboxRepository;
  let dispatcher: InMemoryNotificationDispatcher;
  let tenantPort: InMemoryNotificationPlatformPort;
  let templateRepo: InMemoryNotificationTemplateRepository;
  let localizationPort: JsonLocalizationAdapter;
  let useCase: SendBookingApprovedNotificationUseCase;

  beforeEach(() => {
    logRepo = new InMemoryNotificationLogRepository();
    inboxRepo = new InMemoryInboxRepository();
    dispatcher = new InMemoryNotificationDispatcher();
    tenantPort = new InMemoryNotificationPlatformPort();
    templateRepo = new InMemoryNotificationTemplateRepository();
    localizationPort = new JsonLocalizationAdapter();

    tenantPort.setTenantInfo(TENANT_ID, {
      id: TENANT_ID,
      name: 'Lava Car',
      slug: 'lavacar',
      timezone: 'America/Sao_Paulo',
      locale: 'pt-BR',
      replyToEmail: null,
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
    });
    templateRepo.seed(
      NotificationTemplate.create({
        tenantId: TENANT_ID,
        triggerEvent: NotificationTemplateKey.BOOKING_APPROVED_CUSTOMER,
        channel: 'EMAIL',
        locale: 'pt-BR',
        subject: 'DB SUBJECT (unused — sourced from ILocalizationPort)',
        body: 'DB BODY (unused)',
      }),
    );

    useCase = new SendBookingApprovedNotificationUseCase(
      logRepo,
      inboxRepo,
      dispatcher,
      tenantPort,
      new InMemoryTenantAdmittedTransaction(),
      templateRepo,
      localizationPort,
    );
  });

  it('dispatches confirmation email to customer with timezone-converted time', async () => {
    const result = await useCase.execute(dto);

    expect(result.emailSent).toBe(true);
    expect(dispatcher.dispatched).toHaveLength(1);

    const msg = dispatcher.dispatched[0];
    expect(msg.to).toBe('joao@example.com');
    expect(msg.subject).toBe('Seu agendamento foi confirmado!');
    expect(msg.channel).toBe('EMAIL');
    // 2026-06-15T16:00:00Z in America/Sao_Paulo (UTC-3) = 13:00
    expect(msg.body).toContain('<strong>Horário:</strong> 13:00');
    expect(msg.body).toContain('<strong>Data:</strong> 15/06/2026');
    expect(msg.body).not.toContain('2026-06-15');
    expect(msg.body).not.toContain('{{');

    const logs = logRepo.all;
    expect(logs).toHaveLength(1);
    expect(logs[0].notificationType).toBe('booking-approved-customer');
    expect(logs[0].tenantId).toBe(TENANT_ID);
  });

  it('falls back to America/Sao_Paulo when tenant info is unavailable', async () => {
    const emptyTenantPort = new InMemoryNotificationPlatformPort();
    const uc = new SendBookingApprovedNotificationUseCase(
      logRepo,
      inboxRepo,
      dispatcher,
      emptyTenantPort,
      new InMemoryTenantAdmittedTransaction(),
      templateRepo,
      localizationPort,
    );
    const result = await uc.execute(dto);
    expect(result.emailSent).toBe(true);
    expect(dispatcher.dispatched[0].body).toBeDefined();
  });

  it('returns emailSent=false and logs warning when no template found', async () => {
    const emptyTemplateRepo = new InMemoryNotificationTemplateRepository();
    const uc = new SendBookingApprovedNotificationUseCase(
      logRepo,
      inboxRepo,
      dispatcher,
      tenantPort,
      new InMemoryTenantAdmittedTransaction(),
      emptyTemplateRepo,
      localizationPort,
    );

    const result = await uc.execute(dto);

    expect(result.emailSent).toBe(false);
    expect(dispatcher.dispatched).toHaveLength(0);
  });

  it('is idempotent: second call with same eventId sends no email', async () => {
    await useCase.execute(dto);
    dispatcher.clear();
    const result = await useCase.execute(dto);

    expect(result.emailSent).toBe(false);
    expect(dispatcher.dispatched).toHaveLength(0);
    expect(logRepo.all).toHaveLength(1);
  });

  it('tenant isolation: log is scoped to correct tenantId', async () => {
    await useCase.execute(dto);
    expect(logRepo.all.every((l) => l.tenantId === TENANT_ID)).toBe(true);
  });

  it('saves FAILED log and rethrows when dispatch fails', async () => {
    dispatcher.failNext(new Error('SMTP timeout'));

    await expect(useCase.execute(dto)).rejects.toThrow('SMTP timeout');

    expect(dispatcher.dispatched).toHaveLength(0);
    const logs = logRepo.all;
    expect(logs).toHaveLength(1);
    expect(logs[0].status).toBe('FAILED');
    expect(logs[0].errorMessage).toContain('SMTP timeout');
    const isDup = await inboxRepo.hasBeenProcessed(EVENT_ID, 'booking-approved-customer:EMAIL');
    expect(isDup).toBe(false);
  });

  it('writes the English copy, US date and 12-hour clock for an en tenant', async () => {
    tenantPort.setTenantInfo(TENANT_ID, {
      id: TENANT_ID,
      name: 'Lava Car',
      slug: 'lavacar',
      timezone: 'America/Sao_Paulo',
      locale: 'en',
      replyToEmail: null,
    });

    await useCase.execute(dto);

    const msg = dispatcher.dispatched[0];
    expect(msg.body).toContain('<strong>Date:</strong> 06/15/2026');
    expect(msg.body).toContain('<strong>Time:</strong> 1:00 PM');
  });

  it('escapes the customer name', async () => {
    const hostile = new SendBookingApprovedNotificationDtoBuilder()
      .withTenantId(TENANT_ID)
      .withEventId('cccccccc-0001-4000-8000-0000000000aa')
      .withContactName('<img src=x>')
      .build();

    await useCase.execute(hostile);

    expect(dispatcher.dispatched[0].body).not.toContain('<img');
    expect(dispatcher.dispatched[0].body).toContain('&lt;img src=x&gt;');
  });
});
