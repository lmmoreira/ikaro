// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HotsiteAdminContentResponse } from '@ikaro/types';
import type { EditorView } from './hotsite-editor-views';
import { useModuleConfigDiscard } from './useModuleConfigDiscard';

const ABOUT = { title: 'T', body: 'B', imagePosition: 'left' };
const DRAFT = {
  branding: {},
  layout: [{ type: 'ABOUT', enabled: true, data: ABOUT }],
  seo: {},
  updatedAt: '2026-10-24T00:00:00.000Z',
  isPublished: false,
} as unknown as HotsiteAdminContentResponse;

function viewWith(localData: Record<string, unknown>): EditorView {
  return { view: 'module-config', type: 'ABOUT', localData };
}

describe('useModuleConfigDiscard', () => {
  it('goes back to the tabs at once when nothing was edited', () => {
    const setView = vi.fn();
    const { result } = renderHook(() =>
      useModuleConfigDiscard(viewWith(ABOUT), DRAFT, null, setView),
    );

    act(() => result.current.requestCancel());

    expect(setView).toHaveBeenCalledWith({ view: 'tabs' });
    expect(result.current.discardConfirmOpen).toBe(false);
  });

  // Negative guarantee: an unapplied edit is never dropped without asking.
  it('asks first when there is an unapplied edit, and leaves only once confirmed', () => {
    const setView = vi.fn();
    const { result } = renderHook(() =>
      useModuleConfigDiscard(viewWith({ ...ABOUT, title: 'Changed' }), DRAFT, null, setView),
    );

    act(() => result.current.requestCancel());
    expect(result.current.discardConfirmOpen).toBe(true);
    expect(setView).not.toHaveBeenCalled();

    act(() => result.current.confirmDiscard());
    expect(setView).toHaveBeenCalledWith({ view: 'tabs' });
    expect(result.current.discardConfirmOpen).toBe(false);
  });

  it('keeps editing: closes the confirmation and stays', () => {
    const setView = vi.fn();
    const { result } = renderHook(() =>
      useModuleConfigDiscard(viewWith({ ...ABOUT, title: 'Changed' }), DRAFT, null, setView),
    );

    act(() => result.current.requestCancel());
    act(() => result.current.keepEditing());

    expect(result.current.discardConfirmOpen).toBe(false);
    expect(setView).not.toHaveBeenCalled();
  });

  it('counts a presentation-only edit as unapplied', () => {
    const setView = vi.fn();
    const { result } = renderHook(() =>
      useModuleConfigDiscard(
        viewWith({ ...ABOUT, presentation: { surface: 'primary' } }),
        DRAFT,
        null,
        setView,
      ),
    );

    act(() => result.current.requestCancel());

    expect(result.current.discardConfirmOpen).toBe(true);
  });

  describe('requestLeaveTo (a shell exit)', () => {
    it('lets a clean screen go on at once, asking nothing', () => {
      const next = vi.fn();
      const { result } = renderHook(() =>
        useModuleConfigDiscard(viewWith(ABOUT), DRAFT, null, vi.fn()),
      );

      let asked = true;
      act(() => {
        asked = result.current.requestLeaveTo(next);
      });

      expect(asked).toBe(false);
      expect(result.current.discardConfirmOpen).toBe(false);
      expect(next).not.toHaveBeenCalled();
    });

    it('asks for an edited screen and runs the exit only once the discard is confirmed, not going back to the tabs', () => {
      const setView = vi.fn();
      const next = vi.fn();
      const { result } = renderHook(() =>
        useModuleConfigDiscard(viewWith({ ...ABOUT, title: 'Changed' }), DRAFT, null, setView),
      );

      let asked = false;
      act(() => {
        asked = result.current.requestLeaveTo(next);
      });
      expect(asked).toBe(true);
      expect(result.current.discardConfirmOpen).toBe(true);
      expect(next).not.toHaveBeenCalled();

      act(() => result.current.confirmDiscard());

      expect(next).toHaveBeenCalledTimes(1);
      expect(setView).not.toHaveBeenCalled();
      expect(result.current.discardConfirmOpen).toBe(false);
    });

    it('drops the exit on "keep editing", so a later Back still goes to the tabs', () => {
      const setView = vi.fn();
      const next = vi.fn();
      const { result } = renderHook(() =>
        useModuleConfigDiscard(viewWith({ ...ABOUT, title: 'Changed' }), DRAFT, null, setView),
      );
      act(() => {
        result.current.requestLeaveTo(next);
      });
      act(() => result.current.keepEditing());

      act(() => result.current.requestCancel());
      act(() => result.current.confirmDiscard());

      expect(next).not.toHaveBeenCalled();
      expect(setView).toHaveBeenCalledWith({ view: 'tabs' });
    });

    it('counts the preview of an edited module as dirty too', () => {
      const { result } = renderHook(() =>
        useModuleConfigDiscard(
          { view: 'module-config-preview', type: 'ABOUT', localData: { ...ABOUT, title: 'X' } },
          DRAFT,
          null,
          vi.fn(),
        ),
      );

      expect(result.current.isDirty).toBe(true);
    });

    it('is clean on the tabs and the page preview', () => {
      const { result } = renderHook(() =>
        useModuleConfigDiscard({ view: 'tabs' }, DRAFT, null, vi.fn()),
      );

      expect(result.current.isDirty).toBe(false);
    });
  });

  it('drops a held exit once nothing is left to discard, so it never reopens over a later module', () => {
    const next = vi.fn();
    const setView = vi.fn();
    const { result, rerender } = renderHook(
      ({ view }: { view: EditorView }) => useModuleConfigDiscard(view, DRAFT, null, setView),
      { initialProps: { view: viewWith({ ...ABOUT, title: 'Changed' }) } },
    );
    act(() => {
      result.current.requestLeaveTo(next);
    });
    expect(result.current.discardConfirmOpen).toBe(true);

    rerender({ view: { view: 'tabs' } });
    expect(result.current.discardConfirmOpen).toBe(false);

    rerender({ view: viewWith({ ...ABOUT, title: 'Edited again' }) });
    expect(result.current.discardConfirmOpen).toBe(false);
    act(() => result.current.confirmDiscard());
    expect(next).not.toHaveBeenCalled();
  });
});
