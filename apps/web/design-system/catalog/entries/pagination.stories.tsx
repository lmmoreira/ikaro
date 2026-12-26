import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Pagination } from '@/shared/components/ui/pagination';
import { entry } from './pagination.entry';

const meta = {
  title: 'Components/Pagination',
  component: Pagination,
  parameters: { catalog: entry },
} satisfies Meta<typeof Pagination>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const LABELS = {
  ariaLabel: 'Paginação',
  previousLabel: 'Página anterior',
  nextLabel: 'Próxima página',
};
const hrefFor = (page: number): string => `/dashboard/leads?page=${page}`;

export const FirstPage: Story = {
  render: () => (
    <div data-catalog-frame="">
      <Pagination page={1} totalPages={10} hrefFor={hrefFor} {...LABELS} />
    </div>
  ),
};

export const MiddleWithEllipses: Story = {
  render: () => (
    <div data-catalog-frame="">
      <Pagination page={10} totalPages={20} hrefFor={hrefFor} {...LABELS} />
    </div>
  ),
};

export const LastPage: Story = {
  render: () => (
    <div data-catalog-frame="">
      <Pagination page={10} totalPages={10} hrefFor={hrefFor} {...LABELS} />
    </div>
  ),
};

export const AsButtons: Story = {
  render: () => (
    <div data-catalog-frame="">
      <Pagination page={3} totalPages={7} onPageChange={() => undefined} {...LABELS} />
    </div>
  ),
};

// One page draws nothing, so there is no HTML to generate: the story shows the rule in the gallery.
export const SinglePage: Story = {
  parameters: { catalogHtml: false },
  render: () => (
    <div data-catalog-frame="">
      <p data-catalog-filler="" className="text-sm text-muted-foreground">
        Uma única página: a barra não aparece.
      </p>
      <Pagination page={1} totalPages={1} hrefFor={hrefFor} {...LABELS} />
    </div>
  ),
};
