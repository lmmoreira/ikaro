import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { TimePicker } from '@/shared/components/ui/time-picker';
import { entry } from './time-picker.entry';

const meta = {
  title: 'Components/Time picker',
  component: TimePicker,
  parameters: { catalog: entry },
} satisfies Meta<typeof TimePicker>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const LABELS = {
  hourAriaLabel: 'Hora',
  minuteAriaLabel: 'Minuto',
  periodAriaLabel: 'Período',
} as const;

function Example({
  timeFormat,
  initial,
  disabled = false,
}: {
  readonly timeFormat: '24h' | '12h';
  readonly initial: string;
  readonly disabled?: boolean;
}): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <div data-catalog-frame="">
      <TimePicker
        value={value}
        onChange={setValue}
        timeFormat={timeFormat}
        disabled={disabled}
        {...LABELS}
      />
    </div>
  );
}

export const TwentyFourHours: Story = {
  render: () => <Example timeFormat="24h" initial="08:30" />,
};

export const TwelveHours: Story = { render: () => <Example timeFormat="12h" initial="14:30" /> };

export const Disabled: Story = {
  render: () => <Example timeFormat="24h" initial="18:00" disabled />,
};
