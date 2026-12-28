import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ResourceCreateForm } from '@/features/booking/components/dashboard/resources/ResourceCreateForm';
import { SettingsForm } from '@/features/platform/components/settings/SettingsForm';
import { SettingsActionPane } from '@/features/platform/components/settings/SettingsFormActions';
import { BffStub, type BffRoutes } from '../patterns/bff-stub';
import { STAFF_OPTIONS, TENANT_SETTINGS } from '../patterns/fixtures';
import {
  pickRoomType,
  renameTenantAndSave,
  saveResourceForm,
  typeResourceName,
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

function SettingsPane({
  dirty = false,
  isSubmitting = false,
  feedback = null,
}: {
  readonly dirty?: boolean;
  readonly isSubmitting?: boolean;
  readonly feedback?: Parameters<typeof SettingsActionPane>[0]['feedback'];
}): React.JSX.Element {
  return (
    <form className="max-w-sm" onSubmit={(event) => event.preventDefault()}>
      <p className="mb-3 text-sm text-muted-foreground">
        The pane of a settings form: beside the form on desktop, the fixed bar on mobile.
      </p>
      <SettingsActionPane
        isSubmitting={isSubmitting}
        dirty={dirty}
        onDiscard={() => undefined}
        feedback={feedback}
      />
    </form>
  );
}

export const SettingsClean: Story = { render: () => <SettingsPane /> };
export const SettingsDirty: Story = { render: () => <SettingsPane dirty /> };
export const SettingsSubmitting: Story = { render: () => <SettingsPane dirty isSubmitting /> };
export const SettingsSaved: Story = {
  render: () => (
    <SettingsPane feedback={{ variant: 'success', title: 'Configura\u00e7\u00f5es salvas.' }} />
  ),
};
// The settings were saved and the tenant rename was not: the real settings form says so in the pane
// and carries the reason under the name, which keeps what was typed.
export const SettingsPartialFailure: Story = {
  parameters: { nextjs: { navigation: { pathname: '/dashboard/settings' } } },
  render: () => (
    <BffStub
      routes={{
        'PATCH /tenants/settings': { data: TENANT_SETTINGS },
        'PATCH /tenants': { status: 404, data: { code: 'PLATFORM_TENANT_NOT_FOUND' } },
      }}
    >
      <TopbarFrame>
        <SettingsForm initial={TENANT_SETTINGS} />
      </TopbarFrame>
    </BffStub>
  ),
  play: async ({ canvasElement }) => renameTenantAndSave(canvasElement, 'Lava R\u00e1pido Norte'),
};

export const SettingsError: Story = {
  render: () => (
    <SettingsPane
      dirty
      feedback={{
        variant: 'error',
        title: 'N\u00e3o foi poss\u00edvel salvar as configura\u00e7\u00f5es.',
      }}
    />
  ),
};
