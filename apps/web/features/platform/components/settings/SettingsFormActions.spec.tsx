// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { SettingsActionPane } from './SettingsFormActions';

const noop = (): void => undefined;

describe('SettingsActionPane', () => {
  it('disables Salvar while nothing is edited, enables it once the form is dirty and disables it while saving', () => {
    const { rerender } = renderWithIntl(
      <SettingsActionPane isSubmitting={false} dirty={false} onDiscard={noop} feedback={null} />,
    );
    expect(screen.getByTestId('settings-submit-desktop')).toBeDisabled();
    expect(screen.getByTestId('settings-submit-mobile')).toBeDisabled();

    rerender(<SettingsActionPane isSubmitting={false} dirty onDiscard={noop} feedback={null} />);
    expect(screen.getByTestId('settings-submit-desktop')).not.toBeDisabled();
    expect(screen.getByTestId('settings-submit-mobile')).not.toBeDisabled();

    rerender(<SettingsActionPane isSubmitting dirty onDiscard={noop} feedback={null} />);
    expect(screen.getByTestId('settings-submit-desktop')).toBeDisabled();
    expect(screen.getByTestId('settings-submit-mobile')).toBeDisabled();
  });

  it('shows Descartar alterações disabled while clean, enabled while dirty and disabled while saving', () => {
    const { rerender } = renderWithIntl(
      <SettingsActionPane isSubmitting={false} dirty={false} onDiscard={noop} feedback={null} />,
    );
    expect(screen.getByTestId('settings-discard-desktop')).toHaveTextContent(
      'Descartar alterações',
    );
    expect(screen.getByTestId('settings-discard-desktop')).toBeDisabled();
    expect(screen.getByTestId('settings-discard-mobile')).toBeDisabled();

    rerender(<SettingsActionPane isSubmitting={false} dirty onDiscard={noop} feedback={null} />);
    expect(screen.getByTestId('settings-discard-desktop')).not.toBeDisabled();
    expect(screen.getByTestId('settings-discard-mobile')).not.toBeDisabled();

    rerender(<SettingsActionPane isSubmitting dirty onDiscard={noop} feedback={null} />);
    expect(screen.getByTestId('settings-discard-desktop')).toBeDisabled();
    expect(screen.getByTestId('settings-discard-mobile')).toBeDisabled();
  });

  it('calls onDiscard from the desktop pane and from the mobile bar', async () => {
    const onDiscard = vi.fn();
    renderWithIntl(
      <SettingsActionPane isSubmitting={false} dirty onDiscard={onDiscard} feedback={null} />,
    );

    await userEvent.click(screen.getByTestId('settings-discard-desktop'));
    await userEvent.click(screen.getByTestId('settings-discard-mobile'));

    expect(onDiscard).toHaveBeenCalledTimes(2);
  });

  it('holds both buttons in the mobile bar, Descartar before Salvar, and no caption anywhere', () => {
    renderWithIntl(
      <SettingsActionPane isSubmitting={false} dirty onDiscard={noop} feedback={null} />,
    );

    const bar = within(screen.getByTestId('action-pane-mobile'));
    const buttons = bar.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Descartar alterações',
      'Salvar configurações',
    ]);
    expect(screen.queryByText(/As configurações afetam/)).not.toBeInTheDocument();
  });

  it('has no accessibility violations with both discard controls drawn', async () => {
    const { container } = renderWithIntl(
      <SettingsActionPane isSubmitting={false} dirty onDiscard={noop} feedback={null} />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });

  it('renders no feedback card while there is no message', () => {
    renderWithIntl(
      <SettingsActionPane isSubmitting={false} dirty={false} onDiscard={noop} feedback={null} />,
    );

    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
    expect(screen.queryByTestId('form-feedback-mobile')).not.toBeInTheDocument();
  });

  it('puts an error under the buttons in the pane and in the mobile bar, announced as an alert', () => {
    renderWithIntl(
      <SettingsActionPane
        isSubmitting={false}
        dirty={false}
        onDiscard={noop}
        feedback={{ variant: 'error', title: 'Falhou' }}
      />,
    );

    expect(screen.getByTestId('form-feedback')).toHaveAttribute('role', 'alert');
    expect(within(screen.getByTestId('action-pane-desktop')).getByText('Falhou')).toBeVisible();
    expect(within(screen.getByTestId('action-pane-mobile')).getByText('Falhou')).toBeVisible();
  });

  it('renders a success with its body as a status message', () => {
    renderWithIntl(
      <SettingsActionPane
        isSubmitting={false}
        dirty={false}
        onDiscard={noop}
        feedback={{ variant: 'success', title: 'Salvo!', body: 'Aplicado.' }}
      />,
    );

    const feedback = screen.getByTestId('form-feedback');
    expect(feedback.tagName).toBe('OUTPUT');
    expect(feedback).toHaveTextContent('Salvo!');
    expect(feedback).toHaveTextContent('Aplicado.');
  });
});
