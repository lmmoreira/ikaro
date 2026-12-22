import type {
  RecurringBookingScheduleListItem,
  RecurringScheduleResourceAssignment,
  ResourceType,
} from '@ikaro/types';
import { addDaysToDateKey, getWeekdayKey } from '@/features/booking/schedule/date-utils';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';

/**
 * A request still `PENDING_APPROVAL` whose 30-minute hold has passed. The backend already refuses
 * to approve it (`409 …NOT_PENDING_APPROVAL`), but only the periodic expiry job turns it into
 * `CANCELLED`, so until that job runs it keeps coming back in the queue — for good where the job is
 * not running (local development). Rejecting it still works, so the screen offers exactly that.
 */
export function isApprovalHoldExpired(
  schedule: Pick<RecurringBookingScheduleListItem, 'status' | 'approvalHoldExpiresAt'>,
  now: number = Date.now(),
): boolean {
  return (
    schedule.status === 'PENDING_APPROVAL' &&
    schedule.approvalHoldExpiresAt !== null &&
    new Date(schedule.approvalHoldExpiresAt).getTime() <= now
  );
}

/** The staff screen for one recurring-schedule request (M23-S13); the Agenda card and M23-S47's "Origem" link both lead here. */
export function recurringScheduleStaffPath(scheduleId: string): string {
  return `/dashboard/bookings/recurring/${scheduleId}`;
}

/**
 * The most reservations an approval can create for this request: one per matching weekday between
 * `startsOn` and `endsOn`, both inclusive. It is an upper bound, never the final count — approval
 * drops the dates that started while the request waited (M23-S35), so the approved banner reports
 * the response's own `occurrenceCount` instead. Dates are tenant-local calendar keys, so there is no
 * timezone arithmetic here.
 */
export function maxOccurrenceCount(
  schedule: Pick<RecurringBookingScheduleListItem, 'startsOn' | 'endsOn' | 'recurrence'>,
): number {
  const weekdays = new Set(schedule.recurrence.daysOfWeek);
  let count = 0;
  for (let day = schedule.startsOn; day <= schedule.endsOn; day = addDaysToDateKey(day, 1)) {
    if (weekdays.has(getWeekdayKey(day))) count += 1;
  }
  return count;
}

/**
 * The requests waiting for a decision, most urgent first: the closest approval deadline on top.
 * A recurrence has no appointment time to sort by, so its hold expiry is the only urgency it has.
 */
export function sortByDecisionDeadline(
  schedules: readonly RecurringBookingScheduleListItem[],
): RecurringBookingScheduleListItem[] {
  const deadline = (schedule: RecurringBookingScheduleListItem): number =>
    schedule.approvalHoldExpiresAt
      ? new Date(schedule.approvalHoldExpiresAt).getTime()
      : Number.POSITIVE_INFINITY;
  return [...schedules].sort((a, b) => deadline(a) - deadline(b));
}

interface RecurringResourceRowBase {
  readonly type: ResourceType;
  /** The requirement's id and its label; both null for a requirement a stored row never named. */
  readonly requirementId: string | null;
  readonly label: string | null;
}

export type RecurringResourceRow =
  | (RecurringResourceRowBase & { readonly kind: 'picked'; readonly resourceId: string })
  | (RecurringResourceRowBase & { readonly kind: 'automatic' });

/**
 * One row per resource requirement of the service, in the service's own order. A requirement the
 * customer chose (`CUSTOMER_CHOICE`) shows the stored pick; an automatic one differs on every
 * occurrence and exists at no schedule level, so it reads "resolved on each reservation". A
 * requirement with no resource at all (`NONE`, the default location) draws no row.
 *
 * `resourceAssignments` holds only the customer's picks. A pick belongs to the requirement it names
 * by id (TD72, so two requirements of one type each find their own); a pick with no id (its
 * requirement was removed since) is matched by type only when no other requirement of that type
 * claims one by id.
 */
export function buildResourceRows(
  requirements: readonly EditableRequirement[],
  assignments: readonly RecurringScheduleResourceAssignment[],
): RecurringResourceRow[] {
  const remaining = [...assignments];
  const choices = requirements.filter(
    (requirement) => requirement.selectionMode === 'CUSTOMER_CHOICE',
  );
  const picks = new Map<EditableRequirement, RecurringScheduleResourceAssignment>();
  const take = (
    requirement: EditableRequirement,
    matches: (assignment: RecurringScheduleResourceAssignment) => boolean,
  ): void => {
    const index = remaining.findIndex(matches);
    if (index >= 0) picks.set(requirement, remaining.splice(index, 1)[0]!);
  };

  // Exact ids first: an id-less leftover must never take the pick of a requirement that names it.
  for (const requirement of choices) {
    if (requirement.id) take(requirement, (a) => a.requirementId === requirement.id);
  }
  for (const requirement of choices) {
    if (!picks.has(requirement)) {
      take(requirement, (a) => a.requirementId === null && a.resourceType === requirement.type);
    }
  }

  return requirements
    .filter((requirement) => requirement.selectionMode !== 'NONE')
    .map((requirement) => {
      const identity = {
        type: requirement.type,
        requirementId: requirement.id ?? null,
        label: requirement.label ?? null,
      };
      const pick = picks.get(requirement);
      return pick
        ? { kind: 'picked', ...identity, resourceId: pick.resourceId }
        : { kind: 'automatic', ...identity };
    });
}
