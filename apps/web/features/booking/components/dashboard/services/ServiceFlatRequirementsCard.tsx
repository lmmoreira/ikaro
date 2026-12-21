'use client';

import { Label } from '@/shared/components/ui/label';
import { useTranslations } from 'next-intl';
import type { ResourceResponse, ResourceType } from '@ikaro/types';
import { Card, CardContent } from '@/shared/components/ui/card';
import { ServiceResourceTypeFields } from './ServiceResourceTypeFields';
import type { RequirementFeedback } from './ServiceRequirementBlock';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';

const FLAT_TYPES: ResourceType[] = ['STAFF', 'ROOM', 'EQUIPMENT'];

interface ServiceFlatRequirementsCardProps {
  readonly requirements: EditableRequirement[];
  readonly availableByType: (type: ResourceType) => ResourceResponse[];
  readonly eligibilityReady: boolean;
  readonly feedback: RequirementFeedback;
  readonly onToggleType: (type: ResourceType, checked: boolean) => void;
  readonly onAddRequirement: (type: ResourceType) => void;
  readonly onRemoveRequirement: (index: number) => void;
  readonly onChangeRequirement: (index: number, next: EditableRequirement) => void;
}

// Split out of ServiceResourceRequirementsPanel to stay under docs/CODE_STANDARDS.md's
// function-length limit. No box checked is a valid, saveable state: a resource-free service.
export function ServiceFlatRequirementsCard({
  requirements,
  availableByType,
  eligibilityReady,
  feedback,
  onToggleType,
  onAddRequirement,
  onRemoveRequirement,
  onChangeRequirement,
}: ServiceFlatRequirementsCardProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');

  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <Label className="mb-0">{t('recursosChecklistLabel')}</Label>

        {requirements.length === 0 && (
          <div
            data-testid="resource-empty-state"
            className="rounded-2xl border border-dashed border-slate-300 p-5 text-center"
          >
            <p className="text-sm font-semibold text-gray-900">{t('recursosEmptyStateTitle')}</p>
            <p className="mt-1 text-sm text-gray-500">{t('recursosEmptyStateDescription')}</p>
          </div>
        )}

        {FLAT_TYPES.map((type) => (
          <ServiceResourceTypeFields
            key={type}
            type={type}
            requirements={requirements}
            availableResources={availableByType(type)}
            scope="flat"
            legIndex={null}
            eligibilityReady={eligibilityReady}
            feedback={feedback}
            onToggle={(checked) => onToggleType(type, checked)}
            onAdd={() => onAddRequirement(type)}
            onRemove={onRemoveRequirement}
            onChange={onChangeRequirement}
          />
        ))}
      </CardContent>
    </Card>
  );
}
