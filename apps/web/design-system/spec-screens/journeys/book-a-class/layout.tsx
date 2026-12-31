import { Check, Clock, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { BrandedMutedText } from '@/shared/components/hotsite/branded-muted-text';
import {
  BRANDED_FEEDBACK_PALETTE,
  BRANDED_FEEDBACK_SHADOW,
  BRANDED_FEEDBACK_SURFACE,
} from '@/shared/components/hotsite/branded-feedback-palette';
import { BrandedPanel } from '@/shared/components/hotsite/branded-panel';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import {
  AGENDA_PATH,
  SELECTED_DATE,
  STUDIO_INSTAGRAM,
  type ClassSessionFixture,
} from './studio.fixture';
import { remainingSpots } from './rules';

// The layout the unbuilt M24 screens share: composed from the hotsite's own pieces and tokens.

const STATUS = {
  success: { Icon: Check, palette: BRANDED_FEEDBACK_PALETTE.success },
  waiting: { Icon: Clock, palette: BRANDED_FEEDBACK_PALETTE.warning },
  warning: { Icon: TriangleAlert, palette: BRANDED_FEEDBACK_PALETTE.warning },
} as const;

export type ScreenStatus = keyof typeof STATUS;

// The outcome at a glance, above the heading, in the feedback box's fixed colours.
function StatusIcon({ status }: { readonly status: ScreenStatus }): React.JSX.Element {
  const { Icon, palette } = STATUS[status];
  return (
    <span
      data-status={status}
      className="flex size-14 items-center justify-center justify-self-center rounded-full border-2"
      style={{
        backgroundColor: BRANDED_FEEDBACK_SURFACE,
        borderColor: palette.border,
        color: palette.text,
        boxShadow: BRANDED_FEEDBACK_SHADOW,
      }}
    >
      <Icon aria-hidden="true" className="size-6" />
    </span>
  );
}

export function ClassPage({
  heading,
  status,
  children,
}: {
  readonly heading: string;
  readonly status?: ScreenStatus;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <main
      className="min-h-screen"
      style={{ backgroundColor: 'var(--ba-background)', color: 'var(--ba-text)' }}
    >
      <div className="mx-auto grid max-w-xl gap-4 px-4 py-8">
        {status && <StatusIcon status={status} />}
        <h1 className={`text-2xl font-bold${status ? ' text-center' : ''}`}>{heading}</h1>
        {children}
      </div>
    </main>
  );
}

export function useSessionTimes(session: ClassSessionFixture): string {
  const { formatTime } = useFormatting();
  return `${formatTime(new Date(session.startsAt))} – ${formatTime(new Date(session.endsAt))}`;
}

export function SessionSummary({
  session,
  showSpots,
}: {
  readonly session: ClassSessionFixture;
  readonly showSpots?: boolean;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.session');
  const agenda = useTranslations('bookAClass.agenda');
  const { formatCalendarDateLong } = useFormatting();
  const times = useSessionTimes(session);
  return (
    <BrandedPanel label={t('selected')} className="p-4">
      <p className="font-semibold">{session.name}</p>
      <p>
        {formatCalendarDateLong(new Date(`${SELECTED_DATE}T00:00:00Z`))} · {times}
      </p>
      <BrandedMutedText>
        {t('with', { room: session.room, instructor: session.instructor })}
      </BrandedMutedText>
      {showSpots && (
        <BrandedMutedText>
          {agenda('spotsLeft', { count: remainingSpots(session) })}
        </BrandedMutedText>
      )}
    </BrandedPanel>
  );
}

export function TextPanel({
  label,
  children,
}: {
  readonly label?: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <BrandedPanel label={label} className="grid gap-2 p-4">
      {children}
    </BrandedPanel>
  );
}

// A choice the product makes by itself (a session, a token, a threshold), offered to the reviewer.
export function PrototypeControls({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <fieldset className="grid gap-2 border border-dashed p-3">
      <legend className="px-1 text-sm">{label}</legend>
      {children}
    </fieldset>
  );
}

const LINK_CLASS = 'block border px-4 py-3 text-sm font-medium';
const LINK_STYLE: React.CSSProperties = {
  borderColor: 'var(--ba-secondary)',
  borderRadius: 'var(--ba-radius)',
  color: 'var(--ba-text)',
};

export function PageLink({
  href,
  children,
}: {
  readonly href: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <a href={href} className={LINK_CLASS} style={LINK_STYLE}>
      {children}
    </a>
  );
}

export function ExploreLinks({ member }: { readonly member?: boolean }): React.JSX.Element {
  const t = useTranslations('bookAClass.explore');
  return (
    <nav aria-label={t('label')} className="grid gap-2">
      {member && (
        <PageLink href="../../../journeys/customer/prototypes/minha-conta/08-turmas-lista.html">
          {t('myClasses')}
        </PageLink>
      )}
      <PageLink href={AGENDA_PATH}>{t('agenda')}</PageLink>
      <PageLink href={STUDIO_INSTAGRAM}>Instagram</PageLink>
    </nav>
  );
}
