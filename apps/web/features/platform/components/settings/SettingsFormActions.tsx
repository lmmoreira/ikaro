'use client';

import { useTranslations } from 'next-intl';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { MOBILE_ACTION_BAR_CLEARANCE_CLASS } from '@/shells/dashboard/utils/mobile-action-bar';

interface SettingsFormActionsProps {
  readonly isSubmitting: boolean;
  // The form differs from the last saved values: only then is there something to discard.
  readonly dirty: boolean;
  readonly onDiscard: () => void;
  readonly feedback: FeedbackModel | null;
}

// The actions of the settings form: the sticky desktop pane and the fixed mobile bar, with the
// form-level error or success under the buttons (TD57-S09). "Salvar configurações" is always
// there and "Descartar alterações" resets the form in place, disabled while nothing is edited
// (docs/ENGINEERING_RULES_FRONTEND.md § Form actions and unsaved changes). There is no leave
// button, so the shared `FormActionPane` does not fit; this composes `ActionPane` directly.
export function SettingsActionPane({
  isSubmitting,
  dirty,
  onDiscard,
  feedback,
}: SettingsFormActionsProps): React.JSX.Element {
  const t = useTranslations('dashboard.settingsPage');
  const commonT = useTranslations('common');
  const submitLabel = isSubmitting ? commonT('loading') : t('submit');
  // Both buttons follow the same rule: nothing to save or discard while the form equals the saved
  // values, and neither while a save is under way.
  const actionsDisabled = !dirty || isSubmitting;

  return (
    <ActionPane
      actions={
        <div className="flex flex-col gap-2">
          <Button
            type="submit"
            data-testid="settings-submit-desktop"
            className="w-full"
            disabled={actionsDisabled}
          >
            {submitLabel}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="settings-discard-desktop"
            className="w-full"
            disabled={actionsDisabled}
            onClick={onDiscard}
          >
            {t('discard')}
          </Button>
        </div>
      }
      mobileActions={
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            data-testid="settings-discard-mobile"
            className="min-w-40 flex-1"
            disabled={actionsDisabled}
            onClick={onDiscard}
          >
            {t('discard')}
          </Button>
          <Button
            type="submit"
            data-testid="settings-submit-mobile"
            className="min-w-40 flex-1"
            disabled={actionsDisabled}
          >
            {submitLabel}
          </Button>
        </div>
      }
      mobileOffsetClassName={MOBILE_ACTION_BAR_CLEARANCE_CLASS}
      feedback={feedback}
    />
  );
}
