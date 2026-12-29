import { RecurringBookingSchedule } from '../../domain/recurring-booking-schedule.aggregate';
import type {
  RecurringBookingScheduleAssignmentPolicy,
  RecurringBookingScheduleResourceAssignmentProps,
  RecurringBookingScheduleStatus,
} from '../../domain/recurring-booking-schedule.types';
import type { RecurrenceRule } from '../../domain/recurrence-rule.helpers';
import { Service } from '../../domain/service.aggregate';
import { IResourceRepository } from '../ports/resource-repository.port';

// One mapping for a schedule as the backend returns it, shared by the list and the by-id read so
// the two shapes cannot drift (the same split as toAvailabilityAlertResult for alerts).
export interface RecurringBookingScheduleResult {
  id: string;
  customerId: string;
  serviceId: string;
  serviceName: string;
  recurrence: RecurrenceRule;
  startsOn: string; // YYYY-MM-DD
  endsOn: string; // YYYY-MM-DD
  status: RecurringBookingScheduleStatus;
  assignmentPolicy: RecurringBookingScheduleAssignmentPolicy;
  resourceIds: string[];
  resourceAssignments: Array<{
    resourceType: RecurringBookingScheduleResourceAssignmentProps['resourceType'];
    resourceId: string;
    requirementId: RecurringBookingScheduleResourceAssignmentProps['requirementId'];
    requirementLabel: string | null;
    resourceName?: string;
  }>;
  approvalHoldExpiresAt: string | null;
  createdAt: string;
  renewable: boolean;
}

export function toRecurringBookingScheduleResult(
  schedule: RecurringBookingSchedule,
  service: Pick<Service, 'name' | 'resourceRequirements'>,
  renewable: boolean,
  // Resource names by id, only for a STAFF|MANAGER read (UC-071 shows which resource was picked).
  // Left undefined for a customer read: no resource name ever reaches a customer.
  resourceNames?: ReadonlyMap<string, string>,
): RecurringBookingScheduleResult {
  const requirementLabels = new Map(
    service.resourceRequirements.map((requirement) => [requirement.id, requirement.label]),
  );
  return {
    id: schedule.id,
    customerId: schedule.customerId,
    serviceId: schedule.serviceId,
    serviceName: service.name,
    recurrence: schedule.recurrence,
    startsOn: schedule.startsOn,
    endsOn: schedule.endsOn,
    status: schedule.status,
    assignmentPolicy: schedule.assignmentPolicy,
    resourceIds: schedule.resourceAssignments.map((assignment) => assignment.resourceId),
    resourceAssignments: schedule.resourceAssignments.map((assignment) => {
      const resourceName = resourceNames?.get(assignment.resourceId);
      return {
        resourceType: assignment.resourceType,
        resourceId: assignment.resourceId,
        // Null when the pick predates requirement ids or its requirement was removed since; the
        // label is the tenant's own service configuration, so a customer read carries it too.
        requirementId: assignment.requirementId,
        requirementLabel: requirementLabels.get(assignment.requirementId ?? '') ?? null,
        ...(resourceName === undefined ? {} : { resourceName }),
      };
    }),
    approvalHoldExpiresAt: schedule.approvalHoldExpiresAt?.toISOString() ?? null,
    createdAt: schedule.createdAt.toISOString(),
    renewable,
  };
}

/**
 * The names of every resource picked by these schedules, in one tenant-scoped read (never one per
 * schedule). A resource absent from the result is simply left without a name.
 */
export async function loadPickedResourceNames(
  resourceRepo: IResourceRepository,
  tenantId: string,
  schedules: readonly RecurringBookingSchedule[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [
    ...new Set(
      schedules.flatMap((schedule) =>
        schedule.resourceAssignments.map((assignment) => assignment.resourceId),
      ),
    ),
  ];
  if (ids.length === 0) return new Map();
  const resources = await resourceRepo.findByIds(ids, tenantId);
  return new Map(resources.map((resource) => [resource.id, resource.name]));
}
