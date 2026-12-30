import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { releaseFocus } from '../patterns/form-plays';
import { ResourceListPage } from '@/features/booking/components/dashboard/resources/ResourceListPage';
import { LeadFormSubmissionsList } from '@/features/platform/components/leads/LeadFormSubmissionsList';
import type { LeadFormSubmissionListItem } from '@ikaro/types';
import { BffStub, type BffRoutes } from '../patterns/bff-stub';
import { EMPTY_RESOURCE_LIST, RESOURCE_LIST } from '../patterns/fixtures';
import { entry } from './pattern-list-screen.entry';

const meta = {
  title: 'Patterns/List screen',
  parameters: { catalog: entry, catalogHtml: false, layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj;

function Resources({ routes }: { readonly routes: BffRoutes }): React.JSX.Element {
  return (
    <BffStub routes={routes}>
      <div className="max-w-3xl">
        <ResourceListPage />
      </div>
    </BffStub>
  );
}

export const Populated: Story = {
  render: () => <Resources routes={{ 'GET /resources': { data: RESOURCE_LIST } }} />,
};

export const Loading: Story = {
  render: () => <Resources routes={{ 'GET /resources': 'pending' }} />,
};

export const Empty: Story = {
  render: () => <Resources routes={{ 'GET /resources': { data: EMPTY_RESOURCE_LIST } }} />,
};

export const FetchError: Story = {
  render: () => <Resources routes={{ 'GET /resources': { status: 500 } }} />,
};

// The type filter narrows to a type with no resource: the card keeps its filters and shows the empty
// title instead of rows.
export const FilteredEmpty: Story = {
  render: () => <Resources routes={{ 'GET /resources': { data: RESOURCE_LIST } }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /Equipamentos/ }));
    releaseFocus();
  },
};

const SUBMISSIONS: readonly LeadFormSubmissionListItem[] = [
  {
    id: 'lead-1',
    name: 'Maria Souza',
    email: 'maria@exemplo.com.br',
    phone: '11987654321',
    submittedAt: '2026-01-14T15:30:00.000Z',
  },
  {
    id: 'lead-2',
    name: 'Jo\u00e3o Lima',
    email: 'joao@exemplo.com.br',
    phone: '11912345678',
    submittedAt: '2026-01-13T10:05:00.000Z',
  },
];

export const Paged: Story = {
  render: () => (
    <div className="max-w-3xl">
      <LeadFormSubmissionsList
        items={SUBMISSIONS}
        page={2}
        pageSize={20}
        total={45}
        searchQuery={{}}
        filterOptionLabels={[]}
        viewerRole="MANAGER"
      />
    </div>
  ),
};

export const ZeroSubmissionsEver: Story = {
  render: () => (
    <div className="max-w-3xl">
      <LeadFormSubmissionsList
        items={[]}
        page={1}
        pageSize={20}
        total={0}
        searchQuery={{}}
        filterOptionLabels={[]}
        viewerRole="MANAGER"
      />
    </div>
  ),
};

export const NoMatchForTheSearch: Story = {
  render: () => (
    <div className="max-w-3xl">
      <LeadFormSubmissionsList
        items={[]}
        page={1}
        pageSize={20}
        total={0}
        searchQuery={{ search: 'Beltrano' }}
        filterOptionLabels={[]}
        viewerRole="MANAGER"
      />
    </div>
  ),
};
