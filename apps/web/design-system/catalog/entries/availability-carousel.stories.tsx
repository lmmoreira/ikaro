import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { DaySummary } from '@ikaro/types';
import { AvailabilityCarouselView } from '@/features/booking/components/public/AvailabilityCarouselView';
import { entry } from './availability-carousel.entry';

const meta = {
  title: 'Components/Availability carousel',
  component: AvailabilityCarouselView,
  parameters: { catalog: entry },
} satisfies Meta<typeof AvailabilityCarouselView>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

// Fixed dates across a month boundary, so the generated HTML never depends on the day it is built.
const DAYS: readonly DaySummary[] = [
  { date: '2026-06-28', available: true, slotCount: 6 },
  { date: '2026-06-29', available: true, slotCount: 4 },
  { date: '2026-06-30', available: false, slotCount: 0 },
  { date: '2026-07-01', available: true, slotCount: 8 },
  { date: '2026-07-02', available: true, slotCount: 3 },
  { date: '2026-07-03', available: false, slotCount: 0 },
];

const NOOP = {
  onSelectDate: () => undefined,
  onRetry: () => undefined,
};

export const Days: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <AvailabilityCarouselView status="ready" days={DAYS} selectedDate={null} {...NOOP} />
    </div>
  ),
};

export const Selected: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <AvailabilityCarouselView status="ready" days={DAYS} selectedDate="2026-07-01" {...NOOP} />
    </div>
  ),
};

export const FullyBooked: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <AvailabilityCarouselView
        status="ready"
        days={DAYS.map((day) => ({ ...day, available: false }))}
        selectedDate={null}
        {...NOOP}
      />
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <AvailabilityCarouselView status="loading" days={[]} selectedDate={null} {...NOOP} />
    </div>
  ),
};

export const LoadError: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <AvailabilityCarouselView status="error" days={[]} selectedDate={null} {...NOOP} />
    </div>
  ),
};
