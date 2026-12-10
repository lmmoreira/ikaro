'use client';

import { createPortal } from 'react-dom';
import { Badge, type BadgeTone } from '@/shared/components/ui/badge';
import { useDashboardTopbarStatus } from './topbar-status-context';

interface TopbarStatusBadgeProps {
  readonly label: string;
  readonly tone: BadgeTone;
}

// The one place a status badge is drawn at the right of the dashboard topbar. A page renders it
// with a label it has already translated and a tone; React draws it into the topbar's slot and
// removes it with the page, so nothing has to be set or cleared. The size and shape live here,
// once, and the tone is the only styling a feature chooses.
export function TopbarStatusBadge({
  label,
  tone,
}: TopbarStatusBadgeProps): React.ReactPortal | null {
  const slot = useDashboardTopbarStatus()?.badgeSlot ?? null;

  return slot
    ? createPortal(
        <Badge
          data-testid="topbar-status-badge"
          variant={tone}
          className="shrink-0 px-3.5 py-2 text-[0.875rem] font-semibold"
        >
          {label}
        </Badge>,
        slot,
      )
    : null;
}
