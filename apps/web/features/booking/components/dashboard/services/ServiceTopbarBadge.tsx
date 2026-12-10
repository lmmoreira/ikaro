'use client';

import { useTranslations } from 'next-intl';
import type { BadgeTone } from '@/shared/components/ui/badge';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';

interface ServiceTopbarBadgeProps {
  readonly isActive: boolean;
}

// Ativo (green) or Inativo (slate), looked up by the service's `isActive` rather than branched on.
const SERVICE_TOPBAR_BADGE: Record<
  `${boolean}`,
  { readonly labelKey: 'statusActive' | 'statusInactive'; readonly tone: BadgeTone }
> = {
  true: { labelKey: 'statusActive', tone: 'success' },
  false: { labelKey: 'statusInactive', tone: 'slate' },
};

// The service's status in the dashboard topbar.
export function ServiceTopbarBadge({ isActive }: ServiceTopbarBadgeProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const { labelKey, tone } = SERVICE_TOPBAR_BADGE[`${isActive}`];

  return <TopbarStatusBadge label={t(labelKey)} tone={tone} />;
}
