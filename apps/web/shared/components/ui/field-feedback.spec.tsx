// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FIELD_ARIA_INVALID_CLASS, FIELD_INVALID_CLASS, FieldFeedback } from './field-feedback';

describe('FieldFeedback', () => {
  it('renders the message under the input with the id aria-describedby points at', () => {
    render(
      <>
        <input aria-label="Mínimo" aria-describedby="min-error" />
        <FieldFeedback id="min-error">Informe o mínimo</FieldFeedback>
      </>,
    );

    expect(screen.getByLabelText('Mínimo')).toHaveAccessibleDescription('Informe o mínimo');
  });

  it('carries the test id when one is given', () => {
    render(
      <FieldFeedback id="min-error" testId="min-error-testid">
        Informe o mínimo
      </FieldFeedback>,
    );

    expect(screen.getByTestId('min-error-testid')).toHaveTextContent('Informe o mínimo');
  });

  it('renders nothing without a message', () => {
    const { container } = render(<FieldFeedback id="min-error" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('draws the message on the destructive token', () => {
    render(<FieldFeedback id="min-error">Informe o mínimo</FieldFeedback>);

    expect(screen.getByText('Informe o mínimo')).toHaveClass('text-destructive');
  });

  it('keeps the two invalid carriers on the same destructive tokens', () => {
    // One look: the aria variant of the five fields and the plain class for a target that cannot
    // carry aria-invalid (a popover trigger, a card label) paint the same border, tint and ring.
    const plain = FIELD_INVALID_CLASS.split(' ').sort();
    const aria = FIELD_ARIA_INVALID_CLASS.split(' ')
      .map((name) => name.replace('aria-[invalid=true]:', ''))
      .sort();
    expect(aria).toEqual(plain);
    expect(plain).toEqual([
      'bg-destructive-tint',
      'border-destructive',
      'ring-1',
      'ring-destructive',
    ]);
  });
});
