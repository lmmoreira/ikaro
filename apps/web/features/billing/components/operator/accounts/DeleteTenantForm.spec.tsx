// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorAccount } from '../../../test/operator-test-data';
import { DeleteTenantForm } from './DeleteTenantForm';

const api = vi.hoisted(() => ({ deleteOperatorAccount: vi.fn() }));
vi.mock('@/features/billing/api/operator', () => api);
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const account = makeOperatorAccount({
  tenantId: 'tenant-gl',
  name: 'Garage Lux',
  slug: 'garage-lux',
  status: 'SUSPENDED',
  suspensionReason: 'OPERATOR',
  canDelete: true,
});

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const renderForm = (locale = 'pt-BR') =>
  renderWithIntl(<DeleteTenantForm account={account} actorName="Marina Costa" />, {
    locale,
    contextWrapper: Providers,
  });

const confirm = () => screen.getByTestId('delete-confirm');
const fill = async (slug: string, reason: string) => {
  const user = userEvent.setup();
  if (slug !== '') await user.type(screen.getByTestId('delete-slug'), slug);
  if (reason !== '') await user.type(screen.getByTestId('operator-reason'), reason);
  return user;
};

beforeEach(() => {
  api.deleteOperatorAccount.mockReset();
  router.push.mockReset();
  api.deleteOperatorAccount.mockResolvedValue({ purgeJobId: 'job-1', status: 'REQUESTED' });
});

describe('DeleteTenantForm', () => {
  it('explains what is erased and kept, and shows the audit actor read-only', () => {
    renderForm();

    expect(screen.getByRole('heading', { name: 'Excluir esta conta?' })).toBeInTheDocument();
    expect(screen.getByText(/Será apagado/i)).toBeInTheDocument();
    expect(screen.getByText(/Será mantido/i)).toBeInTheDocument();
    expect(screen.getByTestId('registered-as')).toHaveTextContent('Marina Costa');
  });

  it('keeps the confirm blocked until the slug matches and a reason is given', async () => {
    renderForm();
    expect(confirm()).toBeDisabled();

    await fill('garage-lux', '');
    expect(confirm()).toBeDisabled();

    await userEvent.type(screen.getByTestId('operator-reason'), 'Pedido do cliente');
    expect(confirm()).toBeEnabled();
  });

  it('NEGATIVE: a slug that does not match blocks the confirm and shows the field message', async () => {
    renderForm();
    await fill('garage', 'Pedido do cliente');

    expect(confirm()).toBeDisabled();
    expect(screen.getByTestId('delete-slug-error')).toHaveTextContent('O texto não confere');
    expect(screen.getByTestId('delete-slug')).toHaveAttribute('aria-invalid', 'true');
  });

  it('NEGATIVE: a blank reason blocks the confirm and says so once the field was left', async () => {
    renderForm();
    const user = await fill('garage-lux', '   ');
    await user.tab();
    await user.click(screen.getByTestId('operator-reason'));
    await user.tab();

    expect(confirm()).toBeDisabled();
    expect(screen.getByText('Informe o motivo.')).toBeInTheDocument();
  });

  it('caps the reason at 500 characters', () => {
    renderForm();

    expect(screen.getByTestId('operator-reason')).toHaveAttribute('maxlength', '500');
  });

  it('sends the trimmed reason and the typed slug, then goes to the list with the banner', async () => {
    renderForm();
    const user = await fill('  garage-lux ', ' Pedido do cliente ');

    await user.click(confirm());

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(api.deleteOperatorAccount).toHaveBeenCalledWith({
      tenantId: 'tenant-gl',
      reason: 'Pedido do cliente',
      confirmSlug: 'garage-lux',
    });
    expect(router.push).toHaveBeenCalledWith(
      '/dashboard/platform/accounts?done=delete&name=Garage+Lux',
    );
  });

  it('disables the form and shows the pending label while the request runs', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    api.deleteOperatorAccount.mockReturnValue(new Promise((r) => (resolve = r)));
    renderForm();
    const user = await fill('garage-lux', 'Pedido do cliente');

    await user.click(confirm());

    await waitFor(() => expect(confirm()).toHaveTextContent('Excluindo…'));
    expect(confirm()).toBeDisabled();
    expect(screen.getByTestId('delete-slug')).toHaveAttribute('readonly');
    resolve({ purgeJobId: 'job-1', status: 'REQUESTED' });
  });

  it.each([
    [
      'a slug mismatch (400)',
      new ApiError(400, 'Problem', { code: 'BILLING_SLUG_CONFIRMATION_MISMATCH' }),
    ],
    ['a server error (500)', new ApiError(500, 'Problem', { code: 'INTERNAL_ERROR' })],
  ])('shows %s in the action pane, keeps the form filled and goes nowhere', async (_l, error) => {
    api.deleteOperatorAccount.mockRejectedValue(error);
    renderForm();
    const user = await fill('garage-lux', 'Pedido do cliente');

    await user.click(confirm());

    const feedback = await screen.findByTestId('delete-feedback');
    expect(feedback).toHaveTextContent('Não foi possível excluir');
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(screen.getByTestId('delete-slug')).toHaveValue('garage-lux');
    expect(confirm()).toBeEnabled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('renders in English and has no accessibility violations', async () => {
    const { container } = renderForm('en');

    expect(screen.getByRole('heading', { name: 'Delete this account?' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
