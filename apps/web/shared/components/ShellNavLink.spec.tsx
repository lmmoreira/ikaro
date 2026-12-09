// @vitest-environment jsdom
import { Profiler, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import {
  NavigationGuardProvider,
  useRegisterNavigationInterceptor,
} from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { ShellNavLink } from './ShellNavLink';

let mockPathname = '/dashboard/resources/new';
vi.mock('next/navigation', () => ({ usePathname: () => mockPathname }));

function Page({ interceptor }: { interceptor: (href: string) => boolean }): React.JSX.Element {
  useRegisterNavigationInterceptor(interceptor);
  return <p>page</p>;
}

function renderLink(interceptor?: (href: string) => boolean, href = '/dashboard/schedule') {
  return render(
    <NavigationGuardProvider>
      {interceptor ? <Page interceptor={interceptor} /> : null}
      <ShellNavLink href={href}>Agenda</ShellNavLink>
    </NavigationGuardProvider>,
  );
}

function clickWasCancelled(): boolean {
  return !screen
    .getByRole('link', { name: 'Agenda' })
    .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

describe('ShellNavLink', () => {
  it('cancels the navigation when the page took it over', async () => {
    const interceptor = vi.fn(() => true);
    renderLink(interceptor);
    expect(clickWasCancelled()).toBe(true);
    expect(interceptor).toHaveBeenCalledWith('/dashboard/schedule');
  });

  it('lets the navigation go through when the page holds nothing to lose', () => {
    const interceptor = vi.fn(() => false);
    renderLink(interceptor);
    expect(clickWasCancelled()).toBe(false);
    expect(interceptor).toHaveBeenCalledWith('/dashboard/schedule');
  });

  it('does not ask for a click on the page’s own path', () => {
    const interceptor = vi.fn(() => true);
    mockPathname = '/dashboard/billing';
    renderLink(interceptor, '/dashboard/billing');
    expect(clickWasCancelled()).toBe(false);
    expect(interceptor).not.toHaveBeenCalled();
    mockPathname = '/dashboard/resources/new';
  });

  it('does not ask for a modified click (a new tab)', async () => {
    const interceptor = vi.fn(() => true);
    renderLink(interceptor);
    const user = userEvent.setup();
    await user.keyboard('{Control>}');
    await user.click(screen.getByRole('link', { name: 'Agenda' }));
    await user.keyboard('{/Control}');
    expect(interceptor).not.toHaveBeenCalled();
  });

  it('navigates normally outside the dashboard shell', () => {
    render(<ShellNavLink href="/dashboard/schedule">Agenda</ShellNavLink>);
    expect(clickWasCancelled()).toBe(false);
  });

  it('is not re-rendered when a page registers or its dirty state changes', async () => {
    const commits = vi.fn();
    function DirtyPage(): React.JSX.Element {
      const [dirty, setDirty] = useState(false);
      useRegisterNavigationInterceptor(() => dirty);
      return (
        <button type="button" onClick={() => setDirty((value) => !value)}>
          toggle
        </button>
      );
    }
    render(
      <NavigationGuardProvider>
        <DirtyPage />
        <Profiler id="link" onRender={commits}>
          <ShellNavLink href="/dashboard/schedule">Agenda</ShellNavLink>
        </Profiler>
      </NavigationGuardProvider>,
    );
    const afterMount = commits.mock.calls.length;
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'toggle' }));
    await user.click(screen.getByRole('button', { name: 'toggle' }));
    expect(commits).toHaveBeenCalledTimes(afterMount);
  });

  it('keeps the link semantics: href, class and test id reach the anchor', () => {
    render(
      <ShellNavLink href="/dashboard/schedule" className="nav" data-testid="item">
        Agenda
      </ShellNavLink>,
    );
    const link = screen.getByTestId('item');
    expect(link).toHaveAttribute('href', '/dashboard/schedule');
    expect(link).toHaveClass('nav');
  });

  describe('disabled', () => {
    function renderDisabled(onClick = vi.fn(), interceptor = vi.fn(() => true)) {
      const view = render(
        <NavigationGuardProvider>
          <Page interceptor={interceptor} />
          <ShellNavLink
            href="/dashboard/schedule"
            disabled
            className="nav"
            data-testid="item"
            data-locked="true"
            onClick={onClick}
          >
            Agenda
          </ShellNavLink>
        </NavigationGuardProvider>,
      );
      return { view, onClick, interceptor };
    }

    it('draws a disabled link with no href, keeping the class and the data attributes', () => {
      renderDisabled();

      const item = screen.getByTestId('item');
      expect(item.tagName).toBe('SPAN');
      expect(item).not.toHaveAttribute('href');
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveAttribute('role', 'link');
      expect(item).toHaveAttribute('data-locked', 'true');
      expect(item).toHaveClass('nav');
      expect(item).toHaveTextContent('Agenda');
    });

    it('is not in the tab order and does nothing when clicked, asking no page', async () => {
      const { onClick, interceptor } = renderDisabled();

      await userEvent.click(screen.getByTestId('item'));
      await userEvent.tab();

      expect(screen.getByTestId('item')).not.toHaveFocus();
      expect(onClick).not.toHaveBeenCalled();
      expect(interceptor).not.toHaveBeenCalled();
    });

    it('carries none of the navigation props of a link', () => {
      render(
        <ShellNavLink href="/dashboard/schedule" disabled prefetch replace data-testid="item">
          Agenda
        </ShellNavLink>,
      );

      const item = screen.getByTestId('item');
      expect(item.getAttributeNames().sort()).toEqual(
        ['aria-disabled', 'data-testid', 'role'].sort(),
      );
    });

    it('is a link again once it is no longer disabled', () => {
      const { rerender } = render(
        <ShellNavLink href="/dashboard/schedule" disabled data-testid="item">
          Agenda
        </ShellNavLink>,
      );
      expect(screen.getByTestId('item')).not.toHaveAttribute('href');

      rerender(
        <ShellNavLink href="/dashboard/schedule" data-testid="item">
          Agenda
        </ShellNavLink>,
      );

      expect(screen.getByTestId('item')).toHaveAttribute('href', '/dashboard/schedule');
    });

    it('has no accessibility violations', async () => {
      const { view } = renderDisabled();

      expect(await axe(view.container)).toHaveNoViolations();
    });
  });
});
