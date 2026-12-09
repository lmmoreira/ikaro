// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from '@/axe-helper';
import { TopbarStatusBadge } from './TopbarStatusBadge';

describe('TopbarStatusBadge', () => {
  it('draws the label with the shared topbar size and shape and a default test id', () => {
    render(<TopbarStatusBadge label="Aprovado" tone="success" />);

    const badge = screen.getByTestId('topbar-status-badge');
    expect(badge).toHaveTextContent('Aprovado');
    expect(badge).toHaveClass('shrink-0', 'rounded-full', 'px-3.5', 'py-2', 'font-semibold');
  });

  it.each([
    ['neutral', 'bg-gray-100'],
    ['info', 'bg-blue-100'],
    ['success', 'bg-green-100'],
    ['warning', 'bg-orange-100'],
    ['yellow', 'bg-yellow-100'],
    ['red', 'bg-red-100'],
    ['slate', 'bg-slate-100'],
    ['violet', 'bg-violet-100'],
    ['destructive', 'bg-destructive'],
  ] as const)('paints the %s tone', (tone, colourClass) => {
    render(<TopbarStatusBadge label="Status" tone={tone} />);

    expect(screen.getByTestId('topbar-status-badge')).toHaveClass(colourClass);
  });

  it('lets the caller override the test id', () => {
    render(<TopbarStatusBadge label="Aprovado" tone="success" data-testid="custom-badge" />);

    expect(screen.getByTestId('custom-badge')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<TopbarStatusBadge label="Ativo" tone="success" />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
