import { BookingErrorCode } from '@ikaro/types/protocol/errors';
import { BookingDomainError } from './booking-domain-error.base';

// TD72: the rules that only exist once a service may hold several requirements of one type. Each
// has its own code (like the SESSION slot errors) so the web can show a localized message, and
// `field` is the path of the offending row (`resourceRequirements.<i>.<prop>`, inside a leg
// `legs.<legIndex>.resourceRequirements.<i>.<prop>`) so a form can mark that row.
type ResourceRequirementSetInvalidReason =
  | 'label-required'
  | 'duplicate-label'
  | 'too-many-per-type'
  | 'too-many-units'
  | 'combined-demand-unsatisfiable'
  | 'location-not-repeatable'
  | 'id-required';

const RESOURCE_REQUIREMENT_SET_INVALID: Record<
  ResourceRequirementSetInvalidReason,
  { code: BookingErrorCode; message: string }
> = {
  'label-required': {
    code: BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED,
    message: 'a requirement whose type is listed more than once needs a label',
  },
  'duplicate-label': {
    code: BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LABEL_DUPLICATE,
    message: 'two requirements of the same type cannot share a label',
  },
  'too-many-per-type': {
    code: BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_TYPE_LIMIT_EXCEEDED,
    message: 'a service or leg cannot have more than 4 requirements of one type',
  },
  'too-many-units': {
    code: BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_UNIT_LIMIT_EXCEEDED,
    message: 'the requiredQuantity of a service or leg cannot add up to more than 8',
  },
  'combined-demand-unsatisfiable': {
    code: BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_COMBINED_DEMAND_UNSATISFIABLE,
    message:
      'the requirements of one type cannot all be filled at once: a resource fills only one of them',
  },
  'location-not-repeatable': {
    code: BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LOCATION_NOT_REPEATABLE,
    message: 'a service or leg can have only one LOCATION requirement',
  },
  'id-required': {
    code: BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_ID_REQUIRED,
    message: 'this service has several requirements of this type: send the id of each one you keep',
  },
};

export class ResourceRequirementSetInvalidError extends BookingDomainError {
  constructor(reason: ResourceRequirementSetInvalidReason, field: string) {
    const { code, message } = RESOURCE_REQUIREMENT_SET_INVALID[reason];
    super(message, code, field);
    this.name = 'ResourceRequirementSetInvalidError';
  }
}
