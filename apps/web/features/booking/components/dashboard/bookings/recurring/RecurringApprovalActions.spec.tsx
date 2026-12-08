// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { RecurringApprovalActions } from './RecurringApprovalActions';

function props(overrides: Partial<Parameters<typeof RecurringApprovalActions>[0]> = {}) {
  return {
    backHref: '/dashboard/bookings',
    canDecide: true,
    canApprove: true,
    isRetry: false,
    isSubmitting: false,
    onApprove: vi.fn(),
    onReject: vi.fn(),
    ...overrides,
  };
}

describe('RecurringApprovalActions', () => {
  it('offers approve and reject on a pending request, and the way back to the Agenda', async () => {
    const user = userEvent.setup();
    const actions = props();
    renderWithIntl(<RecurringApprovalActions {...actions} />);

    await user.click(screen.getByRole('button', { name: 'Aprovar recorrência' }));
    await user.click(screen.getByRole('button', { name: 'Recusar' }));

    expect(actions.onApprove).toHaveBeenCalledTimes(1);
    expect(actions.onReject).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      '/dashboard/bookings',
    );
    expect(screen.queryByText(/Uma única decisão/)).not.toBeInTheDocument();
  });

  it('reads "Tentar aprovar de novo" after a refused approval', () => {
    renderWithIntl(<RecurringApprovalActions {...props({ isRetry: true })} />);

    expect(screen.getByRole('button', { name: 'Tentar aprovar de novo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar recorrência' })).not.toBeInTheDocument();
  });

  it('leaves only "Recusar" when approving can no longer work (every date passed, service changed)', () => {
    renderWithIntl(<RecurringApprovalActions {...props({ canApprove: false })} />);

    expect(
      screen.queryByRole('button', { name: /Aprovar|Tentar aprovar/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recusar' })).toBeInTheDocument();
  });

  it('disables both decisions while one is in flight', () => {
    renderWithIntl(<RecurringApprovalActions {...props({ isSubmitting: true })} />);

    expect(screen.getByRole('button', { name: 'Aprovar recorrência' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Recusar' })).toBeDisabled();
  });

  it('shows only the way back once the request is settled', () => {
    renderWithIntl(<RecurringApprovalActions {...props({ canDecide: false })} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar' })).toBeInTheDocument();
  });

  it.each([true, false])(
    'holds no caption line when canDecide is %s: no settled note, no decision hint',
    (canDecide) => {
      const { container } = renderWithIntl(<RecurringApprovalActions {...props({ canDecide })} />);

      expect(screen.getByRole('link', { name: 'Voltar' })).toBeInTheDocument();
      expect(screen.queryByTestId('recurring-settled-note')).not.toBeInTheDocument();
      expect(container).not.toHaveTextContent(/Este pedido não tem mais ações disponíveis/);
      expect(container).not.toHaveTextContent(/Este pedido já foi decidido/);
      expect(container).not.toHaveTextContent(/Uma única decisão/);
      expect(container).not.toHaveTextContent('Ações');
    },
  );
});
