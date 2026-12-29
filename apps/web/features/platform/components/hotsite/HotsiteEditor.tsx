'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  HotsiteAdminContentResponse,
  HotsiteBrandingResponse,
  HotsiteModuleType,
  HotsiteSeoResponse,
} from '@ikaro/types';
import { useTenant } from '@/providers/tenant-provider';
import { HotsiteEditorMainView } from '@/features/platform/components/hotsite/HotsiteEditorMainView';
import type { ActionBanner } from './useHotsiteActionFeedback';
import { materializeLayout } from '@/features/platform/hotsite/default-layout';
import type { ManifestDraft } from '@/features/platform/hotsite/manifest-schema';
import {
  useLeadFormConfig,
  useUpdateHotsiteConfig,
  usePublishHotsite,
  useUnpublishHotsite,
} from '@/features/platform/hotsite/useHotsite';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { HotsitePreview } from './hotsite-editor-lazy-panels';
import { ModuleConfigPreviewScreen } from './ModuleConfigPreviewScreen';
import { VisualHotsiteEditorView } from './VisualHotsiteEditorView';
import { useHotsiteEditorSession } from './useHotsiteEditorSession';
import { useVisualModuleBuffer } from './useVisualModuleBuffer';
import {
  extractLeadFormConfig,
  configureModule,
  executeUnpublish,
  mergeLocalDataIntoLayout,
  ModuleConfigView,
  updateEditorDraft,
  updateModuleLocalData,
  type LeadFormConfigDraft,
} from './hotsite-editor-views';
import { executeHotsitePublish } from './hotsite-editor-publish';
import { applyModuleConfig } from './hotsite-module-buffer';
import { useHotsiteTemplateApplication } from './useHotsiteTemplateApplication';
import { useLayoutOwnerContext } from './useLayoutOwnerContext';
import { useHotsiteEditorTopbar } from './useHotsiteEditorTopbar';
import { useModuleConfigDiscard } from './useModuleConfigDiscard';
import { ModuleConfigDiscardDialog } from './modules/ModuleConfigDiscardDialog';
import { useHotsiteLeaveGuard } from './useHotsiteLeaveGuard';
import { useLockedModulePanel } from './locked-module-panels-context';

interface HotsiteEditorProps {
  readonly initial: HotsiteAdminContentResponse;
}

// Which message explains a publish refused from a module's preview: the lead form has its own
// per-question wording, every other module just needs to be completed.
function publishBlockedMessageKey(type: HotsiteModuleType): string {
  return type === 'LEAD_FORM'
    ? 'layout.panels.leadForm.validation.publishBlocked'
    : 'layout.publishBlockedInvalidModule';
}

export function HotsiteEditor({ initial }: HotsiteEditorProps): React.JSX.Element {
  const t = useTranslations('dashboard.hotsitePage');
  const locale = useResolvedLocale();
  // `mode` is the presentation: the visual editor (default) or the retained tabbed editor behind
  // "Editar em detalhes". Switching never touches `draft`, so edits survive the round trip. `view`
  // only matters in detailed mode — "Configurar" and "Preview" are client-side view swaps, not
  // real Next.js routes: the drill-down panel fills the screen the same way a route would (via
  // ModuleConfigShell), but `draft` never leaves this component's state, so there's no risk of
  // losing other tabs' unsaved edits and no need to lift state into a layout.tsx/Context.
  // Editing a panel's fields updates only `view.localData` (a local copy); "Aplicar" commits it
  // into `draft.layout` by type, "Cancelar" discards it — draft.layout is only ever touched by
  // handleApply below.
  const { mode, view, activeTab, visualContext, setView, setActiveTab, ...navigation } =
    useHotsiteEditorSession();
  // useState(initial) only applies on mount — page.tsx renders this once per full page load, so
  // `initial` itself never changes under an already-mounted editor. A save (handlePublish) DOES
  // need to refresh this state afterward, but via an explicit setDraft() call using the mutation's
  // response — not by feeding a new `initial` prop back in — see handlePublish's comment on why.
  const ownerContext = useLayoutOwnerContext(initial.isPlatformOwner);
  const [draft, setDraft] = useState<HotsiteAdminContentResponse>(() => ({
    ...initial,
    layout: materializeLayout(initial.layout, ownerContext),
  }));
  const [actionBanner, setActionBanner] = useState<ActionBanner | null>(null);
  const { tenantId, tenantSlug } = useTenant();
  const updateConfig = useUpdateHotsiteConfig();
  const publishHotsite = usePublishHotsite();
  const unpublishHotsite = useUnpublishHotsite();
  const isPublishing = updateConfig.isPending || publishHotsite.isPending;
  const [leadFormConfigDraft, setLeadFormConfigDraft] = useState<LeadFormConfigDraft | null>(null);
  // A tenant without LEAD_FORM gets a locked card in place of the panel (UC-125), and the backend
  // would refuse this read, so it is not made.
  const leadFormLocked = useLockedModulePanel('LEAD_FORM') !== undefined;
  const leadFormConfig = useLeadFormConfig(!leadFormLocked);
  // The dirty-check baseline for LEAD_FORM: the same shape LeadFormConfigPanel's own draft
  // converges to once its GET fetch resolves (audienceMode/questions, sans hasSubmissions — a
  // read-only annotation, never something the manager edits). Without this, cancelModuleConfig's
  // committed value (draft.layout[].data alone, which never carries audienceMode/questions — see
  // docs/DOMAIN_MODEL.md § LeadFormConfig "Cross-aggregate save") can never equal the panel's
  // own localData once it syncs, so the discard-confirm dialog showed unconditionally, even with
  // zero real edits (found live, 2026-08-26).
  const leadFormConfigBaseline =
    leadFormConfigDraft ??
    (leadFormConfig.data ? extractLeadFormConfig(leadFormConfig.data) : null);
  const moduleDiscard = useModuleConfigDiscard(view, draft, leadFormConfigBaseline, setView);
  const clearBanner = (): void => setActionBanner(null);
  const setLayout = (layout: HotsiteAdminContentResponse['layout']): void =>
    updateEditorDraft(setDraft, clearBanner, (current) => ({ ...current, layout }));
  const commitModuleData = (type: HotsiteModuleType, data: Record<string, unknown>): void =>
    setDraft((current) => ({
      ...current,
      layout: mergeLocalDataIntoLayout(current.layout, type, data),
    }));
  const visualBuffer = useVisualModuleBuffer({
    visualContext,
    draft,
    leadFormConfigBaseline,
    navigation,
    onLayoutChange: setLayout,
    onLeadFormConfig: setLeadFormConfigDraft,
    onCommit: commitModuleData,
    onClearBanner: clearBanner,
  });
  useHotsiteLeaveGuard({ mode, visualBuffer, moduleDiscard });
  const templates = useHotsiteTemplateApplication({
    draft,
    setDraft,
    tenantId,
    onDraftChanged: clearBanner,
  });
  useHotsiteEditorTopbar({
    mode,
    view,
    setView,
    onBackToVisual: visualBuffer.backToVisual,
    requestCancelConfig: moduleDiscard.requestCancel,
  });

  const setBranding = (branding: HotsiteBrandingResponse): void =>
    updateEditorDraft(setDraft, clearBanner, (current) => ({ ...current, branding }));
  const setSeo = (seo: HotsiteSeoResponse): void =>
    updateEditorDraft(setDraft, clearBanner, (current) => ({ ...current, seo }));
  const handleManifestApply = (next: ManifestDraft): void =>
    updateEditorDraft(setDraft, clearBanner, (current) => ({ ...current, ...next }));

  const handlePublish = (
    contentOverride?: HotsiteAdminContentResponse,
    leadFormOverride?: LeadFormConfigDraft,
  ): Promise<void> =>
    executeHotsitePublish({
      content: contentOverride ?? draft,
      leadFormConfig: leadFormOverride ?? leadFormConfigDraft,
      tenantId,
      ownerContext,
      locale,
      updateConfig,
      publishHotsite,
      setDraft,
      onSettled: () => setView({ view: 'tabs' }),
      onBanner: setActionBanner,
      onLeadFormPublished: () => {
        setLeadFormConfigDraft(null);
        templates.clearUndo();
      },
      onSaved: mode === 'visual' ? visualBuffer.resyncAfterSave : undefined,
    });

  const handleUnpublish = (): Promise<void> =>
    executeUnpublish(unpublishHotsite, locale, setActionBanner);

  const handleConfigure = (type: HotsiteModuleType): void =>
    configureModule(draft, type, leadFormConfigDraft, setView);

  const handleLocalDataChange = (localData: Record<string, unknown>): void =>
    updateModuleLocalData(setView, localData);

  const handleApply = (): void =>
    applyModuleConfig(view, setLeadFormConfigDraft, commitModuleData, clearBanner, () =>
      setView({ view: 'tabs' }),
    );

  const renderView = (): React.JSX.Element => {
    if (view.view === 'module-config') {
      return (
        <>
          <ModuleConfigView
            type={view.type}
            layout={draft.layout}
            localData={view.localData}
            onBack={moduleDiscard.requestCancel}
            onApply={handleApply}
            onPreview={() =>
              setView({ view: 'module-config-preview', type: view.type, localData: view.localData })
            }
            onChange={handleLocalDataChange}
          />
        </>
      );
    }

    if (view.view === 'module-config-preview') {
      return (
        <>
          <ModuleConfigPreviewScreen
            draft={draft}
            type={view.type}
            localData={view.localData}
            isPublishing={isPublishing}
            onPublish={(content, leadFormConfig) => void handlePublish(content, leadFormConfig)}
            onPublishBlocked={() => {
              setActionBanner({
                kind: 'publish',
                status: 'error',
                message: t(publishBlockedMessageKey(view.type)),
              });
              setView({ view: 'tabs' });
            }}
          />
        </>
      );
    }

    if (view.view === 'preview') {
      return (
        <HotsitePreview
          draft={draft}
          onPublish={() => handlePublish()}
          isPublishing={isPublishing}
        />
      );
    }

    if (mode === 'visual') {
      return (
        <VisualHotsiteEditorView
          draft={draft}
          visualContext={visualContext}
          actionBanner={actionBanner}
          tenantSlug={tenantSlug}
          isPublishing={isPublishing}
          publishBlocked={visualBuffer.isDirty}
          inspector={visualBuffer.inspector}
          templates={templates}
          onSelectModule={visualBuffer.requestSelectModule}
          onShowContext={visualBuffer.requestGlobalContext}
          onBrandingChange={setBranding}
          onSeoChange={setSeo}
          onEditInDetail={visualBuffer.requestEditInDetail}
          onPublish={() => handlePublish()}
        />
      );
    }

    return (
      <HotsiteEditorMainView
        draft={draft}
        activeTab={activeTab}
        onActiveTabChange={setActiveTab}
        actionBanner={actionBanner}
        tenantSlug={tenantSlug}
        isPublishing={isPublishing}
        isUnpublishing={unpublishHotsite.isPending}
        templates={templates}
        onBrandingChange={setBranding}
        onLayoutChange={setLayout}
        onSeoChange={setSeo}
        onManifestApply={handleManifestApply}
        onConfigureModule={handleConfigure}
        onUnpublish={handleUnpublish}
        onPublish={() => handlePublish()}
        onOpenPreview={() => setView({ view: 'preview' })}
      />
    );
  };

  // The discard dialog sits outside the views: confirming it switches the view, and a dialog drawn
  // inside the old view would be unmounted before it could play its exit. The module-config views
  // keep the unapplied edit, so a shell exit from either asks too.
  return (
    <>
      {renderView()}
      <ModuleConfigDiscardDialog discard={moduleDiscard} />
    </>
  );
}
