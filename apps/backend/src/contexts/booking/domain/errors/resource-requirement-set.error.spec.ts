import { BookingErrorCode } from '@ikaro/types/protocol/errors';
import { ResourceRequirementSetInvalidError } from './resource-requirement-set.error';

describe('ResourceRequirementSetInvalidError', () => {
  it.each([
    ['label-required', BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED],
    ['duplicate-label', BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LABEL_DUPLICATE],
    ['too-many-per-type', BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_TYPE_LIMIT_EXCEEDED],
    ['too-many-units', BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_UNIT_LIMIT_EXCEEDED],
    [
      'combined-demand-unsatisfiable',
      BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_COMBINED_DEMAND_UNSATISFIABLE,
    ],
    [
      'location-not-repeatable',
      BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LOCATION_NOT_REPEATABLE,
    ],
    ['id-required', BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_ID_REQUIRED],
  ] as const)('gives the %s reason its own code and carries the row field', (reason, code) => {
    const error = new ResourceRequirementSetInvalidError(
      reason,
      'legs.2.resourceRequirements.1.id',
    );

    expect(error.code).toBe(code);
    expect(error.field).toBe('legs.2.resourceRequirements.1.id');
    expect(error.message.length).toBeGreaterThan(0);
    expect(error).toBeInstanceOf(ResourceRequirementSetInvalidError);
  });

  it('uses a different code for every reason', () => {
    const reasons = [
      'label-required',
      'duplicate-label',
      'too-many-per-type',
      'too-many-units',
      'combined-demand-unsatisfiable',
      'location-not-repeatable',
      'id-required',
    ] as const;

    const codes = reasons.map((reason) => new ResourceRequirementSetInvalidError(reason, 'f').code);

    expect(new Set(codes).size).toBe(reasons.length);
  });
});
