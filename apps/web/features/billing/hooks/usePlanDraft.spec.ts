// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PlanSelection } from '../model/plan-selection';
import { usePlanDraft } from './usePlanDraft';

const BASE: PlanSelection = { HOTSITE: 'STANDARD', LEAD_FORM: 'STANDARD' };
const WITHOUT_FORM: PlanSelection = { HOTSITE: 'STANDARD' };

function render(initial: PlanSelection = BASE) {
  return renderHook(({ baseline }) => usePlanDraft(baseline), {
    initialProps: { baseline: initial },
  });
}

describe('usePlanDraft', () => {
  it('shows the baseline and is clean until something is edited', () => {
    const { result } = render();

    expect(result.current.selection).toBe(BASE);
    expect(result.current.dirty).toBe(false);
  });

  it('is dirty after an edit and clean again when the edit is undone by hand', () => {
    const { result } = render();

    act(() => result.current.edit(() => WITHOUT_FORM));
    expect(result.current.dirty).toBe(true);
    expect(result.current.selection).toEqual(WITHOUT_FORM);

    act(() => result.current.edit(() => ({ ...BASE })));
    expect(result.current.dirty).toBe(false);
  });

  it('drops the edit on revert', () => {
    const { result } = render();
    act(() => result.current.edit(() => WITHOUT_FORM));

    act(() => result.current.revert());

    expect(result.current.selection).toBe(BASE);
    expect(result.current.dirty).toBe(false);
  });

  it('follows a baseline that is read again while nothing was changed', () => {
    const { result, rerender } = render();
    const next: PlanSelection = { HOTSITE: 'STANDARD', BOOKING: 'STANDARD' };

    rerender({ baseline: next });

    expect(result.current.selection).toBe(next);
  });

  it('keeps a real edit when the baseline is read again underneath it', () => {
    const { result, rerender } = render();
    act(() => result.current.edit(() => WITHOUT_FORM));

    rerender({ baseline: { ...BASE, BOOKING: 'STANDARD' } });

    expect(result.current.selection).toEqual(WITHOUT_FORM);
    expect(result.current.dirty).toBe(true);
  });

  it('holds the submitted selection, clean, until the re-read arrives, then follows it', () => {
    const { result, rerender } = render();
    act(() => result.current.edit(() => WITHOUT_FORM));

    act(() => result.current.markSaved());

    // Saved but not re-read yet: the rows must not flash back to the old plan.
    expect(result.current.selection).toEqual(WITHOUT_FORM);
    expect(result.current.dirty).toBe(false);

    rerender({ baseline: WITHOUT_FORM });
    expect(result.current.selection).toBe(WITHOUT_FORM);
    expect(result.current.dirty).toBe(false);
  });

  it('a further edit after a save starts a new draft', () => {
    const { result } = render();
    act(() => result.current.edit(() => WITHOUT_FORM));
    act(() => result.current.markSaved());

    act(() => result.current.edit((current) => ({ ...current, BOOKING: 'STANDARD' })));

    expect(result.current.dirty).toBe(true);
  });

  it('markSaved with no draft is a no-op', () => {
    const { result } = render();

    act(() => result.current.markSaved());

    expect(result.current.dirty).toBe(false);
    expect(result.current.selection).toBe(BASE);
  });
});
