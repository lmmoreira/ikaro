'use client';

import { useTranslations } from 'next-intl';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Card, CardContent } from '@/shared/components/ui/card';
import { Button } from '@/shared/components/ui/button';
import { MOBILE_ACTION_BAR_CLEARANCE_CLASS } from '@/shells/dashboard/utils/mobile-action-bar';

interface ModuleConfigShellProps {
  readonly onBack: () => void;
  readonly onApply: () => void;
  readonly onPreview: () => void;
  // Why Apply is refused right now; when set, Apply is disabled and the pane shows it.
  readonly applyBlockedMessage?: string | null;
  readonly children: React.ReactNode;
}

// Replicates 01d-module-config-hero.html's drill-down chrome (content-left/sticky-aside-right on
// desktop, fixed mobile action bar) using the same grid/aside/fixed-bar Tailwind pattern
// HotsiteEditor.tsx already established for its own tabs+publish layout — not a new visual
// language, just the same shell reused one level deeper for a single module's config. The back
// arrow + title live in the shared dashboard Topbar (HotsiteEditor pushes an onBackOverride +
// pageTitleOverride into topbar-status-context), matching where every other dashboard drill-down
// screen puts its back navigation — not duplicated here.
//
// The discard confirmation is not drawn here: the editor renders one `ModuleConfigDiscardDialog`
// beside this screen and its preview, since the topbar back arrow and a shell exit open it too.
export function ModuleConfigShell({
  onBack,
  onApply,
  onPreview,
  applyBlockedMessage,
  children,
}: ModuleConfigShellProps): React.JSX.Element {
  const t = useTranslations('dashboard.hotsitePage.layout.configShell');
  const tRoot = useTranslations('dashboard.hotsitePage');
  const applyBlocked = Boolean(applyBlockedMessage);

  return (
    <div className="space-y-4 pb-28 lg:space-y-6 lg:pb-0">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <Card>
          <CardContent className="p-5 lg:p-6">
            <p className="mb-4 text-sm text-gray-500" data-testid="module-config-draft-note">
              {t('description')}
            </p>
            {children}
          </CardContent>
        </Card>

        <ActionPane
          mobileOffsetClassName={MOBILE_ACTION_BAR_CLEARANCE_CLASS}
          feedback={
            applyBlockedMessage
              ? {
                  variant: 'error',
                  title: applyBlockedMessage,
                  testId: 'module-config-apply-blocked',
                }
              : null
          }
          actions={
            <>
              <Button
                type="button"
                className="w-full"
                onClick={onApply}
                disabled={applyBlocked}
                data-testid="module-config-apply-desktop"
              >
                {t('applyLabel')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={onPreview}
                data-testid="module-config-preview-desktop"
              >
                {tRoot('preview')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={onBack}
                data-testid="module-config-cancel-desktop"
              >
                {t('cancelLabel')}
              </Button>
            </>
          }
          mobileActions={
            <div className="flex gap-3">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={onBack}
                data-testid="module-config-cancel-mobile"
              >
                {t('cancelLabel')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={onPreview}
                data-testid="module-config-preview-mobile"
              >
                {tRoot('preview')}
              </Button>
              <Button
                type="button"
                className="flex-1"
                onClick={onApply}
                disabled={applyBlocked}
                data-testid="module-config-apply-mobile"
              >
                {t('applyLabel')}
              </Button>
            </div>
          }
        />
      </div>
    </div>
  );
}
