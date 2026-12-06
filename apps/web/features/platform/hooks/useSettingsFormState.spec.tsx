// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TenantSettingsResponse } from '@ikaro/types';
import { toSettingsFormValues } from '@/features/platform/settings-form';
import { useSettingsFormState } from './useSettingsFormState';

function buildTenant(name = 'BeloAuto Demo'): TenantSettingsResponse {
  return {
    tenantId: 'tenant-1',
    name,
    slug: 'beloauto',
    settings: {
      loyalty: {
        expiryDays: 180,
        enableNotifications: true,
        expiryWarningDays: 15,
        notificationMinPoints: 10,
        pointsPerCurrencyUnit: 10,
      },
      booking: {
        cancellationWindowHours: 48,
        autoApproveEnabled: false,
        minBookingAdvanceHours: 2,
        maxBookingAdvanceDays: 60,
        serviceBufferMinutes: 60,
        slotGranularityMinutes: 30,
        welcomeStaffScreenDays: 14,
        recurringRenewalReminderDays: 7,
      },
      businessHours: {
        timezone: 'America/Sao_Paulo',
        monday: { open: '08:00', close: '18:00' },
        tuesday: { open: '08:00', close: '18:00' },
        wednesday: { open: '08:00', close: '18:00' },
        thursday: { open: '08:00', close: '18:00' },
        friday: { open: '08:00', close: '18:00' },
        saturday: { open: '09:00', close: '13:00' },
        sunday: null,
      },
      localization: {
        countryCode: 'BR',
        currency: 'BRL',
        currencySymbol: 'R$',
        language: 'pt-BR',
        decimalPlaces: 2,
      },
      chatbot: { knowledgeText: '' },
      leadForm: { retentionMonths: 6, maxSubmissionsPerDay: 100, maxSubmissionsPerIpPerDay: 3 },
    },
  };
}

function render(initial = buildTenant()) {
  const onEdit = vi.fn();
  const hook = renderHook(
    ({ tenant }: { tenant: TenantSettingsResponse }) => useSettingsFormState(tenant, onEdit),
    { initialProps: { tenant: initial } },
  );
  return { ...hook, onEdit };
}

describe('useSettingsFormState', () => {
  it('starts clean, with the values of the settings it opened with', () => {
    const { result } = render();

    expect(result.current.values).toEqual(toSettingsFormValues(buildTenant()));
    expect(result.current.dirty).toBe(false);
  });

  it('is dirty after an edit, clean again when the edit is typed back, and tells the form each edit', () => {
    const { result, onEdit } = render();

    act(() => result.current.setField('serviceBufferMinutes', '9'));
    expect(result.current.dirty).toBe(true);

    act(() => result.current.setField('serviceBufferMinutes', '60'));
    expect(result.current.dirty).toBe(false);
    expect(onEdit).toHaveBeenCalledTimes(2);
  });

  it('counts a nested edit (address, social link, a day, copy Monday) as dirty', () => {
    const { result } = render();

    act(() => result.current.setAddressField('city', 'Contagem'));
    expect(result.current.dirty).toBe(true);
    expect(result.current.values.address.city).toBe('Contagem');

    act(() => result.current.setAddressField('city', ''));
    act(() => result.current.setSocialLinksField('instagram', '@belo'));
    expect(result.current.dirty).toBe(true);
    act(() => result.current.setSocialLinksField('instagram', ''));

    act(() => result.current.setDay('monday', { open: '07:00' }));
    act(() => result.current.copyMondayToWeekdays());
    expect(result.current.values.days.friday.open).toBe('07:00');
    expect(result.current.dirty).toBe(true);
  });

  it('discard puts the saved values back', () => {
    const { result } = render();
    act(() => result.current.setField('name', 'Outro'));

    act(() => result.current.discard());

    expect(result.current.values.name).toBe('BeloAuto Demo');
    expect(result.current.dirty).toBe(false);
  });

  it('markSaved moves the baseline and shows it while the values are still the submitted ones', () => {
    const { result } = render();
    act(() => result.current.setField('name', '  Shop  '));
    const submitted = result.current.values;
    const saved = { ...submitted, name: 'Shop' };

    act(() => result.current.markSaved(saved, submitted));

    expect(result.current.values.name).toBe('Shop');
    expect(result.current.dirty).toBe(false);
    act(() => result.current.setField('name', 'Outro'));
    act(() => result.current.discard());
    expect(result.current.values.name).toBe('Shop');
  });

  it('markSaved keeps what was typed after the submit and leaves it an edit', () => {
    const { result } = render();
    act(() => result.current.setField('serviceBufferMinutes', '9'));
    const submitted = result.current.values;
    act(() => result.current.setField('email', 'a@b.com'));

    act(() => result.current.markSaved(submitted, submitted));

    expect(result.current.values.email).toBe('a@b.com');
    expect(result.current.values.serviceBufferMinutes).toBe('9');
    expect(result.current.dirty).toBe(true);
    act(() => result.current.discard());
    expect(result.current.values.email).toBe('');
    expect(result.current.values.serviceBufferMinutes).toBe('9');
  });

  it('never moves the baseline when the settings it was given are replaced', () => {
    const { result, rerender } = render();
    act(() => result.current.setField('name', 'Meu nome'));

    rerender({ tenant: buildTenant('Nome do servidor') });

    expect(result.current.dirty).toBe(true);
    act(() => result.current.discard());
    expect(result.current.values.name).toBe('BeloAuto Demo');
  });

  it('stays clean for an untouched form whose settings are replaced', () => {
    const { result, rerender } = render();

    rerender({ tenant: buildTenant('Nome do servidor') });

    expect(result.current.dirty).toBe(false);
  });
});
