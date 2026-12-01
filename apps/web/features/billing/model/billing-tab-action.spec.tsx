// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  hasPaneContent,
  useBillingTabActions,
  useRegisterTabAction,
  type BillingTabAction,
} from './billing-tab-action';

function action(label: string, dirty = false): BillingTabAction {
  return {
    buttons: [{ key: label, label, variant: 'default', onClick: vi.fn() }],
    hint: null,
    feedback: null,
    dirty,
  };
}

describe('useBillingTabActions', () => {
  it('starts empty and keeps one stable handler per tab', () => {
    const { result, rerender } = renderHook(() => useBillingTabActions());
    const first = result.current.changeHandlers;

    rerender();

    expect(result.current.actions).toEqual({});
    expect(result.current.changeHandlers).toBe(first);
    expect(result.current.changeHandlers.resumo).toBe(first.resumo);
  });

  it('stores an action per tab and lets the primary swap when the tab changes', () => {
    const { result } = renderHook(() => useBillingTabActions());

    act(() => {
      result.current.changeHandlers.resumo(action('Pagar agora'));
      result.current.changeHandlers.dados(action('Salvar alterações'));
    });

    expect(result.current.actions.resumo?.buttons[0]?.label).toBe('Pagar agora');
    expect(result.current.actions.dados?.buttons[0]?.label).toBe('Salvar alterações');
  });

  it('marks a tab dirty from its descriptor and clears it when the descriptor says so', () => {
    const { result } = renderHook(() => useBillingTabActions());

    act(() => result.current.changeHandlers.dados(action('Salvar alterações', true)));
    expect([...result.current.dirtyTabs]).toEqual(['dados']);

    act(() => result.current.changeHandlers.dados(action('Salvar alterações', false)));
    expect(result.current.dirtyTabs.size).toBe(0);
  });

  it('does not re-render for the same descriptor', () => {
    const { result } = renderHook(() => useBillingTabActions());
    const same = action('Pagar agora');

    act(() => result.current.changeHandlers.resumo(same));
    const before = result.current.actions;
    act(() => result.current.changeHandlers.resumo(same));

    expect(result.current.actions).toBe(before);
  });
});

describe('useRegisterTabAction', () => {
  it('registers the descriptor and re-registers when it changes', () => {
    const onChange = vi.fn();
    const first = action('A');
    const second = action('B');

    const { rerender } = renderHook(({ current }) => useRegisterTabAction(onChange, current), {
      initialProps: { current: first },
    });
    rerender({ current: second });

    expect(onChange).toHaveBeenNthCalledWith(1, first);
    expect(onChange).toHaveBeenLastCalledWith(second);
  });

  it('removes the registration when the tab unmounts', () => {
    const onChange = vi.fn();
    const { unmount } = renderHook(() => useRegisterTabAction(onChange, action('A')));

    unmount();

    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('hasPaneContent', () => {
  const empty: BillingTabAction = { buttons: [], hint: null, feedback: null, dirty: false };

  it('is false for no registration and for an empty one (an exempt account)', () => {
    expect(hasPaneContent(null)).toBe(false);
    expect(hasPaneContent(undefined)).toBe(false);
    expect(hasPaneContent(empty)).toBe(false);
  });

  it.each([
    ['a button', { ...action('Pagar') }],
    ['a hint', { ...empty, hint: 'Esta aba é só leitura.' }],
    ['a feedback message', { ...empty, feedback: { variant: 'success' as const, title: 'Salvo' } }],
  ])('is true with %s', (_name, registration) => {
    expect(hasPaneContent(registration)).toBe(true);
  });
});
