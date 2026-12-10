'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import type { HotsiteAdminContentResponse, HotsiteModuleType } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { DiscardChangesDialog } from '@/shared/components/DiscardChangesDialog';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { LayoutTab } from './LayoutTab';
import { MODULE_CONFIG_PANELS } from './hotsite-editor-lazy-panels';
import { useLockedModulePanel } from './locked-module-panels-context';
import { useApplyBlockedMessage } from './useApplyBlockedMessage';
import type { ModuleBuffer } from './hotsite-module-buffer';

interface VisualModuleInspectorProps {
  readonly layout: HotsiteAdminContentResponse['layout'];
  // The open module's local edit buffer; null shows the Organize modules list instead.
  readonly buffer: ModuleBuffer | null;
  readonly discardConfirmOpen: boolean;
  readonly onLayoutChange: (layout: HotsiteAdminContentResponse['layout']) => void;
  readonly onConfigure: (type: HotsiteModuleType) => void;
  readonly onBufferChange: (localData: Record<string, unknown>) => void;
  readonly onApply: () => void;
  readonly onLeaveModule: () => void;
  readonly onConfirmDiscard: () => void;
  readonly onKeepEditing: () => void;
}

// Everything the inspector needs beyond the draft's layout and the open buffer.
export type ModuleInspectorActions = Pick<
  VisualModuleInspectorProps,
  | 'discardConfirmOpen'
  | 'onLayoutChange'
  | 'onBufferChange'
  | 'onApply'
  | 'onLeaveModule'
  | 'onConfirmDiscard'
  | 'onKeepEditing'
>;

// The visual editor's inspector body: the Organize modules list, or — once a module is opened —
// that module's real configuration panel with Apply / Cancel. The panel edits only `buffer`; the
// shared draft changes on Apply, exactly like the detailed editor's "Configurar" screen.
export function VisualModuleInspector({
  layout,
  buffer,
  discardConfirmOpen,
  onLayoutChange,
  onConfigure,
  onBufferChange,
  onApply,
  onLeaveModule,
  onConfirmDiscard,
  onKeepEditing,
}: VisualModuleInspectorProps): React.JSX.Element {
  const t = useTranslations('dashboard.hotsitePage');
  const tShell = useTranslations('dashboard.hotsitePage.layout.configShell');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const structureRef = useRef<HTMLDivElement>(null);
  const openType = buffer?.type ?? null;
  // The module that was open on the previous render, so closing it can hand focus back to its row.
  const lastOpenType = useRef<HotsiteModuleType | null>(null);

  // Opening a module moves focus to its heading, so a keyboard or screen-reader user lands on the
  // new context instead of on the (now removed) Configure button. The page itself never scrolls.
  useEffect(() => {
    if (openType) headingRef.current?.focus({ preventScroll: true });
  }, [openType]);

  // Returning to the structure list restores focus to the Configure button of the module just
  // left, so the keyboard user is not dropped at the top of the page. Nothing is focused on load.
  useEffect(() => {
    const left = lastOpenType.current;
    lastOpenType.current = openType;
    if (openType || !left) return;
    structureRef.current
      ?.querySelector<HTMLElement>(
        `[data-testid="layout-row-configure"][data-module-type="${left}"]`,
      )
      ?.focus({ preventScroll: true });
  }, [openType]);

  const lockedPanel = useLockedModulePanel(buffer?.type);
  const applyBlockedMessage = useApplyBlockedMessage(buffer?.type, buffer?.localData);
  if (!buffer) {
    return (
      <div ref={structureRef} className="space-y-3" data-testid="visual-structure">
        <h2 className="text-base font-semibold text-gray-900">{t('visual.structureTitle')}</h2>
        <p className="text-sm leading-6 text-gray-500">{t('visual.emptyHint')}</p>
        <LayoutTab layout={layout} onChange={onLayoutChange} onConfigure={onConfigure} />
      </div>
    );
  }

  const Panel = MODULE_CONFIG_PANELS[buffer.type];
  const moduleEnabled = layout.some((module) => module.type === buffer.type && module.enabled);

  return (
    <div className="space-y-4" data-testid="visual-module-inspector">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onLeaveModule}
        data-testid="visual-inspector-back"
      >
        ← {t('visual.backToStructure')}
      </Button>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-base font-semibold text-gray-900 focus:outline-none"
      >
        {t(`layout.modules.${buffer.type}`)}
      </h2>
      {!moduleEnabled && (
        <p
          data-testid="visual-inspector-disabled-note"
          className="rounded-md bg-amber-50 p-3 text-sm text-amber-800"
        >
          {t('visual.moduleDisabledNote')}
        </p>
      )}
      {lockedPanel ?? (
        <Panel
          key={buffer.type}
          data={buffer.localData}
          onChange={onBufferChange}
          layout={layout}
        />
      )}
      {applyBlockedMessage && (
        <FeedbackMessage title={applyBlockedMessage} testId="visual-inspector-apply-blocked" />
      )}
      <div className="flex gap-3">
        <Button
          type="button"
          className="flex-1"
          onClick={onApply}
          disabled={Boolean(applyBlockedMessage)}
          data-testid="visual-inspector-apply"
        >
          {tShell('applyLabel')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          onClick={onLeaveModule}
          data-testid="visual-inspector-cancel"
        >
          {tShell('cancelLabel')}
        </Button>
      </div>
      <DiscardChangesDialog
        open={discardConfirmOpen}
        title={tShell('discardConfirmTitle')}
        description={tShell('discardConfirmDescription')}
        keepEditingLabel={tShell('discardConfirmKeepEditing')}
        discardLabel={tShell('discardConfirmDiscardButton')}
        onConfirmDiscard={onConfirmDiscard}
        onCancel={onKeepEditing}
        confirmTestId="visual-module-discard-confirm"
      />
    </div>
  );
}
