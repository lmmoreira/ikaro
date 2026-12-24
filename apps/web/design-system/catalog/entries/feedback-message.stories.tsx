import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { entry } from './feedback-message.entry';

const meta = {
  title: 'Components/Feedback message',
  component: FeedbackMessage,
  parameters: { catalog: entry },
} satisfies Meta<typeof FeedbackMessage>;

export default meta;
type Story = StoryObj<typeof meta>;

const ErrorStory: Story = {
  args: {
    variant: 'error',
    title: 'Não foi possível salvar',
    children: 'Informe o nome do serviço.',
  },
};

// Exported as `Error` so the story id stays `components-feedback-message--error`; a local named
// `Error` would shadow the global.
export { ErrorStory as Error };

export const Success: Story = {
  args: { variant: 'success', title: 'Alterações salvas', children: 'O serviço foi atualizado.' },
};

export const ErrorWithHintAndRetry: Story = {
  args: {
    variant: 'error',
    title: 'Não foi possível carregar a agenda',
    children: 'A conexão foi interrompida.',
    hint: 'Verifique sua internet e tente de novo.',
    retryLabel: 'Tentar novamente',
    onRetry: () => undefined,
  },
};

export const ErrorInline: Story = {
  args: { variant: 'error', title: 'Não foi possível reativar', size: 'inline' },
};

export const SuccessInline: Story = {
  args: { variant: 'success', title: 'Reativado', size: 'inline' },
};

export const FocusedOnMount: Story = {
  args: { variant: 'error', title: 'Corrija os campos destacados', focusOnMount: true },
};
