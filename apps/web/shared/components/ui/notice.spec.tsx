// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Notice } from './notice';

describe('Notice', () => {
  it.each(['info', 'warning', 'neutral'] as const)('renders the %s variant', (variant) => {
    render(
      <Notice variant={variant} title="Faltam 8 dias" testId="notice">
        Não pedimos cartão para testar.
      </Notice>,
    );

    const notice = screen.getByTestId('notice');
    expect(notice).toHaveAttribute('data-variant', variant);
    expect(notice).toHaveTextContent('Faltam 8 dias');
    expect(notice).toHaveTextContent('Não pedimos cartão para testar.');
  });

  it('defaults to info and renders without a title or body', () => {
    render(<Notice testId="notice" />);

    expect(screen.getByTestId('notice')).toHaveAttribute('data-variant', 'info');
  });

  // Named negative guarantee: a notice is page content, never a live region (the hand-written
  // `role="alert"` / `role="status"` is a lint error; an error or a save result is a FeedbackMessage).
  it('renders no alert or status role in any variant', () => {
    render(
      <>
        <Notice variant="info" title="a" />
        <Notice variant="warning" title="b" />
        <Notice variant="neutral" title="c" />
      </>,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
