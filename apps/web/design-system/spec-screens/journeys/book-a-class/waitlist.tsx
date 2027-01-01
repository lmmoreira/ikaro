import { useTranslations } from 'next-intl';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { FULL_SESSION, OFFER_PATH, type ClassSessionFixture } from './studio.fixture';
import { ClassPage, PageLink, PrototypeControls, SessionSummary, TextPanel } from './layout';

// The waitlist is one seat of an authenticated customer (UC-090).

export function WaitlistJoinedScreen({
  session = FULL_SESSION,
  canRejoin,
}: {
  readonly session?: ClassSessionFixture;
  /** Offers the second attempt of UC-090 A1, drawn for the full session only. */
  readonly canRejoin?: boolean;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.waitlist');
  const proto = useTranslations('bookAClass.proto');
  return (
    <ClassPage heading={t('joinedHeading')} status="waiting">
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
      {canRejoin && (
        <PrototypeControls label={proto('rejoinLabel')}>
          <BrandedButton variant="secondary" data-testid="join-again">
            {proto('joinAgain')}
          </BrandedButton>
        </PrototypeControls>
      )}
    </ClassPage>
  );
}

export function WaitlistDuplicateScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.waitlist');
  return (
    <ClassPage heading={t('duplicateHeading')}>
      <BrandedFeedbackMessage variant="warning" title={t('duplicateTitle')}>
        {t('duplicateBody')}
      </BrandedFeedbackMessage>
      <SessionSummary session={FULL_SESSION} />
      <TextPanel>
        <p>{t('position')}</p>
      </TextPanel>
      <PageLink href="03-waitlist.html">{t('seeEntry')}</PageLink>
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
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="other-classes">
          {t('others')}
        </BrandedButton>
        <BrandedButton data-testid="sign-in">{t('signIn')}</BrandedButton>
      </div>
    </ClassPage>
  );
}

// The one access the waitlist entry will use, confirmed before joining (UC-090 step 1).
export function WaitlistConfirmScreen({
  contract,
  session = FULL_SESSION,
}: {
  readonly contract: boolean;
  readonly session?: ClassSessionFixture;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.waitlist');
  const member = useTranslations('bookAClass.member');
  const proto = useTranslations('bookAClass.proto');
  return (
    <ClassPage heading={t('confirmHeading')}>
      <SessionSummary session={session} />
      <BrandedFeedbackMessage
        variant={contract ? 'success' : 'warning'}
        title={contract ? member('contract') : member('noContract')}
      >
        {contract ? undefined : t('payPerClass')}
      </BrandedFeedbackMessage>
      <TextPanel>
        <p>{t('oneSeat')}</p>
        <p>{t('noHold')}</p>
      </TextPanel>
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="other-classes">
          {t('others')}
        </BrandedButton>
        <BrandedButton data-testid="join">{member('joinWaitlist')}</BrandedButton>
      </div>
      {contract && (
        <PrototypeControls label={proto('accountLabel')}>
          <BrandedButton variant="secondary" data-testid="without-contract">
            {proto('noContract')}
          </BrandedButton>
          <BrandedButton variant="secondary" data-testid="without-any">
            {proto('noAccess')}
          </BrandedButton>
        </PrototypeControls>
      )}
    </ClassPage>
  );
}

// Neither a contract nor pay-per-class: there is no waitlist to join (UC-090 A2).
export function WaitlistUnavailableScreen({
  session = FULL_SESSION,
}: {
  readonly session?: ClassSessionFixture;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.waitlist');
  const member = useTranslations('bookAClass.member');
  return (
    <ClassPage heading={t('duplicateHeading')}>
      <BrandedFeedbackMessage variant="warning" title={member('noContract')}>
        {member('contractRequired')}
      </BrandedFeedbackMessage>
      <SessionSummary session={session} />
      <BrandedButton data-testid="other-classes">{t('others')}</BrandedButton>
    </ClassPage>
  );
}
