import { useTranslations } from 'next-intl';
import type { RefObject } from 'react';
import type { HotsiteBusinessInfoResponse } from '@ikaro/types';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { BRANDED_FIXED_COLOURS } from '@/shared/components/hotsite/branded-fixed-colours';
import { digitsOnly } from '@/shared/utils/digits-only';
import { BotIcon, CloseIcon, SendIcon } from './chatbot-icons';
import type { ChatTurn } from './chatbot-widget-storage';
import { linkifyChatText } from './linkify-chat-text';

// Split out of ChatbotWidget.tsx to keep it under the file-length/function-length caps — the
// open-panel presentation (header, message list, input row, interrupted-state fallback CTA). Pure
// presentational split: all conversation state/handlers stay owned by ChatbotWidget.tsx and are
// passed down as props. Covered by its own ChatbotPanel.spec.tsx in addition to the rendering
// paths ChatbotWidget.spec.tsx already exercises through the parent.

interface FallbackCtaProps {
  readonly business: HotsiteBusinessInfoResponse;
}

// Interrupted-state fallback contact — reuses the manifest's already-resolved business.phone /
// business.socialLinks.whatsapp (docs/HOTSITE_DYNAMIC_ARCHITECTURE § CONTACT's resolution path), never a new field.
// WhatsApp preferred when both are set, matching ContactModule's own display precedent.
function FallbackCta({ business }: FallbackCtaProps): React.JSX.Element | null {
  const t = useTranslations('hotsite');
  const whatsapp = business.socialLinks?.whatsapp;

  if (whatsapp) {
    return (
      <a
        href={`https://wa.me/${digitsOnly(whatsapp)}`}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="chatbot-whatsapp-cta"
        className="self-center rounded-full px-5 py-2.5 text-sm font-semibold text-[oklch(100%_0_0)] no-underline"
        style={{ backgroundColor: BRANDED_FIXED_COLOURS.whatsappGreen }}
      >
        {t('chatbot.whatsappFallbackCta')}
      </a>
    );
  }

  if (business.phone) {
    return (
      <a
        href={`tel:${digitsOnly(business.phone)}`}
        data-testid="chatbot-phone-cta"
        className="self-center rounded-full px-5 py-2.5 text-sm font-semibold no-underline"
        style={{ backgroundColor: 'var(--ba-primary)', color: 'var(--ba-btn-text)' }}
      >
        {t('chatbot.phoneFallbackCta')}
      </a>
    );
  }

  return null;
}

interface ChatbotPanelProps {
  readonly variant: 'bubble' | 'inline';
  readonly accentColor: string;
  readonly accentTextColor: string;
  readonly title: string;
  readonly displayedMessages: ChatTurn[];
  readonly isInterrupted: boolean;
  readonly isSending: boolean;
  readonly business: HotsiteBusinessInfoResponse;
  readonly inputValue: string;
  readonly validationError: string | null;
  readonly bodyRef: RefObject<HTMLDivElement | null>;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onInputChange: (value: string) => void;
  readonly onSend: () => void;
  readonly onClose: () => void;
}

export function ChatbotPanel({
  variant,
  accentColor,
  accentTextColor,
  title,
  displayedMessages,
  isInterrupted,
  isSending,
  business,
  inputValue,
  validationError,
  bodyRef,
  inputRef,
  onInputChange,
  onSend,
  onClose,
}: ChatbotPanelProps): React.JSX.Element {
  const t = useTranslations('hotsite');

  return (
    <div
      className={
        variant === 'bubble'
          ? 'fixed bottom-6 right-6 z-50 flex h-[32rem] max-h-[calc(100vh-3rem)] w-[23rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden shadow-2xl'
          : 'mx-auto flex h-80 w-full max-w-2xl flex-col overflow-hidden border shadow-sm'
      }
      style={{
        backgroundColor: 'var(--ba-background)',
        borderRadius: 'var(--ba-radius)',
        borderColor: variant === 'inline' ? 'var(--ba-secondary)' : undefined,
      }}
      data-testid="chatbot-panel"
    >
      <div
        className="flex items-center gap-2.5 px-5 py-3.5"
        style={{ backgroundColor: accentColor, color: accentTextColor }}
      >
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[oklch(100%_0_0/0.2)]">
          {BotIcon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[0.9375rem] font-bold leading-tight">{title}</div>
        </div>
        {variant === 'bubble' && (
          <button
            type="button"
            onClick={onClose}
            title={t('chatbot.closeButtonLabel')}
            aria-label={t('chatbot.closeButtonLabel')}
            data-testid="chatbot-close-button"
            className="border-none bg-transparent opacity-85"
            style={{ color: accentTextColor }}
          >
            {CloseIcon}
          </button>
        )}
      </div>

      <div
        ref={bodyRef}
        className="flex flex-1 flex-col gap-3 overflow-y-auto p-4"
        style={{ backgroundColor: 'var(--ba-secondary)' }}
      >
        {displayedMessages.map((turn) => (
          <div
            key={turn.id}
            data-testid="chatbot-message"
            data-role={turn.role}
            className={
              turn.role === 'user'
                ? 'max-w-[82%] self-end rounded-[1rem] rounded-br-[0.25rem] px-3.5 py-2.5 text-sm'
                : 'max-w-[82%] self-start rounded-[1rem] rounded-bl-[0.25rem] border px-3.5 py-2.5 text-sm'
            }
            style={
              turn.role === 'user'
                ? { backgroundColor: accentColor, color: accentTextColor }
                : {
                    backgroundColor: 'var(--ba-background)',
                    borderColor: 'var(--ba-secondary)',
                    color: 'var(--ba-text)',
                  }
            }
          >
            {linkifyChatText(turn.content)}
          </div>
        ))}

        {isInterrupted && (
          <>
            <div
              data-testid="chatbot-interrupted-notice"
              className="self-center rounded-[0.75rem] px-4 py-3 text-center text-[0.8125rem]"
              style={{
                backgroundColor: BRANDED_FIXED_COLOURS.interruptedNoticeSurface,
                color: BRANDED_FIXED_COLOURS.interruptedNoticeText,
              }}
            >
              {t('chatbot.interruptedMessage')}
            </div>
            <FallbackCta business={business} />
          </>
        )}
      </div>

      <div className="flex gap-2 border-t p-3" style={{ borderColor: 'var(--ba-secondary)' }}>
        <input
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSend();
          }}
          disabled={isInterrupted || isSending}
          placeholder={
            isInterrupted ? t('chatbot.interruptedInputPlaceholder') : t('chatbot.inputPlaceholder')
          }
          aria-label={t('chatbot.inputPlaceholder')}
          data-testid="chatbot-message-input"
          className="min-w-0 flex-1 rounded-full border px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            borderColor: 'var(--ba-field-border)',
            backgroundColor: 'var(--ba-background)',
            color: 'var(--ba-text)',
          }}
        />
        <button
          type="button"
          onClick={onSend}
          disabled={isInterrupted || isSending || !inputValue.trim()}
          title={t('chatbot.sendButtonLabel')}
          aria-label={t('chatbot.sendButtonLabel')}
          data-testid="chatbot-send-button"
          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-none disabled:cursor-not-allowed disabled:opacity-40"
          style={{ backgroundColor: accentColor, color: accentTextColor }}
        >
          {SendIcon}
        </button>
      </div>
      {validationError && (
        <div className="px-3 pb-3">
          <BrandedFeedbackMessage testId="chatbot-validation-error" title={validationError} />
        </div>
      )}
    </div>
  );
}
