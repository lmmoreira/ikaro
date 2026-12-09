// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { useContext, useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  BannerDismissalContext,
  type BannerDismissalValue,
} from '../hooks/banner-dismissal-context';
import { DismissedBannersProvider } from './DismissedBannersProvider';

// What the consumer last read from the context, so a spec can dismiss and inspect from outside React.
const seen: { current: BannerDismissalValue | null } = { current: null };
const renders = vi.fn();

function Consumer(): React.JSX.Element {
  const value = useContext(BannerDismissalContext);
  renders();
  // Published from an effect, which `render` and `act` flush before they return.
  useEffect(() => {
    seen.current = value;
  });
  return <p>consumer</p>;
}

function current(): BannerDismissalValue {
  if (seen.current === null) throw new Error('no provider above the consumer');
  return seen.current;
}

describe('DismissedBannersProvider', () => {
  it('renders its children and starts with nothing hidden', () => {
    render(
      <DismissedBannersProvider>
        <Consumer />
      </DismissedBannersProvider>,
    );

    expect(screen.getByText('consumer')).toBeInTheDocument();
    expect(current().dismissed.size).toBe(0);
  });

  it('adds a dismissed key without changing the set it replaced', () => {
    render(
      <DismissedBannersProvider>
        <Consumer />
      </DismissedBannersProvider>,
    );
    const before = current().dismissed;

    act(() => current().dismiss('t-1:TRIAL_COUNTDOWN'));

    expect(current().dismissed.has('t-1:TRIAL_COUNTDOWN')).toBe(true);
    expect(before.has('t-1:TRIAL_COUNTDOWN')).toBe(false);
    expect(current().dismissed).not.toBe(before);
  });

  it('keeps every key it was given', () => {
    render(
      <DismissedBannersProvider>
        <Consumer />
      </DismissedBannersProvider>,
    );

    act(() => current().dismiss('t-1:PAST_DUE'));
    act(() => current().dismiss('t-2:PAST_DUE'));

    expect([...current().dismissed].sort()).toEqual(['t-1:PAST_DUE', 't-2:PAST_DUE']);
  });

  it('does not re-render its consumers for a key that is already dismissed', () => {
    render(
      <DismissedBannersProvider>
        <Consumer />
      </DismissedBannersProvider>,
    );
    act(() => current().dismiss('t-1:PAST_DUE'));
    const after = current();
    renders.mockClear();

    act(() => current().dismiss('t-1:PAST_DUE'));

    expect(renders).not.toHaveBeenCalled();
    expect(current().dismissed).toBe(after.dismissed);
  });

  it('keeps one dismiss function for the life of the provider', () => {
    render(
      <DismissedBannersProvider>
        <Consumer />
      </DismissedBannersProvider>,
    );
    const first = current().dismiss;

    act(() => current().dismiss('t-1:PAST_DUE'));

    expect(current().dismiss).toBe(first);
  });

  it('is empty for a consumer outside any provider, which the hook turns into an error', () => {
    render(<Consumer />);

    expect(seen.current).toBeNull();
  });
});
