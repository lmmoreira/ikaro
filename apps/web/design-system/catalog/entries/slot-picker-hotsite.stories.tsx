import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { AvailableSlot } from '@ikaro/types';
import { SlotPickerHotsiteView } from '@/features/booking/components/public/SlotPickerHotsiteView';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './slot-picker-hotsite.entry';

const meta = {
  title: 'Components/Slot picker hotsite',
  component: SlotPickerHotsiteView,
  parameters: { catalog: entry },
} satisfies Meta<typeof SlotPickerHotsiteView>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function slot(startsAt: string, appointmentEndsAt: string, endsAt: string): AvailableSlot {
  return { startsAt, appointmentEndsAt, endsAt };
}

const SLOTS: readonly AvailableSlot[] = [
  slot('2026-07-01T12:00:00.000Z', '2026-07-01T12:50:00.000Z', '2026-07-01T13:00:00.000Z'),
  slot('2026-07-01T13:00:00.000Z', '2026-07-01T13:50:00.000Z', '2026-07-01T14:00:00.000Z'),
  slot('2026-07-01T14:00:00.000Z', '2026-07-01T14:50:00.000Z', '2026-07-01T15:00:00.000Z'),
  slot('2026-07-01T15:00:00.000Z', '2026-07-01T15:50:00.000Z', '2026-07-01T16:00:00.000Z'),
];

const NOOP = { onSelectSlot: () => undefined, onRetry: () => undefined };

function AllStates(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] max-w-xl gap-6">
      <SlotPickerHotsiteView status="ready" slots={SLOTS} selectedSlot={SLOTS[1]} {...NOOP} />
      <SlotPickerHotsiteView status="ready" slots={[]} selectedSlot={null} {...NOOP} />
      <SlotPickerHotsiteView status="error" slots={[]} selectedSlot={null} {...NOOP} />
    </div>
  );
}

export const Slots: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <SlotPickerHotsiteView status="ready" slots={SLOTS} selectedSlot={null} {...NOOP} />
      </div>
    </BrandedFrame>
  ),
};

export const Selected: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <SlotPickerHotsiteView status="ready" slots={SLOTS} selectedSlot={SLOTS[1]} {...NOOP} />
      </div>
    </BrandedFrame>
  ),
};

export const WithinNoticeDot: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <SlotPickerHotsiteView
          status="ready"
          slots={SLOTS}
          selectedSlot={null}
          noticeStarts={new Set([SLOTS[0].startsAt])}
          {...NOOP}
        />
      </div>
    </BrandedFrame>
  ),
};

export const Empty: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <SlotPickerHotsiteView status="ready" slots={[]} selectedSlot={null} {...NOOP} />
      </div>
    </BrandedFrame>
  ),
};

export const Loading: Story = {
  render: () => (
    <BrandedFrame>
      <SlotPickerHotsiteView status="loading" slots={[]} selectedSlot={null} {...NOOP} />
    </BrandedFrame>
  ),
};

export const LoadError: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-xl">
        <SlotPickerHotsiteView status="error" slots={[]} selectedSlot={null} {...NOOP} />
      </div>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
