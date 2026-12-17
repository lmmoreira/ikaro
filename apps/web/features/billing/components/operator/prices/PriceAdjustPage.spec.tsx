// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingOperatorAdjustPreviewResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorPrice } from '../../../test/operator-test-data';
import { PriceAdjustPage } from './PriceAdjustPage';
import { pickOperatorDay } from '../pick-operator-day';
import { countrySpec } from '@ikaro/i18n';
import { toISODateInTimezone } from '@/shared/lib/formatting/date-utils';
import { earliestEffectiveDate } from '../../../model/price-change';

const api = vi.hoisted(() => ({
  getOperatorPrices: vi.fn(),
  previewOperatorAdjust: vi.fn(),
  applyOperatorAdjust: vi.fn(),
}));
vi.mock('@/features/billing/api/operator', () => api);

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const PREVIEW: BillingOperatorAdjustPreviewResponse = {
  batchPreview: [
    {
      featureKey: 'HOTSITE',
      tier: 'STANDARD',
      cycle: 'MONTHLY',
      oldAmountMinor: 4900,
      newAmountMinor: 5390,
    },
  ],
  unchanged: [],
  affectedTenants: 14,
  sampleTenantTotals: [],
  minNoticeDays: 40,
  effectiveFrom: '2099-02-01',
  previewHash: 'hash-1',
};

const problem = (code: string, status = 422) => new ApiError(status, 'Problem', { code });

// The earliest effective date the form allows, read from the same clock and zone as the form at
// the moment of use: the specs pick it and expect it back, so no calendar day is written in them.
const earliest = () =>
  earliestEffectiveDate(toISODateInTimezone(new Date(), countrySpec('BR').defaultTimezone), true);

async function fill(user: ReturnType<typeof userEvent.setup>, percent = '10') {
  await screen.findByTestId('adjust-percent');
  await user.type(screen.getByTestId('adjust-percent'), percent);
  pickOperatorDay('adjust-effective', Number(earliest().slice(8)));
  await user.type(screen.getByTestId('adjust-reason'), 'Reajuste anual');
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  router.push.mockReset();
  api.getOperatorPrices.mockResolvedValue({
    countryCode: 'BR',
    currency: 'BRL',
    items: [makeOperatorPrice(), makeOperatorPrice({ featureKey: 'CHATBOT', tier: 'PLUS' })],
  });
  api.previewOperatorAdjust.mockResolvedValue(PREVIEW);
  api.applyOperatorAdjust.mockResolvedValue({
    batchId: 'b-1',
    versions: 6,
    affectedTenants: 14,
    announced: true,
  });
});

const renderPage = () =>
  renderWithIntl(<PriceAdjustPage countryCode="BR" />, { contextWrapper: Providers });

describe('PriceAdjustPage', () => {
  it('NEGATIVE: waits for the price list, with no form to preview from', async () => {
    api.getOperatorPrices.mockReturnValue(new Promise(() => undefined));
    renderPage();

    expect(await screen.findByTestId('adjust-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('adjust-preview')).not.toBeInTheDocument();
  });

  it('NEGATIVE: a failed price list offers a retry and no form, so no exclusion is silently lost', async () => {
    const user = userEvent.setup();
    api.getOperatorPrices.mockRejectedValueOnce(new ApiError(500, 'Boom'));
    renderPage();

    expect(await screen.findByTestId('adjust-load-error')).toBeInTheDocument();
    expect(screen.queryByTestId('adjust-preview')).not.toBeInTheDocument();
    expect(api.previewOperatorAdjust).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByTestId('adjust-percent')).toBeInTheDocument();
    expect(screen.queryByTestId('adjust-load-error')).not.toBeInTheDocument();
  });

  it('NEGATIVE: locks the form while the preview is pending and applies exactly what was previewed', async () => {
    const user = userEvent.setup();
    let release: (value: BillingOperatorAdjustPreviewResponse) => void = () => undefined;
    api.previewOperatorAdjust.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    renderPage();
    await fill(user);

    await user.click(screen.getByTestId('adjust-preview'));

    await waitFor(() => expect(screen.getByTestId('adjust-percent')).toBeDisabled());
    expect(screen.getByTestId('adjust-reason')).toBeDisabled();
    expect(screen.getByTestId('adjust-effective')).toBeDisabled();
    expect(screen.getByTestId('adjust-round')).toBeDisabled();

    release(PREVIEW);
    await user.click(await screen.findByTestId('adjust-apply'));

    await waitFor(() => expect(api.applyOperatorAdjust).toHaveBeenCalled());
    expect(api.applyOperatorAdjust).toHaveBeenCalledWith(
      expect.objectContaining({
        percent: 10,
        roundToMinor: 1,
        effectiveFrom: earliest(),
        reason: 'Reajuste anual',
        expectedPreviewHash: 'hash-1',
      }),
    );
  });

  it('previews with the typed values and the default exact rounding, saving nothing', async () => {
    const user = userEvent.setup();
    renderPage();
    await fill(user);

    await user.click(screen.getByTestId('adjust-preview'));

    expect(await screen.findByTestId('adjust-changes')).toHaveTextContent('R$ 49,00 → R$ 53,90');
    expect(api.previewOperatorAdjust).toHaveBeenCalledWith({
      countryCode: 'BR',
      percent: 10,
      roundToMinor: 1,
      effectiveFrom: earliest(),
      reason: 'Reajuste anual',
      exclude: [],
    });
    expect(api.applyOperatorAdjust).not.toHaveBeenCalled();
  });

  it('sends the exclusions and the chosen rounding', async () => {
    const user = userEvent.setup();
    renderPage();
    await fill(user, '-5,5');
    await user.selectOptions(screen.getByTestId('adjust-round'), '100');
    await user.click(
      screen
        .getAllByTestId('adjust-exclude')
        .find((el) => el.getAttribute('data-price') === 'CHATBOT:PLUS')!,
    );

    await user.click(screen.getByTestId('adjust-preview'));

    await waitFor(() => expect(api.previewOperatorAdjust).toHaveBeenCalled());
    expect(api.previewOperatorAdjust).toHaveBeenCalledWith(
      expect.objectContaining({
        percent: -5.5,
        roundToMinor: 100,
        exclude: [{ featureKey: 'CHATBOT', tier: 'PLUS' }],
      }),
    );
  });

  it('applies the same request with the preview’s hash and returns to the list with the result', async () => {
    const user = userEvent.setup();
    renderPage();
    await fill(user);
    await user.click(screen.getByTestId('adjust-preview'));
    await screen.findByTestId('adjust-apply');

    await user.click(screen.getByTestId('adjust-apply'));

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(api.applyOperatorAdjust).toHaveBeenCalledWith({
      countryCode: 'BR',
      percent: 10,
      roundToMinor: 1,
      effectiveFrom: earliest(),
      reason: 'Reajuste anual',
      exclude: [],
      expectedPreviewHash: 'hash-1',
    });
    const target = router.push.mock.calls[0]?.[0] as string;
    expect(target).toContain('/dashboard/platform/prices?');
    expect(target).toContain('done=adjust');
    expect(target).toContain('versions=6');
    expect(target).toContain('tenants=14');
    expect(target).toContain('date=2099-02-01');
    expect(target).toContain('country=BR');
  });

  it('refuses an empty form with all three fields outlined and sends nothing', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('adjust-percent');

    await user.click(screen.getByTestId('adjust-preview'));

    expect(await screen.findByTestId('adjust-feedback')).toHaveTextContent(
      'Preencha a porcentagem, a data e o motivo.',
    );
    expect(screen.getByTestId('adjust-percent')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('adjust-effective')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('adjust-reason')).toHaveAttribute('aria-invalid', 'true');
    expect(api.previewOperatorAdjust).not.toHaveBeenCalled();
  });

  it('NEGATIVE: a zero percentage is not a percentage', async () => {
    const user = userEvent.setup();
    renderPage();
    await fill(user, '0');

    await user.click(screen.getByTestId('adjust-preview'));

    expect(await screen.findByText('Informe a porcentagem.')).toBeInTheDocument();
    expect(api.previewOperatorAdjust).not.toHaveBeenCalled();
  });

  it('prints the backend’s refusal of a too-short notice in the pane and stays on the form', async () => {
    const user = userEvent.setup();
    api.previewOperatorAdjust.mockRejectedValue(problem('BILLING_PRICE_NOTICE_TOO_SHORT'));
    renderPage();
    await fill(user);

    await user.click(screen.getByTestId('adjust-preview'));

    expect(await screen.findByTestId('adjust-feedback')).toHaveTextContent(
      'A data de vigência está muito próxima',
    );
    expect(screen.getByTestId('adjust-percent')).toBeInTheDocument();
  });

  it('says nothing would change when the backend says so', async () => {
    const user = userEvent.setup();
    api.previewOperatorAdjust.mockRejectedValue(problem('BILLING_PRICE_UNCHANGED'));
    renderPage();
    await fill(user);

    await user.click(screen.getByTestId('adjust-preview'));

    expect(await screen.findByTestId('adjust-feedback')).toHaveTextContent(
      'Esta alteração não mudaria nenhum preço.',
    );
  });

  it('keeps the preview and offers a new one when the prices moved since it', async () => {
    const user = userEvent.setup();
    api.applyOperatorAdjust.mockRejectedValue(problem('BILLING_PRICE_BATCH_CHANGED', 409));
    renderPage();
    await fill(user);
    await user.click(screen.getByTestId('adjust-preview'));
    await user.click(await screen.findByTestId('adjust-apply'));

    expect((await screen.findAllByText('Os preços mudaram desde a prévia')).length).toBeGreaterThan(
      0,
    );
    expect(router.push).not.toHaveBeenCalled();

    await user.click(screen.getAllByRole('button', { name: 'Gerar nova prévia' })[0]!);

    expect(await screen.findByTestId('adjust-preview')).toBeInTheDocument();
    expect(screen.getByTestId('adjust-percent')).toHaveValue('10');
  });

  it('goes back from the preview to the form with the values kept', async () => {
    const user = userEvent.setup();
    renderPage();
    await fill(user);
    await user.click(screen.getByTestId('adjust-preview'));

    await user.click(await screen.findByTestId('adjust-back'));

    expect(screen.getByTestId('adjust-percent')).toHaveValue('10');
    expect(screen.getByTestId('adjust-reason')).toHaveValue('Reajuste anual');
  });

  it('shows another apply failure under its own title', async () => {
    const user = userEvent.setup();
    api.applyOperatorAdjust.mockRejectedValue(problem('BILLING_PRICE_NOTICE_TOO_SHORT'));
    renderPage();
    await fill(user);
    await user.click(screen.getByTestId('adjust-preview'));
    await user.click(await screen.findByTestId('adjust-apply'));

    expect(
      (await screen.findAllByText('Não foi possível aplicar o reajuste')).length,
    ).toBeGreaterThan(0);
  });
});
