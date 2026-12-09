// @vitest-environment jsdom
import { act, render, renderHook, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it } from 'vitest';
import {
  DashboardTopbarStatusProvider,
  useDashboardTopbarStatus,
  type DashboardTopbarBadge,
} from './topbar-status-context';
import { useTopbarBadge } from './use-topbar-badge';

function Probe(): React.JSX.Element {
  const badge = useDashboardTopbarStatus()?.topbarBadge;

  return <p data-testid="badge">{badge ? `${badge.label}|${badge.tone}` : 'none'}</p>;
}

function Page({ badge }: { readonly badge: DashboardTopbarBadge | null }): React.JSX.Element {
  useTopbarBadge(badge);

  return <p>page</p>;
}

const APPROVED: DashboardTopbarBadge = { label: 'Aprovado', tone: 'success' };
const COMPLETED: DashboardTopbarBadge = { label: 'Concluído', tone: 'slate' };

describe('useTopbarBadge', () => {
  it('shows the badge while the page is mounted and follows it when it changes', () => {
    const { rerender } = render(
      <DashboardTopbarStatusProvider>
        <Probe />
        <Page badge={APPROVED} />
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('badge')).toHaveTextContent('Aprovado|success');

    rerender(
      <DashboardTopbarStatusProvider>
        <Probe />
        <Page badge={COMPLETED} />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('badge')).toHaveTextContent('Concluído|slate');
  });

  it('clears the badge when the page unmounts', () => {
    const { rerender } = render(
      <DashboardTopbarStatusProvider>
        <Probe />
        <Page badge={APPROVED} />
      </DashboardTopbarStatusProvider>,
    );

    rerender(
      <DashboardTopbarStatusProvider>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('badge')).toHaveTextContent('none');
  });

  it('shows nothing while the page has no badge', () => {
    render(
      <DashboardTopbarStatusProvider initialTopbarBadge={APPROVED}>
        <Probe />
        <Page badge={null} />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('badge')).toHaveTextContent('none');
  });

  it('returns a setter for a status that changes after an action, and still clears on unmount', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <DashboardTopbarStatusProvider>
        <Probe />
        {children}
      </DashboardTopbarStatusProvider>
    );
    const { result, unmount } = renderHook(() => useTopbarBadge(APPROVED), { wrapper });
    expect(screen.getByTestId('badge')).toHaveTextContent('Aprovado|success');

    act(() => result.current(COMPLETED));
    expect(screen.getByTestId('badge')).toHaveTextContent('Concluído|slate');

    unmount();
  });

  it('ignores the setter once the page is gone, so a request settling late cannot badge the next page', () => {
    let setLate: (next: DashboardTopbarBadge | null) => void = () => undefined;
    function CapturingPage({
      onSetter,
    }: {
      readonly onSetter: (setter: (next: DashboardTopbarBadge | null) => void) => void;
    }): React.JSX.Element {
      const setter = useTopbarBadge(APPROVED);
      useEffect(() => onSetter(setter), [onSetter, setter]);

      return <p>page</p>;
    }
    const { rerender } = render(
      <DashboardTopbarStatusProvider>
        <Probe />
        <CapturingPage
          onSetter={(setter) => {
            setLate = setter;
          }}
        />
      </DashboardTopbarStatusProvider>,
    );
    rerender(
      <DashboardTopbarStatusProvider>
        <Probe />
      </DashboardTopbarStatusProvider>,
    );
    expect(screen.getByTestId('badge')).toHaveTextContent('none');

    act(() => setLate(COMPLETED));

    expect(screen.getByTestId('badge')).toHaveTextContent('none');
  });

  it('does nothing outside the dashboard topbar provider', () => {
    const { result, unmount } = renderHook(() => useTopbarBadge(APPROVED));

    expect(() => result.current(null)).not.toThrow();
    expect(() => unmount()).not.toThrow();
  });
});
