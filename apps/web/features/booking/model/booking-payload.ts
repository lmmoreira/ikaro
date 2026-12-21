import type {
  Address,
  AuthenticatedBookingRequest,
  AvailableSlot,
  BookingFlowRequestFields,
  CreateBookingRequest,
} from '@ikaro/types';
import { isAddressFilled, sanitizeAddress, type PersonalInfoValue } from './personal-info';
import type { ResourcePick } from './resource-picks';

export interface BookingPayloadSelections {
  readonly serviceIds: readonly string[];
  readonly slot: AvailableSlot;
  readonly pickupAddress: Address;
  readonly requiresPickupAddress: boolean;
  /** Already in submission order (`orderPicks`): one `{ requirementId, resourceId }` per pick. */
  readonly resourcePicks: readonly ResourcePick[];
  readonly durationMinutes?: number;
  readonly intakeFields: BookingFlowRequestFields | null;
}

export function buildFlowFields(selections: BookingPayloadSelections): BookingFlowRequestFields {
  const resourceSelections = selections.resourcePicks.map(({ requirementId, resourceId }) => ({
    requirementId,
    resourceId,
  }));
  return {
    ...(resourceSelections.length > 0 ? { resourceSelections } : {}),
    ...(selections.durationMinutes === undefined
      ? {}
      : { durationMinutes: selections.durationMinutes }),
    ...selections.intakeFields,
  };
}

export function buildGuestBookingPayload(
  personalInfo: PersonalInfoValue,
  selections: BookingPayloadSelections,
  requireNeighborhood: boolean,
): CreateBookingRequest {
  return {
    contactName: personalInfo.contactName,
    contactEmail: personalInfo.contactEmail,
    contactPhone: personalInfo.contactPhone,
    scheduledAt: selections.slot.startsAt,
    serviceIds: [...selections.serviceIds],
    ...(isAddressFilled(personalInfo.contactAddress, requireNeighborhood)
      ? { contactAddress: sanitizeAddress(personalInfo.contactAddress) }
      : {}),
    ...(selections.requiresPickupAddress
      ? { pickupAddress: sanitizeAddress(selections.pickupAddress) }
      : {}),
    ...(personalInfo.photoFilePaths.length > 0
      ? { beforeServicePhotoUrls: [...personalInfo.photoFilePaths] }
      : {}),
    ...buildFlowFields(selections),
  };
}

export function buildAuthenticatedBookingPayload(
  photoFilePaths: readonly string[],
  selections: BookingPayloadSelections,
): AuthenticatedBookingRequest {
  return {
    scheduledAt: selections.slot.startsAt,
    serviceIds: [...selections.serviceIds],
    ...(selections.requiresPickupAddress
      ? { pickupAddress: sanitizeAddress(selections.pickupAddress) }
      : {}),
    ...(photoFilePaths.length > 0 ? { beforeServicePhotoUrls: [...photoFilePaths] } : {}),
    ...buildFlowFields(selections),
  };
}
