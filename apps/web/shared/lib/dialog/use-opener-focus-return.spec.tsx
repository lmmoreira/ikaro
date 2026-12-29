// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOpenerFocusReturn } from './use-opener-focus-return';

const event = (): Event => new Event('focus', { cancelable: true });

describe('useOpenerFocusReturn', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('gives focus back to the element that had it when the dialog opened', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const { result } = renderHook(() => useOpenerFocusReturn({}));

    result.current.onOpenAutoFocus(event());
    document.body.focus();
    result.current.onCloseAutoFocus(event());

    expect(opener).toHaveFocus();
  });

  it('leaves focus with another dialog that took it while this one was closing', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const { result } = renderHook(() => useOpenerFocusReturn({}));

    result.current.onOpenAutoFocus(event());
    const guard = document.body.appendChild(document.createElement('div'));
    guard.setAttribute('role', 'alertdialog');
    const keep = guard.appendChild(document.createElement('button'));
    keep.focus();
    result.current.onCloseAutoFocus(event());

    expect(keep).toHaveFocus();
  });

  it('calls the caller handlers and leaves focus alone when the caller prevents the close', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const onOpenAutoFocus = vi.fn();
    const onCloseAutoFocus = vi.fn((e: Event) => e.preventDefault());
    const { result } = renderHook(() =>
      useOpenerFocusReturn({ onOpenAutoFocus, onCloseAutoFocus }),
    );

    result.current.onOpenAutoFocus(event());
    const elsewhere = document.body.appendChild(document.createElement('input'));
    elsewhere.focus();
    result.current.onCloseAutoFocus(event());

    expect(onOpenAutoFocus).toHaveBeenCalledOnce();
    expect(onCloseAutoFocus).toHaveBeenCalledOnce();
    expect(elsewhere).toHaveFocus();
  });

  it('does nothing on close when nothing had focus at open', () => {
    const { result } = renderHook(() => useOpenerFocusReturn({}));
    result.current.onOpenAutoFocus(event());
    expect(() => result.current.onCloseAutoFocus(event())).not.toThrow();
  });
});
