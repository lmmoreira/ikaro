import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { FormActionPane } from '@/shared/components/ui/form-action-pane';
import { entry } from './form-action-pane.entry';

const withFrame: Decorator = (Story) => (
  <form
    data-catalog-frame=""
    className="p-4 lg:grid lg:grid-cols-[1fr_20rem] lg:gap-4"
    onSubmit={(event) => event.preventDefault()}
  >
    <div data-catalog-filler="" className="mb-4 text-sm text-muted-foreground">
      Campos do formulário
    </div>
    <Story />
  </form>
);

const meta: Meta<typeof FormActionPane> = {
  title: 'Components/Form action pane',
  component: FormActionPane,
  parameters: { catalog: entry, layout: 'fullscreen' },
  args: {
    submitLabel: 'Salvar',
    cancelLabel: 'Cancelar',
    cancelHref: '/dashboard/resources',
    desktopSaveTestId: 'save-desktop',
    mobileSaveTestId: 'save-mobile',
    isSubmitting: false,
    feedback: null,
  },
  decorators: [withFrame],
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Submitting: Story = { args: { isSubmitting: true, submitLabel: 'Salvando…' } };

export const WithErrorFeedback: Story = {
  args: {
    feedback: {
      variant: 'error',
      title: 'Não foi possível salvar',
      body: 'Informe o nome do recurso.',
    },
  },
};

export const WithUnsavedChangesGuard: Story = {
  args: { onCancelClick: (event) => event.preventDefault() },
};
