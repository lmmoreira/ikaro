// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { AdminCancelBookingSheet } from './AdminCancelBookingSheet';

describe('AdminCancelBookingSheet', () => {
  it('renders the optional reason form and submits empty reason', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();

    renderWithIntl(
      <AdminCancelBookingSheet
        open={true}
        isSubmitting={false}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Cancelar agendamento' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancelar agendamento' }));

    expect(onSubmit).toHaveBeenCalledWith(undefined);
  });

  it('dismisses with "Voltar" (the primary is itself a cancellation), from the header and the footer', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();

    renderWithIntl(
      <AdminCancelBookingSheet
        open={true}
        isSubmitting={false}
        onClose={onClose}
        onSubmit={vi.fn()}
      />,
    );

    const dismiss = screen.getAllByRole('button', { name: 'Voltar' });
    expect(dismiss).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();

    await user.click(dismiss[1] as HTMLElement);

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
