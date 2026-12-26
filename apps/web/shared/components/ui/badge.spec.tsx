// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from '@/axe-helper';
import { Badge } from './badge';

describe('Badge', () => {
  it('keeps the default look when no variant or size is given', () => {
    render(<Badge>Novo</Badge>);

    expect(screen.getByText('Novo')).toHaveClass(
      'inline-flex',
      'rounded-full',
      'border',
      'px-2.5',
      'py-0.5',
      'text-xs',
      'font-semibold',
      'border-transparent',
      'bg-primary',
      'text-primary-foreground',
    );
  });

  it.each([
    ['secondary', ['bg-secondary', 'text-secondary-foreground']],
    ['destructive', ['bg-destructive', 'text-destructive-foreground']],
    ['outline', ['text-foreground']],
  ] as const)('keeps the existing %s variant unchanged', (variant, classes) => {
    render(<Badge variant={variant}>Chip</Badge>);

    expect(screen.getByText('Chip')).toHaveClass(...classes);
  });

  it.each([
    ['soft-violet', ['border-tone-violet-edge', 'bg-tone-violet-wash', 'text-tone-violet-ink']],
    ['soft-blue', ['border-tone-blue-edge', 'bg-tone-blue-wash', 'text-tone-blue-ink']],
    ['soft-amber', ['border-tone-amber-edge', 'bg-tone-amber-wash', 'text-tone-amber-ink']],
  ] as const)(
    'renders the %s chip with its own edge and no transparent border',
    (variant, classes) => {
      render(<Badge variant={variant}>Chip</Badge>);

      const badge = screen.getByText('Chip');
      expect(badge).toHaveClass('border', ...classes);
      expect(badge).not.toHaveClass('border-0', 'border-transparent');
    },
  );

  it.each([
    ['neutral', ['bg-muted', 'text-muted-foreground']],
    ['info', ['bg-tone-blue-tint', 'text-tone-blue-ink']],
    ['success', ['bg-tone-green-tint', 'text-tone-green-ink']],
    ['warning', ['bg-tone-orange-tint', 'text-tone-orange-ink']],
    ['yellow', ['bg-tone-yellow-tint', 'text-tone-yellow-ink']],
    ['red', ['bg-tone-red-tint', 'text-tone-red-ink']],
    ['slate', ['bg-tone-slate-tint', 'text-tone-slate-ink']],
    ['teal', ['bg-tone-teal-tint', 'text-tone-teal-ink']],
    ['amber', ['bg-tone-amber-tint', 'text-tone-amber-ink']],
    ['violet', ['bg-tone-violet-tint', 'text-tone-violet-ink']],
  ] as const)('renders the %s tone borderless', (variant, classes) => {
    render(<Badge variant={variant}>Chip</Badge>);

    const badge = screen.getByText('Chip');
    expect(badge).toHaveClass('border-0', ...classes);
    expect(badge).not.toHaveClass('border');
  });

  it('renders the small size with the compact font size instead of text-xs', () => {
    render(
      <Badge variant="neutral" size="sm">
        Chip
      </Badge>,
    );

    const badge = screen.getByText('Chip');
    expect(badge).toHaveClass('text-[0.6875rem]');
    expect(badge).not.toHaveClass('text-xs');
  });

  it('lets a caller className override a tone colour', () => {
    render(
      <Badge variant="info" className="bg-tone-teal-tint text-tone-teal-ink">
        Chip
      </Badge>,
    );

    const badge = screen.getByText('Chip');
    expect(badge).toHaveClass('bg-tone-teal-tint', 'text-tone-teal-ink');
    expect(badge).not.toHaveClass('bg-tone-blue-tint');
  });

  it('forwards native props', () => {
    render(<Badge data-testid="the-badge">Chip</Badge>);

    expect(screen.getByTestId('the-badge')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<Badge variant="success">Aprovado</Badge>);

    expect(await axe(container)).toHaveNoViolations();
  });
});
