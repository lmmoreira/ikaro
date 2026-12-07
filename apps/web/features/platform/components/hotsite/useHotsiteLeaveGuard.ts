'use client';

import { useRouter } from 'next/navigation';
import { useBeforeUnloadPrompt } from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';
import { useRegisterNavigationInterceptor } from '@/shells/dashboard/components/navigation-guard-context';
import type { HotsiteEditorSession } from './useHotsiteEditorSession';
import type { ModuleConfigDiscard } from './useModuleConfigDiscard';
import type { VisualModuleBuffer } from './useVisualModuleBuffer';

interface UseHotsiteLeaveGuardArgs {
  readonly mode: HotsiteEditorSession['mode'];
  readonly visualBuffer: Pick<VisualModuleBuffer, 'isDirty' | 'requestLeave'>;
  readonly moduleDiscard: Pick<ModuleConfigDiscard, 'isDirty' | 'requestLeaveTo'>;
}

// Ties the editor to the dashboard's shell navigation (Sidebar, BottomNav, MoreSheet) and to the
// browser's reload or close prompt. The editor keeps two buffers of unapplied edits, one per
// presentation, and the one of the other presentation can still be alive (the visual buffer
// survives a trip into the detailed editor), so only the buffer of the mode on screen decides.
// Each buffer keeps its own confirmation and its own wording: this only chooses which one asks.
export function useHotsiteLeaveGuard({
  mode,
  visualBuffer,
  moduleDiscard,
}: UseHotsiteLeaveGuardArgs): void {
  const router = useRouter();
  const isVisual = mode === 'visual';

  useBeforeUnloadPrompt(isVisual ? visualBuffer.isDirty : moduleDiscard.isDirty);
  useRegisterNavigationInterceptor((href) => {
    const go = (): void => router.push(href);
    return isVisual ? visualBuffer.requestLeave(go) : moduleDiscard.requestLeaveTo(go);
  });
}
