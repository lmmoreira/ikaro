import { SendTenantPurgeWarningNotificationDtoBuilder } from '../../../../../test/builders/notification';
import {
  BillingNotificationFixture,
  BILLING_FIXTURE_OTHER_TENANT_ID,
  BILLING_FIXTURE_TENANT_ID,
} from '../../../../../test/utils/billing-notification-fixture';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import { SendTenantPurgeWarningNotificationUseCase } from './send-tenant-purge-warning-notification.use-case';

// The use case reads Billing's access answer through property injection, so the spec sets it.
function withAccess(
  fixture: BillingNotificationFixture,
): SendTenantPurgeWarningNotificationUseCase {
  const useCase = fixture.build(SendTenantPurgeWarningNotificationUseCase);
  return Object.assign(useCase, { tenantAccess: fixture.access });
}

describe('SendTenantPurgeWarningNotificationUseCase (UC-132)', () => {
  let fixture: BillingNotificationFixture;
  let useCase: SendTenantPurgeWarningNotificationUseCase;

  const dto = (): SendTenantPurgeWarningNotificationDtoBuilder =>
    new SendTenantPurgeWarningNotificationDtoBuilder().withTenantId(BILLING_FIXTURE_TENANT_ID);

  beforeEach(() => {
    fixture = new BillingNotificationFixture();
    fixture.access.seedSuspended(BILLING_FIXTURE_TENANT_ID);
    useCase = withAccess(fixture);
  });

  it('sends_the_warning_to_the_billing_email_with_the_date_in_the_tenant_timezone_and_the_billing_link', async () => {
    const result = await useCase.execute(
      dto()
        .withPurgeAt('2027-03-20T02:30:00.000Z')
        .withRecipientEmail('billing@example.test')
        .build(),
    );

    expect(result).toEqual({ emailSent: true });
    const [message] = fixture.dispatcher.dispatched;
    expect(message!.notificationType).toBe(NotificationTemplateKey.TENANT_PURGE_WARNING);
    expect(message!.to).toBe('billing@example.test');
    // 02:30 UTC is still the 19th in America/Sao_Paulo.
    expect(message!.body).toContain('19/03/2027');
    expect(message!.body).toContain('/dashboard/billing');
    expect(message!.subject).toContain('7');
  });

  it('falls_back_to_every_manager_when_the_event_carries_no_billing_email', async () => {
    await useCase.execute(dto().withRecipientEmail(null).build());

    expect(fixture.dispatcher.dispatched.map((m) => m.to).sort()).toEqual([
      'ana@example.com',
      'bruno@example.com',
    ]);
  });

  it.each(['pt-BR', 'en'])(
    'renders_in_%s_without_promising_an_export_and_names_both_ways_out',
    async (locale) => {
      const localized = new BillingNotificationFixture(locale);
      localized.access.seedSuspended(BILLING_FIXTURE_TENANT_ID);
      const send = withAccess(localized);

      await send.execute(dto().build());

      const [message] = localized.dispatcher.dispatched;
      expect(message!.body).not.toMatch(/export|exporta/i);
      expect(message!.body).toMatch(
        locale === 'en' ? /settle the payment/ : /regularize o pagamento/,
      );
      expect(message!.body).toMatch(
        locale === 'en' ? /contact our support/ : /contato com o nosso suporte/,
      );
    },
  );

  it('sends_nothing_and_writes_no_log_row_for_a_tenant_reactivated_or_paid_since_the_mark', async () => {
    fixture.access.seed(BILLING_FIXTURE_TENANT_ID, {
      status: 'ACTIVE',
      suspensionReason: null,
      operational: true,
      features: [],
    });

    const result = await useCase.execute(dto().build());

    expect(result).toEqual({ emailSent: false });
    expect(fixture.dispatcher.dispatched).toEqual([]);
    expect(fixture.logRepo.all).toEqual([]);
  });

  it('fails_the_delivery_when_the_access_lookup_is_degraded_instead_of_acknowledging_a_warning_it_never_sent', async () => {
    fixture.access.seed(BILLING_FIXTURE_TENANT_ID, {
      status: 'ACTIVE',
      suspensionReason: null,
      operational: true,
      features: [],
      degraded: true,
    });

    await expect(useCase.execute(dto().build())).rejects.toThrow('degraded');
    expect(fixture.dispatcher.dispatched).toEqual([]);
    expect(fixture.logRepo.all).toEqual([]);
  });

  it('a_redelivery_after_a_send_is_deduped_by_the_event_id', async () => {
    const event = dto().withEventId('eeeeeeee-0000-4000-8000-0000000027ff').build();

    await useCase.execute(event);
    await useCase.execute(event);

    expect(fixture.dispatcher.dispatched).toHaveLength(1);
    expect(fixture.logRepo.all).toHaveLength(1);
  });

  it('writes_the_log_row_under_the_tenant_of_the_event_and_never_touches_another_tenant', async () => {
    fixture.setTenant(BILLING_FIXTURE_OTHER_TENANT_ID);
    fixture.access.seedSuspended(BILLING_FIXTURE_OTHER_TENANT_ID);

    await useCase.execute(dto().build());

    expect(fixture.logRepo.all.every((row) => row.tenantId === BILLING_FIXTURE_TENANT_ID)).toBe(
      true,
    );
    expect(fixture.access.getAccessCalls).toEqual([BILLING_FIXTURE_TENANT_ID]);
  });
});
