// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingOperatorPurgeJobDto } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorAccount, makeOperatorAccountsPage } from '../../../test/operator-test-data';
import { PurgeJobPanel } from './PurgeJobPanel';

const api = vi.hoisted(() => ({ getOperatorAccounts: vi.fn(), retryOperatorPurge: vi.fn() }));
vi.mock('@/features/billing/api/operator', () => api);
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));
vi.mock('@/shells/dashboard/components/TopbarStatusBadge', () => ({
  TopbarStatusBadge: ({ label, tone }: { label: string; tone: string }) => (
    <span data-testid="topbar-badge" data-tone={tone}>
      {label}
    </span>
  ),
}));

const ID = '0197b0a0-0000-7000-8000-0000000000a1';
const at = '2026-12-14T10:40:00.000Z';
const job = (over: Partial<BillingOperatorPurgeJobDto> = {}): BillingOperatorPurgeJobDto => ({
  id: 'job-1',
  status: 'IN_PROGRESS',
  reason: 'OPERATOR_REQUEST',
  requestedAt: '2026-12-14T10:32:00.000Z',
  completedParticipants: 4,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
  ...over,
});

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
function renderPanel(
  purgeJob: BillingOperatorPurgeJobDto | null,
  jobId = 'job-1',
  locale = 'pt-BR',
) {
  api.getOperatorAccounts.mockResolvedValue(
    makeOperatorAccountsPage([makeOperatorAccount({ tenantId: ID, purgeJob })]),
  );
  return renderWithIntl(<PurgeJobPanel tenantId={ID} jobId={jobId} />, {
    locale,
    contextWrapper: Providers,
  });
}

beforeEach(() => {
  api.getOperatorAccounts.mockReset();
  api.retryOperatorPurge.mockReset();
  api.retryOperatorPurge.mockResolvedValue({ purgeJobId: 'job-1', phase: 'REQUESTED' });
});

describe('PurgeJobPanel, which job it shows', () => {
  it('shows the running job the link named, with its badge and nine steps', async () => {
    renderPanel(job());

    expect(await screen.findByTestId('purge-panel')).toBeInTheDocument();
    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Excluindo… 4/9');
    expect(screen.getByTestId('topbar-badge')).toHaveAttribute('data-tone', 'info');
    expect(screen.getAllByTestId('purge-step')).toHaveLength(9);
    expect(screen.getByText('4 de 9 etapas')).toBeInTheDocument();
    expect(screen.getByText('Pedido do operador')).toBeInTheDocument();
  });

  it.each([
    ['a different job id', job({ id: 'another-job', status: 'COMPLETED' }), 'job-1'],
    ['no job at all', null, 'job-1'],
    ['an empty id', job(), ''],
    ['a missing id', job({ status: 'COMPLETED' }), ''],
  ])('NEGATIVE: %s is unavailable, never success', async (_l, purgeJob, jobId) => {
    renderPanel(purgeJob, jobId);

    expect(await screen.findByTestId('purge-unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('purge-completed')).toBeNull();
    expect(screen.queryByTestId('purge-steps')).toBeNull();
    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Indisponível');
  });

  it('NEGATIVE: an account that is not found is unavailable', async () => {
    api.getOperatorAccounts.mockResolvedValue(makeOperatorAccountsPage([]));
    renderWithIntl(<PurgeJobPanel tenantId={ID} jobId="job-1" />, { contextWrapper: Providers });

    expect(await screen.findByTestId('purge-unavailable')).toBeInTheDocument();
  });

  it('offers a retry on the load error', async () => {
    api.getOperatorAccounts.mockRejectedValueOnce(new Error('network'));
    renderWithIntl(<PurgeJobPanel tenantId={ID} jobId="job-1" />, { contextWrapper: Providers });

    expect(await screen.findByTestId('purge-load-error')).toBeInTheDocument();
  });
});

describe('PurgeJobPanel, the terminal states', () => {
  const done = job({
    status: 'COMPLETED',
    completedParticipants: 9,
    steps: [
      'BOOKING',
      'CUSTOMER',
      'STAFF',
      'LOYALTY',
      'NOTIFICATION',
      'BILLING',
      'STORAGE',
      'PROVIDER',
      'PLATFORM',
    ].map((participant) => ({ participant, completedAt: at })),
  });

  it('shows one terminal card for a completed job, with all nine steps done and no retry', async () => {
    renderPanel(done);

    expect(await screen.findByTestId('purge-completed')).toBeInTheDocument();
    expect(
      screen.getAllByTestId('purge-step').every((el) => el.getAttribute('data-state') === 'done'),
    ).toBe(true);
    expect(screen.getByTestId('topbar-badge')).toHaveAttribute('data-tone', 'success');
    expect(screen.queryByTestId('purge-retry')).toBeNull();
    expect(screen.getByTestId('purge-back')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts',
    );
    expect(screen.queryByTestId('purge-provider-warning')).toBeNull();
  });

  it('keeps the provider warning on a completed job that flags it', async () => {
    renderPanel({ ...done, providerIncomplete: true });

    expect(await screen.findByTestId('purge-provider-warning')).toBeInTheDocument();
  });

  it('shows the failure with its code and constraint, and offers a retry', async () => {
    renderPanel(
      job({
        status: 'FAILED',
        failedParticipant: 'BOOKING',
        failureCode: 'FK_VIOLATION',
        failureConstraint: 'fk_booking_customer',
      }),
    );

    expect(await screen.findByText('FK_VIOLATION · fk_booking_customer')).toBeInTheDocument();
    expect(screen.getByTestId('topbar-badge')).toHaveAttribute('data-tone', 'red');
    expect(screen.getByTestId('purge-retry')).toBeEnabled();
  });

  it('offers a retry for a stalled job and says there was no progress', async () => {
    renderPanel(job({ stalled: true }));

    expect(await screen.findByTestId('purge-retry')).toBeInTheDocument();
    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Sem progresso');
  });

  it('NEGATIVE: a running job that is not stalled has no retry', async () => {
    renderPanel(job());

    await screen.findByTestId('purge-panel');
    expect(screen.queryByTestId('purge-retry')).toBeNull();
  });
});

describe('PurgeJobPanel, retrying', () => {
  it('shows the success in the pane on the 202 and calls the retry for this tenant', async () => {
    renderPanel(job({ status: 'FAILED', failedParticipant: 'BOOKING' }));
    const user = userEvent.setup();

    await user.click(await screen.findByTestId('purge-retry'));

    expect(api.retryOperatorPurge).toHaveBeenCalledWith(ID);
    const feedback = await screen.findByTestId('purge-feedback');
    expect(feedback).toHaveTextContent('Nova tentativa enviada');
  });

  it('shows the pane error on a 409 concurrent modification', async () => {
    api.retryOperatorPurge.mockRejectedValue(
      new ApiError(409, 'Problem', { code: 'BILLING_CONCURRENT_MODIFICATION' }),
    );
    renderPanel(job({ status: 'FAILED' }));
    const user = userEvent.setup();

    await user.click(await screen.findByTestId('purge-retry'));

    const feedback = await screen.findByTestId('purge-feedback');
    expect(feedback).toHaveTextContent('Não foi possível tentar de novo');
    expect(feedback).toHaveTextContent('Esta assinatura foi alterada');
  });

  it('keeps the old job and says the refresh failed when the read after the 202 rejects', async () => {
    renderPanel(job({ status: 'FAILED', failedParticipant: 'BOOKING' }));
    const user = userEvent.setup();
    await screen.findByTestId('purge-retry');
    api.getOperatorAccounts.mockRejectedValue(new Error('network'));
    await user.click(screen.getByTestId('purge-retry'));

    const notice = await screen.findByTestId('purge-refresh-error');
    expect(notice).toHaveTextContent('Não foi possível carregar a conta');
    expect(screen.queryByTestId('purge-feedback')).not.toBeInTheDocument();
    expect(screen.getByTestId('topbar-badge')).not.toHaveTextContent('Excluindo');
    expect(screen.getByTestId('purge-retry')).toBeInTheDocument();
  });
});

describe('PurgeJobPanel, accessibility and language', () => {
  it.each([
    ['running', job()],
    [
      'failed',
      job({ status: 'FAILED', failedParticipant: 'BOOKING', failureCode: 'FK_VIOLATION' }),
    ],
    ['unavailable', null],
  ])('has no accessibility violations (%s)', async (_l, purgeJob) => {
    const { container } = renderPanel(purgeJob);
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());

    expect(await axe(container)).toHaveNoViolations();
  });

  it('renders in English', async () => {
    renderPanel(job(), 'job-1', 'en');

    expect(await screen.findByText('Deletion in progress')).toBeInTheDocument();
    expect(screen.getByText('Platform — final step')).toBeInTheDocument();
  });
});
