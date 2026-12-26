import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { type DayHoursValue, WeekDayRow } from '@/shared/components/ui/week-day-row';
import { entry } from './week-day-row.entry';

const meta = {
  title: 'Components/Week day row',
  component: WeekDayRow,
  parameters: { catalog: entry },
} satisfies Meta<typeof WeekDayRow>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const common = {
  day: 'monday',
  label: 'Segunda',
  closedLabel: 'Fechado',
  opensAtLabel: 'Abre às',
  closesAtLabel: 'Fecha às',
  hourLabel: 'Hora',
  minuteLabel: 'Minuto',
  periodLabel: 'Período',
  onChange: () => undefined,
} as const;

function Editable(): React.JSX.Element {
  const [value, setValue] = useState<DayHoursValue>({
    open: '08:00',
    close: '18:00',
    closed: false,
  });
  return (
    <WeekDayRow
      {...common}
      timeFormat="24h"
      value={value}
      onChange={(_day, patch) => setValue((current) => ({ ...current, ...patch }))}
    />
  );
}

export const Open: Story = {
  render: () => (
    <div className="max-w-xl">
      <Editable />
    </div>
  ),
};

export const Closed: Story = {
  render: () => (
    <div className="max-w-xl">
      <WeekDayRow
        {...common}
        day="sunday"
        label="Domingo"
        timeFormat="24h"
        value={{ open: '08:00', close: '18:00', closed: true }}
      />
    </div>
  ),
};

export const WithCopyAction: Story = {
  render: () => (
    <div className="max-w-xl">
      <WeekDayRow
        {...common}
        timeFormat="24h"
        value={{ open: '08:00', close: '18:00', closed: false }}
        copyToWeekdaysLabel="Copiar para dias úteis"
        onCopyToWeekdays={() => undefined}
      />
    </div>
  ),
};

export const TwelveHour: Story = {
  render: () => (
    <div className="max-w-xl">
      <WeekDayRow
        {...common}
        timeFormat="12h"
        value={{ open: '08:00', close: '18:00', closed: false }}
      />
    </div>
  ),
};
