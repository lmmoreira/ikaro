// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TenantProvider } from '@/providers/tenant-provider';
import { DismissedBannersProvider } from '../components/DismissedBannersProvider';
import { useBannerDismissal, type BannerDismissal } from './useBannerDismissal';

const MANAGER = 'MANAGER' as const;

// What the probe last read, so a spec can call `dismiss` and ask `isDismissed` from outside React.
const seen: { current: BannerDismissal | null } = { current: null };

// The probe publishes what the hook returned from an effect, which `render` and `act` flush before
// they return.
function Probe(): null {
  const dismissal = useBannerDismissal();
  useEffect(() => {
    seen.current = dismissal;
  });
  return null;
}

function dismissal(): BannerDismissal {
  if (seen.current === null) throw new Error('the probe never rendered');
  return seen.current;
}

interface SectionProps {
  readonly tenantId: string;
  // Whether the section is on screen: a section change unmounts the shell and its tenant provider
  // and mounts the next ones under the same dismissal provider.
  readonly mounted?: boolean;
}

function App({ tenantId, mounted = true }: SectionProps): React.JSX.Element {
  return (
    <DismissedBannersProvider>
      {mounted ? (
        <TenantProvider tenantId={tenantId} tenantSlug="lavacar" role={MANAGER}>
          <Probe />
        </TenantProvider>
      ) : null}
    </DismissedBannersProvider>
  );
}

describe('useBannerDismissal', () => {
  it('shows every banner until one is dismissed, and hides only that kind', () => {
    render(<App tenantId="t-1" />);
    expect(dismissal().isDismissed('TRIAL_COUNTDOWN')).toBe(false);

    act(() => dismissal().dismiss('TRIAL_COUNTDOWN'));

    expect(dismissal().isDismissed('TRIAL_COUNTDOWN')).toBe(true);
    expect(dismissal().isDismissed('PAST_DUE')).toBe(false);
  });

  it('does not hide a different kind that appears later for the same tenant', () => {
    render(<App tenantId="t-1" />);

    act(() => dismissal().dismiss('TRIAL_COUNTDOWN'));

    expect(dismissal().isDismissed('PAST_DUE')).toBe(false);
    expect(dismissal().isDismissed('ADDRESS_REQUIRED')).toBe(false);
  });

  it('keeps a tenant’s dismissal apart from another tenant under the same provider', () => {
    const { rerender } = render(<App tenantId="t-1" />);
    act(() => dismissal().dismiss('PAST_DUE'));

    rerender(<App tenantId="t-2" />);
    expect(dismissal().isDismissed('PAST_DUE')).toBe(false);

    rerender(<App tenantId="t-1" />);
    expect(dismissal().isDismissed('PAST_DUE')).toBe(true);
  });

  it('keeps a dismissal when the shell and its tenant provider are remounted (a section change)', () => {
    const { rerender } = render(<App tenantId="t-1" />);
    act(() => dismissal().dismiss('TRIAL_COUNTDOWN'));

    rerender(<App tenantId="t-1" mounted={false} />);
    rerender(<App tenantId="t-1" />);

    expect(dismissal().isDismissed('TRIAL_COUNTDOWN')).toBe(true);
  });

  it('is gone under a fresh provider, which is what a reload gives', () => {
    const first = render(<App tenantId="t-1" />);
    act(() => dismissal().dismiss('TRIAL_COUNTDOWN'));
    first.unmount();

    render(<App tenantId="t-1" />);

    expect(dismissal().isDismissed('TRIAL_COUNTDOWN')).toBe(false);
  });

  it('keeps the same dismissal function across a dismissal that changes nothing', () => {
    render(<App tenantId="t-1" />);
    act(() => dismissal().dismiss('TRIAL_COUNTDOWN'));
    const afterFirst = dismissal();

    act(() => dismissal().dismiss('TRIAL_COUNTDOWN'));

    expect(dismissal().isDismissed).toBe(afterFirst.isDismissed);
  });

  it('fails loudly outside the provider rather than never hiding anything', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() =>
      render(
        <TenantProvider tenantId="t-1" tenantSlug="lavacar" role={MANAGER}>
          <Probe />
        </TenantProvider>,
      ),
    ).toThrow('DismissedBannersProvider');

    consoleError.mockRestore();
  });
});
