import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Calendar } from '@/shared/components/ui/calendar';
import { entry } from './calendar.entry';

const meta = {
  title: 'Components/Calendar',
  component: Calendar,
  parameters: { catalog: entry },
} satisfies Meta<typeof Calendar>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

// A fixed month and a fixed "today": the generated HTML must not depend on the day it is built.
const MONTH = new Date(2026, 0, 1);
const TODAY = new Date(2026, 0, 15);

export const Single: Story = {
  render: () => (
    <div data-catalog-frame="" className="w-fit rounded-md border border-border">
      <Calendar mode="single" defaultMonth={MONTH} today={TODAY} selected={new Date(2026, 0, 21)} />
    </div>
  ),
};

export const Range: Story = {
  render: () => (
    <div data-catalog-frame="" className="w-fit rounded-md border border-border">
      <Calendar
        mode="range"
        defaultMonth={MONTH}
        today={TODAY}
        selected={{ from: new Date(2026, 0, 20), to: new Date(2026, 0, 24) }}
      />
    </div>
  ),
};

export const DisabledDays: Story = {
  render: () => (
    <div data-catalog-frame="" className="w-fit rounded-md border border-border">
      <Calendar
        mode="single"
        defaultMonth={MONTH}
        today={TODAY}
        disabled={[{ dayOfWeek: [0] }, { before: TODAY }]}
      />
    </div>
  ),
};
