import { useTranslations } from 'next-intl';
import { BrandedMutedText } from '@/shared/components/hotsite/branded-muted-text';
import { BrandedPanel } from '@/shared/components/hotsite/branded-panel';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { AGENDA_PATH, SELECTED_DATE, type ClassSessionFixture } from './studio.fixture';

// The layout the unbuilt M24 screens share: composed from the hotsite's own pieces and tokens.

export function ClassPage({
  heading,
  children,
}: {
  readonly heading: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <main
      className="min-h-screen"
      style={{ backgroundColor: 'var(--ba-background)', color: 'var(--ba-text)' }}
    >
      <div className="mx-auto grid max-w-xl gap-4 px-4 py-8">
        <h1 className="text-2xl font-bold">{heading}</h1>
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
}: {
  readonly session: ClassSessionFixture;
}): React.JSX.Element {
  const t = useTranslations('bookAClass.session');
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
      <PageLink href="04-business-profile.html">{t('studio')}</PageLink>
    </nav>
  );
}
