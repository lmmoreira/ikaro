import { useTranslations } from 'next-intl';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { MEMBER, OPEN_SESSION } from './studio.fixture';
import { ClassPage, ExploreLinks, PrototypeControls, SessionSummary, TextPanel } from './layout';

// The logged-in ways in: with a contract (UC-086) and pay-per-class (UC-087). Neither verifies an
// e-mail.

export function MemberAccessScreen({
  contract,
}: {
  readonly contract: boolean;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.member');
  const access = useTranslations('bookAClass.access');
  const proto = useTranslations('bookAClass.proto');
  return (
    <ClassPage heading={access('heading')}>
      <TextPanel>
        <p className="font-semibold">{MEMBER.name}</p>
        <p>{t('contacts', { email: MEMBER.email, phone: MEMBER.phone })}</p>
      </TextPanel>
      <BrandedFeedbackMessage
        variant={contract ? 'success' : 'warning'}
        title={contract ? t('contract') : t('noContract')}
      >
        {contract ? undefined : t('payPerClass')}
      </BrandedFeedbackMessage>
      <SessionSummary session={OPEN_SESSION} showSpots />
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="back">
          {access('back')}
        </BrandedButton>
        <BrandedButton data-testid="confirm">
          {contract ? t('confirm') : t('request')}
        </BrandedButton>
      </div>
      <PrototypeControls label={proto('submitLabel')}>
        <BrandedButton variant="secondary" data-testid="session-filled">
          {proto('filled')}
        </BrandedButton>
      </PrototypeControls>
      {!contract && (
        <PrototypeControls label={proto('thresholdLabel')}>
          <BrandedButton variant="secondary" data-testid="below-threshold">
            {proto('belowThreshold')}
          </BrandedButton>
        </PrototypeControls>
      )}
    </ClassPage>
  );
}

export function RequestReceivedScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.member');
  return (
    <ClassPage heading={t('receivedHeading')} status="waiting">
      <TextPanel>
        <p>{t('receivedBody')}</p>
      </TextPanel>
      <SessionSummary session={OPEN_SESSION} />
      <ExploreLinks member />
    </ClassPage>
  );
}

export function MemberConfirmedScreen({
  contract,
}: {
  readonly contract?: boolean;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.member');
  return (
    <ClassPage heading={t('confirmedHeading')} status="success">
      <TextPanel>
        <p>{contract ? t('contractConfirmedBody') : t('confirmedBody')}</p>
      </TextPanel>
      <SessionSummary session={OPEN_SESSION} />
      <ExploreLinks member />
    </ClassPage>
  );
}

// The last seat went while a logged-in customer was confirming: the waitlist takes over
// (UC-086 A1, UC-087 A2).
export function MemberSessionFilledScreen({
  contract,
}: {
  readonly contract?: boolean;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.member');
  const access = useTranslations('bookAClass.access');
  return (
    <ClassPage heading={t('filledHeading')} status="warning">
      <TextPanel>
        <p>{t('filledBody')}</p>
      </TextPanel>
      <BrandedFeedbackMessage
        variant={contract ? 'success' : 'warning'}
        title={contract ? t('contract') : t('noContract')}
      >
        {contract ? undefined : t('payPerClass')}
      </BrandedFeedbackMessage>
      <SessionSummary session={OPEN_SESSION} />
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="back">
          {access('back')}
        </BrandedButton>
        <BrandedButton data-testid="join">{t('joinWaitlist')}</BrandedButton>
      </div>
    </ClassPage>
  );
}

// No contract and no pay-per-class on this service (UC-087 A1).
export function ContractRequiredScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.member');
  const access = useTranslations('bookAClass.access');
  return (
    <ClassPage heading={access('heading')}>
      <BrandedFeedbackMessage variant="warning" title={t('noContract')}>
        {t('contractRequired')}
      </BrandedFeedbackMessage>
      <SessionSummary session={OPEN_SESSION} />
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="back">
          {access('back')}
        </BrandedButton>
      </div>
    </ClassPage>
  );
}
