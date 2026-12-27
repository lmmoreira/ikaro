import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { DaySummary } from '@ikaro/types';
import { AvailabilityCarouselHotsiteView } from '@/features/booking/components/public/AvailabilityCarouselHotsiteView';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './availability-carousel-hotsite.entry';

const meta = {
  title: 'Components/Availability carousel hotsite',
  component: AvailabilityCarouselHotsiteView,
  parameters: { catalog: entry },
} satisfies Meta<typeof AvailabilityCarouselHotsiteView>;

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

function AllStates(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] max-w-xl gap-6">
      <AvailabilityCarouselHotsiteView
        status="ready"
        days={DAYS}
        selectedDate="2026-07-01"
        {...NOOP}
      />
      <AvailabilityCarouselHotsiteView
        status="ready"
        days={DAYS.map((day) => ({ ...day, available: false }))}
        selectedDate={null}
        {...NOOP}
      />
      <AvailabilityCarouselHotsiteView status="error" days={[]} selectedDate={null} {...NOOP} />
    </div>
  );
}

export const Days: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <AvailabilityCarouselHotsiteView status="ready" days={DAYS} selectedDate={null} {...NOOP} />
      </div>
    </BrandedFrame>
  ),
};

export const Selected: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <AvailabilityCarouselHotsiteView
          status="ready"
          days={DAYS}
          selectedDate="2026-07-01"
          {...NOOP}
        />
      </div>
    </BrandedFrame>
  ),
};

export const FullyBooked: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <AvailabilityCarouselHotsiteView
          status="ready"
          days={DAYS.map((day) => ({ ...day, available: false }))}
          selectedDate={null}
          {...NOOP}
        />
      </div>
    </BrandedFrame>
  ),
};

export const Loading: Story = {
  render: () => (
    <BrandedFrame>
      <AvailabilityCarouselHotsiteView status="loading" days={[]} selectedDate={null} {...NOOP} />
    </BrandedFrame>
  ),
};

export const LoadError: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <AvailabilityCarouselHotsiteView status="error" days={[]} selectedDate={null} {...NOOP} />
      </div>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
