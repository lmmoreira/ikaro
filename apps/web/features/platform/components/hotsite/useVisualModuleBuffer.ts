'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { HotsiteAdminContentResponse, HotsiteModuleType } from '@ikaro/types';
import type { HotsiteEditorSession } from './useHotsiteEditorSession';
import type { ModuleInspectorActions } from './VisualModuleInspector';
import {
  buildModuleBuffer,
  type LeadFormConfigDraft,
  type VisualContext,
} from './hotsite-editor-views';
import {
  commitModuleBuffer,
  isModuleBufferDirty,
  type ModuleBuffer,
} from './hotsite-module-buffer';

type GlobalVisualContext = Exclude<VisualContext, { kind: 'module' }>['kind'];

type Navigation = Pick<
  HotsiteEditorSession,
  'selectModule' | 'showGlobalContext' | 'enterDetailed' | 'backToVisual' | 'updateModuleBuffer'
>;

interface UseVisualModuleBufferArgs {
  readonly visualContext: VisualContext;
  readonly draft: HotsiteAdminContentResponse;
  // The LeadFormConfig the editor currently holds for a LEAD_FORM: the session's unpublished draft
  // when there is one, else the one loaded from the server. A LEAD_FORM buffer starts from it, so
  // an untouched buffer already equals what the dirty check compares it against.
  readonly leadFormConfigBaseline: LeadFormConfigDraft | null;
  readonly navigation: Navigation;
  readonly onLayoutChange: (layout: HotsiteAdminContentResponse['layout']) => void;
  readonly onLeadFormConfig: (config: LeadFormConfigDraft) => void;
  readonly onCommit: (type: HotsiteModuleType, data: Record<string, unknown>) => void;
  readonly onClearBanner: () => void;
}

export interface VisualModuleBuffer {
  // The open module's local edit buffer; null outside a module context.
  readonly buffer: ModuleBuffer | null;
  readonly isDirty: boolean;
  readonly requestSelectModule: (type: HotsiteModuleType) => void;
  // Structure, Branding and Sharing: the contexts that carry no module buffer.
  readonly requestGlobalContext: (kind: GlobalVisualContext) => void;
  readonly requestStructure: () => void;
  readonly requestEditInDetail: () => void;
  // A way out of the editor altogether (a Sidebar, BottomNav or MoreSheet click). True when it
  // parked `next` behind the Apply-or-discard confirmation; false when the buffer is clean and the
  // caller goes on at once.
  readonly requestLeave: (next: () => void) => boolean;
  readonly backToVisual: () => void;
  // Reloads an open, clean buffer from the draft a save just produced.
  readonly resyncAfterSave: (saved: HotsiteAdminContentResponse) => void;
  readonly apply: () => void;
  readonly discardConfirmOpen: boolean;
  readonly confirmDiscard: () => void;
  readonly keepEditing: () => void;
  // What the visual inspector needs, ready to hand to VisualHotsiteEditorView.
  readonly inspector: ModuleInspectorActions;
}

interface DiscardGuard {
  readonly park: (next: () => void) => void;
  readonly discardConfirmOpen: boolean;
  readonly confirmDiscard: () => void;
  readonly keepEditing: () => void;
}

// Parks a navigation behind the Apply-or-discard confirmation; it runs only once the manager
// confirms the discard, and is dropped if they keep editing.
function useDiscardGuard(): DiscardGuard {
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const park = (next: () => void): void => setPendingLeave(() => next);
  const confirmDiscard = (): void => {
    const next = pendingLeave;
    setPendingLeave(null);
    next?.();
  };
  return {
    park,
    discardConfirmOpen: pendingLeave !== null,
    confirmDiscard,
    keepEditing: () => setPendingLeave(null),
  };
}

// While the manager was in the detailed editor the draft may have changed under the retained
// buffer; reload it from the draft so a later Apply can never overwrite those edits. The result is
// a dependency of the topbar override effect, so it keeps one identity across renders and reads
// what it needs from the latest render through a ref.
function useBackToVisual(
  buffer: ModuleBuffer | null,
  draft: HotsiteAdminContentResponse,
  leadFormConfigBaseline: LeadFormConfigDraft | null,
  navigation: Navigation,
): () => void {
  const latest = useRef({ buffer, draft, leadFormConfigBaseline, navigation });
  useLayoutEffect(() => {
    latest.current = { buffer, draft, leadFormConfigBaseline, navigation };
  });
  return useCallback((): void => {
    const current = latest.current;
    current.navigation.backToVisual();
    if (!current.buffer) return;
    const { type } = current.buffer;
    current.navigation.selectModule(
      type,
      buildModuleBuffer(current.draft, type, current.leadFormConfigBaseline),
    );
  }, []);
}

// Commits the open buffer into the shared draft and returns to the structure list. An invalid
// LEAD_FORM buffer commits nothing and the module stays open.
function applyBuffer(buffer: ModuleBuffer | null, args: UseVisualModuleBufferArgs): void {
  if (!buffer) return;
  if (!commitModuleBuffer(buffer, args.onLeadFormConfig, args.onCommit)) return;
  args.onClearBanner();
  args.navigation.showGlobalContext('structure');
}

// Reloads an open buffer from the draft a save just produced. A dirty buffer is never touched:
// Publish is disabled while one is open, so this only ever refreshes a buffer holding no edits.
function resyncCleanBuffer(
  buffer: ModuleBuffer | null,
  isDirty: boolean,
  saved: HotsiteAdminContentResponse,
  leadFormConfigBaseline: LeadFormConfigDraft | null,
  navigation: Navigation,
): void {
  if (!buffer || isDirty) return;
  navigation.selectModule(
    buffer.type,
    buildModuleBuffer(saved, buffer.type, leadFormConfigBaseline),
  );
}

// Resolves once the save returns, which can be after the manager kept editing the open module. It
// therefore reads the buffer, its dirtiness and the baseline from the latest render, not from the
// render in which Publish was clicked, so an edit made while the save was in flight is never
// replaced by the saved data.
function useResyncAfterSave(
  buffer: ModuleBuffer | null,
  isDirty: boolean,
  leadFormConfigBaseline: LeadFormConfigDraft | null,
  navigation: Navigation,
): (saved: HotsiteAdminContentResponse) => void {
  const latest = useRef({ buffer, isDirty, leadFormConfigBaseline, navigation });
  useLayoutEffect(() => {
    latest.current = { buffer, isDirty, leadFormConfigBaseline, navigation };
  });
  return useCallback((saved: HotsiteAdminContentResponse): void => {
    const current = latest.current;
    resyncCleanBuffer(
      current.buffer,
      current.isDirty,
      saved,
      current.leadFormConfigBaseline,
      current.navigation,
    );
  }, []);
}

// Parks `next` behind the confirmation while the buffer holds an unapplied edit; says whether it did.
function parkWhenDirty(isDirty: boolean, guard: DiscardGuard, next: () => void): boolean {
  if (!isDirty) return false;
  guard.park(next);
  return true;
}

// Guards the visual editor's module buffer. Every way out of a dirty buffer — another section,
// the structure list, Edit in detail — is routed through one Apply-or-discard decision, so a
// previewed-but-unapplied edit is never silently lost. HotsiteEditor still owns the shared draft;
// this only decides when a navigation may proceed and commits the buffer on Apply.
export function useVisualModuleBuffer(args: UseVisualModuleBufferArgs): VisualModuleBuffer {
  const { visualContext, draft, leadFormConfigBaseline, navigation } = args;
  const buffer: ModuleBuffer | null =
    visualContext.kind === 'module'
      ? { type: visualContext.type, localData: visualContext.localData }
      : null;
  const isDirty = buffer ? isModuleBufferDirty(buffer, draft, leadFormConfigBaseline) : false;
  const guard = useDiscardGuard();
  const backToVisual = useBackToVisual(buffer, draft, leadFormConfigBaseline, navigation);

  // Runs `next` at once while there is nothing to lose, otherwise behind the confirmation.
  const leave = (next: () => void): void => (isDirty ? guard.park(next) : next());
  const requestGlobalContext = (kind: GlobalVisualContext): void =>
    leave(() => navigation.showGlobalContext(kind));
  const requestStructure = (): void => requestGlobalContext('structure');
  const requestSelectModule = (type: HotsiteModuleType): void => {
    if (buffer?.type === type) return;
    leave(() =>
      navigation.selectModule(type, buildModuleBuffer(draft, type, leadFormConfigBaseline)),
    );
  };
  const apply = (): void => applyBuffer(buffer, args);
  const resyncAfterSave = useResyncAfterSave(buffer, isDirty, leadFormConfigBaseline, navigation);

  return {
    buffer,
    isDirty,
    requestSelectModule,
    requestGlobalContext,
    requestStructure,
    requestEditInDetail: () => leave(navigation.enterDetailed),
    requestLeave: (next) => parkWhenDirty(isDirty, guard, next),
    backToVisual,
    resyncAfterSave,
    apply,
    discardConfirmOpen: guard.discardConfirmOpen,
    confirmDiscard: guard.confirmDiscard,
    keepEditing: guard.keepEditing,
    inspector: buildInspectorActions(args, guard, apply, requestStructure),
  };
}

function buildInspectorActions(
  args: UseVisualModuleBufferArgs,
  guard: DiscardGuard,
  apply: () => void,
  requestStructure: () => void,
): ModuleInspectorActions {
  return {
    discardConfirmOpen: guard.discardConfirmOpen,
    onLayoutChange: args.onLayoutChange,
    onBufferChange: args.navigation.updateModuleBuffer,
    onApply: apply,
    onLeaveModule: requestStructure,
    onConfirmDiscard: guard.confirmDiscard,
    onKeepEditing: guard.keepEditing,
  };
}
