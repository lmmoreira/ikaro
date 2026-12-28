// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { axe } from '@/axe-helper';
import { describe, expect, it } from 'vitest';
import { ListCard, ListCardEmpty, ListCardRows, ListCardSkeleton } from './list-card';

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

  it('shows a title alone, centred, in place of rows', () => {
    render(<ListCardEmpty title="Nada por aqui" data-testid="empty" />);

    expect(screen.getByText('Nada por aqui')).toHaveClass('font-semibold');
    expect(screen.getByTestId('empty')).toHaveClass('text-center');
    expect(screen.getByTestId('empty').querySelector('svg')).toBeNull();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the icon, the body and the action when given', () => {
    render(
      <ListCardEmpty
        title="Nenhum resultado"
        body="Tente outro filtro."
        icon={<svg data-testid="icon" aria-hidden="true" />}
        action={<button type="button">Limpar</button>}
      />,
    );

    expect(screen.getByTestId('icon')).toBeInTheDocument();
    expect(screen.getByText('Tente outro filtro.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Limpar' })).toBeInTheDocument();
  });

  it('draws a busy skeleton of four placeholder rows by default and as many as asked', () => {
    const { rerender } = render(<ListCardSkeleton label="Carregando..." data-testid="skeleton" />);

    const skeleton = screen.getByTestId('skeleton');
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    expect(skeleton.tagName).toBe('UL');
    expect(skeleton.querySelectorAll('li[aria-hidden="true"]')).toHaveLength(4);

    rerender(<ListCardSkeleton label="Carregando..." data-testid="skeleton" rows={2} />);
    expect(screen.getByTestId('skeleton').querySelectorAll('li[aria-hidden="true"]')).toHaveLength(
      2,
    );
  });

  it('tells assistive technology the list is loading and hides the pulsing placeholders from it', () => {
    render(<ListCardSkeleton label="Carregando..." data-testid="skeleton" />);

    const label = screen.getByText('Carregando...');
    expect(label).toHaveClass('sr-only');
    expect(label).not.toHaveAttribute('aria-hidden');
    expect(screen.getByTestId('skeleton').querySelectorAll('li:not([aria-hidden])')).toHaveLength(
      1,
    );
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <>
        <ListCard header={<button type="button">Todos</button>}>
          <ListCardRows as="ul">
            <li>Um</li>
          </ListCardRows>
        </ListCard>
        <ListCard>
          <ListCardEmpty title="Nada" body="Nada mesmo." />
        </ListCard>
        <ListCard>
          <ListCardSkeleton label="Carregando..." />
        </ListCard>
      </>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
