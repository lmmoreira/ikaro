import type { BillingPaneButton } from './billing-tab-action';
import type { BillingTab } from './billing-tabs';
import type { BillingPrimaryKind, BillingView } from './billing-view-model';

export interface SummaryActionLabels {
  readonly confirmPlan: string;
  readonly talkToUs: string;
  readonly pay: string;
  readonly generateLink: string;
  readonly retry: string;
  readonly preparing: string;
  readonly refresh: string;
  readonly identity: string;
  readonly reactivate: string;
  readonly cancel: string;
  readonly discard: string;
}

// The cancel confirmation page (M26-S31), reached only from the Resumo's "Cancelar assinatura" button.
export const BILLING_CANCEL_HREF = '/dashboard/billing/cancel';

// The discard confirmation page (M27-S20, UC-141), reached only from the Resumo's "Descartar este teste".
export const BILLING_DISCARD_HREF = '/dashboard/billing/discard';

interface SummaryActionContext {
  readonly labels: SummaryActionLabels;
  readonly onSelectTab: (tab: BillingTab) => void;
  // `null` hides the link until the owner tenant's slug is configured (S33).
  readonly talkToUsHref: string | null;
  // Opens the hosted payment page of the open charge ("Pagar agora", "Gerar novo link" and "Tentar
  // pagar novamente" are the same call, UC-119 A1); `pending` while that call runs.
  readonly onPay: () => void;
  readonly payPending: boolean;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
  // A payment-link or reactivate answer asked for the billing address: the pane offers the Dados tab.
  readonly offerIdentity: boolean;
  // "Reativar assinatura" (UC-134); `pending` while the reactivate call, or the payment-link call it
  // chains, runs.
  readonly onReactivate: () => void;
  readonly reactivatePending: boolean;
}

type PaymentPrimary = Extract<BillingPrimaryKind, 'PAY' | 'GENERATE_LINK' | 'RETRY'>;

const PAYMENT_BUTTON: Readonly<
  Record<PaymentPrimary, { key: string; label: keyof SummaryActionLabels }>
> = {
  PAY: { key: 'pay', label: 'pay' },
  GENERATE_LINK: { key: 'generate-link', label: 'generateLink' },
  RETRY: { key: 'retry', label: 'retry' },
};

function primaryButton(view: BillingView, ctx: SummaryActionContext): BillingPaneButton | null {
  const { labels, onSelectTab, onPay, payPending } = ctx;
  switch (view.primary) {
    case 'CONFIRM_PLAN':
      return {
        key: 'confirm-plan',
        label: labels.confirmPlan,
        variant: 'default',
        onClick: () => onSelectTab('plan'),
      };
    case 'PAY':
    case 'GENERATE_LINK':
    case 'RETRY': {
      const { key, label } = PAYMENT_BUTTON[view.primary];
      return { key, label: labels[label], variant: 'default', onClick: onPay, pending: payPending };
    }
    case 'PREPARING':
      // No link because the billing address is missing: the way forward is the Dados tab, not a wait.
      if (view.linkNeedsAddress) {
        return {
          key: 'identity',
          label: labels.identity,
          variant: 'default',
          onClick: () => onSelectTab('details'),
        };
      }
      // The charge has no link at the provider yet: there is nothing to open, and no call is made.
      return { key: 'preparing', label: labels.preparing, variant: 'default', disabled: true };
    case 'REACTIVATE':
      // A scheduled cancel (undo) or a canceled suspension (the one-month recovery charge): one label
      // for the one endpoint (UC-134). The click is the hook's, which then opens the hosted page.
      return {
        key: 'reactivate',
        label: labels.reactivate,
        variant: 'default',
        onClick: ctx.onReactivate,
        pending: ctx.reactivatePending,
      };
    default:
      return null;
  }
}

// The outlined secondaries, in their one order: "Atualizar agora", the Dados tab after a refusal that
// asked for the address, "Falar com a gente".
function secondaryButtons(view: BillingView, ctx: SummaryActionContext): BillingPaneButton[] {
  const buttons: BillingPaneButton[] = [];
  if (view.showRefresh) {
    buttons.push({
      key: 'refresh',
      label: ctx.labels.refresh,
      variant: 'outline',
      onClick: ctx.onRefresh,
      pending: ctx.refreshing,
    });
  }
  if (ctx.offerIdentity && !view.linkNeedsAddress) {
    buttons.push({
      key: 'identity',
      label: ctx.labels.identity,
      variant: 'outline',
      onClick: () => ctx.onSelectTab('details'),
    });
  }
  if (ctx.talkToUsHref !== null) {
    buttons.push({
      key: 'talk-to-us',
      label: ctx.labels.talkToUs,
      variant: 'outline',
      href: ctx.talkToUsHref,
    });
  }
  return buttons;
}

// The buttons of the Resumo pane, in the one order every state uses (owner decision 2026-12-01,
// `journeys/manager/billing.md` § Action pane pattern): the filled primary, then the outlined
// secondaries, then the one destructive button. Every action is a button, none is a loose link, and no
// label carries an arrow. There is no "Ver plano": the Plano tab is one click away in the tab bar (owner
// decision 2026-12-03).
//
// "Reativar assinatura" is the filled primary of a scheduled cancel (while its date is ahead) and of a
// canceled suspension; the outlined red "Cancelar assinatura" (`view.showCancel`) opens the cancel page:
// the pane draws a rule above it, and the summary decides whether a cancel is possible. "Descartar este
// teste" (`view.showDiscard`, only a never-paid tenant the backend says can be discarded) is the second
// destructive button, after the cancel.
export function buildSummaryButtons(
  view: BillingView,
  ctx: SummaryActionContext,
): BillingPaneButton[] {
  // An exempt account has no action at all (UC-117 A7).
  if (view.state === 'EXEMPT') return [];

  const primary = primaryButton(view, ctx);
  const cancel: BillingPaneButton[] = view.showCancel
    ? [
        {
          key: 'cancel',
          label: ctx.labels.cancel,
          variant: 'destructive-outline',
          href: BILLING_CANCEL_HREF,
        },
      ]
    : [];
  const discard: BillingPaneButton[] = view.showDiscard
    ? [
        {
          key: 'discard',
          label: ctx.labels.discard,
          variant: 'destructive-outline',
          href: BILLING_DISCARD_HREF,
        },
      ]
    : [];
  return [
    ...(primary === null ? [] : [primary]),
    ...secondaryButtons(view, ctx),
    ...cancel,
    ...discard,
  ];
}
