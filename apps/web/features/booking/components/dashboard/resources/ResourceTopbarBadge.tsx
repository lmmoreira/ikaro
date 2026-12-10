'use client';

import type { ResourceType } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';

interface ResourceTopbarBadgeProps {
  readonly type: ResourceType;
}

const TYPE_LABEL_KEY: Record<
  ResourceType,
  'typeLocation' | 'typeStaff' | 'typeRoom' | 'typeEquipment'
> = {
  LOCATION: 'typeLocation',
  STAFF: 'typeStaff',
  ROOM: 'typeRoom',
  EQUIPMENT: 'typeEquipment',
};

// A resource's type (Local, Profissional, Sala or Equipamento) in the dashboard topbar, in the same
// slate tone as a team member's role.
export function ResourceTopbarBadge({ type }: ResourceTopbarBadgeProps): React.JSX.Element {
  const t = useTranslations('dashboard.resourcesPage');

  return <TopbarStatusBadge label={t(TYPE_LABEL_KEY[type])} tone="slate" />;
}
