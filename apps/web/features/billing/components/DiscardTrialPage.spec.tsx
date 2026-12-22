// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeBillingSummary } from '../test/billing-test-data';
import { DiscardTrialPage } from './DiscardTrialPage';

const api = vi.hoisted(() => ({
  getBillingSummary: vi.fn(),
  discardTrial: vi.fn(),
}));
vi.mock('@/features/billing/api/billing', () => api);

const tenant = vi.hoisted(() => ({
  value: { tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' as 'MANAGER' | 'STAFF' },
}));
vi.mock('@/providers/tenant-provider', () => ({ useTenant: () => tenant.value }));

vi.mock('@/shared/lib/runtime-env/public-env', () => ({
  getPublicEnv: () => 'https://bff.example.test',
}));

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/dashboard/billing/discard',
  useSearchParams: () => new URLSearchParams(''),
}));

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderPage(locale = 'pt-BR') {
  return renderWithIntl(<DiscardTrialPage tenantName="Lavacar BeloAuto" />, {
    locale,
    contextWrapper: Providers,
  });
}

const DISCARDABLE = makeBillingSummary({
  status: 'TRIALING',
  hasEverPaid: false,
  canDiscard: true,
  canCancel: true,
});
const PURGE_AT = '2026-12-23T14:30:00.000Z';

function pane() {
  return within(screen.getByTestId('action-pane-desktop'));
}

async function typeSlug(value: string) {
  await userEvent.type(await screen.findByTestId('discard-slug'), value);
}

beforeEach(() => {
  vi.clearAllMocks();
  tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' };
  api.getBillingSummary.mockResolvedValue(DISCARDABLE);
  api.discardTrial.mockResolvedValue({ purgeAt: PURGE_AT });
});

describe('DiscardTrialPage confirmation', () => {
  it('blocks the confirm until the typed text equals the tenant slug, and says so on a mismatch', async () => {
    renderPage();
    await typeSlug('lava');

    expect(pane().getByTestId('discard-confirm')).toBeDisabled();
    expect(screen.getByTestId('discard-slug-error')).toHaveTextContent(
      'O texto não confere com o endereço do negócio.',
    );

    await userEvent.type(screen.getByTestId('discard-slug'), 'car');

    expect(pane().getByTestId('discard-confirm')).toBeEnabled();
    expect(screen.queryByTestId('discard-slug-error')).not.toBeInTheDocument();
  });

  it('keeps the confirm blocked on an empty field, without a field message', async () => {
    renderPage();
    await screen.findByTestId('discard-slug');

    expect(pane().getByTestId('discard-confirm')).toBeDisabled();
    expect(screen.queryByTestId('discard-slug-error')).not.toBeInTheDocument();
  });

  it('sends the typed slug once and shows the submitting state while the call runs', async () => {
    let finish: (value: { purgeAt: string }) => void = () => undefined;
    api.discardTrial.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderPage();
    await typeSlug('lavacar');

    await userEvent.click(pane().getByTestId('discard-confirm'));

    await waitFor(() =>
      expect(pane().getByTestId('discard-confirm')).toHaveTextContent('Descartando…'),
    );
    expect(pane().getByTestId('discard-confirm')).toBeDisabled();
    expect(pane().getByTestId('discard-back')).toBeDisabled();
    expect(screen.getByTestId('discard-slug')).toHaveAttribute('readonly');
    expect(api.discardTrial).toHaveBeenCalledOnce();
    expect(api.discardTrial).toHaveBeenCalledWith('lavacar');
    finish({ purgeAt: PURGE_AT });
    await screen.findByTestId('discard-closing');
  });

  it('words the page in English too', async () => {
    renderPage('en');

    expect(await screen.findByRole('heading', { name: 'Discard this trial?' })).toBeInTheDocument();
    expect(pane().getByTestId('discard-confirm')).toHaveTextContent('Discard for good');
  });
});

describe('DiscardTrialPage after the 200', () => {
  it('ends on the closing message built from the response, and never reads the summary again', async () => {
    renderPage();
    await typeSlug('lavacar');
    await waitFor(() => expect(api.getBillingSummary).toHaveBeenCalledTimes(1));

    await userEvent.click(pane().getByTestId('discard-confirm'));

    const closing = await screen.findByTestId('discard-closing');
    expect(closing).toHaveTextContent('23/12/2026');
    expect(screen.getByTestId('discard-sign-out')).toBeInTheDocument();
    expect(screen.queryByTestId('discard-slug')).not.toBeInTheDocument();
    expect(api.getBillingSummary).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('DiscardTrialPage refusals', () => {
  it.each([
    ['a purge already in progress', new ApiError(409, 'x', { code: 'BILLING_PURGE_IN_PROGRESS' })],
    [
      'a slug the server did not accept',
      new ApiError(400, 'x', { code: 'BILLING_SLUG_CONFIRMATION_MISMATCH' }),
    ],
    ['a server error', new ApiError(503, 'x', { code: 'BILLING_PROVIDER_UNAVAILABLE' })],
  ])('draws %s as a pane message and keeps the form filled', async (_name, error) => {
    api.discardTrial.mockRejectedValue(error);
    renderPage();
    await typeSlug('lavacar');

    await userEvent.click(pane().getByTestId('discard-confirm'));

    expect(await pane().findByTestId('billing-discard-feedback')).toHaveTextContent(
      'Não foi possível descartar o teste',
    );
    expect(screen.getByTestId('discard-slug')).toHaveValue('lavacar');
    expect(pane().getByTestId('discard-confirm')).toBeEnabled();
    expect(screen.queryByTestId('discard-closing')).not.toBeInTheDocument();
  });

  it('replaces the form with the refusal, and a neutral pane heading, when the account cannot be discarded', async () => {
    api.discardTrial.mockRejectedValue(
      new ApiError(409, 'x', { code: 'BILLING_DISCARD_NOT_ALLOWED' }),
    );
    renderPage();
    await typeSlug('lavacar');

    await userEvent.click(pane().getByTestId('discard-confirm'));

    expect(await screen.findByTestId('discard-refusal')).toBeInTheDocument();
    expect(screen.queryByTestId('discard-slug')).not.toBeInTheDocument();
    expect(pane().getByTestId('billing-discard-feedback')).toHaveTextContent(
      'Descarte não disponível',
    );
  });

  it('shows the refusal, not the form, when opened directly for an account that cannot be discarded', async () => {
    api.getBillingSummary.mockResolvedValue(makeBillingSummary({ canDiscard: false }));
    renderPage();

    expect(await screen.findByTestId('discard-refusal')).toBeInTheDocument();
    expect(screen.queryByTestId('discard-slug')).not.toBeInTheDocument();
    expect(api.discardTrial).not.toHaveBeenCalled();
  });
});

describe('DiscardTrialPage guards', () => {
  it('draws nothing and requests nothing for a STAFF session', () => {
    tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role: 'STAFF' };
    const { container } = renderPage();

    expect(container).toBeEmptyDOMElement();
    expect(api.getBillingSummary).not.toHaveBeenCalled();
  });

  it('shows a skeleton while the summary is read and a retry when the read fails', async () => {
    api.getBillingSummary.mockRejectedValue(new Error('down'));
    renderPage();

    expect(screen.getByTestId('billing-discard-skeleton')).toBeInTheDocument();
    expect(await screen.findByTestId('billing-discard-load-error')).toBeInTheDocument();
    expect(screen.queryByTestId('discard-slug')).not.toBeInTheDocument();
  });

  it('draws nothing while the billing account is still being created', async () => {
    api.getBillingSummary.mockResolvedValue({ provisioning: true });
    const { container } = renderPage();

    await waitFor(() => expect(api.getBillingSummary).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByTestId('billing-discard-skeleton')).not.toBeInTheDocument(),
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('DiscardTrialPage leave label and accessibility', () => {
  it('leaves the confirmation with "Cancelar", because its primary is a destructive action, not a cancellation', async () => {
    renderPage();
    await screen.findByTestId('discard-slug');

    expect(pane().getByTestId('discard-back')).toHaveTextContent('Cancelar');
    expect(pane().getByTestId('discard-back')).toHaveAttribute('href', '/dashboard/billing');
  });

  it('has no axe violations on the confirmation, the field error, the refusal and the closing message', async () => {
    const { container, unmount } = renderPage();
    await screen.findByTestId('discard-slug');
    expect(await axe(container)).toHaveNoViolations();

    await typeSlug('lava');
    expect(screen.getByTestId('discard-slug-error')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    unmount();

    api.getBillingSummary.mockResolvedValue({ ...DISCARDABLE, canDiscard: false });
    const refused = renderPage();
    await screen.findByTestId('discard-refusal');
    expect(await axe(refused.container)).toHaveNoViolations();
    refused.unmount();

    api.getBillingSummary.mockResolvedValue(DISCARDABLE);
    const closed = renderPage();
    await typeSlug('cavacar'.replace('c', 'l'));
    await userEvent.click(pane().getByTestId('discard-confirm'));
    await screen.findByTestId('discard-closing');
    expect(await axe(closed.container)).toHaveNoViolations();
  });
});
