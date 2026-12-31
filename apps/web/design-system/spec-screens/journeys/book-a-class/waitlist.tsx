import { useTranslations } from 'next-intl';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { FULL_SESSION, OFFER_PATH, type ClassSessionFixture } from './studio.fixture';
import { ClassPage, PageLink, SessionSummary, TextPanel } from './layout';

// The waitlist is one seat of an authenticated customer (UC-090).

export function WaitlistJoinedScreen({
  session = FULL_SESSION,
}: {
  readonly session?: ClassSessionFixture;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.waitlist');
  return (
    <ClassPage heading={t('joinedHeading')}>
      <TextPanel>
        <p>{t('joinedBody')}</p>
      </TextPanel>
      <SessionSummary session={session} />
      <TextPanel label={t('seatLabel')}>
        <p>{t('seat')}</p>
        <p>{t('position')}</p>
        <p>{t('oneSeat')}</p>
      </TextPanel>
      <TextPanel label={t('offerLabel')}>
        <p>{t('offerBody')}</p>
      </TextPanel>
      <PageLink href={OFFER_PATH}>{t('seeOffer')}</PageLink>
      <BrandedButton data-testid="other-classes">{t('others')}</BrandedButton>
    </ClassPage>
  );
}

export function WaitlistDuplicateScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.waitlist');
  return (
    <ClassPage heading={t('duplicateHeading')}>
      <BrandedFeedbackMessage title={t('duplicateTitle')}>
        {t('duplicateBody')}
      </BrandedFeedbackMessage>
      <SessionSummary session={FULL_SESSION} />
      <TextPanel>
        <p>{t('position')}</p>
      </TextPanel>
      <PageLink href={OFFER_PATH}>{t('seeOffer')}</PageLink>
      <BrandedButton data-testid="other-classes">{t('others')}</BrandedButton>
    </ClassPage>
  );
}

export function WaitlistLoginScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.waitlist');
  return (
    <ClassPage heading={t('loginHeading')}>
      <SessionSummary session={FULL_SESSION} />
      <TextPanel>
        <p>{t('loginBody')}</p>
        <p>{t('oneSeat')}</p>
      </TextPanel>
      <BrandedButton data-testid="sign-in">{t('signIn')}</BrandedButton>
      <BrandedButton variant="secondary" data-testid="other-classes">
        {t('others')}
      </BrandedButton>
    </ClassPage>
  );
}
