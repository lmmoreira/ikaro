import type { ResourceType } from './enums';
import type { Money, MoneyAmount } from './money';

export type ServiceBookingModel = 'APPOINTMENT' | 'SESSION';
export type ResourceRequirementSelectionMode =
  'NONE' | 'CUSTOMER_CHOICE' | 'AUTO_ANY' | 'AUTO_FUNGIBLE_POOL';

export interface ResourceRequirementItem {
  id: string;
  label: string | null;
  type: ResourceType;
  selectionMode: ResourceRequirementSelectionMode;
  resourcePoolIds: string[] | null;
  requiredQuantity: number;
}

export interface ServiceLegItem {
  id: string;
  legIndex: number;
  name: string;
  durationMinutes: number;
  resourceRequirements: ResourceRequirementItem[];
  transitionGapAfterMinutes: number;
}

// Request-side counterpart of ResourceRequirementItem — resourcePoolIds/requiredQuantity are
// optional on write (server defaults apply), always populated on read.
export interface ResourceRequirementRequestItem {
  id?: string;
  label?: string | null;
  type: ResourceType;
  selectionMode: ResourceRequirementSelectionMode;
  resourcePoolIds?: string[] | null;
  requiredQuantity?: number;
}

export interface UpdateServiceResourceRequirementsRequest {
  resourceRequirements: ResourceRequirementRequestItem[];
}

export interface ServiceLegRequestItem {
  id?: string;
  legIndex: number;
  name: string;
  durationMinutes: number;
  resourceRequirements: ResourceRequirementRequestItem[];
  transitionGapAfterMinutes?: number;
}

export interface UpdateServiceLegsRequest {
  legs: ServiceLegRequestItem[];
}

// The effective window is resolved by the backend on read — never part of a request.
export type UpdateServiceBookingPolicyRequest = Partial<
  Omit<
    ServiceBookingPolicyItem,
    'effectiveMinBookingAdvanceHours' | 'effectiveMaxBookingAdvanceDays'
  >
>;

export interface ClassResourceSlotItem {
  type: ResourceType;
  eligibleResourceIds: string[];
}

export type ServiceApprovalMode = 'AUTO_CONFIRM' | 'MANUAL_APPROVAL';
export type ServiceDurationPolicy = 'FIXED' | 'CUSTOMER_SELECTED';
export type ServicePricingPolicy = 'FIXED' | 'PER_TIME_INCREMENT';

// Bounds of a recurring schedule's maximum term (ServiceBookingPolicyItem.recurringHorizonDays).
// 180 = 2x the 90-day platform default: every occurrence of the term is materialized at creation,
// so the ceiling bounds one request's work. Lives here, not in @ikaro/validation, because the
// dashboard form must validate against the same numbers and apps/web never consumes
// @ikaro/validation; the shared request schema imports them from here.
export const MIN_RECURRING_HORIZON_DAYS = 1;
export const MAX_RECURRING_HORIZON_DAYS = 180;

// Platform default when ServiceBookingPolicyItem.recurringHorizonDays is null — the schedule's
// maximum term. Shared so the backend's term check and the customer form's date limit cannot
// drift apart.
export const DEFAULT_RECURRING_HORIZON_DAYS = 90;

export interface ServiceBookingPolicyItem {
  defaultApprovalMode: ServiceApprovalMode | null;
  manualHoldMinutes: number | null;
  cancellationWindowHoursOverride: number | null;
  rescheduleWindowHoursOverride: number | null;
  minBookingAdvanceHoursOverride: number | null;
  maxBookingAdvanceDaysOverride: number | null;
  // The window the service really has: its override clamped to the tenant window, resolved on
  // every read by the backend (never persisted).
  effectiveMinBookingAdvanceHours: number;
  effectiveMaxBookingAdvanceDays: number;
  recurrenceEligible: boolean;
  recurringHorizonDays: number | null;
  availabilityAlertEligible: boolean;
  durationPolicy: ServiceDurationPolicy;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  durationIncrementMinutes: number | null;
  pricingPolicy: ServicePricingPolicy;
  pricingIncrementMinutes: number | null;
  pricePerIncrementAmount: number | null;
  minimumChargeAmount: number | null;
}

// TD56-S03 — a service's own public page (UC-013 A5 / UC-109). One closed set of bounds, shared by
// the backend value object, the request schema (@ikaro/validation) and the dashboard tab.
export const SERVICE_PUBLIC_PROFILE_LIMITS = {
  galleryImages: 8,
  longDescription: 4000,
  inclusions: 12,
  inclusionLength: 120,
  preparationNotes: 1000,
  imagePath: 512,
} as const;

export interface ServicePublicProfileItem {
  coverImageUrl: string | null;
  galleryImageUrls: string[];
  longDescription: string | null;
  inclusions: string[];
  preparationNotes: string | null;
}

// PATCH /services/:id/public-page — every field optional: an omitted one is unchanged, a null
// profile clears the stored content. The slug is never sent: the system generates it on first publish.
export interface UpdateServicePublicPageRequest {
  published?: boolean;
  profile?: Partial<ServicePublicProfileItem> | null;
}

export interface CreateServiceRequest {
  name: string;
  description?: string;
  priceAmount: number;
  durationMinutes: number;
  loyaltyPointsValue: number;
  requiresPickupAddress?: boolean;
  isActive?: boolean;
  bookingModel?: ServiceBookingModel;
  classResourceSlots?: ClassResourceSlotItem[];
}

export interface UpdateServiceRequest {
  name?: string;
  description?: string | null;
  priceAmount?: number;
  durationMinutes?: number;
  loyaltyPointsValue?: number;
  requiresPickupAddress?: boolean;
  // null clears the override (the service inherits the tenant's current default); 0 = no buffer.
  bufferAfterMinutes?: number | null;
  bookingModel?: ServiceBookingModel;
  // Only meaningful (and required) when this same request converts bookingModel to SESSION —
  // mirrors CreateServiceRequest's identical field.
  classResourceSlots?: ClassResourceSlotItem[];
}

export interface ServiceResponse {
  id: string;
  tenantId: string;
  name: string;
  description?: string;
  price: Money;
  durationMinutes: number;
  loyaltyPointsValue: number;
  requiresPickupAddress: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StaffServiceResponse {
  serviceId: string;
  name: string;
  description: string | null;
  price: MoneyAmount;
  durationMinutes: number;
  loyaltyPointsValue: number;
  requiresPickupAddress: boolean;
  isActive: boolean;
  createdAt: string;
  bookingModel: ServiceBookingModel;
  resourceRequirements: ResourceRequirementItem[];
  // null = inherits the tenant's current serviceBufferMinutes; a number (incl. 0) is the override.
  bufferAfterMinutes: number | null;
  // The tenant's current serviceBufferMinutes — what the service inherits while bufferAfterMinutes
  // is null (effective buffer = bufferAfterMinutes ?? tenantDefaultBufferMinutes); null where no
  // buffer applies (legged and SESSION services).
  tenantDefaultBufferMinutes: number | null;
  legs: ServiceLegItem[] | null;
  classResourceSlots: ClassResourceSlotItem[] | null;
  bookingPolicy: ServiceBookingPolicyItem;
  publicPagePublished: boolean;
  // Read-only: null until the first publish, then fixed.
  publicSlug: string | null;
  publicProfile: ServicePublicProfileItem | null;
}

export interface StaffServiceListResponse {
  items: StaffServiceResponse[];
  total: number;
}

// UC-054 (booking-intake schema) — added M22-S04. Not part of StaffServiceResponse; read via its
// own GET /services/:id/intake-schema endpoint since it's an independent, versioned aggregate
// (docs/ENGINEERING_RULES_BACKEND.md § "A versioned, append-only child concept").
export type ServiceIntakeQuestionType = 'FREE_TEXT' | 'BOOLEAN';

// GET /services/:id/intake-schema returns the active version plus at most this many of the most
// recent previous versions — the schema is append-only, so an uncapped history would grow the
// edit-page payload with every publish. Older versions stay stored, they are just not listed.
export const SERVICE_INTAKE_HISTORY_LIMIT = 5;

export interface ServiceIntakeQuestionItem {
  fieldKey: string;
  label: string;
  type: ServiceIntakeQuestionType;
  required: boolean;
}

export interface ServiceIntakeSchemaVersion {
  id: string;
  version: number;
  questions: ServiceIntakeQuestionItem[];
  consentText: string;
  consentVersion: number;
  requiresNamedAttendees: boolean;
  participantCountRequired: boolean;
  createdAt: string;
}

export interface ServiceIntakeSchemaResponse {
  active: ServiceIntakeSchemaVersion | null;
  history: ServiceIntakeSchemaVersion[];
}

// UC-068 step 1 (M23-S02) — the customer/guest-facing GET .../intake-schema/public response:
// active version only, never history (a customer has no reason to see prior form versions).
export interface PublicServiceIntakeSchemaResponse {
  active: ServiceIntakeSchemaVersion | null;
}

// GET /services/:id/edit-view — the Serviços edit page's composite read (M22-S04): the service plus
// its intake schema in one BFF response, so `apps/web` never fans out and merges two endpoints
// itself (docs/BFF_ARCHITECTURE.md § composite views belong in the BFF).
export interface StaffServiceEditViewResponse {
  service: StaffServiceResponse;
  intakeSchema: ServiceIntakeSchemaResponse;
}

export interface PublishServiceIntakeSchemaRequest {
  questions: ServiceIntakeQuestionItem[];
  consentText: string;
  requiresNamedAttendees?: boolean;
  participantCountRequired?: boolean;
}
