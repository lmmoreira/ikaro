import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { FilterChip } from '@/shared/components/ui/filter-chip';
import { entry } from './filter-chip.entry';

const meta = {
  title: 'Components/Filter chip',
  component: FilterChip,
  parameters: { catalog: entry },
} satisfies Meta<typeof FilterChip>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const FILTERS = ['Todos (12)', 'Ativos (8)', 'Inativos (4)'];

function FilterRow(): React.JSX.Element {
  const [selected, setSelected] = useState(FILTERS[0]);
  return (
    <div className="flex flex-wrap gap-2">
      {FILTERS.map((filter) => (
        <FilterChip key={filter} selected={selected === filter} onClick={() => setSelected(filter)}>
          {filter}
        </FilterChip>
      ))}
    </div>
  );
}

export const Row: Story = { render: () => <FilterRow /> };

export const Disabled: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <FilterChip selected={false} disabled>
        Inativos (4)
      </FilterChip>
    </div>
  ),
};
