import Link from 'next/link';
import { Button } from '@/shared/components/ui/button';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { MOBILE_ACTION_BAR_CLEARANCE_CLASS } from '@/shells/dashboard/utils/mobile-action-bar';
import {
  hasPaneContent,
  type BillingPaneButton,
  type BillingTabAction,
} from '../model/billing-tab-action';

interface BillingActionPaneProps {
  // The registration of the tab on screen; `null` until it registers (or when it has none).
  readonly action: BillingTabAction | null;
}

function PaneButton({ button }: Readonly<{ button: BillingPaneButton }>): React.JSX.Element {
  const common = {
    variant: button.variant,
    className: 'w-full',
    disabled: button.disabled === true || button.pending === true,
    'data-testid': 'billing-pane-button',
    'data-button': button.key,
  } as const;

  if (button.href !== undefined && button.disabled !== true) {
    return (
      <Button {...common} asChild>
        <Link href={button.href}>{button.label}</Link>
      </Button>
    );
  }
  return (
    <Button {...common} type="button" onClick={button.onClick}>
      {button.label}
    </Button>
  );
}

// Primary, then the secondaries, then (after a rule) the destructive buttons: the order of the
// registration is the order of the pane, the pane only draws the rule.
function PaneButtons({
  buttons,
}: Readonly<{ buttons: readonly BillingPaneButton[] }>): React.JSX.Element {
  const firstDestructive = buttons.findIndex((button) => button.variant === 'destructive-outline');
  return (
    <div className="flex flex-col gap-2">
      {buttons.map((button, index) => (
        <div key={button.key} className="contents">
          {index === firstDestructive && index > 0 && (
            <hr className="my-1 border-gray-200" data-testid="billing-pane-divider" />
          )}
          <PaneButton button={button} />
        </div>
      ))}
    </div>
  );
}

export function BillingActionPane({ action }: BillingActionPaneProps): React.JSX.Element | null {
  const buttons = action?.buttons ?? [];
  const hint = action?.hint ?? null;
  const feedback = action?.feedback ?? null;
  if (!hasPaneContent(action)) return null;

  const content = (
    <>
      {buttons.length > 0 && <PaneButtons buttons={buttons} />}
      {hint !== null && (
        <p className="text-[0.8125rem] text-gray-500" data-testid="billing-pane-hint">
          {hint}
        </p>
      )}
    </>
  );

  return (
    <ActionPane
      actions={content}
      mobileActions={buttons.length > 0 ? content : null}
      feedback={feedback}
      mobileOffsetClassName={MOBILE_ACTION_BAR_CLEARANCE_CLASS}
    />
  );
}
