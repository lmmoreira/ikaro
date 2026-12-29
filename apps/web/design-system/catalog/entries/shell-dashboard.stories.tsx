import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { FloatingCreateButton } from '@/shared/components/ui/floating-create-button';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';
import { WeekNav } from '@/shells/dashboard/components/WeekNav';
import { DashboardFrame, SamplePage } from '../shell-frames';
import { entry } from './shell-dashboard.entry';

const meta = {
  title: 'Shells/Dashboard',
  parameters: {
    catalog: entry,
    catalogHtml: false,
    layout: 'fullscreen',
    nextjs: { navigation: { pathname: '/dashboard/bookings' } },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const Manager: Story = { render: () => <DashboardFrame /> };

export const Staff: Story = {
  render: () => <DashboardFrame userRole="STAFF" />,
};

export const PlatformOwner: Story = {
  render: () => <DashboardFrame isPlatformOwner />,
};

export const LockedFeature: Story = {
  render: () => <DashboardFrame lockedFeatures={['LOYALTY']} />,
};

// A suspended account keeps one page: every other item is a disabled entry.
export const SuspendedAccount: Story = {
  render: () => <DashboardFrame operational={false} />,
  parameters: { nextjs: { navigation: { pathname: '/dashboard/billing' } } },
};

// The phone's "Mais" sheet, opened the way a user opens it. The button is hidden from `lg`, so the
// 1280 check runs the story with the sheet closed; the sheet itself is checked at 390.
export const SheetOpen: Story = {
  render: () => <DashboardFrame />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const opener = body.queryByRole('button', { name: /mais/i });
    // `checkVisibility` is absent in jsdom (no layout, so the button counts as shown) and false in a
    // browser at `lg`, where the button is `display: none`.
    if (opener !== null && opener.checkVisibility?.() !== false) await userEvent.click(opener);
  },
};

// A drill-down page: the back arrow and the page's own status badge in the topbar, no bottom bar.
export const DrillDown: Story = {
  parameters: { nextjs: { navigation: { pathname: '/dashboard/bookings/booking-1' } } },
  render: () => (
    <DashboardFrame>
      <TopbarStatusBadge label="Pendente" tone="warning" />
      <SamplePage title="Detalhe do agendamento" />
    </DashboardFrame>
  ),
};

// A list page on a phone: the create action floats above the bottom bar.
export const WithFloatingCreateButton: Story = {
  parameters: { nextjs: { navigation: { pathname: '/dashboard/resources' } } },
  render: () => (
    <DashboardFrame>
      <SamplePage title="Recursos" />
      <FloatingCreateButton href="/dashboard/resources/new" label="Novo recurso" />
    </DashboardFrame>
  ),
};

// The week strip a schedule page puts at the top of its content, under the topbar.
export const WithWeekNav: Story = {
  parameters: { nextjs: { navigation: { pathname: '/dashboard/schedule' } } },
  render: () => (
    <DashboardFrame>
      <WeekNav
        windowStart={new Date(2026, 0, 12)}
        windowDays={7}
        today={new Date(2026, 0, 14)}
        selectedDate="2026-01-14"
        onSelectDate={() => undefined}
        onPrev={() => undefined}
        onNext={() => undefined}
      />
      <SamplePage title="Agenda do dia" />
    </DashboardFrame>
  ),
};
