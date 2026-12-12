// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { axe } from '@/axe-helper';
import { describe, expect, it } from 'vitest';
import { ListCard, ListCardMessage, ListCardRows } from './list-card';

describe('ListCard', () => {
  it('puts the header inside the card, above the rows, with a bordered separator', () => {
    render(
      <ListCard header={<button type="button">Todos</button>} data-testid="card">
        <ListCardRows>
          <p>Linha</p>
        </ListCardRows>
      </ListCard>,
    );

    const card = screen.getByTestId('card');
    const header = card.querySelector('[data-slot="list-card-header"]');
    expect(header).toContainElement(screen.getByRole('button', { name: 'Todos' }));
    expect(header).toHaveClass('border-b', 'border-border');
    expect(card).toHaveClass('overflow-hidden');
  });

  it('NEGATIVE: renders no header row when there is no header', () => {
    render(
      <ListCard data-testid="card">
        <p>Corpo</p>
      </ListCard>,
    );

    expect(screen.getByTestId('card').querySelector('[data-slot="list-card-header"]')).toBeNull();
  });

  it('separates rows with the design token line, never a bare divider', () => {
    render(
      <ListCardRows as="ul" data-testid="rows">
        <li>Um</li>
        <li>Dois</li>
      </ListCardRows>,
    );

    const rows = screen.getByTestId('rows');
    expect(rows.tagName).toBe('UL');
    expect(rows).toHaveClass('divide-y', 'divide-border');
  });

  it('shows a centred message in place of rows', () => {
    render(<ListCardMessage>Nada por aqui</ListCardMessage>);

    expect(screen.getByText('Nada por aqui')).toHaveClass('text-center');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <ListCard header={<button type="button">Todos</button>}>
        <ListCardRows as="ul">
          <li>Um</li>
        </ListCardRows>
      </ListCard>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
