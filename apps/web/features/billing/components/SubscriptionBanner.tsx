'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { Notice } from '@/shared/components/ui/notice';
import { useBannerDismissal } from '../hooks/useBannerDismissal';
import { useBillingBannerSummary } from '../hooks/useBillingBannerSummary';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useNow } from '../hooks/useNow';
import type { BillingFormatters } from '../model/billing-format';
import { resolveBanner, type BannerView } from '../model/banner-state';

type Translate = ReturnType<typeof useTranslations>;

interface BannerCopy {
  readonly title: string;
  readonly body: string | null;
}

// The words of one banner. Every kind is a case here and a row of `resolveBanner`; there is no
// component per state.
function bannerCopy(banner: BannerView, f: BillingFormatters, t: Translate): BannerCopy {
  const days = banner.daysLeft ?? 0;
  const amount = banner.amountMinor === null ? '' : f.money(banner.amountMinor);
  const instant = (value: string | null): string => (value === null ? '' : f.instant(value));
  const calendarDay = (value: string | null): string => (value === null ? '' : f.day(value));
  const countdown = t('countdown', { days });

  switch (banner.kind) {
    case 'PAST_DUE': {
      const suspendsAt = instant(banner.suspendsAt);
      const withCharge = banner.amountMinor !== null && banner.dueDate !== null;
      return {
        title: t('pastDueTitle'),
        body: withCharge
          ? t('pastDue', { amount, dueDate: calendarDay(banner.dueDate), suspendsAt, days })
          : t('pastDueNoCharge', { suspendsAt, days }),
      };
    }
    case 'ADDRESS_REQUIRED':
      return {
        title: t('addressRequiredTitle'),
        body: t('addressRequired', { date: instant(banner.trialEndsAt) }),
      };
    case 'TRIAL_ENDED':
      return { title: t('trialEndedTitle'), body: t('trialEnded', { amount }) };
    case 'PLAN_UNCONFIRMED':
      return {
        title: countdown,
        body: t('planUnconfirmed', { date: instant(banner.trialEndsAt) }),
      };
    case 'TRIAL_PLAN_CONFIRMED':
      return {
        title: `${t('planConfirmedTitle')} ${countdown}`,
        body: t('planConfirmed', { amount, date: calendarDay(banner.invoiceIssuesAt) }),
      };
    case 'TRIAL_INVOICE_OPEN':
      return {
        title: countdown,
        body: t('invoiceOpen', { amount, date: calendarDay(banner.dueDate) }),
      };
    case 'TRIAL_COUNTDOWN':
      return { title: countdown, body: null };
  }
}

interface BannerNoticeProps {
  readonly banner: BannerView;
  readonly f: BillingFormatters;
  readonly onDismiss: () => void;
}

// The one renderer: a `Notice` with its action below the text, and the dismiss button composed
// around it. The dismiss is not in the primitive until a second feature needs one.
function BannerNotice({ banner, f, onDismiss }: BannerNoticeProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.banner');
  const { title, body } = bannerCopy(banner, f, t);

  return (
    <div className="relative mb-4" data-testid="subscription-banner" data-kind={banner.kind}>
      <Notice
        variant={banner.tone}
        title={title}
        className="pr-12"
        testId="subscription-banner-notice"
      >
        {body !== null && <p>{body}</p>}
        {banner.lastDays && <p>{t('lastDays')}</p>}
        {banner.action && (
          <div className="pt-1">
            <Button asChild size="sm">
              <Link href={banner.action.href} data-testid="subscription-banner-action">
                {t(`actions.${banner.action.label}`)}
              </Link>
            </Button>
          </div>
        )}
      </Notice>
      <Button
        type="button"
        variant="ghost-muted"
        size="icon-sm"
        className="absolute right-2 top-2"
        aria-label={t('dismiss')}
        data-testid="subscription-banner-dismiss"
        onClick={onDismiss}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

interface SummaryBannerProps {
  readonly summary: BillingSummaryReadyResponse;
  readonly returnFocusRef: React.RefObject<HTMLElement | null>;
}

function SummaryBanner({ summary, returnFocusRef }: SummaryBannerProps): React.JSX.Element | null {
  const f = useBillingFormatters(summary.currency, summary.timezone);
  const now = useNow();
  const { isDismissed, dismiss } = useBannerDismissal();
  const banner = resolveBanner(summary, now, f);
  if (banner === null || isDismissed(banner.kind)) return null;

  // Removing the focused button would drop a keyboard user's place: after a dismissal they land on
  // the page content. A banner that goes away by itself moves nothing.
  const onDismiss = (): void => {
    dismiss(banner.kind);
    returnFocusRef.current?.focus();
  };
  return <BannerNotice banner={banner} f={f} onDismiss={onDismiss} />;
}

interface SubscriptionBannerProps {
  // Where focus goes after the manager hides the banner: the shell's `<main>`.
  readonly returnFocusRef: React.RefObject<HTMLElement | null>;
}

// The manager's trial, past-due and address banner (UC-130): one at a time, above the page content
// of every dashboard section but the billing section's own (the shell decides where it mounts). It
// fails silent: no answer yet, a failed first read or a tenant with no subscription row yet draw
// nothing, and a failed refresh keeps the answer already held.
export function SubscriptionBanner({
  returnFocusRef,
}: SubscriptionBannerProps): React.JSX.Element | null {
  const { data } = useBillingBannerSummary();
  if (!data || data.provisioning) return null;
  return <SummaryBanner summary={data} returnFocusRef={returnFocusRef} />;
}
