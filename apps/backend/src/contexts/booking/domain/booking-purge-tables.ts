/**
 * Every table of the `booking` schema, in the order a tenant purge erases them (UC-132, M27-S06):
 * children before parents, derived from the real foreign keys. A foreign key is `(tenant_id, id)`
 * composite and most have no `ON DELETE` to rely on (a few pool tables cascade, but the purge
 * never depends on it), so a parent listed before a child would fail the whole batch. The one place the names live; a new `booking` table is one more
 * entry here, and the schema-completeness integration test fails until it is added.
 *
 * `recurring_booking_schedule_exceptions` is absent on purpose: migration `1748500000021` dropped it.
 */
export const BOOKING_PURGE_TABLES = [
  'resource_occupancy',
  'booking_line_resource_assignments',
  'availability_alert_notification_attempts',
  'availability_alerts',
  'booking_status_transitions',
  'booking_quote_revisions',
  'booking_attendees',
  'booking_lines',
  'bookings',
  'recurring_booking_schedule_resource_assignments',
  'recurring_booking_schedules',
  'future_commitment_exceptions',
  // Their nullable `resource_id` FK points at `resources`, so they go before it.
  'schedule_closures',
  'schedule_openings',
  'service_leg_resource_requirement_pool',
  'service_leg_resource_requirements',
  'service_legs',
  'service_resource_requirement_pool',
  'service_resource_requirements',
  'service_class_resource_pool',
  'service_booking_intake_schema',
  'services',
  'resources',
] as const;

export type BookingPurgeTable = (typeof BOOKING_PURGE_TABLES)[number];
