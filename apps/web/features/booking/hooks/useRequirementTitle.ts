'use client';

import { useTranslations } from 'next-intl';
import type { RequirementName } from '@/features/booking/model/resource-picker-copy';

/**
 * The text that names one requirement on screen: its label when it has one, else its resource type
 * ("Equipamento"). The label is the tenant's own wording and is never translated.
 */
export function useRequirementTitle(): (requirement: RequirementName) => string {
  const t = useTranslations('booking.resourcePicker');
  return (requirement) => requirement.label ?? t(`sectionTitle.${requirement.resourceType}`);
}
