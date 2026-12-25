import { cn } from '@/shared/utils/cn';

// Static page content that tells the reader something about the state of the page (a trial that is
// ending, a payment waiting for confirmation, an account without charges). It has no ARIA role on
// purpose: it is not a live region, so a screen reader reads it with the page and is not interrupted.
// An error or a save result is a `FeedbackMessage`, which carries its own role.
export type NoticeVariant = 'info' | 'warning' | 'neutral';

const VARIANT_CLASS: Record<NoticeVariant, string> = {
  info: 'border-blue-200 bg-blue-50 text-blue-900',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  neutral: 'border-gray-200 bg-surface-panel text-gray-800',
};

interface NoticeProps {
  readonly variant?: NoticeVariant;
  readonly title?: string;
  readonly children?: React.ReactNode;
  readonly testId?: string;
  readonly className?: string;
}

export function Notice({
  variant = 'info',
  title,
  children,
  testId,
  className,
}: NoticeProps): React.JSX.Element {
  return (
    <div
      data-testid={testId}
      data-variant={variant}
      className={cn(
        'flex flex-col gap-1 rounded-lg border px-4 py-3.5 text-sm',
        VARIANT_CLASS[variant],
        className,
      )}
    >
      {title && <p className="font-bold">{title}</p>}
      {children && <div className="space-y-1">{children}</div>}
    </div>
  );
}
