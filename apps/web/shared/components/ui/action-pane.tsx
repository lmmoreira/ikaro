import { Card, CardContent } from '@/shared/components/ui/card';
import { FeedbackMessage, type FeedbackModel } from '@/shared/components/ui/feedback-message';
import { cn } from '@/shared/utils/cn';

const DEFAULT_FEEDBACK_TEST_ID = 'form-feedback';

interface ActionPaneProps {
  readonly actions: React.ReactNode;
  // A block shown above the buttons' card on desktop only (the new-booking steps' running summary).
  readonly desktopTop?: React.ReactNode;
  readonly mobileActions?: React.ReactNode;
  readonly feedback?: FeedbackModel | null;
  readonly mobileOffsetClassName?: string;
}

function PaneFeedback({
  feedback,
  testId,
}: Readonly<{ feedback: FeedbackModel; testId: string }>): React.JSX.Element {
  return (
    <FeedbackMessage
      variant={feedback.variant}
      title={feedback.title}
      hint={feedback.hint}
      onRetry={feedback.onRetry}
      retryLabel={feedback.retryLabel}
      testId={testId}
    >
      {feedback.body}
    </FeedbackMessage>
  );
}

// The fixed bar at the foot of a small screen. `ActionPane` uses it for its buttons; a screen whose
// controls are not an action pane's (the visual hotsite editor's "view live / publish") uses it alone,
// so there is one bar, not one per screen.
export function MobileActionBar({
  children,
  offsetClassName = 'bottom-0',
  className,
  testId,
}: Readonly<{
  children: React.ReactNode;
  offsetClassName?: string;
  className?: string;
  testId?: string;
}>): React.JSX.Element {
  return (
    <div
      data-testid={testId}
      data-mobile-action-bar=""
      className={cn(
        'fixed inset-x-0 z-20 flex flex-col gap-2 border-t border-border bg-background p-4 pb-[calc(0.875rem+env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(0,0,0,0.06)] lg:hidden',
        offsetClassName,
        className,
      )}
    >
      {children}
    </div>
  );
}

export function ActionPane({
  actions,
  desktopTop,
  mobileActions,
  feedback = null,
  mobileOffsetClassName = 'bottom-0',
}: ActionPaneProps): React.JSX.Element {
  const barActions = mobileActions === undefined ? actions : mobileActions;
  const feedbackTestId = feedback?.testId ?? DEFAULT_FEEDBACK_TEST_ID;

  return (
    <>
      <aside data-testid="action-pane-desktop" className="hidden lg:block lg:sticky lg:top-6">
        {desktopTop != null && <div className="mb-4">{desktopTop}</div>}
        {actions != null && (
          <Card>
            <CardContent className="space-y-4 p-4">{actions}</CardContent>
          </Card>
        )}
        {feedback && (
          <div className="mt-3">
            <PaneFeedback feedback={feedback} testId={feedbackTestId} />
          </div>
        )}
      </aside>

      {barActions && (
        <MobileActionBar testId="action-pane-mobile" offsetClassName={mobileOffsetClassName}>
          {feedback && (
            <div className="max-h-[6.5rem] overflow-y-auto">
              <PaneFeedback feedback={feedback} testId={`${feedbackTestId}-mobile`} />
            </div>
          )}
          {barActions}
        </MobileActionBar>
      )}
    </>
  );
}
