// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderUnderNavigationGuard } from '@/test-utils';
import {
  SchedulingExceptionsSheetItem,
  SchedulingExceptionsSidebarItem,
} from './SchedulingExceptionsNavItem';

const count = vi.hoisted(() => ({ value: 3 as number | undefined }));

vi.mock('@/features/booking/hooks/useSchedulingExceptions', () => ({
  useOpenSchedulingExceptionsCount: () => ({ data: count.value }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    key === 'nav.schedulingExceptions' ? 'Reservas a resolver' : key,
}));

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }));
import { usePathname } from 'next/navigation';

beforeEach(() => {
  count.value = 3;
  vi.mocked(usePathname).mockReturnValue('/dashboard/bookings');
});

describe('SchedulingExceptionsSidebarItem', () => {
  it('links to the section and shows the open count', () => {
    render(<SchedulingExceptionsSidebarItem />);

    expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveAttribute(
      'href',
      '/dashboard/scheduling-exceptions',
    );
    expect(screen.getByText('Reservas a resolver')).toBeInTheDocument();
    expect(screen.getByTestId('scheduling-exceptions-badge')).toHaveTextContent('3');
  });

  it.each([
    ['nothing is open', 0],
    ['the count has not loaded yet', undefined],
  ])('shows no badge when %s', (_label, value) => {
    count.value = value;
    render(<SchedulingExceptionsSidebarItem />);

    expect(screen.queryByTestId('scheduling-exceptions-badge')).not.toBeInTheDocument();
  });

  it('is active on the list and on the reschedule drill-down, not elsewhere', () => {
    const { rerender } = render(<SchedulingExceptionsSidebarItem />);
    expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).not.toHaveClass('bg-blue-600');

    vi.mocked(usePathname).mockReturnValue('/dashboard/scheduling-exceptions');
    rerender(<SchedulingExceptionsSidebarItem />);
    expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveClass('bg-blue-600');

    vi.mocked(usePathname).mockReturnValue('/dashboard/scheduling-exceptions/exc-1/reschedule');
    rerender(<SchedulingExceptionsSidebarItem />);
    expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveClass('bg-blue-600');
  });
});

describe('SchedulingExceptionsSheetItem', () => {
  it('links to the section with the open count', () => {
    render(<SchedulingExceptionsSheetItem onClose={vi.fn()} />);

    expect(screen.getByTestId('more-sheet-scheduling-exceptions')).toHaveAttribute(
      'href',
      '/dashboard/scheduling-exceptions',
    );
    expect(screen.getByTestId('scheduling-exceptions-badge')).toHaveTextContent('3');
  });

  it('shows no badge when nothing is open', () => {
    count.value = 0;
    render(<SchedulingExceptionsSheetItem onClose={vi.fn()} />);

    expect(screen.queryByTestId('scheduling-exceptions-badge')).not.toBeInTheDocument();
  });

  it('closes the sheet when chosen', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<SchedulingExceptionsSheetItem onClose={onClose} />);

    await user.click(screen.getByTestId('more-sheet-scheduling-exceptions'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SchedulingExceptionsNavItem — locked (UC-125)', () => {
  it('draws a padlocked sidebar link with no badge while BOOKING is locked', () => {
    render(<SchedulingExceptionsSidebarItem locked />);

    expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveAttribute(
      'data-locked',
      'true',
    );
    expect(screen.getByTestId('nav-lock')).toBeInTheDocument();
    expect(screen.queryByTestId('scheduling-exceptions-badge')).not.toBeInTheDocument();
  });

  it('draws a padlocked sheet link with no badge while BOOKING is locked', () => {
    render(<SchedulingExceptionsSheetItem onClose={vi.fn()} locked />);

    expect(screen.getByTestId('more-sheet-scheduling-exceptions')).toHaveAttribute(
      'data-locked',
      'true',
    );
    expect(screen.queryByTestId('scheduling-exceptions-badge')).not.toBeInTheDocument();
  });

  it('draws no padlock when entitled', () => {
    render(<SchedulingExceptionsSidebarItem />);

    expect(screen.queryByTestId('nav-lock')).not.toBeInTheDocument();
  });
});

describe('the scheduling-exceptions items and unsaved edits', () => {
  it('the sidebar item asks the page and cancels the click when it took it over', () => {
    const interceptor = vi.fn<(href: string) => boolean>(() => true);
    renderUnderNavigationGuard(<SchedulingExceptionsSidebarItem />, interceptor);
    expect(fireEvent.click(screen.getByTestId('sidebar-nav-scheduling-exceptions'))).toBe(false);
    expect(interceptor).toHaveBeenCalledWith('/dashboard/scheduling-exceptions');
  });

  it('the sheet item asks the page, cancels the click and still closes the sheet', () => {
    const interceptor = vi.fn<(href: string) => boolean>(() => true);
    const onClose = vi.fn();
    renderUnderNavigationGuard(<SchedulingExceptionsSheetItem onClose={onClose} />, interceptor);
    expect(fireEvent.click(screen.getByRole('link'))).toBe(false);
    expect(interceptor).toHaveBeenCalledWith('/dashboard/scheduling-exceptions');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('both items navigate at once when the page holds nothing to lose', () => {
    renderUnderNavigationGuard(<SchedulingExceptionsSidebarItem />, () => false);
    expect(fireEvent.click(screen.getByTestId('sidebar-nav-scheduling-exceptions'))).toBe(true);
  });
});
