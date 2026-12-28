import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Search } from 'lucide-react';
import {
  ListCard,
  ListCardEmpty,
  ListCardRows,
  ListCardSkeleton,
} from '@/shared/components/ui/list-card';
import { Button } from '@/shared/components/ui/button';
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

export const Loading: Story = {
  render: () => (
    <div className="max-w-md">
      <p className="mb-2 text-sm text-muted-foreground">
        While the list loads (busy; the text is for screen readers only).
      </p>
      <ListCard>
        <ListCardSkeleton label="Carregando..." />
      </ListCard>
    </div>
  ),
};

export const Empty: Story = {
  render: () => (
    <div className="max-w-md">
      <ListCard>
        <ListCardEmpty title="Nenhum resultado para este filtro." />
      </ListCard>
    </div>
  ),
};

export const EmptyWithIconBodyAndAction: Story = {
  render: () => (
    <div className="max-w-md">
      <ListCard>
        <ListCardEmpty
          icon={<Search className="h-5 w-5" aria-hidden="true" />}
          title="Nenhum cliente encontrado"
          body="Tente buscar por outro nome ou telefone."
          action={
            <Button type="button" variant="link">
              Limpar busca
            </Button>
          }
        />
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
