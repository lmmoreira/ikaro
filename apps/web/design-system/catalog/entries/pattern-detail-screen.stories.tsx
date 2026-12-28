import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BookingDetailPage } from '@/features/booking/components/dashboard/bookings/detail/BookingDetailPage';
import { StaffDetailPage } from '@/features/staff/components/team/StaffDetailPage';
import { BffStub } from '../patterns/bff-stub';
import { BOOKING_DETAIL, STAFF_MEMBER } from '../patterns/fixtures';
import { TopbarFrame } from '../patterns/topbar-frame';
import { entry } from './pattern-detail-screen.entry';

const meta = {
  title: 'Patterns/Detail screen',
  parameters: {
    catalog: entry,
    catalogHtml: false,
    layout: 'fullscreen',
    nextjs: { navigation: { pathname: '/dashboard/bookings/booking-1' } },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

function Booking({
  status,
  returnTo,
}: {
  readonly status: 'PENDING' | 'APPROVED';
  readonly returnTo?: string;
}): React.JSX.Element {
  return (
    <BffStub routes={{}}>
      <TopbarFrame>
        <BookingDetailPage
          booking={{ ...BOOKING_DETAIL, status }}
          tenantSlug="lava-rapido"
          showHeaderStatusBadge={false}
          returnTo={returnTo ?? null}
        />
      </TopbarFrame>
    </BffStub>
  );
}

export const Pending: Story = { render: () => <Booking status="PENDING" /> };

export const Approved: Story = { render: () => <Booking status="APPROVED" /> };

// Opened from the schedule: the back arrow returns there, not to the queue.
export const OpenedFromAList: Story = {
  render: () => <Booking status="PENDING" returnTo="/dashboard/schedule" />,
};

export const EditInPlace: Story = {
  parameters: { nextjs: { navigation: { pathname: '/dashboard/team/staff-1' } } },
  render: () => (
    <BffStub routes={{}}>
      <TopbarFrame>
        <StaffDetailPage staff={STAFF_MEMBER} />
      </TopbarFrame>
    </BffStub>
  ),
};
