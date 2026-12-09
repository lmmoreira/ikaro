// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DashboardTopbarStatusProvider, useDashboardTopbarStatus } from './topbar-status-context';
import { useTopbarBadge } from './use-topbar-badge';

function Probe(): React.JSX.Element {
  const status = useDashboardTopbarStatus();

  return (
    <div>
      <p data-testid="badge">
        {status?.topbarBadge
          ? `${status.topbarBadge.label}|${status.topbarBadge.tone}`
          : 'badge-none'}
      </p>
      <button
        type="button"
        onClick={() => status?.setTopbarBadge({ label: 'Suspensa', tone: 'destructive' })}
      >
        badge-set
      </button>
      <button type="button" onClick={() => status?.setTopbarBadge(null)}>
        badge-clear
      </button>
      <p>{status?.backLabelOverride ?? 'back-none'}</p>
      <p>{status?.pageTitleOverride ?? 'title-none'}</p>
      <p>{status?.onBackOverride ? 'onback-set' : 'onback-none'}</p>
      <button type="button" onClick={() => status?.setBackLabelOverride('Fidelidade')}>
        back-label
      </button>
      <button type="button" onClick={() => status?.setPageTitleOverride('João Silva')}>
        title
      </button>
      <button type="button" onClick={() => status?.setOnBackOverride(() => () => {})}>
        set-onback
      </button>
      <button type="button" onClick={() => status?.setOnBackOverride(null)}>
        clear-onback
      </button>
    </div>
  );
}

function BadgePage({
  label,
  tone,
}: {
  label: string;
  tone: 'success' | 'slate';
}): React.JSX.Element {
  useTopbarBadge({ label, tone });

  return <p>{label}-page</p>;
}

describe('DashboardTopbarStatusProvider', () => {
  it('has no badge by default and seeds it from initialTopbarBadge', () => {
    const { unmount } = render(
      <DashboardTopbarStatusProvider>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('badge')).toHaveTextContent('badge-none');
    unmount();

    render(
      <DashboardTopbarStatusProvider initialTopbarBadge={{ label: 'Aprovado', tone: 'success' }}>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('badge')).toHaveTextContent('Aprovado|success');
  });

  it('lets consumers set and clear the badge', async () => {
    render(
      <DashboardTopbarStatusProvider>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'badge-set' }));
    expect(screen.getByTestId('badge')).toHaveTextContent('Suspensa|destructive');

    await userEvent.click(screen.getByRole('button', { name: 'badge-clear' }));
    expect(screen.getByTestId('badge')).toHaveTextContent('badge-none');
  });

  it("keeps the next page's badge when the previous page unmounts in the same render", () => {
    const { rerender } = render(
      <DashboardTopbarStatusProvider>
        <Probe />
        <BadgePage key="detail" label="Aprovado" tone="success" />
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('badge')).toHaveTextContent('Aprovado|success');

    rerender(
      <DashboardTopbarStatusProvider>
        <Probe />
        <BadgePage key="mark-complete" label="Concluído" tone="slate" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('badge')).toHaveTextContent('Concluído|slate');
  });

  it('clears the badge when the page that set it unmounts', () => {
    const { rerender } = render(
      <DashboardTopbarStatusProvider>
        <Probe />
        <BadgePage label="Aprovado" tone="success" />
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('badge')).toHaveTextContent('Aprovado|success');

    rerender(
      <DashboardTopbarStatusProvider>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('badge')).toHaveTextContent('badge-none');
  });

  it('lets consumers update the back label and page title overrides', async () => {
    render(
      <DashboardTopbarStatusProvider>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'back-label' }));
    await userEvent.click(screen.getByRole('button', { name: 'title' }));

    expect(screen.getByText('Fidelidade')).toBeInTheDocument();
    expect(screen.getByText('João Silva')).toBeInTheDocument();
  });

  it('lets consumers set and clear the onBack override', async () => {
    render(
      <DashboardTopbarStatusProvider>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByText('onback-none')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'set-onback' }));
    expect(screen.getByText('onback-set')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'clear-onback' }));
    expect(screen.getByText('onback-none')).toBeInTheDocument();
  });
});
