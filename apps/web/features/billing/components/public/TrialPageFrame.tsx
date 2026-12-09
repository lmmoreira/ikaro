'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

// The page chrome of every `/ikaro-trial` screen (UC-127): a slim header with the owner brand and the
// "Entrar" link, and one 42rem content column, so every step and state has the same width. It paints
// `--ba-background` itself: `applyBranding()` never paints an actual background, so a full-page
// component that does not would show the browser's default white on a dark tenant
// (docs/ENGINEERING_RULES_FRONTEND.md § Hotsite full-page components).

const DASHBOARD_LOGIN_HREF = '/dashboard/login';

interface TrialPageFrameProps {
  readonly brandName: string;
  // The owner tenant's hotsite home: the brand name links to it.
  readonly homeHref: string;
  readonly children: React.ReactNode;
}

export function TrialPageFrame({
  brandName,
  homeHref,
  children,
}: TrialPageFrameProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.header');
  return (
    <div
      className="min-h-screen"
      style={{ backgroundColor: 'var(--ba-background)', color: 'var(--ba-text)' }}
    >
      <header
        className="flex items-center justify-between px-6 py-3"
        style={{ borderBottom: '1px solid var(--ba-secondary)' }}
      >
        <Link href={homeHref} className="flex items-center gap-2.5 font-bold no-underline">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center text-sm"
            style={{
              backgroundColor: 'var(--ba-btn-bg)',
              color: 'var(--ba-btn-text)',
              borderRadius: 'var(--ba-radius)',
            }}
          >
            {brandName.slice(0, 1).toUpperCase()}
          </span>
          <span data-testid="trial-brand-name">{brandName}</span>
        </Link>
        <a
          href={DASHBOARD_LOGIN_HREF}
          data-testid="trial-sign-in"
          className="text-sm font-medium no-underline"
          style={{ color: 'var(--ba-primary)' }}
        >
          {t('signIn')}
        </a>
      </header>
      <main className="mx-auto max-w-2xl px-6 pb-16 pt-10" data-testid="trial-page">
        {children}
      </main>
    </div>
  );
}

const BUTTON_BASE =
  'flex min-h-12 max-w-72 flex-1 basis-56 cursor-pointer items-center justify-center border-2 px-6 py-3 text-center font-semibold no-underline transition-opacity hover:opacity-90 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 disabled:cursor-not-allowed disabled:opacity-50';

const PRIMARY_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--ba-btn-bg)',
  color: 'var(--ba-btn-text)',
  borderColor: 'var(--ba-btn-border)',
  borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
};

const SECONDARY_STYLE: React.CSSProperties = {
  backgroundColor: 'transparent',
  color: 'var(--ba-text)',
  borderColor: 'var(--ba-field-border)',
  borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
};

interface TrialButtonProps {
  readonly variant?: 'primary' | 'secondary';
  readonly children: React.ReactNode;
  readonly testId?: string;
  readonly disabled?: boolean;
  // A navigation: a same-app path renders a `next/link`, anything else a plain anchor.
  readonly href?: string;
  readonly external?: boolean;
  readonly onClick?: () => void;
  readonly type?: 'button' | 'submit';
}

// A button or a link drawn as one: every action of the flow looks and measures the same.
export function TrialButton({
  variant = 'primary',
  children,
  testId,
  disabled,
  href,
  external,
  onClick,
  type = 'button',
}: TrialButtonProps): React.JSX.Element {
  const style = variant === 'primary' ? PRIMARY_STYLE : SECONDARY_STYLE;
  if (href === undefined) {
    return (
      <button
        type={type}
        data-testid={testId}
        disabled={disabled}
        onClick={onClick}
        className={BUTTON_BASE}
        style={style}
      >
        {children}
      </button>
    );
  }
  if (external) {
    return (
      <a href={href} data-testid={testId} className={BUTTON_BASE} style={style}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} data-testid={testId} className={BUTTON_BASE} style={style}>
      {children}
    </Link>
  );
}

// The buttons of a screen: centred, side by side, one size.
export function TrialActionRow({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <div className="mt-6 flex flex-wrap items-stretch justify-center gap-3">{children}</div>;
}
