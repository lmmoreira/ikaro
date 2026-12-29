'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import type { HotsiteModuleType } from '@ikaro/types';
import { useDashboardTopbarStatus } from '@/shells/dashboard/components/topbar-status-context';
import { useHotsiteEditorTopbarOverride } from '@/features/platform/hotsite/useHotsiteEditorTopbarOverride';
import type { EditorMode, EditorView } from './hotsite-editor-views';

interface HotsiteEditorTopbarInput {
  readonly mode: EditorMode;
  readonly view: EditorView;
  readonly setView: (view: EditorView) => void;
  readonly onBackToVisual: () => void;
  readonly requestCancelConfig: () => void;
}

// The editor's back link and page title in the dashboard topbar, for the views that fill the screen.
export function useHotsiteEditorTopbar({
  mode,
  view,
  setView,
  onBackToVisual,
  requestCancelConfig,
}: HotsiteEditorTopbarInput): void {
  const t = useTranslations('dashboard.hotsitePage');
  const topbarStatus = useDashboardTopbarStatus();
  const setOnBackOverride = topbarStatus?.setOnBackOverride;
  const setBackLabelOverride = topbarStatus?.setBackLabelOverride;
  const setPageTitleOverride = topbarStatus?.setPageTitleOverride;
  // "Configurar" and "Preview" both fill the screen but aren't routes, so the shared dashboard
  // Topbar's pathname-based back-link resolution doesn't apply — push a callback override instead
  // (same pattern BookingDetailPage/ServiceEditPage use for backHrefOverride, just with a
  // function instead of a URL since there's nowhere to navigate to). Keyed on stable primitives,
  // not the whole `view` object, so this doesn't re-run on every keystroke while editing a panel.
  const configuringType = view.view === 'module-config' ? view.type : null;
  const isPreview = view.view === 'preview';
  const isDetailedTabs = mode === 'detailed' && view.view === 'tabs';
  const moduleConfigPreview = view.view === 'module-config-preview' ? view : null;
  // Stable identities across renders — these are effect dependencies inside
  // useHotsiteEditorTopbarOverride, so a fresh inline function here would re-run that effect
  // (and re-push the topbar override) on every render instead of only when view actually changes.
  const onBackToModuleConfigPreview = useCallback(
    (state: { readonly type: HotsiteModuleType; readonly localData: Record<string, unknown> }) =>
      setView({ view: 'module-config', type: state.type, localData: state.localData }),
    [setView],
  );
  const onBackToTabs = useCallback(() => setView({ view: 'tabs' }), [setView]);

  useHotsiteEditorTopbarOverride({
    configuringType,
    isPreview,
    isDetailedTabs,
    onBackToVisual,
    moduleConfigPreview,
    onBackToModuleConfigPreview,
    onBackToTabs,
    requestCancelConfig,
    t,
    setOnBackOverride,
    setBackLabelOverride,
    setPageTitleOverride,
  });
}
