// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { BillingTabAction } from '../model/billing-tab-action';
import { BillingActionPane } from './BillingActionPane';

const withPane = (overrides: Partial<BillingTabAction>): BillingTabAction => ({
  buttons: [],
  hint: null,
  feedback: null,
  dirty: false,
  ...overrides,
});

describe('BillingActionPane', () => {
  it('renders nothing without a registration, or with an empty one', () => {
    const { container, rerender } = render(<BillingActionPane action={null} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<BillingActionPane action={withPane({})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('draws the buttons in the registered order, on the desktop pane and the mobile bar', () => {
    render(
      <BillingActionPane
        action={withPane({
          buttons: [
            { key: 'primary', label: 'Confirmar plano', variant: 'default', onClick: vi.fn() },
            { key: 'plan', label: 'Ver plano', variant: 'outline', onClick: vi.fn() },
            {
              key: 'cancel',
              label: 'Cancelar assinatura',
              variant: 'destructive-outline',
              href: '/x',
            },
          ],
        })}
      />,
    );

    for (const region of ['action-pane-desktop', 'action-pane-mobile']) {
      const labels = Array.from(
        screen.getByTestId(region).querySelectorAll('button, a'),
        (element) => element.textContent,
      );
      expect(labels).toEqual(['Confirmar plano', 'Ver plano', 'Cancelar assinatura']);
    }
  });

  it('runs the click of a button and opens a link button at its href', async () => {
    const onClick = vi.fn();
    render(
      <BillingActionPane
        action={withPane({
          buttons: [
            { key: 'plan', label: 'Ver plano', variant: 'outline', onClick },
            { key: 'talk', label: 'Falar com a gente', variant: 'outline', href: '/ikaro/booking' },
          ],
        })}
      />,
    );
    const desktop = within(screen.getByTestId('action-pane-desktop'));

    await userEvent.click(desktop.getByRole('button', { name: 'Ver plano' }));

    expect(onClick).toHaveBeenCalledOnce();
    expect(desktop.getByRole('link', { name: 'Falar com a gente' })).toHaveAttribute(
      'href',
      '/ikaro/booking',
    );
  });

  it('draws one rule before the destructive buttons, and none when there is no button above', () => {
    const { rerender } = render(
      <BillingActionPane
        action={withPane({
          buttons: [
            { key: 'plan', label: 'Ver plano', variant: 'outline', onClick: vi.fn() },
            { key: 'cancel', label: 'Cancelar', variant: 'destructive-outline', href: '/x' },
          ],
        })}
      />,
    );
    expect(screen.getAllByTestId('billing-pane-divider')).toHaveLength(2);

    rerender(
      <BillingActionPane
        action={withPane({
          buttons: [
            { key: 'cancel', label: 'Cancelar', variant: 'destructive-outline', href: '/x' },
          ],
        })}
      />,
    );
    expect(screen.queryByTestId('billing-pane-divider')).not.toBeInTheDocument();
  });

  it('disables a button while it is pending or disabled and never navigates from it', () => {
    render(
      <BillingActionPane
        action={withPane({
          buttons: [
            { key: 'a', label: 'Aguarde', variant: 'default', pending: true, onClick: vi.fn() },
            { key: 'b', label: 'Fora', variant: 'outline', disabled: true, href: '/x' },
          ],
        })}
      />,
    );
    const desktop = within(screen.getByTestId('action-pane-desktop'));

    expect(desktop.getByRole('button', { name: 'Aguarde' })).toBeDisabled();
    expect(desktop.getByRole('button', { name: 'Fora' })).toBeDisabled();
    expect(desktop.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the hint, and a hint-only registration draws no mobile bar', () => {
    render(<BillingActionPane action={withPane({ hint: 'Esta aba é só leitura.' })} />);

    expect(screen.getByTestId('billing-pane-hint')).toHaveTextContent('Esta aba é só leitura.');
    expect(screen.queryByTestId('action-pane-mobile')).not.toBeInTheDocument();
  });

  // Named negative guarantee: the subscription status is the topbar's; the pane holds only buttons,
  // a hint and the feedback, whatever a registration carries.
  it('never draws a status badge or a status label', () => {
    render(
      <BillingActionPane
        action={withPane({
          buttons: [{ key: 'primary', label: 'Pagar agora', variant: 'default', onClick: vi.fn() }],
          hint: 'Esta aba é só leitura.',
        })}
      />,
    );

    const desktop = within(screen.getByTestId('action-pane-desktop'));
    expect(desktop.queryByTestId('billing-status-badge')).not.toBeInTheDocument();
    for (const label of ['Em teste', 'Ativa', 'Em atraso', 'Suspensa', 'Cancelando', 'Isenta']) {
      expect(desktop.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it('shows the save feedback in the pane', () => {
    render(
      <BillingActionPane
        action={withPane({
          feedback: { variant: 'success', title: 'Salvo', testId: 'saved' },
        })}
      />,
    );

    expect(screen.getAllByTestId('saved')[0]).toHaveTextContent('Salvo');
  });
});
