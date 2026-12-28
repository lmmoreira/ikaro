import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ResourceCreateForm } from '@/features/booking/components/dashboard/resources/ResourceCreateForm';
import { SettingsForm } from '@/features/platform/components/settings/SettingsForm';
import { BffStub, type BffRoutes } from '../patterns/bff-stub';
import { STAFF_OPTIONS, TENANT_SETTINGS } from '../patterns/fixtures';
import {
  pickRoomType,
  renameTenantAndSave,
  saveResourceForm,
  saveSettingsForm,
  typeResourceName,
  typeTenantName,
} from '../patterns/form-plays';
import { TopbarFrame } from '../patterns/topbar-frame';
import { entry } from './pattern-form-screen.entry';

const meta = {
  title: 'Patterns/Form screen',
  parameters: {
    catalog: entry,
    catalogHtml: false,
    layout: 'fullscreen',
    nextjs: { navigation: { pathname: '/dashboard/resources/new' } },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const READS: BffRoutes = { 'GET /resources/staff-options': { data: STAFF_OPTIONS } };

function CreateForm({ post }: { readonly post?: BffRoutes[string] }): React.JSX.Element {
  const routes = post === undefined ? READS : { ...READS, 'POST /resources': post };
  return (
    <BffStub routes={routes}>
      <TopbarFrame>
        <ResourceCreateForm />
      </TopbarFrame>
    </BffStub>
  );
}

export const CreatePristine: Story = { render: () => <CreateForm /> };

export const CreateDirty: Story = {
  render: () => <CreateForm />,
  play: async ({ canvasElement }) => {
    await pickRoomType(canvasElement);
    await typeResourceName(canvasElement, 'Sala 2');
  },
};

// The room has no name: the name field is marked, with its message under it.
export const CreateValidationError: Story = {
  render: () => <CreateForm />,
  play: async ({ canvasElement }) => {
    await pickRoomType(canvasElement);
    await saveResourceForm(canvasElement);
  },
};

export const CreateSubmitting: Story = {
  render: () => <CreateForm post="pending" />,
  play: async ({ canvasElement }) => {
    await pickRoomType(canvasElement);
    await typeResourceName(canvasElement, 'Sala 2');
    await saveResourceForm(canvasElement);
  },
};

// The request is refused: the message appears in the action pane, under the buttons.
export const CreateServerError: Story = {
  render: () => <CreateForm post={{ status: 500 }} />,
  play: async ({ canvasElement }) => {
    await pickRoomType(canvasElement);
    await typeResourceName(canvasElement, 'Sala 2');
    await saveResourceForm(canvasElement);
  },
};

const SETTINGS_SAVED: BffRoutes = {
  'PATCH /tenants/settings': { data: TENANT_SETTINGS },
  'PATCH /tenants': { data: { name: 'Lava R\u00e1pido Norte' } },
};

// The real settings form with the transport answering as the state needs.
function SettingsScreen({ routes }: { readonly routes: BffRoutes }): React.JSX.Element {
  return (
    <BffStub routes={routes}>
      <TopbarFrame>
        <SettingsForm initial={TENANT_SETTINGS} />
      </TopbarFrame>
    </BffStub>
  );
}

const SETTINGS_PARAMETERS = { nextjs: { navigation: { pathname: '/dashboard/settings' } } };

export const SettingsClean: Story = {
  parameters: SETTINGS_PARAMETERS,
  render: () => <SettingsScreen routes={{}} />,
};
export const SettingsDirty: Story = {
  parameters: SETTINGS_PARAMETERS,
  render: () => <SettingsScreen routes={{}} />,
  play: async ({ canvasElement }) => typeTenantName(canvasElement, 'Lava R\u00e1pido Norte'),
};
export const SettingsSubmitting: Story = {
  parameters: SETTINGS_PARAMETERS,
  render: () => <SettingsScreen routes={{ 'PATCH /tenants/settings': 'pending' }} />,
  play: async ({ canvasElement }) => {
    await typeTenantName(canvasElement, 'Lava R\u00e1pido Norte');
    await saveSettingsForm(canvasElement, 'pending');
  },
};
export const SettingsSaved: Story = {
  parameters: SETTINGS_PARAMETERS,
  render: () => <SettingsScreen routes={SETTINGS_SAVED} />,
  play: async ({ canvasElement }) => {
    await typeTenantName(canvasElement, 'Lava R\u00e1pido Norte');
    await saveSettingsForm(canvasElement, 'feedback');
  },
};
// The settings were saved and the tenant rename was not: the real settings form says so in the pane
// and carries the reason under the name, which keeps what was typed.
export const SettingsPartialFailure: Story = {
  parameters: SETTINGS_PARAMETERS,
  render: () => (
    <SettingsScreen
      routes={{
        'PATCH /tenants/settings': { data: TENANT_SETTINGS },
        'PATCH /tenants': { status: 404, data: { code: 'PLATFORM_TENANT_NOT_FOUND' } },
      }}
    />
  ),
  play: async ({ canvasElement }) => renameTenantAndSave(canvasElement, 'Lava R\u00e1pido Norte'),
};

export const SettingsError: Story = {
  parameters: SETTINGS_PARAMETERS,
  render: () => (
    <SettingsScreen routes={{ 'PATCH /tenants/settings': { status: 500, data: {} } }} />
  ),
  play: async ({ canvasElement }) => {
    await typeTenantName(canvasElement, 'Lava R\u00e1pido Norte');
    await saveSettingsForm(canvasElement, 'feedback');
  },
};
