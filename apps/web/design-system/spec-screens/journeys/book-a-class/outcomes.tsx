import { useTranslations } from 'next-intl';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
import { OPEN_SESSION } from './studio.fixture';
import { ClassPage, ExploreLinks, PrototypeControls, SessionSummary, TextPanel } from './layout';

// The e-mail verification a guest goes through (UC-097).

const RESULTS = ['confirmed', 'pending', 'expired', 'filled'] as const;

export function VerificationSentScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.sent');
  const proto = useTranslations('bookAClass.proto');
  return (
    <ClassPage heading={t('heading')}>
      <TextPanel>
        <p>{t('body')}</p>
        <p>{t('recheck')}</p>
      </TextPanel>
      <PrototypeControls label={proto('label')}>
        {RESULTS.map((result) => (
          <BrandedButton
            key={result}
            variant="secondary"
            data-testid="link-result"
            data-result={result}
          >
            {proto(result)}
          </BrandedButton>
        ))}
      </PrototypeControls>
    </ClassPage>
  );
}

export function ConfirmedScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.outcome');
  return (
    <ClassPage heading={t('confirmedHeading')} status="success">
      <TextPanel>
        <p>{t('confirmedBody')}</p>
      </TextPanel>
      <SessionSummary session={OPEN_SESSION} />
      <ExploreLinks />
    </ClassPage>
  );
}

export function PendingScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.outcome');
  return (
    <ClassPage heading={t('pendingHeading')} status="waiting">
      <TextPanel>
        <p>{t('pendingBody')}</p>
        <p>{t('pendingNext')}</p>
      </TextPanel>
      <SessionSummary session={OPEN_SESSION} />
      <ExploreLinks />
    </ClassPage>
  );
}

export function ExpiredScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.outcome');
  return (
    <ClassPage heading={t('expiredHeading')} status="warning">
      <TextPanel>
        <p>{t('expiredBody')}</p>
      </TextPanel>
      <BrandedButton data-testid="back">{t('backToAgenda')}</BrandedButton>
    </ClassPage>
  );
}

export function FilledScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.outcome');
  return (
    <ClassPage heading={t('filledHeading')} status="warning">
      <TextPanel>
        <p>{t('filledBody')}</p>
      </TextPanel>
      <div className="flex flex-wrap gap-3">
        <BrandedButton variant="secondary" data-testid="back">
          {t('backToAgenda')}
        </BrandedButton>
        <BrandedButton data-testid="sign-in">{t('signInWaitlist')}</BrandedButton>
      </div>
    </ClassPage>
  );
}
