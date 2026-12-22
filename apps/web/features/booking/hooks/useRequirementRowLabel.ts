'use client';

import { useTranslations } from 'next-intl';
import type { ResourceType } from '@ikaro/types';

/**
 * The text of one requirement on a recap or detail row: "<type> · <label>" when the tenant gave it a
 * label, the type alone otherwise. The label is the tenant's own wording and is never translated.
 */
export function useRequirementRowLabel(): (type: ResourceType, label: string | null) => string {
  const t = useTranslations('booking.resourcePicker');
  return (type, label) => {
    const typeName = t(`sectionTitle.${type}`);
    return label === null ? typeName : t('rowLabeled', { type: typeName, label });
  };
}
