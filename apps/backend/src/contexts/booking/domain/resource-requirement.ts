import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { ValueObject } from '../../../shared/domain/value-object';
import { normalizeOptionalText } from '../../../shared/utils/text-normalization';
import { ResourceRequirementInvalidError } from './errors/booking-service.error';
import { ResourceType } from './resource.types';

export type ResourceRequirementSelectionMode =
  'NONE' | 'CUSTOMER_CHOICE' | 'AUTO_ANY' | 'AUTO_FUNGIBLE_POOL';

export const RESOURCE_REQUIREMENT_LABEL_MAX_LENGTH = 80;

export interface ResourceRequirementProps {
  id: string;
  // Tenant-entered text that names this requirement ("lighting kit"); null shows the type alone.
  label: string | null;
  type: ResourceType;
  selectionMode: ResourceRequirementSelectionMode;
  resourcePoolIds: string[] | null;
  requiredQuantity: number;
}

// `id` and `label` stay optional here, and `undefined` is meaningful: an absent id asks for a new
// (or, for a legacy client, a type-matched) requirement and an absent label keeps the stored one,
// while an explicit `null` label clears it. Service.setResourceRequirements()/setLegs() read that
// presence; ResourceRequirement.create() itself mints the id and defaults the label to null.
export interface CreateResourceRequirementProps {
  id?: string;
  label?: string | null;
  type: ResourceType;
  selectionMode: ResourceRequirementSelectionMode;
  resourcePoolIds?: string[] | null;
  requiredQuantity?: number;
}

export class ResourceRequirement extends ValueObject<ResourceRequirementProps> {
  private constructor(props: ResourceRequirementProps) {
    super(props);
  }

  static create(props: CreateResourceRequirementProps): ResourceRequirement {
    const requiredQuantity = props.requiredQuantity ?? 1;
    if (requiredQuantity <= 0) {
      throw new ResourceRequirementInvalidError('quantity-must-be-positive');
    }
    const label = normalizeOptionalText(props.label);
    if (label !== null && label.length > RESOURCE_REQUIREMENT_LABEL_MAX_LENGTH) {
      throw new ResourceRequirementInvalidError('label-too-long');
    }
    return new ResourceRequirement({
      id: props.id ?? uuidv7(),
      label,
      type: props.type,
      selectionMode: props.selectionMode,
      resourcePoolIds: props.resourcePoolIds ?? null,
      requiredQuantity,
    });
  }

  static reconstitute(props: ResourceRequirementProps): ResourceRequirement {
    return new ResourceRequirement({
      ...props,
      resourcePoolIds: props.resourcePoolIds ? [...props.resourcePoolIds] : null,
    });
  }

  get id(): string {
    return this.props.id;
  }
  get label(): string | null {
    return this.props.label;
  }
  get type(): ResourceType {
    return this.props.type;
  }
  get selectionMode(): ResourceRequirementSelectionMode {
    return this.props.selectionMode;
  }
  get resourcePoolIds(): string[] | null {
    return this.props.resourcePoolIds ? [...this.props.resourcePoolIds] : null;
  }
  get requiredQuantity(): number {
    return this.props.requiredQuantity;
  }

  toJSON(): ResourceRequirementProps {
    return {
      id: this.props.id,
      label: this.props.label,
      type: this.props.type,
      selectionMode: this.props.selectionMode,
      resourcePoolIds: this.resourcePoolIds,
      requiredQuantity: this.props.requiredQuantity,
    };
  }
}
