import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ListCard, ListCardMessage, ListCardRows } from '@/shared/components/ui/list-card';
import { FilterChip } from '@/shared/components/ui/filter-chip';
import { entry } from './list-card.entry';

const meta = {
  title: 'Components/List card',
  component: ListCard,
  parameters: { catalog: entry },
} satisfies Meta<typeof ListCard>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const rows = ['Maria Souza', 'João Lima', 'Ana Costa'];

export const WithHeader: Story = {
  render: () => (
    <div className="max-w-md">
      <ListCard
        header={
          <div className="flex flex-wrap gap-2">
            <FilterChip selected>Todos (3)</FilterChip>
            <FilterChip selected={false}>Ativos (2)</FilterChip>
          </div>
        }
      >
        <ListCardRows>
          {rows.map((row) => (
            <div key={row} className="px-4 py-3 text-sm">
              {row}
            </div>
          ))}
        </ListCardRows>
      </ListCard>
    </div>
  ),
};

export const WithoutHeader: Story = {
  render: () => (
    <div className="max-w-md">
      <ListCard>
        <ListCardRows>
          {rows.map((row) => (
            <div key={row} className="px-4 py-3 text-sm">
              {row}
            </div>
          ))}
        </ListCardRows>
      </ListCard>
    </div>
  ),
};

export const Message: Story = {
  render: () => (
    <div className="max-w-md">
      <ListCard>
        <ListCardMessage>Nenhum resultado para este filtro.</ListCardMessage>
      </ListCard>
    </div>
  ),
};

export const UnorderedRows: Story = {
  render: () => (
    <div className="max-w-md">
      <ListCard>
        <ListCardRows as="ul">
          {rows.map((row) => (
            <li key={row} className="px-4 py-3 text-sm">
              {row}
            </li>
          ))}
        </ListCardRows>
      </ListCard>
    </div>
  ),
};
