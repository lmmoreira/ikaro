// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmPaneButtons } from './ConfirmPaneButtons';

function renderButtons(props: Partial<React.ComponentProps<typeof ConfirmPaneButtons>> = {}) {
  const onConfirm = vi.fn();
  render(
    <ConfirmPaneButtons
      confirmLabel="Confirmar"
      pendingLabel="Confirmando…"
      backLabel="Voltar"
      backHref="/dashboard/billing"
      pending={false}
      onConfirm={onConfirm}
      confirmTestId="confirm"
      backTestId="back"
      {...props}
    />,
  );
  return onConfirm;
}

describe('ConfirmPaneButtons', () => {
  it('confirms on click and links back to the billing page', async () => {
    const onConfirm = renderButtons();

    await userEvent.click(screen.getByTestId('confirm'));

    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.getByTestId('back').getAttribute('href')).toBe('/dashboard/billing');
  });

  it('while pending shows the pending label and disables both buttons (Voltar is no link)', () => {
    renderButtons({ pending: true });

    const confirm = screen.getByTestId('confirm') as HTMLButtonElement;
    const back = screen.getByTestId('back') as HTMLButtonElement;
    expect(confirm.textContent).toBe('Confirmando…');
    expect(confirm.disabled).toBe(true);
    expect(back.disabled).toBe(true);
    expect(back.getAttribute('href')).toBeNull();
  });

  it('keeps the confirm blocked while the page says so, without touching Voltar', () => {
    renderButtons({ confirmDisabled: true });

    expect((screen.getByTestId('confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('back').getAttribute('href')).toBe('/dashboard/billing');
  });
});
