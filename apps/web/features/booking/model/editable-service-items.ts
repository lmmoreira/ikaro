import type { ResourceRequirementItem, ServiceLegItem } from '@ikaro/types';

// What the service form edits. A stored requirement or leg arrives with its `id` (and a requirement
// with its `label`), but one the user has just added has neither yet, and the form does not send
// ids until it is made id-aware (TD72). The server matches an id-less item to the stored one.
export type EditableRequirement = Omit<ResourceRequirementItem, 'id' | 'label'> &
  Partial<Pick<ResourceRequirementItem, 'id' | 'label'>>;

export type EditableLeg = Omit<ServiceLegItem, 'id' | 'resourceRequirements'> &
  Partial<Pick<ServiceLegItem, 'id'>> & { resourceRequirements: EditableRequirement[] };
