import { useRef } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ChatbotModuleData, HotsiteBusinessInfoResponse } from '@ikaro/types';
import { ChatbotPanel } from '@/shells/hotsite/components/ChatbotPanel';
import { ChatbotWidget } from '@/shells/hotsite/components/ChatbotWidget';
import type { ChatTurn } from '@/shells/hotsite/components/chatbot-widget-storage';
import { BrandedFrame, presetStories } from '../branding';
import { StubbedChatbotStatus } from '../hotsite-stubs';
import { entry } from './chatbot.entry';

const meta = {
  title: 'Components/Chatbot',
  component: ChatbotPanel,
  parameters: { catalog: entry },
} satisfies Meta<typeof ChatbotPanel>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const BUSINESS: HotsiteBusinessInfoResponse = {
  phone: '(11) 3333-0000',
  email: 'oi@lavarapido.example',
  address: null,
  socialLinks: { whatsapp: '(11) 99999-0000', instagram: null, facebook: null },
};

const BUSINESS_PHONE_ONLY: HotsiteBusinessInfoResponse = { ...BUSINESS, socialLinks: null };

const WELCOME: ChatTurn = {
  id: 'welcome',
  role: 'assistant',
  content: 'Olá! Como posso ajudar?',
};

const CONVERSATION: ChatTurn[] = [
  WELCOME,
  { id: 'q1', role: 'user', content: 'Quanto custa a lavagem completa?' },
  {
    id: 'a1',
    role: 'assistant',
    content:
      'A lavagem completa custa R$ 80. Veja todos os serviços em https://lavarapido.example/servicos e agende quando quiser.',
  },
];

interface PanelProps {
  readonly messages?: ChatTurn[];
  readonly isSending?: boolean;
  readonly isInterrupted?: boolean;
  readonly inputValue?: string;
  readonly validationError?: string | null;
  readonly business?: HotsiteBusinessInfoResponse;
  readonly accentColor?: string;
}

// The panel, set inline: the bubble variant is fixed to the corner of the screen, which a story
// shows through the launcher.
function Panel({
  messages = [WELCOME],
  isSending = false,
  isInterrupted = false,
  inputValue = '',
  validationError = null,
  business = BUSINESS,
  accentColor = 'var(--ba-primary)',
}: PanelProps): React.JSX.Element {
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <ChatbotPanel
      variant="inline"
      accentColor={accentColor}
      accentTextColor={
        accentColor === 'var(--ba-secondary)' ? 'var(--ba-secondary-text)' : 'var(--ba-btn-text)'
      }
      title="Assistente Lava Rápido — Assistente IA"
      displayedMessages={messages}
      isInterrupted={isInterrupted}
      isSending={isSending}
      business={business}
      inputValue={inputValue}
      validationError={validationError}
      bodyRef={bodyRef}
      inputRef={inputRef}
      onInputChange={() => undefined}
      onSend={() => undefined}
      onClose={() => undefined}
    />
  );
}

const WIDGET_DATA: ChatbotModuleData = { variant: 'bubble', accentColor: 'primary' };

function AllStates(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Panel />
      <Panel messages={CONVERSATION} />
      <Panel messages={CONVERSATION.slice(0, 2)} isSending inputValue="" />
      <Panel messages={CONVERSATION} isInterrupted accentColor="var(--ba-secondary)" />
    </div>
  );
}

function framed(content: React.ReactNode): { render: () => React.JSX.Element } {
  return {
    render: () => <BrandedFrame>{content}</BrandedFrame>,
  };
}

export const Idle: Story = framed(<Panel />);

export const WithLinkedReply: Story = framed(<Panel messages={CONVERSATION} />);

export const Sending: Story = framed(<Panel messages={CONVERSATION.slice(0, 2)} isSending />);

export const InterruptedWithWhatsapp: Story = framed(
  <Panel messages={CONVERSATION} isInterrupted />,
);

export const InterruptedWithPhone: Story = framed(
  <Panel messages={CONVERSATION} isInterrupted business={BUSINESS_PHONE_ONLY} />,
);

export const MessageTooLong: Story = framed(
  <Panel
    messages={CONVERSATION}
    inputValue="Uma mensagem longa demais"
    validationError="Mensagem muito longa. Tente algo mais curto."
  />,
);

export const SecondaryAccent: Story = framed(<Panel accentColor="var(--ba-secondary)" />);

// The launcher appears once the status check answers "available", so it cannot be captured by a
// static render: gallery only. The caption keeps the story non-empty while the check is in flight.
export const ClosedLauncher: Story = {
  parameters: { catalogHtml: false },
  render: () => (
    <BrandedFrame>
      <p className="text-sm">O botão do assistente fica no canto inferior direito da página.</p>
      <StubbedChatbotStatus>
        <ChatbotWidget
          data={WIDGET_DATA}
          slug="lava-rapido"
          business={BUSINESS}
          tenantName="Lava Rápido"
        />
      </StubbedChatbotStatus>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
