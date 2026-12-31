import { useTranslations } from 'next-intl';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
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
        <p>{contract ? t('contract') : t('noContract')}</p>
        {!contract && <p>{t('payPerClass')}</p>}
      </TextPanel>
      <SessionSummary session={OPEN_SESSION} />
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="back">
          {access('back')}
        </BrandedButton>
        <BrandedButton data-testid="confirm">
          {contract ? t('confirm') : t('request')}
        </BrandedButton>
      </div>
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
    <ClassPage heading={t('receivedHeading')}>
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
    <ClassPage heading={t('confirmedHeading')}>
      <TextPanel>
        <p>{contract ? t('contractConfirmedBody') : t('confirmedBody')}</p>
      </TextPanel>
      <SessionSummary session={OPEN_SESSION} />
      <ExploreLinks member />
    </ClassPage>
  );
}
