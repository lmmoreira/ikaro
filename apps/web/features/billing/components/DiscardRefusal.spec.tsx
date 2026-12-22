// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { DiscardRefusal } from './DiscardRefusal';

describe('DiscardRefusal', () => {
  it('replaces the form with the neutral refusal and offers "Voltar" and, when possible, the cancel', () => {
    renderWithIntl(<DiscardRefusal canCancel feedback={null} />);

    expect(screen.getByTestId('discard-refusal')).toHaveTextContent(
      'Não é possível descartar esta conta',
    );
    const pane = within(screen.getByTestId('action-pane-desktop'));
    expect(pane.getByTestId('discard-refusal-back')).toHaveAttribute('href', '/dashboard/billing');
    expect(pane.getByTestId('discard-refusal-back')).toHaveTextContent('Voltar');
    expect(pane.getByTestId('discard-refusal-cancel')).toHaveAttribute(
      'href',
      '/dashboard/billing/cancel',
    );
  });

  it('offers no cancel when the summary says a cancel is not possible', () => {
    renderWithIntl(<DiscardRefusal canCancel={false} feedback={null} />);

    expect(screen.queryByTestId('discard-refusal-cancel')).not.toBeInTheDocument();
    expect(screen.getByTestId('discard-refusal-back')).toBeInTheDocument();
  });

  it('shows the backend message in the pane when the refusal came from the call', () => {
    renderWithIntl(
      <DiscardRefusal
        canCancel
        feedback={{
          variant: 'error',
          title: 'Descarte não disponível',
          body: 'Este teste não pode ser descartado.',
          testId: 'billing-discard-feedback',
        }}
      />,
    );

    expect(screen.getAllByTestId('billing-discard-feedback')[0]).toHaveTextContent(
      'Descarte não disponível',
    );
  });
});
