import { act } from '@testing-library/react';
import { vi } from 'vitest';

// jsdom runs no CSS animation, so Radix would unmount a closing dialog the moment it closes and a
// spec could not tell a caller that keeps the dialog rendered from one that unmounts it. This makes an
// open dialog report `sheet-in` and a closing one `sheet-out`, as the browser does, so the closing one
// stays mounted until `finishDialogExit`. Returns what restores the real `getComputedStyle`.
export function holdDialogExit(): () => void {
  const real = window.getComputedStyle.bind(window);
  const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = real(element, pseudo);
    // A computed style is live: Radix keeps the one object it read at mount and reads it again on
    // close, so the animation is worked out from the element's state at the moment of each read.
    return new Proxy(style, {
      get(target, property) {
        if (property === 'animationName') {
          const state = element instanceof HTMLElement ? element.dataset.state : undefined;
          if (state === 'closed') return 'sheet-out';
          if (state === 'open') return 'sheet-in';
        }
        const value: unknown = Reflect.get(target, property);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  });
  return () => spy.mockRestore();
}

// The end of the exit animation `holdDialogExit` reports, on the dialog's own element.
export function finishDialogExit(element: Element): void {
  const event = new Event('animationend', { bubbles: true });
  Object.defineProperty(event, 'animationName', { value: 'sheet-out' });
  act(() => {
    element.dispatchEvent(event);
  });
}
