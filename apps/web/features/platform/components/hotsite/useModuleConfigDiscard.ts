'use client';

import { useState } from 'react';
import type { HotsiteAdminContentResponse } from '@ikaro/types';
import type { EditorView, LeadFormConfigDraft } from './hotsite-editor-views';
import { cancelModuleConfig, isDetailedModuleDirty } from './hotsite-module-buffer';

export interface ModuleConfigDiscard {
  // True while the detailed editor holds an unapplied edit (the module-config screen or its preview).
  readonly isDirty: boolean;
  readonly discardConfirmOpen: boolean;
  // Leaves the module-config screen at once when there is nothing to lose, otherwise opens the
  // discard confirmation — the actual discard happens in `confirmDiscard`.
  readonly requestCancel: () => void;
  // A way out of the editor altogether (a Sidebar, BottomNav or MoreSheet click). True when it asked
  // first, so `next` runs only once the discard is confirmed; false when nothing was edited, and the
  // caller goes on at once.
  readonly requestLeaveTo: (next: () => void) => boolean;
  readonly confirmDiscard: () => void;
  readonly keepEditing: () => void;
}

// Where a confirmed discard goes: back to the tabs (the "Back" of a module's config screen) or on
// to wherever the manager was heading when they left the editor.
type PendingDiscard = { readonly next: (() => void) | null };

// The detailed editor's "Back" from a module's config screen, and any other way out of it: an
// unapplied edit is never dropped silently, only after the manager confirms.
export function useModuleConfigDiscard(
  view: EditorView,
  draft: HotsiteAdminContentResponse,
  leadFormConfigBaseline: LeadFormConfigDraft | null,
  setView: (view: EditorView) => void,
): ModuleConfigDiscard {
  const [pending, setPending] = useState<PendingDiscard | null>(null);
  const toTabs = (): void => setView({ view: 'tabs' });
  const isDirty = isDetailedModuleDirty(view, draft, leadFormConfigBaseline);

  return {
    isDirty,
    discardConfirmOpen: pending !== null,
    requestCancel: () =>
      cancelModuleConfig(
        view,
        draft,
        leadFormConfigBaseline,
        () => setPending({ next: null }),
        toTabs,
      ),
    requestLeaveTo: (next) => {
      if (!isDirty) return false;
      setPending({ next });
      return true;
    },
    confirmDiscard: () => {
      const confirmed = pending;
      setPending(null);
      if (confirmed?.next) confirmed.next();
      else toTabs();
    },
    keepEditing: () => setPending(null),
  };
}
