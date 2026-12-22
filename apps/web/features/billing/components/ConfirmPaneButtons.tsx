import Link from 'next/link';
import { Button } from '@/shared/components/ui/button';

interface ConfirmPaneButtonsProps {
  readonly confirmLabel: string;
  // The primary's label while the request runs ("Cancelando…").
  readonly pendingLabel: string;
  readonly backLabel: string;
  readonly backHref: string;
  readonly pending: boolean;
  // A confirm the page itself blocks (the typed slug does not match yet).
  readonly confirmDisabled?: boolean;
  readonly onConfirm: () => void;
  readonly confirmTestId: string;
  readonly backTestId: string;
}

// The two buttons of a billing confirmation pane: the filled red commit action and "Voltar". Desktop and
// mobile each render the controls, so the two copies carry different, static test ids.
export function ConfirmPaneButtons({
  confirmLabel,
  pendingLabel,
  backLabel,
  backHref,
  pending,
  confirmDisabled = false,
  onConfirm,
  confirmTestId,
  backTestId,
}: Readonly<ConfirmPaneButtonsProps>): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="destructive"
        className="w-full"
        disabled={pending || confirmDisabled}
        onClick={onConfirm}
        data-testid={confirmTestId}
      >
        {pending ? pendingLabel : confirmLabel}
      </Button>
      {/* A link cannot be disabled: while the request runs "Voltar" is a disabled button, so the manager
          cannot leave before the answer and miss a failure or the outcome. */}
      {pending ? (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled
          data-testid={backTestId}
        >
          {backLabel}
        </Button>
      ) : (
        <Button asChild variant="outline" className="w-full">
          <Link href={backHref} data-testid={backTestId}>
            {backLabel}
          </Link>
        </Button>
      )}
    </div>
  );
}
