import type { ServicePublicProfileItem } from '@ikaro/types';

export type ServiceBookingModel = 'APPOINTMENT' | 'SESSION';
export type ResourceRequirementSelectionMode =
  'NONE' | 'CUSTOMER_CHOICE' | 'AUTO_ANY' | 'AUTO_FUNGIBLE_POOL';

export interface ResourceRequirementDetail {
  id: string;
  label: string | null;
  type: string;
  selectionMode: ResourceRequirementSelectionMode;
  resourcePoolIds: string[] | null;
  requiredQuantity: number;
}

export interface ServiceLegDetail {
  id: string;
  legIndex: number;
  name: string;
  durationMinutes: number;
  resourceRequirements: ResourceRequirementDetail[];
  transitionGapAfterMinutes: number;
}

export interface ClassResourceSlotDetail {
  type: string;
  eligibleResourceIds: string[];
}

export type ServiceApprovalMode = 'AUTO_CONFIRM' | 'MANUAL_APPROVAL';
export type ServiceDurationPolicy = 'FIXED' | 'CUSTOMER_SELECTED';
export type ServicePricingPolicy = 'FIXED' | 'PER_TIME_INCREMENT';

export interface ServiceBookingPolicyDetail {
  defaultApprovalMode: ServiceApprovalMode | null;
  manualHoldMinutes: number | null;
  cancellationWindowHoursOverride: number | null;
  rescheduleWindowHoursOverride: number | null;
  minBookingAdvanceHoursOverride: number | null;
  maxBookingAdvanceDaysOverride: number | null;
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

export interface ServiceDetail {
  id: string;
  name: string;
  description: string | null;
  price: { amount: number; currency: string; formatted: string };
  durationMinutes: number;
  loyaltyPointsValue: number;
  requiresPickupAddress: boolean;
  isActive: boolean;
  createdAt: string;
  bookingModel: ServiceBookingModel;
  resourceRequirements: ResourceRequirementDetail[];
  bufferAfterMinutes: number | null;
  tenantDefaultBufferMinutes: number | null;
  legs: ServiceLegDetail[] | null;
  classResourceSlots: ClassResourceSlotDetail[] | null;
  bookingPolicy: ServiceBookingPolicyDetail;
  publicPagePublished: boolean;
  publicSlug: string | null;
  publicProfile: ServicePublicProfileItem | null;
}

export interface ServiceListResponse {
  items: ServiceDetail[];
}

export interface UpdateServiceResourceRequirementsResult {
  id: string;
  resourceRequirements: ResourceRequirementDetail[];
}

export interface UpdateServiceLegsResult {
  id: string;
  legs: ServiceLegDetail[];
  totalSpanMinutes: number;
}

export interface UpdateServicePublicPageResult {
  id: string;
  publicPagePublished: boolean;
  publicSlug: string | null;
  publicProfile: ServicePublicProfileItem | null;
}

// Backend GET /services/by-slug/:publicSlug (UC-109).
export interface GetPublicServiceBySlugResult {
  id: string;
  name: string;
  description: string | null;
  price: { amount: number; currency: string; formatted: string };
  durationMinutes: number;
  loyaltyPointsValue: number;
  durationPolicy: ServiceDurationPolicy;
  publicSlug: string;
  profile: ServicePublicProfileItem;
}

export interface UpdateServiceBookingPolicyResult {
  id: string;
  bookingPolicy: ServiceBookingPolicyDetail;
}

export type ServiceIntakeQuestionType = 'FREE_TEXT' | 'BOOLEAN';

export interface ServiceIntakeQuestionDetail {
  fieldKey: string;
  label: string;
  type: ServiceIntakeQuestionType;
  required: boolean;
}

export interface PublishServiceIntakeSchemaResult {
  id: string;
  version: number;
  questions: ServiceIntakeQuestionDetail[];
  consentText: string;
  consentVersion: number;
  requiresNamedAttendees: boolean;
  participantCountRequired: boolean;
  createdAt: string;
}

export type ServiceIntakeSchemaVersionDetail = PublishServiceIntakeSchemaResult;

// UC-054 read path — added M22-S04. `active` is null until the service's first publish.
export interface GetServiceIntakeSchemaResult {
  active: ServiceIntakeSchemaVersionDetail | null;
  history: ServiceIntakeSchemaVersionDetail[];
}

// UC-068 step 1 (M23-S02) — the public backend endpoint's own response shape, `active` only, no
// `history` key at all (never Pick<GetServiceIntakeSchemaResult, 'active'> — that would still
// type-check a raw HTTP response that's missing `history` entirely, which is exactly the bug
// toPublicServiceIntakeSchemaResponse's own comment in services.mapper.ts exists to avoid).
export interface GetPublicServiceIntakeSchemaResult {
  active: ServiceIntakeSchemaVersionDetail | null;
}

// The backend's own GET /services/:id/resource-options and /quote response shapes.
export interface GetServiceResourceOptionsResult {
  requirements: {
    requirementId: string;
    label: string | null;
    serviceId: string;
    legIndex: number | null;
    resourceType: string;
    selectionMode: 'CUSTOMER_CHOICE';
    requiredQuantity: number;
    options: { resourceId: string; name: string }[];
  }[];
}

export interface GetServiceQuoteResult {
  durationMinutes: number;
  price: { amount: number; currency: string };
}
