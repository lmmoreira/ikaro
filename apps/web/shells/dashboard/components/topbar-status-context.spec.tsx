// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DashboardTopbarStatusProvider, useDashboardTopbarStatus } from './topbar-status-context';

function Probe(): React.JSX.Element {
  const status = useDashboardTopbarStatus();

  return (
    <div>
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

function SlotProbe(): React.JSX.Element {
  const status = useDashboardTopbarStatus();

  return (
    <>
      <p data-testid="slot">{status?.badgeSlot ? 'slot-registered' : 'slot-none'}</p>
      <span ref={status?.setBadgeSlot} />
    </>
  );
}

describe('DashboardTopbarStatusProvider', () => {
  it('offers the badge slot once the topbar registers its node, and drops it when the topbar goes', () => {
    const { rerender } = render(
      <DashboardTopbarStatusProvider>
        <SlotProbe />
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('slot')).toHaveTextContent('slot-registered');

    rerender(
      <DashboardTopbarStatusProvider>
        <p data-testid="slot">no topbar</p>
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('slot')).toHaveTextContent('no topbar');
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
