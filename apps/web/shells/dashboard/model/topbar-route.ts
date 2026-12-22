import { useTranslations } from 'next-intl';
import { isBillingCancelRoute, isBillingDiscardRoute } from './billing-route';
import { matchPlatformRoute } from './platform-route';
import { isBookingCreateRoute, matchBookingDetailRoute } from './booking-route';
import { isResourceCreateRoute, matchResourceRoute } from './resource-route';
import {
  isRecurringScheduleCreateRoute,
  matchRecurringScheduleRoute,
} from './recurring-schedule-route';
import { matchSchedulingExceptionRescheduleRoute } from './scheduling-exception-route';
import { isServiceCreateRoute, matchServiceRoute } from './service-route';
import { isTeamInviteRoute, matchTeamRoute } from './team-route';

// Split out of Topbar.tsx to keep it under the file-length cap — pure pathname-to-title/back-link
// resolution, no JSX or component state, so it belongs alongside this shell's other
// route-matching model files rather than in the component file itself.

export const PAGE_TITLE_KEYS: ReadonlyArray<[string, string]> = [
  ['/dashboard/bookings', 'nav.bookings'],
  ['/dashboard/schedule', 'nav.schedule'],
  ['/dashboard/services', 'nav.services'],
  ['/dashboard/loyalty', 'nav.loyalty'],
  ['/dashboard/leads', 'nav.leads'],
  ['/dashboard/team', 'nav.team'],
  ['/dashboard/settings', 'nav.settings'],
  ['/dashboard/hotsite', 'nav.hotsite'],
  ['/dashboard/resources', 'nav.resources'],
  ['/dashboard/scheduling-exceptions', 'nav.schedulingExceptions'],
  ['/dashboard/billing', 'nav.billing'],
  ['/dashboard/platform/accounts', 'nav.platformAccounts'],
  ['/dashboard/platform/prices', 'nav.platformPrices'],
];

export interface TopbarRouteState {
  readonly pageTitle: string;
  readonly backHref: string | null;
  readonly backLabel: string;
}

interface TopbarRouteContext {
  readonly pathname: string;
  readonly commonBackLabel: string;
  readonly dashboardT: ReturnType<typeof useTranslations>;
  readonly servicesT: ReturnType<typeof useTranslations>;
  readonly teamT: ReturnType<typeof useTranslations>;
  readonly bookingT: ReturnType<typeof useTranslations>;
  readonly newBookingT: ReturnType<typeof useTranslations>;
  readonly resourcesT: ReturnType<typeof useTranslations>;
  readonly schedulingExceptionsT: ReturnType<typeof useTranslations>;
  readonly recurringApprovalT: ReturnType<typeof useTranslations>;
  readonly newRecurringT: ReturnType<typeof useTranslations>;
  readonly returnTo: string | null;
}

interface TitleAndBackLink {
  readonly pageTitle: string;
  readonly backHref: string | null;
  readonly backLabel: string;
}

function resolveBookingSheetTitle(
  action: NonNullable<ReturnType<typeof matchBookingDetailRoute>>['action'],
  bookingT: TopbarRouteContext['bookingT'],
): string {
  if (action === 'complete') return bookingT('completeSheetTitle');
  if (action === 'reschedule') return bookingT('rescheduleSheetTitle');
  return bookingT('title');
}

function resolveBookingTitleAndBackLink(
  ctx: TopbarRouteContext,
  bookingRouteMatch: NonNullable<ReturnType<typeof matchBookingDetailRoute>>,
): TitleAndBackLink {
  const { commonBackLabel, bookingT, returnTo } = ctx;
  const pageTitle = resolveBookingSheetTitle(bookingRouteMatch.action, bookingT);
  const backHref =
    returnTo ??
    (bookingRouteMatch.action === null
      ? '/dashboard/bookings'
      : `/dashboard/bookings/${bookingRouteMatch.bookingId}`);
  return { pageTitle, backHref, backLabel: commonBackLabel };
}

function resolveBookingCreateTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink | null {
  if (!isBookingCreateRoute(ctx.pathname)) return null;
  return {
    pageTitle: ctx.newBookingT('pageTitle'),
    backHref: '/dashboard/bookings',
    backLabel: ctx.dashboardT('nav.bookings'),
  };
}

function resolveServiceTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink | null {
  const { pathname, commonBackLabel, servicesT } = ctx;
  const serviceRouteMatch = matchServiceRoute(pathname);

  if (serviceRouteMatch?.action === 'edit') {
    return {
      pageTitle: servicesT('editPageTitle'),
      backHref: '/dashboard/services',
      backLabel: ctx.dashboardT('nav.services'),
    };
  }
  if (serviceRouteMatch?.action === 'deactivate') {
    return {
      pageTitle: servicesT('deactivatePageTitle'),
      backHref: `/dashboard/services/${serviceRouteMatch.serviceId}/edit`,
      backLabel: servicesT('editPageTitle'),
    };
  }
  if (isServiceCreateRoute(pathname)) {
    return {
      pageTitle: servicesT('createPageTitle'),
      backHref: '/dashboard/services',
      backLabel: commonBackLabel,
    };
  }
  return null;
}

function resolveTeamTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink | null {
  const { pathname, dashboardT, teamT } = ctx;
  const teamRouteMatch = matchTeamRoute(pathname);

  if (isTeamInviteRoute(pathname)) {
    return {
      pageTitle: teamT('invite'),
      backHref: '/dashboard/team',
      backLabel: dashboardT('nav.team'),
    };
  }
  if (teamRouteMatch?.action === 'deactivate') {
    return {
      pageTitle: teamT('deactivateMemberPageTitle'),
      backHref: '/dashboard/team',
      backLabel: dashboardT('nav.team'),
    };
  }
  return null;
}

// Unlike services (edit lives at /:id/edit, its own dedicated title), a resource's edit route
// is the bare /:id — ResourceEditForm.tsx already overrides the topbar title with the loaded
// resource's own name once it arrives (setPageTitleOverride), same pattern as
// StaffDetailPage/BookingDetailPage. This resolver's editPageTitle only covers the brief window
// before that override lands (was falling back all the way to the generic default title before
// this — M21-S04 live review, 2026-09-02).
function resolveResourceTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink | null {
  const { pathname, dashboardT, resourcesT } = ctx;

  if (isResourceCreateRoute(pathname)) {
    return {
      pageTitle: resourcesT('createPageTitle'),
      backHref: '/dashboard/resources',
      backLabel: ctx.commonBackLabel,
    };
  }

  const resourceRouteMatch = matchResourceRoute(pathname);
  if (resourceRouteMatch?.action === 'edit') {
    return {
      pageTitle: resourcesT('editPageTitle'),
      backHref: '/dashboard/resources',
      backLabel: dashboardT('nav.resources'),
    };
  }
  if (resourceRouteMatch?.action === 'deactivate') {
    return {
      pageTitle: resourcesT('deactivatePageTitle'),
      backHref: '/dashboard/resources',
      backLabel: dashboardT('nav.resources'),
    };
  }
  return null;
}

// The reschedule drill-down of a "Reservas a resolver" entry; the list itself is a top-level page
// (title from PAGE_TITLE_KEYS, no back link).
function resolveSchedulingExceptionTitleAndBackLink(
  ctx: TopbarRouteContext,
): TitleAndBackLink | null {
  if (!matchSchedulingExceptionRescheduleRoute(ctx.pathname)) return null;
  return {
    pageTitle: ctx.schedulingExceptionsT('rescheduleTitle'),
    backHref: '/dashboard/scheduling-exceptions',
    backLabel: ctx.schedulingExceptionsT('rescheduleBack'),
  };
}

// The staff pattern page of a new recurring reservation (UC-070, M23-S19): a drill-down of the
// Agenda too. Resolved before the PAGE_TITLE_KEYS prefix fallback, which would title it "Agendamentos".
function resolveRecurringScheduleCreateTitleAndBackLink(
  ctx: TopbarRouteContext,
): TitleAndBackLink | null {
  if (!isRecurringScheduleCreateRoute(ctx.pathname)) return null;
  return {
    pageTitle: ctx.newRecurringT('title'),
    backHref: '/dashboard/bookings',
    backLabel: ctx.dashboardT('nav.bookings'),
  };
}

// The approval screen of a recurring-schedule request (M23-S13): a drill-down of the Agenda. It must
// resolve before the PAGE_TITLE_KEYS prefix fallback, which would title it as plain "Agendamentos".
function resolveRecurringScheduleTitleAndBackLink(
  ctx: TopbarRouteContext,
): TitleAndBackLink | null {
  if (!matchRecurringScheduleRoute(ctx.pathname)) return null;
  return {
    pageTitle: ctx.recurringApprovalT('pageTitle'),
    backHref: '/dashboard/bookings',
    backLabel: ctx.dashboardT('nav.bookings'),
  };
}

// The cancel confirmation of the subscription (M26-S31) and the discard confirmation of a never-paid
// tenant (M27-S20): drill-downs of the billing page. The billing page itself is a top-level page (title
// from PAGE_TITLE_KEYS, no back link).
function resolveBillingTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink | null {
  const confirmation = [
    [isBillingCancelRoute, 'billing.cancel.pageTitle'],
    [isBillingDiscardRoute, 'billing.discard.pageTitle'],
  ] as const;
  const match = confirmation.find(([matches]) => matches(ctx.pathname));
  if (match === undefined) return null;
  return {
    pageTitle: ctx.dashboardT(match[1]),
    backHref: '/dashboard/billing',
    backLabel: ctx.dashboardT('nav.billing'),
  };
}

// The pages of "Somente Ikaro" that act on one account or price, or build a change (M26-S42): drill-downs
// of the two lists, which are top-level pages (title from PAGE_TITLE_KEYS, no back link).
function resolvePlatformTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink | null {
  const match = matchPlatformRoute(ctx.pathname);
  if (match?.kind === 'accountAction') {
    return {
      pageTitle: ctx.dashboardT(`platform.accounts.${match.action}.pageTitle`),
      backHref: '/dashboard/platform/accounts',
      backLabel: ctx.dashboardT('nav.platformAccounts'),
    };
  }
  if (match?.kind === 'priceAction') {
    return {
      pageTitle: ctx.dashboardT(`platform.prices.${match.action}.pageTitle`),
      backHref: '/dashboard/platform/prices',
      backLabel: ctx.dashboardT('nav.platformPrices'),
    };
  }
  return null;
}

function resolveSectionTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink | null {
  return (
    resolveRecurringScheduleTitleAndBackLink(ctx) ??
    resolveRecurringScheduleCreateTitleAndBackLink(ctx) ??
    resolveBookingCreateTitleAndBackLink(ctx) ??
    resolveServiceTitleAndBackLink(ctx) ??
    resolveTeamTitleAndBackLink(ctx) ??
    resolveResourceTitleAndBackLink(ctx) ??
    resolveSchedulingExceptionTitleAndBackLink(ctx) ??
    resolveBillingTitleAndBackLink(ctx) ??
    resolvePlatformTitleAndBackLink(ctx)
  );
}

function resolveTitleAndBackLink(ctx: TopbarRouteContext): TitleAndBackLink {
  const { pathname, commonBackLabel, dashboardT } = ctx;
  const bookingRouteMatch = matchBookingDetailRoute(pathname);
  if (bookingRouteMatch) return resolveBookingTitleAndBackLink(ctx, bookingRouteMatch);

  const sectionResult = resolveSectionTitleAndBackLink(ctx);
  if (sectionResult) return sectionResult;

  const pageTitleKey = PAGE_TITLE_KEYS.find(([path]) => pathname.startsWith(path))?.[1];
  return {
    pageTitle: pageTitleKey ? dashboardT(pageTitleKey) : dashboardT('topbar.defaultTitle'),
    backHref: null,
    backLabel: commonBackLabel,
  };
}

export function resolveTopbarRouteState(ctx: TopbarRouteContext): TopbarRouteState {
  const { returnTo } = ctx;
  const { pageTitle, backHref, backLabel } = resolveTitleAndBackLink(ctx);

  return {
    pageTitle,
    backHref: backHref ?? returnTo,
    backLabel,
  };
}
