'use client';

import { useTranslations } from 'next-intl';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import type { LegalText } from '../../legal/terms-texts';
import { TrialActionRow, TrialButton, TrialPageFrame } from './TrialPageFrame';

interface LegalTextPageProps {
  readonly brandName: string;
  readonly homeHref: string;
  readonly text: LegalText;
}

// `/ikaro-trial/termos` and `/ikaro-trial/privacidade` (UC-127 A5): the hosted legal text of the
// version the signup shows. The text is the registry's (pt-BR, whatever the owner tenant's language),
// the chrome around it is the page's own copy. A provisional text carries a banner saying so.
export function LegalTextPage({
  brandName,
  homeHref,
  text,
}: LegalTextPageProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.legal');
  return (
    <TrialPageFrame brandName={brandName} homeHref={homeHref}>
      <h1 className="mb-4 text-2xl font-bold" data-testid="legal-title">
        {text.title}
      </h1>
      {text.placeholder && (
        <div className="mb-6">
          <BrandedFeedbackMessage testId="legal-placeholder" title={t('placeholderTitle')}>
            {t('placeholderBody')}
          </BrandedFeedbackMessage>
        </div>
      )}
      {text.sections.map((section) => (
        <section key={section.heading} className="mb-5">
          <h2 className="mb-1.5 text-lg font-bold">{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="mb-2 leading-relaxed">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
      <TrialActionRow>
        <TrialButton testId="legal-back" variant="secondary" href="/ikaro-trial/entrar">
          {t('back')}
        </TrialButton>
      </TrialActionRow>
    </TrialPageFrame>
  );
}
