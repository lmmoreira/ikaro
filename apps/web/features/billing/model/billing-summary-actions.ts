import type { BillingPaneButton } from './billing-tab-action';
import type { BillingTab } from './billing-tabs';
import type { BillingView } from './billing-view-model';

export interface SummaryActionLabels {
  readonly confirmPlan: string;
  readonly viewPlan: string;
  readonly talkToUs: string;
}

interface SummaryActionContext {
  readonly labels: SummaryActionLabels;
  readonly onSelectTab: (tab: BillingTab) => void;
  // `null` hides the link until the owner tenant's slug is configured (S33).
  readonly talkToUsHref: string | null;
}

// The buttons of the Resumo pane, in the one order every state uses (owner decision 2026-12-01,
// `journeys/manager/billing.md` § Action pane pattern): the filled primary, then the outlined
// "Ver plano" and "Falar com a gente". Every action is a button, none is a loose link, and no label
// carries an arrow.
//
// Only the primary this story owns is mounted here: "Confirmar plano" opens the Plano tab. The
// payment buttons (`PAY`, `GENERATE_LINK`, `PREPARING`) are S28's, and S31 adds "Reativar assinatura"
// and the outlined red "Cancelar assinatura" (`view.showCancel`) together with the cancel page they
// open; they register the same way, so no dead or disabled button ships in between.
export function buildSummaryButtons(
  view: BillingView,
  { labels, onSelectTab, talkToUsHref }: SummaryActionContext,
): BillingPaneButton[] {
  // An exempt account has no action at all (UC-117 A7).
  if (view.state === 'EXEMPT') return [];

  const buttons: BillingPaneButton[] = [];
  if (view.primary === 'CONFIRM_PLAN') {
    buttons.push({
      key: 'confirm-plan',
      label: labels.confirmPlan,
      variant: 'default',
      onClick: () => onSelectTab('plano'),
    });
  }
  if (view.showViewPlan) {
    buttons.push({
      key: 'view-plan',
      label: labels.viewPlan,
      variant: 'outline',
      onClick: () => onSelectTab('plano'),
    });
  }
  if (talkToUsHref !== null) {
    buttons.push({
      key: 'talk-to-us',
      label: labels.talkToUs,
      variant: 'outline',
      href: talkToUsHref,
    });
  }
  return buttons;
}
