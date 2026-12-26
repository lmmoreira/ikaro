import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { AvailableSlot } from '@ikaro/types';
import { SlotPickerView } from '@/features/booking/components/public/SlotPickerView';
import { entry } from './slot-picker.entry';

const meta = {
  title: 'Components/Slot picker',
  component: SlotPickerView,
  parameters: { catalog: entry },
} satisfies Meta<typeof SlotPickerView>;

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

export const Slots: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <SlotPickerView status="ready" slots={SLOTS} selectedSlot={null} {...NOOP} />
    </div>
  ),
};

export const Selected: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <SlotPickerView status="ready" slots={SLOTS} selectedSlot={SLOTS[1]} {...NOOP} />
    </div>
  ),
};

export const WithinNoticeDot: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <SlotPickerView
        status="ready"
        slots={SLOTS}
        selectedSlot={null}
        noticeStarts={new Set([SLOTS[0].startsAt])}
        {...NOOP}
      />
    </div>
  ),
};

export const Empty: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <SlotPickerView status="ready" slots={[]} selectedSlot={null} {...NOOP} />
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <SlotPickerView status="loading" slots={[]} selectedSlot={null} {...NOOP} />
    </div>
  ),
};

export const LoadError: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xl">
      <SlotPickerView status="error" slots={[]} selectedSlot={null} {...NOOP} />
    </div>
  ),
};
