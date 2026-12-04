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
}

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
  // A payment-link answer asked for the billing address: the pane offers the Dados tab.
  readonly offerIdentity: boolean;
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
        onClick: () => onSelectTab('plano'),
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
          onClick: () => onSelectTab('dados'),
        };
      }
      // The charge has no link at the provider yet: there is nothing to open, and no call is made.
      return { key: 'preparing', label: labels.preparing, variant: 'default', disabled: true };
    default:
      return null;
  }
}

// The buttons of the Resumo pane, in the one order every state uses (owner decision 2026-12-01,
// `journeys/manager/billing.md` § Action pane pattern): the filled primary, then the outlined
// secondaries. Every action is a button, none is a loose link, and no label carries an arrow. There is
// no "Ver plano": the Plano tab is one click away in the tab bar (owner decision 2026-12-03).
//
// S31 adds "Reativar assinatura" and the outlined red "Cancelar assinatura" (`view.showCancel`) together
// with the cancel page they open; they register the same way, so no dead or disabled button ships in
// between.
export function buildSummaryButtons(
  view: BillingView,
  ctx: SummaryActionContext,
): BillingPaneButton[] {
  // An exempt account has no action at all (UC-117 A7).
  if (view.state === 'EXEMPT') return [];

  const buttons: BillingPaneButton[] = [];
  const primary = primaryButton(view, ctx);
  if (primary !== null) buttons.push(primary);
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
      onClick: () => ctx.onSelectTab('dados'),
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

export type SummaryHintKey = PaymentPrimary | 'PENDING';

// The line under the pane buttons (the prototypes' hint). A payment waiting for its confirmation has no
// button and says so; the other payment buttons say where they lead.
export function summaryHintKey(view: BillingView): SummaryHintKey | null {
  if (view.state === 'EXEMPT') return null;
  if (view.primary === 'PAY' || view.primary === 'GENERATE_LINK' || view.primary === 'RETRY') {
    return view.primary;
  }
  return view.paymentPending && view.primary === null ? 'PENDING' : null;
}
