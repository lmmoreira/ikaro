// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { axe } from '@/axe-helper';
import { DashboardTopbarStatusProvider, useDashboardTopbarStatus } from './topbar-status-context';
import { TopbarStatusBadge } from './TopbarStatusBadge';

// The topbar's side: the node the badge is drawn into.
function Slot(): React.JSX.Element {
  return (
    <header data-testid="header">
      <span ref={useDashboardTopbarStatus()?.setBadgeSlot} />
    </header>
  );
}

function withTopbar(page: React.ReactNode): React.JSX.Element {
  return (
    <DashboardTopbarStatusProvider>
      <Slot />
      {page}
    </DashboardTopbarStatusProvider>
  );
}

// A page that owns its label; it hands its setter out so a spec can change it, or call it late.
function StatefulPage({
  onSetter,
}: {
  readonly onSetter: (set: (label: string) => void) => void;
}): React.JSX.Element {
  const [label, setLabel] = useState('Aprovado');
  useEffect(() => onSetter(setLabel), [onSetter]);

  return <TopbarStatusBadge label={label} tone="success" />;
}

const header = () => screen.getByTestId('header');

describe('TopbarStatusBadge', () => {
  it('draws the label in the topbar with the shared size and shape', () => {
    render(withTopbar(<TopbarStatusBadge label="Aprovado" tone="success" />));

    const badge = screen.getByTestId('topbar-status-badge');
    expect(header()).toContainElement(badge);
    expect(badge).toHaveTextContent('Aprovado');
    expect(badge).toHaveClass('shrink-0', 'rounded-full', 'px-3.5', 'py-2', 'font-semibold');
  });

  it.each([
    ['neutral', 'bg-muted'],
    ['info', 'bg-tone-blue-tint'],
    ['success', 'bg-tone-green-tint'],
    ['warning', 'bg-tone-orange-tint'],
    ['yellow', 'bg-tone-yellow-tint'],
    ['red', 'bg-tone-red-tint'],
    ['slate', 'bg-tone-slate-tint'],
    ['violet', 'bg-tone-violet-tint'],
    ['destructive', 'bg-destructive'],
  ] as const)('paints the %s tone', (tone, colourClass) => {
    render(withTopbar(<TopbarStatusBadge label="Status" tone={tone} />));

    expect(screen.getByTestId('topbar-status-badge')).toHaveClass(colourClass);
  });

  it('draws nothing where there is no topbar to draw into', () => {
    const { container } = render(<TopbarStatusBadge label="Aprovado" tone="success" />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('topbar-status-badge')).not.toBeInTheDocument();
  });

  it('follows the page: a new label replaces the old one, the next page replaces it, and it goes with the page', () => {
    let setLabel: (label: string) => void = () => undefined;
    const { rerender } = render(withTopbar(<StatefulPage onSetter={(set) => (setLabel = set)} />));

    act(() => setLabel('Concluído'));
    expect(header()).toHaveTextContent('Concluído');

    rerender(withTopbar(<TopbarStatusBadge label="Ativo" tone="success" />));
    expect(header()).toHaveTextContent('Ativo');
    expect(header()).not.toHaveTextContent('Concluído');

    rerender(withTopbar(null));
    expect(header()).toHaveTextContent('');
  });

  it('ignores a state update that lands after the page is gone, so a late request cannot badge the next page', () => {
    let setLabel: (label: string) => void = () => undefined;
    const { rerender } = render(withTopbar(<StatefulPage onSetter={(set) => (setLabel = set)} />));
    rerender(withTopbar(null));

    act(() => setLabel('Cancelado'));

    expect(header()).toHaveTextContent('');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(withTopbar(<TopbarStatusBadge label="Ativo" tone="success" />));

    expect(await axe(container)).toHaveNoViolations();
  });
});
