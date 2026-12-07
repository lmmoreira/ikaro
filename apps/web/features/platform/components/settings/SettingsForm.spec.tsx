// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantSettingsResponse } from '@ikaro/types';
import { NavigationGuardHarness, renderWithIntl, SHELL_NAV_PROBE_HREF } from '@/test-utils';
import { InMemoryAddressLookup } from '@/shared/lib/address/in-memory-address-lookup';
import { ApiError } from '@/shared/lib/api/errors';
import { SettingsForm } from './SettingsForm';

// This form renders ~30-40 Radix Select instances (7 days × 2 time pickers × hour/minute
// selects, plus the slot-granularity select) — real browsers handle that instantly, but
// jsdom's simulation is heavy enough that a single interactive test can approach the default
// 10s timeout in isolation, and exceed a 20s timeout under full-suite parallel contention
// (observed: 23/23 pass in isolation, but a few time out when all ~165 spec files run
// concurrently). Raise it further here, for this file only, to give real headroom.
vi.setConfig({ testTimeout: 40000 });

const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/settings',
  useRouter: () => ({ push }),
}));

const mockUpdateTenantSettings = vi.fn();
const mockRenameTenant = vi.fn();

vi.mock('@/features/platform/api/tenant-settings', () => ({
  updateTenantSettings: (...args: unknown[]) => mockUpdateTenantSettings(...args),
  renameTenant: (...args: unknown[]) => mockRenameTenant(...args),
}));

function buildTenant(): TenantSettingsResponse {
  return {
    tenantId: 'tenant-1',
    name: 'BeloAuto Demo',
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
      businessInfo: {
        phone: '+5531999999999',
        email: 'contato@beloauto.com.br',
        address: {
          street: 'Rua das Flores',
          number: '123',
          neighborhood: 'Centro',
          city: 'Belo Horizonte',
          state: 'MG',
          zipCode: '30000-000',
        },
        socialLinks: null,
      },
      chatbot: { knowledgeText: 'Aceitamos Pix e cartão.' },
      leadForm: { retentionMonths: 6, maxSubmissionsPerDay: 100, maxSubmissionsPerIpPerDay: 3 },
    },
  };
}

// Salvar is disabled while the form equals the saved values, so a save starts with an edit. The
// e-mail is on every page, outside the sections a plan can lock, and no test below reads it back.
async function submitAfterEdit(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const email = screen.getByLabelText('E-mail');
  await user.clear(email);
  await user.type(email, 'novo@beloauto.com.br');
  await user.click(screen.getByTestId('settings-submit-desktop'));
}

describe('SettingsForm', () => {
  beforeEach(() => {
    mockUpdateTenantSettings.mockReset().mockResolvedValue(buildTenant());
    mockRenameTenant.mockReset().mockResolvedValue({ tenantId: 'tenant-1', name: 'Novo Nome' });
  });

  it('pre-fills all five sections from the initial settings', () => {
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.getByLabelText('Nome do estabelecimento *')).toHaveValue('BeloAuto Demo');
    expect(screen.getByLabelText('Janela de cancelamento')).toHaveValue(48);
    expect(screen.getByLabelText('Buffer entre agendamentos')).toHaveValue(60);
    expect(screen.getByLabelText('Validade dos pontos de fidelidade')).toHaveValue(180);
    expect(screen.getByLabelText('Pontos por unidade monetária')).toHaveValue(10);
    expect(screen.getByTestId('settings-timezone')).toHaveTextContent(
      'America/Sao_Paulo (Brasília)',
    );
    expect(screen.getByLabelText('Telefone')).toHaveValue('(31) 99999-9999');
    expect(screen.getByTestId('settings-phone-prefix')).toHaveTextContent('+55');
    expect(screen.getByLabelText('E-mail')).toHaveValue('contato@beloauto.com.br');
    expect(screen.getByLabelText('Cidade')).toHaveValue('Belo Horizonte');
  });

  it('renders the localization section as read-only display values', () => {
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.getByText('País')).toBeInTheDocument();
    expect(screen.getByText('BR')).toBeInTheDocument();
    expect(screen.getByText('Moeda')).toBeInTheDocument();
    expect(screen.getByText('BRL')).toBeInTheDocument();
    expect(screen.getByText('Idioma')).toBeInTheDocument();
    expect(screen.getByText('pt-BR')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'País' })).not.toBeInTheDocument();
  });

  it('pre-fills the new booking, loyalty, and social fields', () => {
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.getByRole('switch', { name: /Aprovação automática/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByLabelText('Antecedência mínima para agendar')).toHaveValue(2);
    expect(screen.getByLabelText('Horizonte máximo de agendamento')).toHaveValue(60);
    expect(screen.getByLabelText('Granularidade de Slot')).toHaveValue('30');
    expect(screen.getByLabelText('Janela da fila de atendimento')).toHaveValue(14);
    expect(
      screen.getByRole('switch', { name: /Notificações de expiração de pontos/ }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Aviso de expiração dos pontos')).toHaveValue(15);
    expect(screen.getByLabelText('Saldo mínimo para notificar')).toHaveValue(10);
    expect(screen.getByLabelText('WhatsApp')).toHaveValue('');
    expect(screen.getByLabelText('Instagram')).toHaveValue('');
    expect(screen.getByLabelText('Facebook')).toHaveValue('');
  });

  it('renders both the sticky desktop action pane and the mobile fixed submit bar', () => {
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.getByTestId('settings-submit-desktop')).toBeInTheDocument();
    expect(screen.getByTestId('settings-submit-mobile')).toBeInTheDocument();
    expect(screen.getByTestId('settings-discard-desktop')).toBeInTheDocument();
    expect(screen.getByTestId('settings-discard-mobile')).toBeInTheDocument();
    // The pane holds buttons and results only: no caption line restating the page.
    expect(
      screen.queryByText(/As configurações afetam novos agendamentos/),
    ).not.toBeInTheDocument();
  });

  it('renders the slug as a disabled, visually distinct input', () => {
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const slug = screen.getByLabelText('Slug (endereço do site)');
    expect(slug).toBeDisabled();
    expect(slug).toHaveValue('beloauto');
    expect(slug.className).toContain('bg-gray-100');
  });

  it('marks sunday as closed and disables its time pickers', () => {
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.getByLabelText('Fechado — Domingo')).toBeChecked();
    expect(screen.getByLabelText('Abre — Hora — Domingo')).toBeDisabled();
    expect(screen.getByLabelText('Abre — Minuto — Domingo')).toBeDisabled();
    expect(screen.getByLabelText('Abre — Hora — Segunda')).not.toBeDisabled();
  });

  it('shows a "copy to weekdays" button only on Monday and applies its time to Tue-Fri', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.getByTestId('day-copy-monday')).toBeInTheDocument();
    expect(screen.queryByTestId('day-copy-tuesday')).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('Abre — Hora — Segunda'));
    await user.click(screen.getByRole('option', { name: '07' }));
    await user.click(screen.getByTestId('day-copy-monday'));

    expect(screen.getByLabelText('Abre — Hora — Terça')).toHaveTextContent('07');
    expect(screen.getByLabelText('Abre — Hora — Sexta')).toHaveTextContent('07');
    expect(screen.getByLabelText('Abre — Hora — Sábado')).not.toHaveTextContent('07');
  });

  it('shows an inline error on cancellationWindowHours > 720 and preserves other values', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const field = screen.getByLabelText('Janela de cancelamento');
    await user.clear(field);
    await user.type(field, '721');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(screen.getByText('O valor máximo é 720 horas (30 dias).')).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();
    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nome do estabelecimento *')).toHaveValue('BeloAuto Demo');
    expect(screen.getByLabelText('Buffer entre agendamentos')).toHaveValue(60);
    expect(mockUpdateTenantSettings).not.toHaveBeenCalled();
  });

  it('accepts pointsPerCurrencyUnit of 0 and sends it in the PATCH body', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const field = screen.getByLabelText('Pontos por unidade monetária');
    await user.clear(field);
    await user.type(field, '0');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(mockUpdateTenantSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          loyalty: expect.objectContaining({ pointsPerCurrencyUnit: 0 }),
        }),
      }),
    );
  });

  it('rejects pointsPerCurrencyUnit above 10000 with the inline error', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const field = screen.getByLabelText('Pontos por unidade monetária');
    await user.clear(field);
    await user.type(field, '10001');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(screen.getByText('Máximo 10000')).toBeInTheDocument();
    expect(mockUpdateTenantSettings).not.toHaveBeenCalled();
  });

  it('shows the success under the buttons, as a status, and stays on the page after a save', async () => {
    const scrollTo = vi.spyOn(globalThis, 'scrollTo').mockImplementation(() => undefined);
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);

    const feedback = await screen.findByTestId('form-feedback');
    expect(feedback.tagName).toBe('OUTPUT');
    expect(feedback).toHaveTextContent('Configurações salvas!');
    expect(feedback).toHaveTextContent('As alterações foram aplicadas.');
    expect(within(screen.getByTestId('action-pane-desktop')).getByTestId('form-feedback')).toBe(
      feedback,
    );
    expect(mockRenameTenant).not.toHaveBeenCalled();
    // The pane is sticky, so the old banner and its scroll-to-top are gone.
    expect(screen.queryByTestId('settings-saved-banner')).not.toBeInTheDocument();
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it('clears the success again once the user edits a field after saving', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);
    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Buffer entre agendamentos'), '1');

    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
  });

  it('reports a partial-failure when settings save but the rename fails, with the specific reason', async () => {
    mockRenameTenant.mockRejectedValueOnce(
      new ApiError(404, 'Not found', { code: 'PLATFORM_TENANT_NOT_FOUND' }),
    );
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const name = screen.getByLabelText('Nome do estabelecimento *');
    await user.clear(name);
    await user.type(name, 'Novo Nome');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    const feedback = await screen.findByTestId('form-feedback');
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(feedback).toHaveTextContent(
      'As configurações foram salvas, mas não foi possível renomear o estabelecimento: Estabelecimento não encontrado.',
    );
    // One message at a time: no success card next to the error, and the name carries the reason.
    expect(feedback).not.toHaveTextContent('Configurações salvas!');
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
    expect(screen.getByText('Estabelecimento não encontrado.')).toBeInTheDocument();
  });

  it('calls renameTenant only when the name changed', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const name = screen.getByLabelText('Nome do estabelecimento *');
    await user.clear(name);
    await user.type(name, 'Novo Nome');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent('Configurações salvas!');
    expect(mockRenameTenant).toHaveBeenCalledWith({ name: 'Novo Nome' });
  });

  it('shows a generic fallback submit error for a failure with no recognizable code', async () => {
    mockUpdateTenantSettings.mockRejectedValueOnce(new Error('400'));
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);

    const feedback = await screen.findByTestId('form-feedback');
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(feedback).toHaveTextContent('Algo deu errado. Tente novamente.');
    expect(screen.queryByTestId('settings-submit-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-saved-banner')).not.toBeInTheDocument();
  });

  it('shows a failed save in the desktop action pane and keeps the typed form values', async () => {
    mockUpdateTenantSettings.mockRejectedValueOnce(new Error('500'));
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const field = screen.getByLabelText('Buffer entre agendamentos');
    await user.clear(field);
    await user.type(field, '9');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    const feedback = await within(screen.getByTestId('action-pane-desktop')).findByTestId(
      'form-feedback',
    );
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(field).toHaveValue(9);
  });

  it('falls back to the pane message when the server field is not one of the form inputs', async () => {
    mockUpdateTenantSettings.mockRejectedValueOnce(
      new ApiError(422, 'Invalid', { code: 'PLATFORM_TENANT_INACTIVE', field: 'settings.unknown' }),
    );
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'Este estabelecimento está inativo e não pode ser modificado.',
    );
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('sends no timezone in the PATCH body and renders no timezone control', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.queryByTestId('settings-timezone-select')).not.toBeInTheDocument();
    await submitAfterEdit(user);

    expect(mockUpdateTenantSettings).toHaveBeenCalledTimes(1);
    const body = mockUpdateTenantSettings.mock.calls[0][0] as {
      settings: { businessHours: Record<string, unknown> };
    };
    expect(body.settings.businessHours).not.toHaveProperty('timezone');
  });

  it('shows the timezone-immutable message in the action pane when a stale client is refused', async () => {
    mockUpdateTenantSettings.mockRejectedValueOnce(
      new ApiError(422, 'Unprocessable', {
        code: 'PLATFORM_TENANT_TIMEZONE_IMMUTABLE',
        field: 'settings.businessHours.timezone',
      }),
    );
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'O fuso horário do negócio é definido no cadastro e não pode ser alterado. Para corrigi-lo, fale com o suporte.',
    );
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('shows the specific translated message when the server rejects the save with a known code', async () => {
    mockUpdateTenantSettings.mockRejectedValueOnce(
      new ApiError(422, 'Invalid', { code: 'PLATFORM_TENANT_INACTIVE' }),
    );
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'Este estabelecimento está inativo e não pode ser modificado.',
    );
  });

  it('saves successfully with the address left entirely blank (sent as null)', async () => {
    const tenant = buildTenant();
    const noAddressTenant: TenantSettingsResponse = {
      ...tenant,
      settings: {
        ...tenant.settings,
        businessInfo: { ...tenant.settings.businessInfo!, address: null },
      },
    };
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={noAddressTenant} />);

    await submitAfterEdit(user);

    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
    expect(mockUpdateTenantSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          businessInfo: expect.objectContaining({ address: null }),
        }),
      }),
    );
  });

  it('shows an inline error and blocks submit when only part of the address is filled in', async () => {
    const tenant = buildTenant();
    const noAddressTenant: TenantSettingsResponse = {
      ...tenant,
      settings: {
        ...tenant.settings,
        businessInfo: { ...tenant.settings.businessInfo!, address: null },
      },
    };
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={noAddressTenant} />);

    await user.type(screen.getByLabelText('Cidade'), 'Belo Horizonte');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(screen.getByText('Informe a rua.')).toBeInTheDocument();
    expect(screen.getByText('Informe o CEP.')).toBeInTheDocument();
    expect(screen.getByTestId('settings-address-zip')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
    expect(mockUpdateTenantSettings).not.toHaveBeenCalled();
  });

  it('masks the phone as digits-only-with-mask, keeping the +55 prefix as a fixed adornment', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const phone = screen.getByLabelText('Telefone');
    await user.clear(phone);
    await user.type(phone, '31988887777');

    expect(phone).toHaveValue('(31) 98888-7777');
    expect(screen.getByTestId('settings-phone-prefix')).toHaveTextContent('+55');
  });

  it('sends the phone as full E.164 (prefix + digits) on save', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const phone = screen.getByLabelText('Telefone');
    await user.clear(phone);
    await user.type(phone, '31988887777');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(mockUpdateTenantSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          businessInfo: expect.objectContaining({ phone: '+5531988887777' }),
        }),
      }),
    );
  });

  it('masks the CEP as 00000-000 while typing', async () => {
    const user = userEvent.setup();
    const lookup = new InMemoryAddressLookup({});
    renderWithIntl(<SettingsForm initial={buildTenant()} addressLookup={lookup} />);

    const zip = screen.getByLabelText('CEP');
    await user.clear(zip);
    await user.type(zip, '30130100');

    expect(zip).toHaveValue('30130-100');
  });

  it('auto-fills street/neighborhood/city/state once a full 8-digit CEP is typed', async () => {
    const lookup = new InMemoryAddressLookup({
      '30130100': {
        street: 'Avenida Afonso Pena',
        neighborhood: 'Centro',
        city: 'Belo Horizonte',
        state: 'MG',
      },
    });
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} addressLookup={lookup} />);

    const zip = screen.getByLabelText('CEP');
    await user.clear(zip);
    await user.type(zip, '30130100');

    expect(await screen.findByDisplayValue('Avenida Afonso Pena')).toBeInTheDocument();
    expect(lookup.calls).toEqual(['30130100']);
  });

  it('shows a not-found message when the CEP lookup returns nothing', async () => {
    const lookup = new InMemoryAddressLookup({});
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} addressLookup={lookup} />);

    const zip = screen.getByLabelText('CEP');
    await user.clear(zip);
    await user.type(zip, '99999999');

    expect(await screen.findByTestId('settings-address-zip-not-found')).toBeInTheDocument();
  });

  it('still saves a manually typed address after the CEP lookup found nothing', async () => {
    const tenant = buildTenant();
    const noAddressTenant: TenantSettingsResponse = {
      ...tenant,
      settings: {
        ...tenant.settings,
        businessInfo: { ...tenant.settings.businessInfo!, address: null },
      },
    };
    const lookup = new InMemoryAddressLookup({});
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={noAddressTenant} addressLookup={lookup} />);

    await user.type(screen.getByTestId('settings-address-zip'), '99999999');
    expect(await screen.findByTestId('settings-address-zip-not-found')).toBeInTheDocument();

    await user.type(screen.getByTestId('settings-address-street'), 'Rua Teste');
    await user.type(screen.getByTestId('settings-address-number'), '100');
    await user.type(screen.getByTestId('settings-address-neighborhood'), 'Centro');
    await user.type(screen.getByTestId('settings-address-city'), 'Belo Horizonte');
    await user.type(screen.getByTestId('settings-address-state'), 'MG');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent('Configurações salvas!');
    expect(mockUpdateTenantSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          businessInfo: expect.objectContaining({
            address: expect.objectContaining({
              street: 'Rua Teste',
              city: 'Belo Horizonte',
              state: 'MG',
            }),
          }),
        }),
      }),
    );
  });

  it('toggles autoApproveEnabled and sends it in the PATCH body', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await user.click(screen.getByRole('switch', { name: /Aprovação automática/ }));
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(mockUpdateTenantSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          booking: expect.objectContaining({ autoApproveEnabled: true }),
        }),
      }),
    );
  });

  it('has no Notificações sender section and submits no notification key (M18-S09)', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    expect(screen.queryByText('E-mail de envio das notificações')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('E-mail de envio das notificações')).not.toBeInTheDocument();

    await submitAfterEdit(user);
    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
    expect(mockUpdateTenantSettings).toHaveBeenCalledTimes(1);
    const payload = mockUpdateTenantSettings.mock.calls[0][0] as { settings: object };
    expect(payload.settings).not.toHaveProperty('notification');
  });

  it('pre-fills the chatbot knowledge text field with no maxLength cap', () => {
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const field = screen.getByLabelText('Sobre o seu negócio');
    expect(field).toHaveValue('Aceitamos Pix e cartão.');
    expect(field).not.toHaveAttribute('maxLength');
  });

  it('edits and saves the chatbot knowledge text, sending it in the PATCH body', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    const field = screen.getByLabelText('Sobre o seu negócio');
    await user.clear(field);
    await user.type(field, 'Não atendemos por ordem de chegada.');
    await user.click(screen.getByTestId('settings-submit-desktop'));

    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
    expect(mockUpdateTenantSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          chatbot: { knowledgeText: 'Não atendemos por ordem de chegada.' },
        }),
      }),
    );
  });

  describe.each([
    {
      section: 'booking',
      field: () => screen.getByLabelText('Janela de cancelamento'),
    },
    {
      section: 'loyalty',
      field: () => screen.getByTestId('settings-points-per-unit-input'),
    },
    {
      section: 'leadForm',
      field: () => screen.getByTestId('settings-lead-form-retention-months'),
    },
    {
      section: 'chatbot',
      field: () => screen.getByTestId('settings-chatbot-knowledge-text'),
    },
  ] as const)('the $section section', ({ section, field }) => {
    const lockedCard = <div data-testid="locked-section">Recurso não contratado</div>;

    it('renders the locked card in place of its fields while its feature is not held', () => {
      renderWithIntl(
        <SettingsForm initial={buildTenant()} lockedSections={{ [section]: lockedCard }} />,
      );

      expect(screen.getByTestId('locked-section')).toBeInTheDocument();
      // The other sections stay editable.
      expect(screen.getByLabelText('Nome do estabelecimento *')).toBeInTheDocument();
    });

    it('renders its fields, and no card, when its feature is held (negative guarantee)', () => {
      renderWithIntl(<SettingsForm initial={buildTenant()} />);

      expect(field()).toBeInTheDocument();
      expect(screen.queryByTestId('locked-section')).not.toBeInTheDocument();
    });

    it('sends none of its keys in a save while locked, and every other key', async () => {
      const user = userEvent.setup();
      renderWithIntl(
        <SettingsForm initial={buildTenant()} lockedSections={{ [section]: lockedCard }} />,
      );

      await submitAfterEdit(user);

      expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
      expect(mockUpdateTenantSettings).toHaveBeenCalledTimes(1);
      const payload = mockUpdateTenantSettings.mock.calls[0][0] as { settings: object };
      expect(payload.settings).not.toHaveProperty(section);
      for (const other of ['booking', 'loyalty', 'leadForm', 'chatbot'].filter(
        (key) => key !== section,
      )) {
        expect(payload.settings).toHaveProperty(other);
      }
    });
  });

  it('renders every locked card at once and sends only the keys no feature owns', async () => {
    const user = userEvent.setup();
    const card = (name: string) => <div data-testid={`locked-${name}`}>Recurso não contratado</div>;
    renderWithIntl(
      <SettingsForm
        initial={buildTenant()}
        lockedSections={{
          booking: card('booking'),
          loyalty: card('loyalty'),
          leadForm: card('leadForm'),
          chatbot: card('chatbot'),
        }}
      />,
    );

    await submitAfterEdit(user);

    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
    const payload = mockUpdateTenantSettings.mock.calls[0][0] as { settings: object };
    for (const key of ['booking', 'loyalty', 'leadForm', 'chatbot']) {
      expect(payload.settings).not.toHaveProperty(key);
    }
    expect(payload.settings).toHaveProperty('businessInfo');
  });

  it('marks and focuses the knowledge text input for the server error, mapped from its backend path', async () => {
    mockUpdateTenantSettings.mockRejectedValueOnce(
      new ApiError(400, 'Bad request', {
        code: 'PLATFORM_SETTINGS_CHATBOT_KNOWLEDGE_TEXT_TOO_LONG',
        field: 'chatbot.knowledgeText',
      }),
    );
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);

    const message =
      'O texto de conhecimento do assistente excede o limite de caracteres permitido.';
    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(message);
    const knowledge = screen.getByTestId('settings-chatbot-knowledge-text');
    expect(knowledge).toHaveAttribute('aria-invalid', 'true');
    expect(knowledge).toHaveFocus();
    expect(within(knowledge.parentElement as HTMLElement).getByText(message)).toBeInTheDocument();
    expect(screen.queryByTestId('settings-submit-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-saved-banner')).not.toBeInTheDocument();
  });

  it('sends socialLinks as null when all three fields are blank, and masks whatsapp otherwise', async () => {
    const user = userEvent.setup();
    renderWithIntl(<SettingsForm initial={buildTenant()} />);

    await submitAfterEdit(user);
    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
    expect(mockUpdateTenantSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          businessInfo: expect.objectContaining({ socialLinks: null }),
        }),
      }),
    );

    const whatsapp = screen.getByLabelText('WhatsApp');
    await user.type(whatsapp, '31988887777');
    expect(whatsapp).toHaveValue('(31) 98888-7777');

    await user.click(screen.getByTestId('settings-submit-desktop'));
    expect(mockUpdateTenantSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          businessInfo: expect.objectContaining({
            socialLinks: { whatsapp: '+5531988887777', instagram: null, facebook: null },
          }),
        }),
      }),
    );
  });

  describe('Descartar alterações and the saved baseline (TD75-S03)', () => {
    const discard = (): HTMLElement => screen.getByTestId('settings-discard-desktop');

    async function typeInto(
      user: ReturnType<typeof userEvent.setup>,
      label: string,
      value: string,
    ): Promise<void> {
      const field = screen.getByLabelText(label);
      await user.clear(field);
      await user.type(field, value);
    }

    // A tenant as the server answers a save: the same settings with the street it stored.
    function savedTenant(street: string, state = 'MG'): TenantSettingsResponse {
      const tenant = buildTenant();
      const { businessInfo } = tenant.settings;
      return {
        ...tenant,
        settings: {
          ...tenant.settings,
          businessInfo: businessInfo && {
            ...businessInfo,
            address: businessInfo.address && { ...businessInfo.address, street, state },
          },
        },
      };
    }

    it('disables Descartar and Salvar while the form equals the saved values and enables both once it differs', async () => {
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} />);

      expect(discard()).toBeDisabled();
      expect(screen.getByTestId('settings-submit-desktop')).toBeDisabled();

      await typeInto(user, 'Buffer entre agendamentos', '9');
      expect(discard()).toBeEnabled();
      expect(screen.getByTestId('settings-submit-desktop')).toBeEnabled();

      await typeInto(user, 'Buffer entre agendamentos', '60');
      expect(discard()).toBeDisabled();
      expect(screen.getByTestId('settings-submit-desktop')).toBeDisabled();
    });

    it('puts a text field, the hours editor and a toggle back, clears the field errors and opens no dialog', async () => {
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} />);

      await typeInto(user, 'Buffer entre agendamentos', '9');
      await user.click(screen.getByLabelText('Abre — Hora — Segunda'));
      await user.click(screen.getByRole('option', { name: '07' }));
      await user.click(screen.getByRole('switch', { name: /Aprovação automática/ }));
      await typeInto(user, 'Janela de cancelamento', '721');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      expect(screen.getByLabelText('Janela de cancelamento')).toHaveAttribute(
        'aria-invalid',
        'true',
      );

      await user.click(discard());

      expect(screen.getByLabelText('Buffer entre agendamentos')).toHaveValue(60);
      expect(screen.getByLabelText('Janela de cancelamento')).toHaveValue(48);
      expect(screen.getByLabelText('Janela de cancelamento')).not.toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(screen.getByLabelText('Abre — Hora — Segunda')).toHaveTextContent('08');
      expect(screen.getByRole('switch', { name: /Aprovação automática/ })).not.toBeChecked();
      expect(discard()).toBeDisabled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(mockUpdateTenantSettings).not.toHaveBeenCalled();
    });

    it('clears the message of a failed save', async () => {
      mockUpdateTenantSettings.mockRejectedValueOnce(new Error('500'));
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} />);
      await typeInto(user, 'Buffer entre agendamentos', '9');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();

      await user.click(discard());

      expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
    });

    it('shows what the server stored after a save, not what was typed, and discards back to it', async () => {
      mockUpdateTenantSettings.mockResolvedValue(savedTenant('Rua Nova', 'SP'));
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} />);

      await typeInto(user, 'Nome do estabelecimento *', '  Shop  ');
      await typeInto(user, 'Rua', '  Rua Nova  ');
      await user.clear(screen.getByTestId('settings-address-state'));
      await user.type(screen.getByTestId('settings-address-state'), 'sp');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      expect(await screen.findByTestId('form-feedback')).toHaveTextContent('Configurações salvas!');

      expect(screen.getByLabelText('Nome do estabelecimento *')).toHaveValue('Shop');
      expect(screen.getByLabelText('Rua')).toHaveValue('Rua Nova');
      expect(screen.getByTestId('settings-address-state')).toHaveValue('SP');
      expect(discard()).toBeDisabled();

      await typeInto(user, 'Rua', 'Outra rua');
      await user.clear(screen.getByTestId('settings-address-state'));
      await user.type(screen.getByTestId('settings-address-state'), 'rj');
      await user.click(discard());
      expect(screen.getByLabelText('Rua')).toHaveValue('Rua Nova');
      expect(screen.getByTestId('settings-address-state')).toHaveValue('SP');
      expect(screen.getByLabelText('Nome do estabelecimento *')).toHaveValue('Shop');
    });

    it('keeps an edit typed while the save is in flight as an edit, and moves the baseline to the saved values', async () => {
      let answer: (value: TenantSettingsResponse) => void = () => undefined;
      mockUpdateTenantSettings.mockReturnValueOnce(
        new Promise<TenantSettingsResponse>((resolve) => {
          answer = resolve;
        }),
      );
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} />);
      await typeInto(user, 'Rua', 'Rua Nova');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      expect(discard()).toBeDisabled();

      await typeInto(user, 'Cidade', 'Contagem');
      answer(savedTenant('Rua Nova'));
      await screen.findByTestId('form-feedback');

      expect(screen.getByLabelText('Cidade')).toHaveValue('Contagem');
      expect(discard()).toBeEnabled();
      await user.click(discard());
      expect(screen.getByLabelText('Cidade')).toHaveValue('Belo Horizonte');
      expect(screen.getByLabelText('Rua')).toHaveValue('Rua Nova');
    });

    it('keeps the baseline and the typed values when the save fails', async () => {
      mockUpdateTenantSettings.mockRejectedValueOnce(new Error('500'));
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} />);
      await typeInto(user, 'Buffer entre agendamentos', '9');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      await screen.findByTestId('form-feedback');

      expect(screen.getByLabelText('Buffer entre agendamentos')).toHaveValue(9);
      expect(discard()).toBeEnabled();
      await user.click(discard());
      expect(screen.getByLabelText('Buffer entre agendamentos')).toHaveValue(60);
    });

    it('leaves the name an edit when the settings saved and the rename did not, and discards back to the old name', async () => {
      mockUpdateTenantSettings.mockResolvedValue(savedTenant('Rua Nova'));
      mockRenameTenant.mockRejectedValueOnce(
        new ApiError(404, 'Not found', { code: 'PLATFORM_TENANT_NOT_FOUND' }),
      );
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} />);
      await typeInto(user, 'Nome do estabelecimento *', 'Novo Nome');
      await typeInto(user, 'Rua', 'Rua Nova');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      await screen.findByTestId('form-feedback');

      expect(screen.getByLabelText('Nome do estabelecimento *')).toHaveValue('Novo Nome');
      expect(discard()).toBeEnabled();
      await user.click(discard());

      expect(screen.getByLabelText('Nome do estabelecimento *')).toHaveValue('BeloAuto Demo');
      // The settings did save: discard goes back to them, not to the values from before.
      expect(screen.getByLabelText('Rua')).toHaveValue('Rua Nova');
    });

    it('reads clean after a save from a page with a locked section, discards without touching it, and sends none of its keys', async () => {
      mockUpdateTenantSettings.mockResolvedValue(savedTenant('Rua Nova'));
      const user = userEvent.setup();
      renderWithIntl(
        <SettingsForm
          initial={buildTenant()}
          lockedSections={{ booking: <div data-testid="locked-section">Bloqueado</div> }}
        />,
      );
      await typeInto(user, 'Rua', 'Rua Nova');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      await screen.findByTestId('form-feedback');

      expect(mockUpdateTenantSettings.mock.calls[0][0]).not.toHaveProperty('settings.booking');
      expect(screen.getByTestId('locked-section')).toBeInTheDocument();
      expect(discard()).toBeDisabled();

      await typeInto(user, 'Cidade', 'Contagem');
      await user.click(discard());

      expect(screen.getByLabelText('Cidade')).toHaveValue('Belo Horizonte');
      expect(screen.getByLabelText('Rua')).toHaveValue('Rua Nova');
      expect(screen.getByTestId('locked-section')).toHaveTextContent('Bloqueado');
      expect(discard()).toBeDisabled();

      await typeInto(user, 'Cidade', 'Nova Lima');
      await user.click(screen.getByTestId('settings-submit-desktop'));
      await waitFor(() => expect(mockUpdateTenantSettings).toHaveBeenCalledTimes(2));
      expect(mockUpdateTenantSettings.mock.calls[1][0]).not.toHaveProperty('settings.booking');
    });

    it('measures edits against the values it opened with when the settings prop is replaced', async () => {
      const user = userEvent.setup();
      const { rerender } = renderWithIntl(<SettingsForm initial={buildTenant()} />);
      await typeInto(user, 'Buffer entre agendamentos', '9');

      rerender(<SettingsForm initial={{ ...buildTenant(), name: 'Outro nome' }} />);
      expect(discard()).toBeEnabled();
      await user.click(discard());

      expect(screen.getByLabelText('Buffer entre agendamentos')).toHaveValue(60);
      expect(screen.getByLabelText('Nome do estabelecimento *')).toHaveValue('BeloAuto Demo');
    });

    it('does not let a postal-code lookup that answers after the discard fill the address again', async () => {
      let answer: (value: {
        street: string;
        neighborhood: string;
        city: string;
        state: string;
      }) => void = () => undefined;
      const lookup = {
        lookup: () =>
          new Promise<{ street: string; neighborhood: string; city: string; state: string }>(
            (resolve) => {
              answer = resolve;
            },
          ),
      };
      const user = userEvent.setup();
      renderWithIntl(<SettingsForm initial={buildTenant()} addressLookup={lookup} />);
      await typeInto(user, 'CEP', '30130100');
      await user.click(discard());

      answer({ street: 'Avenida Afonso Pena', neighborhood: 'Centro', city: 'Outra', state: 'SP' });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(screen.getByLabelText('Rua')).toHaveValue('Rua das Flores');
      expect(screen.getByLabelText('CEP')).toHaveValue('30000-000');
      expect(discard()).toBeDisabled();
    });
  });
});

describe('SettingsForm and a Sidebar, BottomNav or MoreSheet exit (TD75-S05)', () => {
  const shellItem = (): HTMLElement => screen.getByTestId('shell-nav-probe');
  const dialogTitle = 'Descartar alterações?';

  beforeEach(() => {
    push.mockClear();
    mockUpdateTenantSettings.mockReset().mockResolvedValue(buildTenant());
  });

  function renderGuarded() {
    return renderWithIntl(<SettingsForm initial={buildTenant()} />, {
      contextWrapper: NavigationGuardHarness,
    });
  }

  async function edit(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    const field = screen.getByLabelText('Buffer entre agendamentos');
    await user.clear(field);
    await user.type(field, '9');
  }

  it('asks with the settings description when an edited form is left through the shell', async () => {
    const user = userEvent.setup();
    renderGuarded();
    await edit(user);

    await user.click(shellItem());

    expect(screen.getByText(dialogTitle)).toBeInTheDocument();
    expect(
      screen.getByText(/Você tem alterações não salvas nas configurações/),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('keeps the edit on "Continuar editando" and leaves for the clicked item on "Descartar alterações"', async () => {
    const user = userEvent.setup();
    renderGuarded();
    await edit(user);

    await user.click(shellItem());
    await user.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.getByLabelText('Buffer entre agendamentos')).toHaveValue(9);
    expect(push).not.toHaveBeenCalled();

    await user.click(shellItem());
    await user.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(push).toHaveBeenCalledWith(SHELL_NAV_PROBE_HREF);
  });

  it('does not ask when nothing was edited', async () => {
    const user = userEvent.setup();
    renderGuarded();

    await user.click(shellItem());

    expect(screen.queryByText(dialogTitle)).not.toBeInTheDocument();
  });

  it('does not ask once the edits were discarded in place', async () => {
    const user = userEvent.setup();
    renderGuarded();
    await edit(user);
    await user.click(screen.getByTestId('settings-discard-desktop'));

    await user.click(shellItem());

    expect(screen.queryByText(dialogTitle)).not.toBeInTheDocument();
  });

  it('does not ask after a successful save, which is the new baseline', async () => {
    const user = userEvent.setup();
    renderGuarded();
    await submitAfterEdit(user);
    await screen.findByTestId('form-feedback');

    await user.click(shellItem());

    expect(screen.queryByText(dialogTitle)).not.toBeInTheDocument();
  });
});
