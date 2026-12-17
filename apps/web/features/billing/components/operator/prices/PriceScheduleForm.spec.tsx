// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorPrice } from '../../../test/operator-test-data';
import { PriceScheduleForm } from './PriceScheduleForm';
import { pickOperatorDay } from '../pick-operator-day';
import { countrySpec } from '@ikaro/i18n';
import { toISODateInTimezone } from '@/shared/lib/formatting/date-utils';
import { earliestEffectiveDate } from '../../../model/price-change';

const api = vi.hoisted(() => ({
  getOperatorPrices: vi.fn(),
  previewOperatorSchedule: vi.fn(),
  applyOperatorSchedule: vi.fn(),
}));
vi.mock('@/features/billing/api/operator', () => api);

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

vi.mock('@/shells/dashboard/components/TopbarStatusBadge', () => ({
  TopbarStatusBadge: ({ label }: { label: string }) => (
    <span data-testid="topbar-badge">{label}</span>
  ),
}));

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const renderForm = (featureKey = 'HOTSITE', tier = 'STANDARD') =>
  renderWithIntl(<PriceScheduleForm featureKey={featureKey} countryCode="BR" tier={tier} />, {
    contextWrapper: Providers,
  });

// The earliest effective date the form allows, read from the same clock and zone as the form at
// the moment of use: the specs pick it and expect it back, so no calendar day is written in them.
const earliest = () =>
  earliestEffectiveDate(toISODateInTimezone(new Date(), countrySpec('BR').defaultTimezone), true);

async function fill(user: ReturnType<typeof userEvent.setup>, amount = '54,00') {
  await screen.findByTestId('schedule-amount');
  await user.type(screen.getByTestId('schedule-amount'), amount);
  pickOperatorDay('schedule-effective', Number(earliest().slice(8)));
  await user.type(screen.getByTestId('schedule-reason'), 'Correção de tabela');
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  router.push.mockReset();
  api.getOperatorPrices.mockResolvedValue({
    countryCode: 'BR',
    currency: 'BRL',
    items: [makeOperatorPrice(), makeOperatorPrice({ featureKey: 'CHATBOT', tier: 'PLUS' })],
  });
  api.previewOperatorSchedule.mockResolvedValue({
    affectedTenants: 9,
    currency: 'BRL',
    oldAmountMinor: 4900,
    newAmountMinor: 5400,
    minNoticeDays: 40,
    effectiveFrom: '2099-02-01',
  });
  api.applyOperatorSchedule.mockResolvedValue({
    versionId: 'v-1',
    affectedTenants: 9,
    announced: true,
  });
});

describe('PriceScheduleForm', () => {
  it('names the price, its current amount and the offered badge', async () => {
    renderForm();

    expect(await screen.findByTestId('schedule-item')).toHaveTextContent(
      'Hotsite · BR · atual R$ 49,00/mês',
    );
    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Oferecido');
  });

  it('previews the exact amount typed in reais, saving nothing', async () => {
    const user = userEvent.setup();
    renderForm();
    await fill(user);

    await user.click(screen.getByTestId('schedule-preview'));

    expect(await screen.findByTestId('schedule-change')).toHaveTextContent(
      'R$ 49,00 → R$ 54,00/mês',
    );
    expect(screen.getByTestId('schedule-tenants')).toHaveTextContent('9 contas serão avisadas');
    expect(api.previewOperatorSchedule).toHaveBeenCalledWith({
      featureKey: 'HOTSITE',
      tier: 'STANDARD',
      countryCode: 'BR',
      amountMinor: 5400,
      effectiveFrom: earliest(),
      reason: 'Correção de tabela',
    });
    expect(api.applyOperatorSchedule).not.toHaveBeenCalled();
  });

  it('confirms the schedule and returns to the list with the result', async () => {
    const user = userEvent.setup();
    renderForm();
    await fill(user);
    await user.click(screen.getByTestId('schedule-preview'));

    await user.click(await screen.findByTestId('schedule-apply'));

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(api.applyOperatorSchedule).toHaveBeenCalledWith(
      expect.objectContaining({ amountMinor: 5400, effectiveFrom: earliest() }),
    );
    const target = router.push.mock.calls[0]?.[0] as string;
    expect(target).toContain('done=schedule');
    expect(target).toContain('amount=5400');
    expect(target).toContain(`date=${earliest()}`);
    expect(target).toContain('tenants=9');
  });

  it('NEGATIVE: locks the fields while the preview is pending and applies exactly what was previewed', async () => {
    const user = userEvent.setup();
    let release: (value: unknown) => void = () => undefined;
    api.previewOperatorSchedule.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    renderForm();
    await fill(user);

    await user.click(screen.getByTestId('schedule-preview'));

    await waitFor(() => expect(screen.getByTestId('schedule-amount')).toBeDisabled());
    expect(screen.getByTestId('schedule-reason')).toBeDisabled();
    expect(screen.getByTestId('schedule-effective')).toBeDisabled();

    release({
      affectedTenants: 9,
      currency: 'BRL',
      amountMinor: 5400,
      effectiveFrom: earliest(),
    });
    await user.click(await screen.findByTestId('schedule-apply'));

    await waitFor(() => expect(api.applyOperatorSchedule).toHaveBeenCalled());
    expect(api.applyOperatorSchedule).toHaveBeenCalledWith(
      expect.objectContaining({
        amountMinor: 5400,
        effectiveFrom: earliest(),
        reason: 'Correção de tabela',
      }),
    );
  });

  it('goes back to the form with the typed values', async () => {
    const user = userEvent.setup();
    renderForm();
    await fill(user);
    await user.click(screen.getByTestId('schedule-preview'));

    await user.click(await screen.findByTestId('schedule-back'));

    expect(screen.getByTestId('schedule-amount')).toHaveValue('54,00');
  });

  it.each(['', '0', '-5', '54,999', 'abc'])(
    'NEGATIVE: refuses the amount %j without calling the backend',
    async (amount) => {
      const user = userEvent.setup();
      renderForm();
      await screen.findByTestId('schedule-amount');
      if (amount !== '') await user.type(screen.getByTestId('schedule-amount'), amount);
      pickOperatorDay('schedule-effective', Number(earliest().slice(8)));
      await user.type(screen.getByTestId('schedule-reason'), 'x');

      await user.click(screen.getByTestId('schedule-preview'));

      expect(await screen.findByText(/Informe um valor válido/)).toBeInTheDocument();
      expect(api.previewOperatorSchedule).not.toHaveBeenCalled();
    },
  );

  it('requires the date and the reason too', async () => {
    const user = userEvent.setup();
    renderForm();
    await screen.findByTestId('schedule-amount');

    await user.click(screen.getByTestId('schedule-preview'));

    expect(await screen.findByText('Informe a data.')).toBeInTheDocument();
    expect(screen.getByText('Informe o motivo.')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-effective')).toHaveAccessibleDescription('Informe a data.');
    expect(screen.getByTestId('schedule-reason')).toHaveAccessibleDescription('Informe o motivo.');
  });

  it('prints a too-short notice from the backend in the pane', async () => {
    const user = userEvent.setup();
    api.previewOperatorSchedule.mockRejectedValue(
      new ApiError(422, 'Problem', { code: 'BILLING_PRICE_NOTICE_TOO_SHORT' }),
    );
    renderForm();
    await fill(user);

    await user.click(screen.getByTestId('schedule-preview'));

    expect((await screen.findAllByTestId('schedule-feedback'))[0]).toHaveTextContent(
      'A data de vigência está muito próxima',
    );
  });

  it('NEGATIVE: a price the country does not have is "not found", not a form', async () => {
    renderForm('LOYALTY', 'STANDARD');

    expect(await screen.findByTestId('schedule-not-found')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-amount')).not.toBeInTheDocument();
  });

  it('shows a retryable load error and a skeleton while loading', async () => {
    api.getOperatorPrices.mockRejectedValue(new Error('boom'));
    renderForm();

    expect(screen.getByTestId('schedule-skeleton')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-load-error')).toBeInTheDocument();
  });
});
