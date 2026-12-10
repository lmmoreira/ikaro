// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { ModuleConfigShell } from './ModuleConfigShell';

function renderShell(overrides: Partial<Parameters<typeof ModuleConfigShell>[0]> = {}) {
  const props = {
    onBack: vi.fn(),
    onApply: vi.fn(),
    onPreview: vi.fn(),
    ...overrides,
  };
  renderWithIntl(
    <ModuleConfigShell {...props}>
      <div data-testid="field" />
    </ModuleConfigShell>,
  );
  return props;
}

describe('ModuleConfigShell', () => {
  it('renders the draft note in the content card, none in the pane, and the children', () => {
    renderShell();

    const note = screen.getByTestId('module-config-draft-note');
    expect(note).toBeInTheDocument();
    expect(screen.getByTestId('action-pane-desktop')).not.toContainElement(note);
    expect(screen.getByTestId('field')).toBeInTheDocument();
  });

  it('holds no "Configurar: <módulo>" or draft-note text in the desktop pane or the mobile bar', () => {
    renderShell();

    for (const pane of ['action-pane-desktop', 'action-pane-mobile']) {
      const scoped = within(screen.getByTestId(pane));
      expect(scoped.queryByText(/Configurar:/)).not.toBeInTheDocument();
      expect(scoped.queryByText(/As alterações são aplicadas ao rascunho/)).not.toBeInTheDocument();
    }
  });

  it('calls onApply from both the desktop aside and the mobile action bar', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    renderShell({ onApply });

    await user.click(screen.getByTestId('module-config-apply-desktop'));
    await user.click(screen.getByTestId('module-config-apply-mobile'));

    expect(onApply).toHaveBeenCalledTimes(2);
  });

  it('calls onBack from both the desktop and mobile cancel buttons', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    renderShell({ onBack });

    await user.click(screen.getByTestId('module-config-cancel-desktop'));
    await user.click(screen.getByTestId('module-config-cancel-mobile'));

    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('calls onPreview from both the desktop and mobile preview buttons, without calling onApply/onBack', async () => {
    const user = userEvent.setup();
    const onPreview = vi.fn();
    const onApply = vi.fn();
    const onBack = vi.fn();
    renderShell({ onPreview, onApply, onBack });

    await user.click(screen.getByTestId('module-config-preview-desktop'));
    await user.click(screen.getByTestId('module-config-preview-mobile'));

    expect(onPreview).toHaveBeenCalledTimes(2);
    expect(onApply).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('draws no discard confirmation of its own: the editor renders the one dialog', () => {
    renderShell();

    expect(screen.queryByTestId('module-config-discard-confirm')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('builds its desktop aside and mobile bar on the shared action pane, without a message slot', () => {
    renderShell();

    expect(screen.getByTestId('action-pane-desktop')).toBeInTheDocument();
    expect(screen.getByTestId('action-pane-mobile')).toBeInTheDocument();
    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
  });

  it('puts the panel fields inside a card level with the pane', () => {
    renderShell();

    expect(screen.getByTestId('field').closest('.bg-card')).not.toBeNull();
  });

  describe('when Apply is blocked', () => {
    it('disables both Apply buttons and shows the reason in the pane, on desktop and on mobile', () => {
      renderShell({ applyBlockedMessage: 'Não é possível aplicar: informe o título.' });

      expect(screen.getByTestId('module-config-apply-desktop')).toBeDisabled();
      expect(screen.getByTestId('module-config-apply-mobile')).toBeDisabled();
      const message = 'Não é possível aplicar: informe o título.';
      expect(
        within(screen.getByTestId('action-pane-desktop')).getByTestId(
          'module-config-apply-blocked',
        ),
      ).toHaveTextContent(message);
      expect(
        within(screen.getByTestId('action-pane-mobile')).getByTestId(
          'module-config-apply-blocked-mobile',
        ),
      ).toHaveTextContent(message);
    });

    it('keeps Preview and Cancel usable', async () => {
      const user = userEvent.setup();
      const props = renderShell({ applyBlockedMessage: 'x' });

      await user.click(screen.getByTestId('module-config-cancel-desktop'));
      await user.click(screen.getByTestId('module-config-preview-desktop'));

      expect(props.onBack).toHaveBeenCalledOnce();
      expect(props.onPreview).toHaveBeenCalledOnce();
    });

    it('shows nothing and leaves Apply enabled when nothing blocks it', () => {
      renderShell({ applyBlockedMessage: null });

      expect(screen.getByTestId('module-config-apply-desktop')).toBeEnabled();
      expect(screen.queryByTestId('module-config-apply-blocked')).toBeNull();
    });
  });
});
