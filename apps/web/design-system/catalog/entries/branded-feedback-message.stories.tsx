import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-feedback-message.entry';

const meta = {
  title: 'Components/Branded feedback message',
  component: BrandedFeedbackMessage,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedFeedbackMessage>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-md gap-4">
      <BrandedFeedbackMessage title="Não foi possível agendar">
        O horário escolhido acabou de ser ocupado.
      </BrandedFeedbackMessage>
      <BrandedFeedbackMessage variant="success" title="Agendamento enviado">
        Você receberá a confirmação por e-mail.
      </BrandedFeedbackMessage>
      <BrandedFeedbackMessage variant="warning" title="Turma quase lotada">
        Resta apenas uma vaga.
      </BrandedFeedbackMessage>
      <BrandedFeedbackMessage
        title="Falha ao carregar"
        hint="Verifique sua conexão e tente de novo."
        onRetry={() => undefined}
        retryLabel="Tentar novamente"
      />
    </div>
  );
}

const ErrorStory: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedFeedbackMessage title="Não foi possível agendar">
          O horário escolhido acabou de ser ocupado.
        </BrandedFeedbackMessage>
      </div>
    </BrandedFrame>
  ),
};

// Exported as `Error` (the story id `…--error`); the local name does not shadow the global.
export { ErrorStory as Error };

export const Success: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedFeedbackMessage variant="success" title="Agendamento enviado">
          Você receberá a confirmação por e-mail.
        </BrandedFeedbackMessage>
      </div>
    </BrandedFrame>
  ),
};

export const Warning: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedFeedbackMessage variant="warning" title="Turma quase lotada">
          Resta apenas uma vaga.
        </BrandedFeedbackMessage>
      </div>
    </BrandedFrame>
  ),
};

export const WithDetailAndHint: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedFeedbackMessage title="Dados incompletos" hint="Revise os campos destacados.">
          Alguns campos obrigatórios estão vazios.
        </BrandedFeedbackMessage>
      </div>
    </BrandedFrame>
  ),
};

export const WithRetry: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedFeedbackMessage
          title="Falha ao carregar"
          hint="Verifique sua conexão e tente de novo."
          onRetry={() => undefined}
          retryLabel="Tentar novamente"
        />
      </div>
    </BrandedFrame>
  ),
};

export const FocusedOnMount: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedFeedbackMessage variant="success" title="Cadastro concluído" focusOnMount>
          Já pode fazer seu primeiro agendamento.
        </BrandedFeedbackMessage>
      </div>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
