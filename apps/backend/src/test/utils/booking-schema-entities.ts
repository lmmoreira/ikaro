import { BookingEntity } from '../../contexts/booking/infrastructure/entities/booking.entity';
import { BookingLineEntity } from '../../contexts/booking/infrastructure/entities/booking-line.entity';
import { ResourceEntity } from '../../contexts/booking/infrastructure/entities/resource.entity';
import { ScheduleClosureEntity } from '../../contexts/booking/infrastructure/entities/schedule-closure.entity';
import { ScheduleOpeningEntity } from '../../contexts/booking/infrastructure/entities/schedule-opening.entity';
import { ServiceEntity } from '../../contexts/booking/infrastructure/entities/service.entity';
import {
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
} from '../../contexts/booking/infrastructure/entities/service-resource-requirement.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
} from '../../contexts/booking/infrastructure/entities/service-leg.entity';
import { ServiceClassResourcePoolEntity } from '../../contexts/booking/infrastructure/entities/service-class-resource-pool.entity';
import { ServiceBookingIntakeSchemaEntity } from '../../contexts/booking/infrastructure/entities/service-booking-intake-schema.entity';
import { BookingAttendeeEntity } from '../../contexts/booking/infrastructure/entities/booking-attendee.entity';
import { BookingLineResourceAssignmentEntity } from '../../contexts/booking/infrastructure/entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../../contexts/booking/infrastructure/entities/resource-occupancy.entity';
import { BookingQuoteRevisionEntity } from '../../contexts/booking/infrastructure/entities/booking-quote-revision.entity';
import { BookingStatusTransitionEntity } from '../../contexts/booking/infrastructure/entities/booking-status-transition.entity';
import { RecurringBookingScheduleEntity } from '../../contexts/booking/infrastructure/entities/recurring-booking-schedule.entity';
import { RecurringBookingScheduleResourceAssignmentEntity } from '../../contexts/booking/infrastructure/entities/recurring-booking-schedule-resource-assignment.entity';
import { FutureCommitmentExceptionEntity } from '../../contexts/booking/infrastructure/entities/future-commitment-exception.entity';
import { AvailabilityAlertEntity } from '../../contexts/booking/infrastructure/entities/availability-alert.entity';
import { AvailabilityAlertNotificationAttemptEntity } from '../../contexts/booking/infrastructure/entities/availability-alert-notification-attempt.entity';

/**
 * The Booking context's TypeORM entities for a harness that seeds booking rows without being the
 * booking harness: the spanning tenant-purge harness (`withAllPurgeParticipants` of
 * `createBillingIntegrationApp`), whose seed writes through them. It mirrors the context's own
 * entities in `booking-integration-app.ts`, the registered list `architecture-check`'s
 * `test-harness-registration` compares with `architecture-policy.json` (that detector reads a
 * literal array, so the booking harness cannot spread this one). A new Booking entity is added to
 * both; the spanning spec fails at seed time (`No metadata for ...`) if this one lags.
 */
export const BOOKING_SCHEMA_ENTITIES = [
  ServiceEntity,
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
  ServiceClassResourcePoolEntity,
  ServiceBookingIntakeSchemaEntity,
  BookingAttendeeEntity,
  ScheduleClosureEntity,
  ScheduleOpeningEntity,
  BookingEntity,
  BookingLineEntity,
  ResourceEntity,
  BookingLineResourceAssignmentEntity,
  ResourceOccupancyEntity,
  BookingQuoteRevisionEntity,
  BookingStatusTransitionEntity,
  RecurringBookingScheduleEntity,
  RecurringBookingScheduleResourceAssignmentEntity,
  FutureCommitmentExceptionEntity,
  AvailabilityAlertEntity,
  AvailabilityAlertNotificationAttemptEntity,
];
