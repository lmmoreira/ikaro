// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConfirmBlock, renderConfirmStrong } from './ConfirmBlock';

describe('ConfirmBlock', () => {
  it('draws its title as a heading above its content', () => {
    render(
      <ConfirmBlock title="Quando termina">
        <p>Agora.</p>
      </ConfirmBlock>,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Quando termina' })).toBeTruthy();
    expect(screen.getByText('Agora.')).toBeTruthy();
  });
});

describe('renderConfirmStrong', () => {
  it('wraps the chunks in a strong element', () => {
    render(<p>{renderConfirmStrong('irreversível')}</p>);

    expect(screen.getByText('irreversível').tagName).toBe('STRONG');
  });
});
