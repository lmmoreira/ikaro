// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import {
  EmptyState,
  EntryIcon,
  HistoryTabs,
  LoyaltyHistoryRow,
  formatShortDateLabel,
} from './LoyaltyHistoryHelpers';

describe('formatShortDateLabel', () => {
  it('formats an ISO date as a short pt-BR date label', () => {
    expect(formatShortDateLabel('2026-07-10T00:00:00.000Z', 'pt-BR')).toBe('10 de jul. de 2026');
  });

  it('formats the same date differently for a different locale', () => {
    expect(formatShortDateLabel('2026-07-10T00:00:00.000Z', 'en')).toBe('Jul 10, 2026');
  });
});

describe('HistoryTabs', () => {
  function renderTabs(activeTab: 'entries' | 'redemptions', onChange = vi.fn()) {
    return render(
      <HistoryTabs
        activeTab={activeTab}
        onChange={onChange}
        entriesLabel="Histórico de ganhos"
        redemptionsLabel="Resgates"
        entriesContent={<p>conteúdo de ganhos</p>}
        redemptionsContent={<p>conteúdo de resgates</p>}
      />,
    );
  }

  it('marks the active tab as selected and shows only its panel', () => {
    renderTabs('entries');

    expect(screen.getByRole('tab', { name: 'Histórico de ganhos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Resgates' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('conteúdo de ganhos');
    expect(screen.queryByText('conteúdo de resgates')).not.toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = renderTabs('entries');

    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the redemptions panel when it is the active tab', () => {
    renderTabs('redemptions');

    expect(screen.getByRole('tab', { name: 'Resgates' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('conteúdo de resgates');
  });

  it('calls onChange when the other tab is activated', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderTabs('entries', onChange);

    await user.click(screen.getByRole('tab', { name: 'Resgates' }));

    expect(onChange).toHaveBeenCalledWith('redemptions');
  });
});

describe('EntryIcon', () => {
  it('renders an emerald icon when not expired', () => {
    const { container } = render(<EntryIcon expired={false} />);
    expect(container.firstElementChild?.className).toContain('bg-emerald-100');
  });

  it('renders a gray icon when expired', () => {
    const { container } = render(<EntryIcon expired />);
    expect(container.firstElementChild?.className).toContain('bg-gray-100');
  });

  it('draws the expired icon in the muted foreground token, not gray-400', () => {
    const { container } = render(<EntryIcon expired />);
    expect(container.firstElementChild).toHaveClass('bg-gray-100', 'text-muted-foreground');
    expect(container.firstElementChild).not.toHaveClass('text-gray-400');
  });
});

describe('EmptyState', () => {
  it('renders the icon, title, and body', () => {
    render(<EmptyState icon={<span data-testid="empty-icon" />} title="Vazio" body="Nada aqui" />);

    expect(screen.getByTestId('empty-icon')).toBeInTheDocument();
    expect(screen.getByText('Vazio')).toBeInTheDocument();
    expect(screen.getByText('Nada aqui')).toBeInTheDocument();
  });

  it('draws the icon circle in the muted foreground token, not gray-400', () => {
    render(<EmptyState icon={<span data-testid="empty-icon" />} title="Vazio" body="Nada aqui" />);

    const circle = screen.getByTestId('empty-icon').parentElement;
    expect(circle).toHaveClass('bg-gray-100', 'text-muted-foreground');
    expect(circle).not.toHaveClass('text-gray-400');
  });
});

describe('LoyaltyHistoryRow', () => {
  it('renders icon, title, meta, and points', () => {
    render(
      <LoyaltyHistoryRow
        icon={<span data-testid="row-icon" />}
        title={<span>Lavagem Simples</span>}
        meta={<span>10 jul.</span>}
        points={<span>+20 pts</span>}
      />,
    );

    expect(screen.getByTestId('row-icon')).toBeInTheDocument();
    expect(screen.getByText('Lavagem Simples')).toBeInTheDocument();
    expect(screen.getByText('10 jul.')).toBeInTheDocument();
    expect(screen.getByText('+20 pts')).toBeInTheDocument();
  });

  it('renders the optional link when provided', () => {
    render(
      <LoyaltyHistoryRow
        icon={<span />}
        title={<span>title</span>}
        meta={<span>meta</span>}
        points={<span>points</span>}
        link={
          // eslint-disable-next-line @next/next/no-html-link-for-pages -- fixture supplies the link node consumed by the presentational component
          <a href="/booking/1">Ver agendamento</a>
        }
      />,
    );

    expect(screen.getByRole('link', { name: 'Ver agendamento' })).toHaveAttribute(
      'href',
      '/booking/1',
    );
  });

  it('renders no link when omitted', () => {
    render(
      <LoyaltyHistoryRow
        icon={<span />}
        title={<span>title</span>}
        meta={<span>meta</span>}
        points={<span>points</span>}
      />,
    );

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
