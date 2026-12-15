import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryTenantRepository } from '../../../../test/repositories/platform/in-memory-tenant.repository';
import {
  TenantBuilder,
  TenantSettingsPropsBuilder,
} from '../../../../test/builders/platform/index';
import { CountryCodeValidationError } from '../../../../shared/value-objects/country-code.vo';
import {
  PlatformDomainError,
  TenantInactiveError,
  TenantNotFoundError,
  TenantTimezoneImmutableError,
} from '../../domain/errors/platform-domain.error';
import { TenantSettings } from '../../domain/value-objects/tenant-settings.vo';
import { UpdateTenantSettingsUseCase } from './update-tenant-settings.use-case';

describe('UpdateTenantSettingsUseCase', () => {
  let tenantRepo: InMemoryTenantRepository;
  let useCase: UpdateTenantSettingsUseCase;

  beforeEach(() => {
    tenantRepo = new InMemoryTenantRepository();
    useCase = new UpdateTenantSettingsUseCase(tenantRepo, new InMemoryTenantAdmittedTransaction());
  });

  it('throws TenantNotFoundError when the tenant does not exist', async () => {
    await expect(
      useCase.execute({ tenantId: 'non-existent-id', settings: { loyalty: { expiryDays: 90 } } }),
    ).rejects.toThrow(TenantNotFoundError);
  });

  it('merges partial loyalty settings without wiping other fields', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { loyalty: { expiryDays: 90 } },
    });

    expect(result.settings.loyalty.expiryDays).toBe(90);
    expect(result.settings.loyalty.enableNotifications).toBe(true);
    expect(result.settings.loyalty.expiryWarningDays).toBe(7);
    expect(result.settings.booking.cancellationWindowHours).toBe(48);
  });

  it('merges partial booking settings without touching loyalty or businessHours', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { booking: { cancellationWindowHours: 24 } },
    });

    expect(result.settings.booking.cancellationWindowHours).toBe(24);
    expect(result.settings.booking.maxBookingAdvanceDays).toBe(90);
    expect(result.settings.loyalty.expiryDays).toBe(180);
  });

  it.each([
    [
      'retentionMonths',
      { retentionMonths: 12 },
      { retentionMonths: 12, maxSubmissionsPerDay: 100, maxSubmissionsPerIpPerDay: 3 },
    ],
    [
      'maxSubmissionsPerDay',
      { maxSubmissionsPerDay: 250 },
      { retentionMonths: 6, maxSubmissionsPerDay: 250, maxSubmissionsPerIpPerDay: 3 },
    ],
    [
      'maxSubmissionsPerIpPerDay',
      { maxSubmissionsPerIpPerDay: 25 },
      { retentionMonths: 6, maxSubmissionsPerDay: 100, maxSubmissionsPerIpPerDay: 25 },
    ],
  ])(
    'merges a partial leadForm %s update without wiping sibling fields',
    async (_field, update, expected) => {
      const tenant = new TenantBuilder().build();
      await tenantRepo.save(tenant);

      const result = await useCase.execute({
        tenantId: tenant.id,
        settings: { leadForm: update },
      });

      expect(result.settings.leadForm).toEqual(expected);
    },
  );

  it('updates one day of businessHours, keeps the others and keeps the timezone', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { businessHours: { tuesday: { open: '10:00', close: '16:00' } } },
    });

    expect(result.settings.businessHours.timezone).toBe('America/Sao_Paulo');
    expect(result.settings.businessHours.monday).toEqual({ open: '09:00', close: '18:00' });
    expect(result.settings.businessHours.tuesday).toEqual({ open: '10:00', close: '16:00' });
  });

  it('accepts a body that restates the stored timezone alongside other changes', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: {
        businessHours: { timezone: 'America/Sao_Paulo' },
        booking: { cancellationWindowHours: 24 },
      },
    });

    expect(result.settings.businessHours.timezone).toBe('America/Sao_Paulo');
    expect(result.settings.booking.cancellationWindowHours).toBe(24);
  });

  // Negative guarantee (TD61): the timezone is set at provisioning and no settings path changes it.
  // Billing keeps an immutable snapshot of it, so a manager's edit would drift every Billing date.
  it('refuses a changed timezone with TenantTimezoneImmutableError and stores nothing', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    await expect(
      useCase.execute({
        tenantId: tenant.id,
        settings: {
          businessHours: { timezone: 'America/Manaus' },
          booking: { cancellationWindowHours: 24 },
        },
      }),
    ).rejects.toThrow(TenantTimezoneImmutableError);

    const reloaded = await tenantRepo.findById(tenant.id);
    expect(reloaded?.settings.businessHours.timezone).toBe('America/Sao_Paulo');
    expect(reloaded?.settings.booking.cancellationWindowHours).toBe(48);
  });

  it('closes a day by setting it to null', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { businessHours: { saturday: null } },
    });

    expect(result.settings.businessHours.saturday).toBeNull();
    expect(result.settings.businessHours.monday).toEqual({ open: '09:00', close: '18:00' });
  });

  it('merges partial businessInfo without wiping other settings', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { businessInfo: { phone: '+5511987654321' } },
    });

    expect(result.settings.businessInfo).toEqual({
      phone: '+5511987654321',
      email: null,
      address: null,
      socialLinks: null,
    });
    expect(result.settings.loyalty.expiryDays).toBe(180);
  });

  it('throws CountryCodeValidationError for an unsupported localization countryCode', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    await expect(
      useCase.execute({
        tenantId: tenant.id,
        settings: { localization: { countryCode: 'ZZ' } },
      }),
    ).rejects.toThrow(CountryCodeValidationError);
  });

  it.each([
    ['currency', null, 'localization.currency must be a string'],
    ['language', null, 'localization.language must be a string'],
    ['currencySymbol', 123, 'localization.currencySymbol must be a string'],
  ])(
    'throws TenantSettingsValidationError for a non-string localization %s',
    async (field, value, message) => {
      const tenant = new TenantBuilder().build();
      await tenantRepo.save(tenant);

      const settings = tenant.settings.toJSON();
      const localization = settings.localization as unknown as Record<string, unknown>;
      localization[field] = value;

      await expect(
        useCase.execute({
          tenantId: tenant.id,
          settings: { localization: settings.localization },
        }),
      ).rejects.toThrow(message as string);
    },
  );

  it('sets socialLinks in businessInfo', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: {
        businessInfo: {
          socialLinks: {
            whatsapp: '+5511987654321',
            instagram: 'https://instagram.com/lavacar',
            facebook: 'https://facebook.com/lavacar',
          },
        },
      },
    });

    expect(result.settings.businessInfo!.socialLinks).toEqual({
      whatsapp: '+5511987654321',
      instagram: 'https://instagram.com/lavacar',
      facebook: 'https://facebook.com/lavacar',
    });
    expect(result.settings.businessInfo!.phone).toBeNull();
  });

  it('partial socialLinks update preserves untouched fields', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    await useCase.execute({
      tenantId: tenant.id,
      settings: {
        businessInfo: {
          socialLinks: {
            whatsapp: '+5511987654321',
            instagram: 'https://instagram.com/lavacar',
            facebook: 'https://facebook.com/lavacar',
          },
        },
      },
    });

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { businessInfo: { socialLinks: { whatsapp: '+5511999999999' } } },
    });

    expect(result.settings.businessInfo!.socialLinks).toEqual({
      whatsapp: '+5511999999999',
      instagram: 'https://instagram.com/lavacar',
      facebook: 'https://facebook.com/lavacar',
    });
  });

  it('throws PlatformDomainError for an invalid businessInfo.phone', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    await expect(
      useCase.execute({ tenantId: tenant.id, settings: { businessInfo: { phone: '123' } } }),
    ).rejects.toThrow(PlatformDomainError);
  });

  it('throws PlatformDomainError for an invalid IANA timezone', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    await expect(
      useCase.execute({
        tenantId: tenant.id,
        settings: { businessHours: { timezone: 'Not/AZone' } },
      }),
    ).rejects.toThrow(PlatformDomainError);
  });

  it('throws PlatformDomainError when expiryWarningDays >= expiryDays', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    await expect(
      useCase.execute({ tenantId: tenant.id, settings: { loyalty: { expiryWarningDays: 180 } } }),
    ).rejects.toThrow(PlatformDomainError);
  });

  it('persists changes to the repository', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    await useCase.execute({ tenantId: tenant.id, settings: { loyalty: { expiryDays: 365 } } });

    const reloaded = await tenantRepo.findById(tenant.id);
    expect(reloaded!.settings.loyalty.expiryDays).toBe(365);
  });

  it('tenant isolation — updating tenant A does not affect tenant B', async () => {
    const tenantA = new TenantBuilder().withSlug('iso-a').build();
    const tenantB = new TenantBuilder().withSlug('iso-b').build();
    await tenantRepo.save(tenantA);
    await tenantRepo.save(tenantB);

    await useCase.execute({ tenantId: tenantA.id, settings: { loyalty: { expiryDays: 100 } } });

    const reloadedB = await tenantRepo.findById(tenantB.id);
    expect(reloadedB!.settings.loyalty.expiryDays).toBe(180);
  });

  it('throws TenantInactiveError when updating settings on an inactive tenant', async () => {
    const tenant = new TenantBuilder().withSlug('inactive-settings').build();
    tenant.deactivate();
    await tenantRepo.save(tenant);

    await expect(
      useCase.execute({ tenantId: tenant.id, settings: { loyalty: { expiryDays: 90 } } }),
    ).rejects.toThrow(TenantInactiveError);
  });

  it('merges a chatbot.knowledgeText update without wiping other settings', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { chatbot: { knowledgeText: 'Aceitamos Pix e cartão.' } },
    });

    expect(result.settings.chatbot).toEqual({ knowledgeText: 'Aceitamos Pix e cartão.' });
    expect(result.settings.loyalty.expiryDays).toBe(180);
  });

  it('never leaks an Ikaro-only chatbot override (llmProvider, caps) into the response', async () => {
    const props = new TenantSettingsPropsBuilder()
      .withChatbot({
        knowledgeText: 'texto',
        llmProvider: 'anthropic',
        llmModel: 'claude-haiku-4-5',
        maxConversationsPerDay: 100,
      })
      .build();
    const tenant = new TenantBuilder().withSettings(TenantSettings.create(props)).build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { loyalty: { expiryDays: 90 } },
    });

    expect(result.settings.chatbot).toEqual({ knowledgeText: 'texto' });
  });

  it('preserves an Ikaro-granted chatbot override in the database when an unrelated category is patched', async () => {
    const props = new TenantSettingsPropsBuilder()
      .withChatbot({
        knowledgeText: 'texto',
        llmProvider: 'anthropic',
        llmModel: 'claude-haiku-4-5',
        maxConversationsPerDay: 100,
      })
      .build();
    const tenant = new TenantBuilder().withSettings(TenantSettings.create(props)).build();
    await tenantRepo.save(tenant);

    await useCase.execute({ tenantId: tenant.id, settings: { loyalty: { expiryDays: 90 } } });

    const reloaded = await tenantRepo.findById(tenant.id);
    expect(reloaded!.settings.chatbot).toEqual({
      knowledgeText: 'texto',
      llmProvider: 'anthropic',
      llmModel: 'claude-haiku-4-5',
      maxConversationsPerDay: 100,
    });
  });

  it('never blocks an unrelated settings update because the stored operator LLM override is not valid (a provider alone, or a model its adapter does not price)', async () => {
    const props = new TenantSettingsPropsBuilder()
      .withChatbot({
        knowledgeText: 'texto',
        llmProvider: 'anthropic',
        llmModel: 'claude-sonnet-5',
      })
      .build();
    const tenant = new TenantBuilder().withSettings(TenantSettings.create(props)).build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({
      tenantId: tenant.id,
      settings: { loyalty: { expiryDays: 90 } },
    });

    expect(result.settings.loyalty.expiryDays).toBe(90);
    const reloaded = await tenantRepo.findById(tenant.id);
    expect(reloaded!.settings.chatbot).toEqual({
      knowledgeText: 'texto',
      llmProvider: 'anthropic',
      llmModel: 'claude-sonnet-5',
    });
  });

  describe('row-locked read', () => {
    it('reads and writes via findByIdForUpdate, not the cache-backed findById, so a concurrent booking-context read (e.g. OpenScheduleUseCase.getBusinessHoursAndLocaleForUpdate) can never observe a half-applied update', async () => {
      const tenant = new TenantBuilder().build();
      await tenantRepo.save(tenant);
      const findByIdForUpdateSpy = jest.spyOn(tenantRepo, 'findByIdForUpdate');
      const findByIdSpy = jest.spyOn(tenantRepo, 'findById');

      await useCase.execute({ tenantId: tenant.id, settings: { loyalty: { expiryDays: 90 } } });

      expect(findByIdForUpdateSpy).toHaveBeenCalledWith(tenant.id);
      expect(findByIdSpy).not.toHaveBeenCalled();
    });
  });
});
