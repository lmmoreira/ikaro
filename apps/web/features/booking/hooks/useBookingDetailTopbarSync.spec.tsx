// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBookingDetailTopbarSync } from './useBookingDetailTopbarSync';

const setBackHrefOverride = vi.fn();
const topbar = { setBackHrefOverride };

describe('useBookingDetailTopbarSync', () => {
  beforeEach(() => {
    setBackHrefOverride.mockReset();
  });

  it('publishes the return target, follows it and clears it on unmount', () => {
    const { rerender, unmount } = renderHook(
      ({ returnTo }) => useBookingDetailTopbarSync(returnTo, topbar),
      { initialProps: { returnTo: '/dashboard/bookings?x=1' } },
    );

    expect(setBackHrefOverride).toHaveBeenLastCalledWith('/dashboard/bookings?x=1');

    rerender({ returnTo: '/dashboard/bookings?x=2' });
    expect(setBackHrefOverride).toHaveBeenLastCalledWith('/dashboard/bookings?x=2');

    unmount();
    expect(setBackHrefOverride).toHaveBeenLastCalledWith(null);
  });

  it('does nothing outside the dashboard topbar provider', () => {
    expect(() => renderHook(() => useBookingDetailTopbarSync(null, null)).unmount()).not.toThrow();
    expect(setBackHrefOverride).not.toHaveBeenCalled();
  });
});
