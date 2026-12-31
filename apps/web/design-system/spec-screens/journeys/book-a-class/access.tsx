import { useTranslations } from 'next-intl';
import { ContactInfoFields } from '@/features/booking/components/public/ContactInfoFields';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
import { BrandedChoiceChip } from '@/shared/components/hotsite/branded-choice-chip';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BrandedInput } from '@/shared/components/hotsite/branded-input';
import { GUEST, OPEN_SESSION, SECOND_ATTENDEE } from './studio.fixture';
import { ClassPage, PrototypeControls, SessionSummary, TextPanel } from './layout';
import { canAddAttendee, paymentNoticeKey, remainingSpots } from './rules';

export type GuestFormState = 'ready' | 'invalid' | 'submitting';

const nothing = (): void => undefined;
const EMAIL_ERROR_ID = 'guest-email-error';

function AccessWays({ member }: { readonly member: boolean }): React.JSX.Element {
  const t = useTranslations('bookAClass.access');
  return (
    <fieldset className="grid grid-cols-2 gap-2 border-0 p-0">
      <legend className="sr-only">{t('ways')}</legend>
      <BrandedChoiceChip selected={member} data-testid="way-member">
        {t('member')}
      </BrandedChoiceChip>
      <BrandedChoiceChip selected={!member} data-testid="way-guest">
        {t('guest')}
      </BrandedChoiceChip>
    </fieldset>
  );
}

function Attendees({ names }: { readonly names: readonly string[] }): React.JSX.Element {
  const t = useTranslations('bookAClass.access');
  const remaining = remainingSpots(OPEN_SESSION);
  return (
    <fieldset className="grid gap-2 border-0 p-0">
      <legend className="mb-1 text-sm font-medium">{t('attendees')}</legend>
      {names.map((name, index) => (
        <BrandedInput
          key={name}
          aria-label={t('attendee', { number: index + 1 })}
          defaultValue={name}
          className="w-full px-3 py-2"
        />
      ))}
      {canAddAttendee(names.length, remaining) && (
        <BrandedButton variant="secondary" data-testid="add-attendee">
          {t('addAttendee')}
        </BrandedButton>
      )}
      <p className="text-sm">{t('capacity', { count: remaining })}</p>
    </fieldset>
  );
}

function GuestForm({ state }: { readonly state: GuestFormState }): React.JSX.Element {
  const t = useTranslations('bookAClass.access');
  const invalid = state === 'invalid';
  // The invalid screen is a solo booking, so it also shows the free first class.
  const names = invalid ? [GUEST.name] : [GUEST.name, SECOND_ATTENDEE];
  return (
    <form className="grid gap-4" noValidate>
      <BrandedFeedbackMessage variant="warning" title={t('approval')}>
        {t(paymentNoticeKey(names.length))}
      </BrandedFeedbackMessage>
      <ContactInfoFields
        contactName={GUEST.name}
        contactEmail={invalid ? 'ana@' : GUEST.email}
        contactPhone={GUEST.phone}
        phonePrefix="+55"
        fieldError={invalid ? { field: 'email', message: t('emailInvalid') } : null}
        describedBy={EMAIL_ERROR_ID}
        onContactNameChange={nothing}
        onContactEmailChange={nothing}
        onContactPhoneChange={nothing}
      />
      {invalid && (
        <BrandedFieldFeedback id={EMAIL_ERROR_ID}>{t('emailInvalid')}</BrandedFieldFeedback>
      )}
      <Attendees names={names} />
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="back">
          {t('back')}
        </BrandedButton>
        <BrandedButton data-testid="send-link" disabled={state === 'submitting'}>
          {state === 'submitting' ? t('sending') : t('sendLink')}
        </BrandedButton>
      </div>
    </form>
  );
}

export function GuestAccessScreen({
  state,
}: {
  readonly state: GuestFormState;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.access');
  return (
    <ClassPage heading={t('heading')}>
      <SessionSummary session={OPEN_SESSION} />
      <AccessWays member={false} />
      <GuestForm state={state} />
    </ClassPage>
  );
}

/** `membersOnly` is a service without guest access: no visitor path at all (UC-087 A1). */
export function SignInScreen({
  membersOnly,
}: {
  readonly membersOnly?: boolean;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.access');
  const proto = useTranslations('bookAClass.proto');
  return (
    <ClassPage heading={t('heading')}>
      <SessionSummary session={OPEN_SESSION} />
      {!membersOnly && <AccessWays member />}
      <TextPanel>
        <p>{membersOnly ? t('membersOnlyHint') : t('memberHint')}</p>
      </TextPanel>
      <div className="flex gap-3">
        <BrandedButton variant="secondary" data-testid="back">
          {t('back')}
        </BrandedButton>
        <BrandedButton data-testid="sign-in">{t('signIn')}</BrandedButton>
      </div>
      <PrototypeControls label={proto('accountLabel')}>
        <BrandedButton variant="secondary" data-testid="sign-in-no-contract">
          {proto('noContract')}
        </BrandedButton>
        {!membersOnly && (
          <BrandedButton variant="secondary" data-testid="members-only">
            {proto('membersOnly')}
          </BrandedButton>
        )}
      </PrototypeControls>
    </ClassPage>
  );
}
