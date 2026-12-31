import { useTranslations } from 'next-intl';
import { AvailabilityCarouselHotsiteView } from '@/features/booking/components/public/AvailabilityCarouselHotsiteView';
import { BrandedCapacityBar } from '@/shared/components/hotsite/branded-capacity-bar';
import { BrandedChoiceChip } from '@/shared/components/hotsite/branded-choice-chip';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { BrandedMutedText } from '@/shared/components/hotsite/branded-muted-text';
import { BrandedPanel } from '@/shared/components/hotsite/branded-panel';
import { brandedSkeletonStyle } from '@/shared/components/hotsite/branded-surface-style';
import {
  AGENDA_PATH,
  DAYS,
  FILTERS,
  FULL_WAITLIST_PATH,
  SELECTED_DATE,
  SESSIONS,
  type ClassSessionFixture,
} from './studio.fixture';
import { ClassPage, TextPanel, useSessionTimes } from './layout';
import { remainingSpots } from './rules';

export type AgendaState = 'ready' | 'loading' | 'empty' | 'error';

const nothing = (): void => undefined;

function SessionCard({ session }: { readonly session: ClassSessionFixture }): React.JSX.Element {
  const t = useTranslations('bookAClass.agenda');
  const times = useSessionTimes(session);
  const remaining = remainingSpots(session);
  const full = remaining === 0;
  return (
    <a
      href={full ? FULL_WAITLIST_PATH : `${AGENDA_PATH}/${session.id}/access`}
      className="block"
      data-testid="class-session"
      data-session={session.id}
    >
      <BrandedPanel className="grid gap-2 p-4">
        <span className="flex items-start justify-between gap-3">
          <span className="grid">
            <span className="text-sm font-medium">{times}</span>
            <span className="font-semibold">{session.name}</span>
          </span>
          {full && <span className="text-sm font-semibold">{t('full')}</span>}
        </span>
        <BrandedMutedText as="span">
          {session.instructor} · {session.room}
        </BrandedMutedText>
        <BrandedCapacityBar
          reserved={session.reserved}
          capacity={session.capacity}
          label={full ? t('joinWaitlist') : t('spotsLeft', { count: remaining })}
        />
      </BrandedPanel>
    </a>
  );
}

function SessionList(): React.JSX.Element {
  const t = useTranslations('bookAClass.agenda');
  return (
    <>
      <fieldset className="flex flex-wrap gap-2 border-0 p-0">
        <legend className="sr-only">{t('filters')}</legend>
        <BrandedChoiceChip selected>{t('all')}</BrandedChoiceChip>
        {FILTERS.map((filter) => (
          <BrandedChoiceChip key={filter}>{filter}</BrandedChoiceChip>
        ))}
      </fieldset>
      {SESSIONS.map((session) => (
        <SessionCard key={session.id} session={session} />
      ))}
    </>
  );
}

function Skeletons(): React.JSX.Element {
  const t = useTranslations('bookAClass.agenda');
  return (
    <output className="grid gap-4" aria-label={t('loading')}>
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="block h-24 animate-pulse motion-reduce:animate-none"
          style={brandedSkeletonStyle}
        />
      ))}
    </output>
  );
}

function AgendaBody({ state }: { readonly state: AgendaState }): React.JSX.Element {
  const t = useTranslations('bookAClass.agenda');
  if (state === 'loading') return <Skeletons />;
  if (state === 'error') {
    return <BrandedFeedbackMessage title={t('error')} onRetry={nothing} retryLabel={t('retry')} />;
  }
  if (state === 'empty') {
    return (
      <TextPanel>
        <p className="font-semibold">{t('emptyTitle')}</p>
        <BrandedMutedText>{t('emptyHint')}</BrandedMutedText>
      </TextPanel>
    );
  }
  return <SessionList />;
}

export function AgendaScreen({ state }: { readonly state: AgendaState }): React.JSX.Element {
  const t = useTranslations('bookAClass.agenda');
  return (
    <ClassPage heading={t('heading')}>
      {state !== 'error' && (
        <section aria-label={t('days')} className="grid grid-cols-[minmax(0,1fr)]">
          <AvailabilityCarouselHotsiteView
            status={state === 'loading' ? 'loading' : 'ready'}
            days={state === 'empty' ? DAYS.map((day) => ({ ...day, available: false })) : DAYS}
            selectedDate={state === 'empty' ? null : SELECTED_DATE}
            onSelectDate={nothing}
            onRetry={nothing}
          />
        </section>
      )}
      <AgendaBody state={state} />
    </ClassPage>
  );
}
