import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { ResourceCreateForm } from '@/features/booking/components/dashboard/resources/ResourceCreateForm';
import { ResourceDeactivateConfirm } from '@/features/booking/components/dashboard/resources/ResourceDeactivateConfirm';
import { DeactivateConfirmPage } from '@/features/staff/components/team/DeactivateConfirmPage';
import { BffStub, type BffRoutes } from '../patterns/bff-stub';
import { RESOURCES, STAFF_MEMBER, STAFF_OPTIONS } from '../patterns/fixtures';
import { pickRoomType, releaseFocus, typeResourceName } from '../patterns/form-plays';
import { TopbarFrame } from '../patterns/topbar-frame';
import { entry } from './pattern-confirmation.entry';

const meta = {
  title: 'Patterns/Confirmation',
  parameters: {
    catalog: entry,
    catalogHtml: false,
    layout: 'fullscreen',
    nextjs: { navigation: { pathname: '/dashboard/resources/resource-2/deactivate' } },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const RESOURCE = RESOURCES[1];

function Deactivate({ routes }: { readonly routes: BffRoutes }): React.JSX.Element {
  return (
    <BffStub routes={routes}>
      <TopbarFrame>
        <ResourceDeactivateConfirm resource={RESOURCE} />
      </TopbarFrame>
    </BffStub>
  );
}

async function confirm(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByTestId('resource-deactivate-confirm-desktop'));
  releaseFocus();
}

export const ConfirmationPage: Story = { render: () => <Deactivate routes={{}} /> };

export const ConfirmationSubmitting: Story = {
  render: () => <Deactivate routes={{ [`DELETE /resources/${RESOURCE.id}`]: 'pending' }} />,
  play: async ({ canvasElement }) => confirm(canvasElement),
};

export const ConfirmationServerError: Story = {
  render: () => <Deactivate routes={{ [`DELETE /resources/${RESOURCE.id}`]: { status: 500 } }} />,
  play: async ({ canvasElement }) => confirm(canvasElement),
};

export const StaffConfirmationPage: Story = {
  parameters: { nextjs: { navigation: { pathname: '/dashboard/team/staff-1/deactivate' } } },
  render: () => (
    <BffStub routes={{}}>
      <TopbarFrame>
        <DeactivateConfirmPage staff={STAFF_MEMBER} />
      </TopbarFrame>
    </BffStub>
  ),
};

// Cancelar on a dirty form asks before it leaves: the dialog is open over the form.
export const DiscardChangesDialog: Story = {
  parameters: { nextjs: { navigation: { pathname: '/dashboard/resources/new' } } },
  render: () => (
    <BffStub routes={{ 'GET /resources/staff-options': { data: STAFF_OPTIONS } }}>
      <TopbarFrame>
        <ResourceCreateForm />
      </TopbarFrame>
    </BffStub>
  ),
  play: async ({ canvasElement }) => {
    await pickRoomType(canvasElement);
    await typeResourceName(canvasElement, 'Sala 2');
    const canvas = within(canvasElement);
    const [cancel] = await canvas.findAllByRole('link', { name: 'Cancelar' });
    await userEvent.click(cancel);
  },
};
