import { z } from 'zod';
import {
  MAX_RECURRING_HORIZON_DAYS,
  SERVICE_PUBLIC_PROFILE_LIMITS,
  MIN_RECURRING_HORIZON_DAYS,
  PhoneErrorCode,
  TimeOfDayErrorCode,
} from '@ikaro/types';
import { AddressShapeSchema } from './address';
import { isValidTimeOfDay } from './date';
import { isValidPhoneNumber } from './phone';

// M21-S01 — shared by the backend (resource.dto.ts) and BFF (resource.schemas.ts) request
// schemas for the Resource Management endpoints; both need the identical shape with no per-app
// deviation, so this lives here directly rather than duplicated (mirrors HotsiteModuleSchema's
// own direct-reuse pattern in hotsite.ts, not buildUpdateTenantSettingsSchema's
// per-app-customization pattern in tenant-settings.ts).
const timeOfDayField = (): z.ZodString =>
  z.string().refine(isValidTimeOfDay, {
    error: 'must be HH:MM (00:00–23:59)',
    params: { code: TimeOfDayErrorCode.FORMAT_INVALID },
  });

export const DayHoursSchema = z
  .object({
    open: timeOfDayField(),
    close: timeOfDayField(),
  })
  .nullable();

export const WorkingHoursSchema = z.object({
  monday: DayHoursSchema,
  tuesday: DayHoursSchema,
  wednesday: DayHoursSchema,
  thursday: DayHoursSchema,
  friday: DayHoursSchema,
  saturday: DayHoursSchema,
  sunday: DayHoursSchema,
});

// Accepts all 4 domain ResourceType values, including 'LOCATION' — the "never manually
// created" rule (docs/API_CONTRACTS.md § Resource Management) is a domain-level 422
// (ResourceTypeNotCreatableError), not a transport-level 400. Rejecting 'LOCATION' here
// instead would surface a generic Zod 400 rather than the documented Problem Details 422
// (Codex round-4 finding, PR #457).
export const ResourceTypeSchema = z.enum(['LOCATION', 'STAFF', 'ROOM', 'EQUIPMENT']);

export const CreateResourceSchema = z
  .object({
    type: ResourceTypeSchema,
    refId: z.uuid().optional(),
    // Matches booking.resources.name's VARCHAR(255) column (docs/DATABASE_SCHEMA.md) — without
    // this, oversized input reaches persistence and can surface as a raw DB error instead of a
    // clean validation response (Codex round-5 finding, PR #457).
    name: z.string().min(1).max(255),
    workingHours: WorkingHoursSchema.nullable().optional(),
    turnoverMinutes: z.number().int().min(0).optional(),
    maxCapacity: z.number().int().positive().nullable().optional(),
  })
  .strict();

// Every field independently optional (PATCH semantics) — a manager can correct any mistake
// made at creation (including type/refId) rather than deactivate+recreate. `type` accepts all
// 4 values for the same reason CreateResourceSchema does: rejecting/assigning LOCATION is a
// domain-level 409 (ResourceLocationTypeImmutableError), not a transport-level 400. `.default({})`
// lets an empty/omitted body through Zod (docs/CODE_STANDARDS.md's PATCH-all-optional-fields
// rule) — the use case then has nothing to change and returns the resource as-is (user decision,
// PR #457 round 9+, broadening this from workingHours-only).
export const UpdateResourceSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    type: ResourceTypeSchema.optional(),
    refId: z.uuid().nullable().optional(),
    workingHours: WorkingHoursSchema.nullable().optional(),
    turnoverMinutes: z.number().int().min(0).optional(),
    maxCapacity: z.number().int().positive().nullable().optional(),
  })
  .strict()
  .default({});

// M22-S01 — shared by the backend (resource-requirement.dto.ts, create-service.dto.ts,
// update-service.dto.ts, update-service-resource-requirements.dto.ts,
// update-service-legs.dto.ts) and BFF (services.schemas.ts) request schemas for the
// Service resource-requirements/legs/booking-model endpoints; both need the identical
// shape with no per-app deviation (same direct-reuse pattern as CreateResourceSchema above).
export const BookingModelSchema = z.enum(['APPOINTMENT', 'SESSION']);

// Upper bounds are business-context maxima, not domain-tested limits — no AC specifies an exact
// number. They exist to cap the wholesale delete/reinsert write and the full-collection read
// every service load hydrates (typeorm-service.repository.ts), not to model a real product rule.
// A car wash/small-service-business bundle or leg count is realistically single-digit; 50/20
// leave generous headroom without allowing an unbounded payload to blow up either side.
// A duplicate ID inside one of these arrays would otherwise reach a composite-primary-key pool
// table (service_resource_requirement_pool / service_class_resource_pool) as an unhandled
// unique-constraint violation (500) instead of a clean 400 — reject it here instead.
function uniqueUuidArray(max: number) {
  return z
    .array(z.uuid())
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, { error: 'must not contain duplicate IDs' });
}

// TD72: `id` identifies a requirement across edits (optional on write: a client that omits it is
// matched by type) and `label` names it. Absent label keeps the stored one, null clears it.
export const ResourceRequirementSchema = z.object({
  id: z.uuid().optional(),
  label: z.string().trim().min(1).max(80).nullable().optional(),
  type: ResourceTypeSchema,
  selectionMode: z.enum(['NONE', 'CUSTOMER_CHOICE', 'AUTO_ANY', 'AUTO_FUNGIBLE_POOL']),
  resourcePoolIds: uniqueUuidArray(50).nullable().optional(),
  requiredQuantity: z.number().int().positive().optional(),
});

export const ServiceLegSchema = z.object({
  id: z.uuid().optional(),
  legIndex: z.number().int().min(0),
  name: z.string().min(1),
  durationMinutes: z.number().int().positive(),
  resourceRequirements: z.array(ResourceRequirementSchema).min(1).max(20),
  transitionGapAfterMinutes: z.number().int().min(0).optional(),
});

// M23-S01 — customer's CUSTOMER_CHOICE pick(s) on POST /bookings (guest + authenticated), shared
// by the backend DTOs and the BFF's identical bookings.schemas.ts shape (same direct-reuse
// pattern as ResourceRequirementSchema above). TD72: a pick names the requirement it fills by id,
// which says the service, the leg and the type at once and tells two requirements of one type
// apart. AUTO_ANY/AUTO_FUNGIBLE_POOL/NONE requirements ignore a pick that names them — an
// extraneous entry is never a validation error at this layer, only unused; an id that belongs to no
// requested service is a domain-level 422 (BOOKING_RESOURCE_REQUIREMENT_UNKNOWN).
export const RequirementResourceSelectionSchema = z.object({
  requirementId: z.uuid(),
  resourceId: z.uuid(),
});

// The shape that predates requirement ids, accepted until TD72 Story 7 removes it: serviceId
// addresses the booking line (a basket can hold up to 20 services); legIndex is set only for a
// legged service's per-leg choice; resourceType says which requirement of that service or leg.
export const LegacyResourceSelectionSchema = z.object({
  serviceId: z.uuid(),
  legIndex: z.number().int().min(0).nullable().optional(),
  resourceType: ResourceTypeSchema,
  resourceId: z.uuid(),
});

export const ResourceSelectionSchema = z.union([
  RequirementResourceSelectionSchema,
  LegacyResourceSelectionSchema,
]);

// M23-S29 — the same selection items as ResourceSelectionSchema, encoded for a GET query string as
// one comma-joined param (the `serviceIds` convention; a repeated param would be serialized as
// `key[]=` by axios in the BFF). Two grammars, never mixed in one list:
//   `<serviceId>:<requirementId>:<resourceId>,…`                      (current)
//   `<serviceId>:<legIndex or ->:<resourceType>:<resourceId>,…`       (legacy, until Story 7)
const RESOURCE_SELECTION_QUERY_MAX_ITEMS = 100;
const RESOURCE_SELECTION_QUERY_MESSAGE =
  'resourceSelections must be comma-separated <serviceId>:<requirementId>:<resourceId> items (or, for the legacy form, <serviceId>:<legIndex or ->:<resourceType>:<resourceId>), not both';

export const ResourceSelectionsQuerySchema = z.preprocess((raw, ctx) => {
  if (typeof raw !== 'string') return raw;
  const items = raw.split(',').map((item) => item.split(':'));
  const partCount = items[0].length;
  if (
    items.length > RESOURCE_SELECTION_QUERY_MAX_ITEMS ||
    (partCount !== 3 && partCount !== 4) ||
    items.some((p) => p.length !== partCount)
  ) {
    ctx.issues.push({ code: 'custom', message: RESOURCE_SELECTION_QUERY_MESSAGE, input: raw });
    return z.NEVER;
  }
  if (partCount === 3) {
    // The service id is redundant (a requirement belongs to exactly one service) but part of the
    // grammar, so a malformed one is still rejected; it is not carried into the parsed pick.
    if (items.some(([serviceId]) => !z.uuid().safeParse(serviceId).success)) {
      ctx.issues.push({ code: 'custom', message: RESOURCE_SELECTION_QUERY_MESSAGE, input: raw });
      return z.NEVER;
    }
    return items.map(([, requirementId, resourceId]) => ({ requirementId, resourceId }));
  }
  return items.map(([serviceId, legIndex, resourceType, resourceId]) => ({
    serviceId,
    legIndex: legIndex === '-' ? null : Number(legIndex),
    resourceType,
    resourceId,
  }));
}, z.array(ResourceSelectionSchema));

// The chosen duration of a CUSTOMER_SELECTED service as a GET query param (availability) — coerced
// from its query string. Domain range validation (min/max/increment) stays in BookingQuoteService.
export const DurationMinutesQuerySchema = z.coerce.number().int().positive();

// GET /services/:id/quote?durationMinutes= — optional at the boundary: a FIXED-duration service
// ignores it, and a CUSTOMER_SELECTED service without one is a domain-level 422.
export const QuoteServiceDurationQuerySchema = z.object({
  durationMinutes: DurationMinutesQuerySchema.optional(),
});

// Validate-only variant for a proxy that forwards the query string verbatim (the BFF): the raw
// string is kept, because re-serializing the parsed array would not round-trip through axios.
export const ResourceSelectionsQueryStringSchema = z
  .string()
  .refine((raw) => ResourceSelectionsQuerySchema.safeParse(raw).success, {
    error: RESOURCE_SELECTION_QUERY_MESSAGE,
  });

// resourceId is a manager/staff view of one resource's own schedule; resourceSelections pins
// customer picks onto the service's own requirements — the two never combine.
export const RESOURCE_ID_EXCLUDES_SELECTIONS_MESSAGE =
  'resourceId and resourceSelections are mutually exclusive';

export function isResourceIdExclusiveOfSelections(query: {
  resourceId?: string;
  resourceSelections?: unknown;
}): boolean {
  return query.resourceId === undefined || query.resourceSelections === undefined;
}

// M23-S02 (UC-067/068) — shared by the backend DTOs and the BFF's identical bookings.schemas.ts
// shape (same direct-reuse pattern as ResourceSelectionSchema above). At most one service in a
// request's basket may be CUSTOMER_SELECTED/intake-bearing (enforced at the use-case level, not
// here — it depends on which Service each field's owning line resolves to).
// intakeAnswers keys are ServiceIntakeQuestion.fieldKey; values are free text or a yes/no answer,
// matching ServiceIntakeQuestionType ('FREE_TEXT' | 'BOOLEAN'). Bounded (key length mirrors
// ServiceIntakeQuestionSchema.fieldKey's own max(100); value length and entry count are generous
// business-context ceilings, same rationale as uniqueUuidArray's own bounds above) — an
// unconstrained z.record() would otherwise accept an unbounded payload at this exact boundary.
export const BookingIntakeAnswersSchema = z
  .record(z.string().min(1).max(100), z.union([z.string().max(2000), z.boolean()]))
  .refine((answers) => Object.keys(answers).length <= 50, {
    error: 'must not contain more than 50 answers',
  });

export const BookingAttendeeInputSchema = z.object({
  name: z.string().trim().min(1).max(255),
  isMinor: z.boolean().optional(),
});

export const ClassResourceSlotSchema = z.object({
  type: ResourceTypeSchema,
  // .min(1) — unlike ResourceRequirement's nullable resourcePoolIds (null = unrestricted, a
  // meaningful state), eligibleResourceIds has no "unrestricted" fallback: a slot with zero
  // resources can't round-trip through persistence (service_class_resource_pool has one row per
  // (service, type, resourceId) — zero resources means zero rows, indistinguishable on reload
  // from no slot declared at all for that type).
  eligibleResourceIds: uniqueUuidArray(50).min(1),
});

// No .min(2) here on purpose — UC-052 A1's "fewer than 2 legs" rejection is a domain-level
// 422 (BookingServiceLegsTooFewError), not a generic Zod 400; a Zod-level minimum would make
// that error code unreachable.
// No .min(1) here on purpose (TD51-S00): an empty flat list is the supported resource-free
// service (it books against the degenerate LOCATION requirement). Each leg's own list in
// ServiceLegSchema keeps .min(1) — a leg with no resource is not a configuration.
export const UpdateServiceResourceRequirementsSchema = z.object({
  resourceRequirements: z.array(ResourceRequirementSchema).max(20),
});

export const UpdateServiceLegsSchema = z.object({
  legs: z.array(ServiceLegSchema).max(20),
});

// M22-S02 — shared by the backend (update-service-booking-policy.dto.ts,
// publish-service-intake-schema.dto.ts) and BFF (services.schemas.ts) request schemas for the
// Service booking-policy/intake-schema endpoints (same direct-reuse pattern as
// UpdateServiceResourceRequirementsSchema above).
export const ServiceApprovalModeSchema = z.enum(['AUTO_CONFIRM', 'MANUAL_APPROVAL']);
export const ServiceDurationPolicySchema = z.enum(['FIXED', 'CUSTOMER_SELECTED']);
export const ServicePricingPolicySchema = z.enum(['FIXED', 'PER_TIME_INCREMENT']);

// Every override field is independently nullable+optional: omitted = leave unchanged, null =
// explicitly clear back to the inherited tenant/platform default (mirrors UpdateResourceSchema's
// refId precedent above). Bounds mirror each field's tenant-setting counterpart
// (docs/TENANTS_SETTINGS_SCHEMA.md) where one exists.
// Every cross-field business invariant (durationMaxMinutes >= durationMinMinutes, the
// durationPolicy/pricingPolicy pairing, and each policy's own detail-field completeness) is
// deliberately NOT checked here: PATCH semantics resolve a request against the *current* saved
// policy before the domain layer ever validates it (update-service-booking-policy.use-case.ts's
// resolvePolicy()), so a Zod-level check scoped to one request body can't see the fully-resolved
// state a partial PATCH produces — these are domain-level 422s
// (ServiceDurationPolicyRequiresPricingError, ServiceBookingPolicyInvalidError), same reasoning
// as UpdateServiceLegsSchema's missing .min(2) above.
export const UpdateServiceBookingPolicySchema = z
  .object({
    defaultApprovalMode: ServiceApprovalModeSchema.nullable().optional(),
    manualHoldMinutes: z.number().int().positive().nullable().optional(),
    cancellationWindowHoursOverride: z.number().int().min(0).max(720).nullable().optional(),
    rescheduleWindowHoursOverride: z.number().int().min(0).max(720).nullable().optional(),
    minBookingAdvanceHoursOverride: z.number().int().min(0).max(8760).nullable().optional(),
    maxBookingAdvanceDaysOverride: z.number().int().min(1).max(365).nullable().optional(),
    recurrenceEligible: z.boolean().optional(),
    recurringHorizonDays: z
      .number()
      .int()
      .min(MIN_RECURRING_HORIZON_DAYS)
      .max(MAX_RECURRING_HORIZON_DAYS)
      .nullable()
      .optional(),
    availabilityAlertEligible: z.boolean().optional(),
    durationPolicy: ServiceDurationPolicySchema.optional(),
    durationMinMinutes: z.number().int().positive().nullable().optional(),
    durationMaxMinutes: z.number().int().positive().nullable().optional(),
    durationIncrementMinutes: z.number().int().positive().nullable().optional(),
    pricingPolicy: ServicePricingPolicySchema.optional(),
    pricingIncrementMinutes: z.number().int().positive().nullable().optional(),
    pricePerIncrementAmount: z.number().positive().nullable().optional(),
    minimumChargeAmount: z.number().positive().nullable().optional(),
  })
  .default({});

// UC-054's typed markers — generic input shapes only (M22-S04, 2026-09-19: 'PICKUP_ADDRESS' and
// 'NAMED_ATTENDEES' removed as redundant with the Details-tab pickup-address toggle and the
// Participantes card's own two checkboxes).
export const ServiceIntakeQuestionTypeSchema = z.enum(['FREE_TEXT', 'BOOLEAN']);

export const ServiceIntakeQuestionSchema = z.object({
  fieldKey: z.string().min(1).max(100),
  label: z.string().min(1).max(500),
  type: ServiceIntakeQuestionTypeSchema,
  required: z.boolean(),
});

// No upper bound precedent exists for this shape (JSONB, not a normalized child table like
// resourceRequirements/legs) — 50 is a generous business-context ceiling, same rationale as
// uniqueUuidArray's own bound above.
export const PublishServiceIntakeSchemaSchema = z.object({
  questions: z
    .array(ServiceIntakeQuestionSchema)
    .min(1)
    .max(50)
    .refine((questions) => new Set(questions.map((q) => q.fieldKey)).size === questions.length, {
      error: 'fieldKey must be unique across questions',
    }),
  consentText: z.string().min(1).max(5000),
  requiresNamedAttendees: z.boolean().optional(),
  participantCountRequired: z.boolean().optional(),
});

// TD42 — schedule query shapes the backend DTO and the BFF schema need identically, with no
// per-app deviation, so they live here once instead of as two hand-written copies (same
// direct-reuse rationale as the Resource schemas above). Dates use Zod's calendar-aware
// z.iso.date(), which deriveViolation maps to CalendarDateErrorCode.FORMAT_INVALID.
export const ScheduleDayGridQuerySchema = z.object({
  date: z.iso.date({ error: 'date must be a valid YYYY-MM-DD calendar date' }),
});

export const ScheduleClosuresRangeQuerySchema = z.object({
  from: z.iso.date({ error: 'from must be a valid YYYY-MM-DD calendar date' }),
  to: z.iso.date({ error: 'to must be a valid YYYY-MM-DD calendar date' }),
  resourceId: z.uuid().optional(),
});

// M23-S04 — the backend DTO and the BFF schema need this identically, with no per-app deviation
// (bad-smell-audit BFF-5), so it lives here once instead of as two hand-written copies. WEEKLY-only
// for MVP (locked in during M23-S04 story-discovery) — docs/DOMAIN_MODEL.md §
// RecurringBookingSchedule.
export const RecurrenceRuleSchema = z.object({
  frequency: z.literal('WEEKLY'),
  daysOfWeek: z
    .array(z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']))
    .min(1),
  startTime: timeOfDayField(),
  durationMinutes: z.number().int().positive(),
});

// M23-S04 — the backend DTO and the BFF schema previously hand-wrote two independent copies of
// this request body; the backend's copy carried a `.refine()` requiring exactly one resourceId
// for FIXED_ASSIGNMENT that the BFF's copy silently lacked, letting an invalid request reach the
// backend instead of being rejected consistently at the BFF boundary (bad-smell-audit finding,
// same direct-reuse pattern as RecurrenceRuleSchema above).
// TD72 Story 3 — a recurring pick names the requirement it fills by id (the service is the
// request's own, so no serviceId or legIndex). The { resourceType } entry predates requirement ids
// and is accepted until Story 7 removes it (the web still sends it); the backend resolves it only
// when exactly one CUSTOMER_CHOICE requirement of the service has that type.
export const RecurringResourceSelectionSchema = z.union([
  RequirementResourceSelectionSchema,
  z.object({ resourceType: ResourceTypeSchema, resourceId: z.uuid() }),
]);

export const RequestRecurringBookingScheduleBodySchema = z.object({
  serviceId: z.uuid(),
  recurrence: RecurrenceRuleSchema,
  // TD49 Story 0 — one entry per CUSTOMER_CHOICE requirement of the service, keyed by requirement
  // id like a one-off booking's resourceSelections (TD72 Story 3). An entry that names any other
  // requirement is ignored, an id the service does not hold is a 422; a service with no
  // CUSTOMER_CHOICE requirement (the default shape, or only automatic requirements) sends none. The
  // assignment policy is not part of the request: the server derives it from the service.
  resourceSelections: z.array(RecurringResourceSelectionSchema).max(20).optional(),
  startsOn: z.iso.date(),
  // Required: a schedule is a fixed term, never open-ended. The upper bound (the service's
  // maximum term) depends on the service, so the aggregate enforces it, not this schema.
  endsOn: z.iso.date(),
  // Present only when STAFF|MANAGER creates on a customer's behalf — CUSTOMER callers always
  // act on their own customerId (taken from the JWT, never this field).
  customerId: z.uuid().optional(),
  // M23-S35 — the customer's previous schedule this request continues. Only a hint for the
  // backend's renewal rules (same pattern, starting by the day after that schedule ends, skips
  // the booking window); never stored, and a request that does not qualify is a new schedule.
  renewsScheduleId: z.uuid().optional(),
});

// TD45 Story 1 — the backend DTO and the BFF query schema take the identical params (limit/offset
// pass straight through), so it lives here once (bad-smell-audit BFF-5) rather than as two copies.
// `status` omitted → every status; the filter only narrows (M23-S13's approval queue passes
// PENDING_APPROVAL). Same limit bounds as the Booking list (default 25, max 100).
export const ListRecurringBookingSchedulesQuerySchema = z.object({
  status: z.enum(['PENDING_APPROVAL', 'ACTIVE', 'CANCELLED', 'ENDED']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

// M23-S06 (UC-072, UC-076) — the availability-alert bodies are identical in the backend DTOs and
// the BFF schemas (no per-app deviation), so they live here once (bad-smell-audit BFF-5). The
// timezone is never part of the body: it is always the tenant's. `expiresAt` is optional — the
// aggregate defaults, caps and clamps it. Cross-field rules (range order, which fields belong to
// which criteria type) are enforced by the aggregate, which also covers the PATCH merge.
const AlertWeekdaySchema = z.enum([
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
]);

const alertCriteriaShape = {
  acceptableStartAt: z.iso.datetime({ offset: true }).optional(),
  acceptableEndAt: z.iso.datetime({ offset: true }).optional(),
  weekdays: z.array(AlertWeekdaySchema).min(1).optional(),
  localStartTime: timeOfDayField().optional(),
  localEndTime: timeOfDayField().optional(),
};

const alertMatchingShape = {
  preferredResourceId: z.uuid().nullable().optional(),
  durationMinutes: z.number().int().positive().nullable().optional(),
  participantCount: z.number().int().positive().nullable().optional(),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
};

const AlertCriteriaTypeSchema = z.enum(['ONE_TIME_RANGE', 'WEEKLY_PREFERENCE']);

export const CreateAvailabilityAlertBodySchema = z.object({
  serviceId: z.uuid(),
  criteriaType: AlertCriteriaTypeSchema,
  ...alertCriteriaShape,
  ...alertMatchingShape,
});

// Every field optional: a PATCH that carries any criteria field is re-validated as a whole by the
// aggregate against the alert's current values (UC-076).
export const UpdateAvailabilityAlertBodySchema = z
  .object({
    criteriaType: AlertCriteriaTypeSchema.optional(),
    ...alertCriteriaShape,
    ...alertMatchingShape,
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

// M23-S09 (UC-074) — the no-show request bodies are identical in the backend DTOs and the BFF
// body schemas (no per-app deviation), so they live here once (bad-smell-audit BFF-5). The mark
// reason is an optional internal note; the correction accepts COMPLETED only and requires a
// 10–500 character reason (the audit trail for the correction).
export const MarkBookingNoShowSchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .default({});

export const CorrectBookingNoShowSchema = z.object({
  correctedStatus: z.literal('COMPLETED'),
  reason: z.string().trim().min(10).max(500),
});

// M23-S39 (UC-108) — body of `POST /bookings/staff`, shared by the BFF and the backend so the two
// can never drift. It is the guest booking body (RequestBookingSchema, which stays per-app) minus
// `beforeServicePhotoUrls` — the staff flow collects no photos — plus exactly one way to say who
// the booking is for. Both shapes are strict: a body that names `customerId` *and* any contact
// field, that names neither, or that carries `approvedBy`/`createdByStaffId` is a 400 — the acting
// staff id comes from the request context only.
const staffBookingShape = {
  scheduledAt: z.iso.datetime(),
  // Same bound as the guest and authenticated bodies (a basket locks every distinct service).
  serviceIds: z.array(z.uuid()).min(1).max(20),
  pickupAddress: AddressShapeSchema.optional(),
  notes: z.string().trim().min(1).max(1000).optional(),
  resourceSelections: z.array(ResourceSelectionSchema).max(100).optional(),
  durationMinutes: z.number().int().positive().optional(),
  participantCount: z.number().int().positive().optional(),
  intakeSchemaVersion: z.number().int().positive().optional(),
  intakeAnswers: BookingIntakeAnswersSchema.optional(),
  consentAccepted: z.boolean().optional(),
  attendees: z.array(BookingAttendeeInputSchema).max(50).optional(),
};

// A customer of the tenant — name, email, phone and default address come from the Customer row.
const StaffBookingForCustomerSchema = z.strictObject({
  ...staffBookingShape,
  customerId: z.uuid(),
});

// A person who is not in the system — a Customer needs a Google account, so staff book them as a
// guest. Name, phone and email are all required (UC-001 contact rules).
const StaffBookingForGuestSchema = z.strictObject({
  ...staffBookingShape,
  contactEmail: z.email(),
  // bookings.contact_name is VARCHAR(255): an oversized name is a 400, not a database error.
  contactName: z.string().min(1).max(255),
  contactPhone: z.string().refine((v) => isValidPhoneNumber(v), {
    error: 'contactPhone must be in E.164 format',
    params: { code: PhoneErrorCode.FORMAT_INVALID },
  }),
  contactAddress: AddressShapeSchema.optional(),
});

export const CreateBookingByStaffSchema = z.union([
  StaffBookingForCustomerSchema,
  StaffBookingForGuestSchema,
]);

export type CreateBookingByStaffBody = z.infer<typeof CreateBookingByStaffSchema>;

// TD56-S03 — PATCH /services/:id/public-page. Backend DTO and BFF schema both build on these. Bounds
// come from @ikaro/types so the value object, this schema and the dashboard share one set; the
// aggregate re-checks them (these only reject a malformed request early).
const servicePublicImagePath = z
  .string()
  .trim()
  .min(1)
  .max(SERVICE_PUBLIC_PROFILE_LIMITS.imagePath);

export const ServicePublicProfileSchema = z.object({
  coverImageUrl: servicePublicImagePath.nullable().optional(),
  galleryImageUrls: z
    .array(servicePublicImagePath)
    .max(SERVICE_PUBLIC_PROFILE_LIMITS.galleryImages)
    .optional(),
  longDescription: z
    .string()
    .max(SERVICE_PUBLIC_PROFILE_LIMITS.longDescription)
    .nullable()
    .optional(),
  inclusions: z
    .array(z.string().max(SERVICE_PUBLIC_PROFILE_LIMITS.inclusionLength))
    .max(SERVICE_PUBLIC_PROFILE_LIMITS.inclusions)
    .optional(),
  preparationNotes: z
    .string()
    .max(SERVICE_PUBLIC_PROFILE_LIMITS.preparationNotes)
    .nullable()
    .optional(),
});

export const UpdateServicePublicPageSchema = z
  .object({
    published: z.boolean().optional(),
    profile: ServicePublicProfileSchema.nullable().optional(),
  })
  .default({});
