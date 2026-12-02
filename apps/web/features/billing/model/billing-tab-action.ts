import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { BILLING_TABS, type BillingTab } from './billing-tabs';

// The page-level action pane of the billing page (UC-117): one sticky aside on desktop and one
// stacked bar on mobile, with ONE filled primary that changes per tab. Each tab owns its data and
// its mutation and only *registers* a descriptor with the host (`useBillingTabActions`), the way the
// service editor does (`service-tab-action.ts`). It is a billing-local copy on purpose: it is the
// second one, and the repo promotes at three (`docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model).

// A button of the pane. A button either acts (`onClick`) or opens a page (`href`, drawn as a button:
// every action of the pane is a button, never a loose text link). Registrars list them in the order
// they are drawn: the filled primary, the outlined secondaries, then the red outlined destructives.
export interface BillingPaneButton {
  readonly key: string;
  readonly label: string;
  readonly variant: 'default' | 'outline' | 'destructive-outline';
  readonly onClick?: () => void;
  readonly href?: string;
  readonly disabled?: boolean;
  readonly pending?: boolean;
}

export interface BillingTabAction {
  readonly buttons: readonly BillingPaneButton[];
  // A line under the buttons (the prototype's "Esta aba é só leitura.").
  readonly hint: string | null;
  // The save or action result shown in the pane.
  readonly feedback: FeedbackModel | null;
  // Unsaved changes: the tab label shows the amber dot.
  readonly dirty: boolean;
}

export type BillingTabActionChange = (action: BillingTabAction | null) => void;

// Whether a registration draws anything: buttons, a hint or a feedback message. An exempt account
// registers an empty one, and the pane (and the room kept for its mobile bar) is skipped for it.
export function hasPaneContent(action: BillingTabAction | null | undefined): boolean {
  if (!action) return false;
  return action.buttons.length > 0 || action.hint !== null || action.feedback !== null;
}

type TabActions = Readonly<Partial<Record<BillingTab, BillingTabAction | null>>>;

export interface BillingTabActionsHost {
  readonly actions: TabActions;
  // One stable callback per tab, so a tab's effect never re-registers because the host re-rendered.
  readonly changeHandlers: Readonly<Record<BillingTab, BillingTabActionChange>>;
  readonly dirtyTabs: ReadonlySet<BillingTab>;
}

export function useBillingTabActions(): BillingTabActionsHost {
  const [actions, setActions] = useState<TabActions>({});

  const changeHandlers = useMemo(() => {
    const make =
      (tab: BillingTab): BillingTabActionChange =>
      (action) =>
        setActions((previous) =>
          previous[tab] === action ? previous : { ...previous, [tab]: action },
        );
    return Object.fromEntries(BILLING_TABS.map((tab) => [tab, make(tab)])) as Record<
      BillingTab,
      BillingTabActionChange
    >;
  }, []);

  const dirtyTabs = useMemo(
    () => new Set(BILLING_TABS.filter((tab) => actions[tab]?.dirty === true)),
    [actions],
  );

  return { actions, changeHandlers, dirtyTabs };
}

// Called by a tab. `action` must be memoized by the caller: a new object every render would register
// on every render. The registration is removed when the tab unmounts.
export function useRegisterTabAction(
  onActionChange: BillingTabActionChange,
  action: BillingTabAction | null,
): void {
  useEffect(() => {
    onActionChange(action);
  }, [onActionChange, action]);

  const clear = useCallback(() => onActionChange(null), [onActionChange]);
  useEffect(() => clear, [clear]);
}
