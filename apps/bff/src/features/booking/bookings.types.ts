import {
  BookingDetailAttendee,
  BookingDetailIntakeAnswer,
  BookingItineraryLeg,
  BookingLineResourceEntry,
  BookingRescheduleOptions,
  BookingStatus,
  BookingStatusHistoryEntry,
  BookingType,
  ResourceType,
} from '@ikaro/types';

// One leg's resolved schedule/resource entry on a legged-service booking line (UC-065) — mirrors
// the backend's identical BookingLineItineraryLeg shape (M23-S01).
export interface BookingLineItineraryLegResponse {
  legIndex: number;
  resourceName: string;
  startsAt: string;
  endsAt: string;
}

export interface BookingLineResponse {
  lineId: string;
  serviceId: string;
  priceAtBooking: { amount: number; currency: string };
  durationMinsAtBooking: number;
  pointsValueAtBooking: number;
  requiresPickupAddressAtBooking: boolean;
  // Set only for a flat AUTO_ANY requirement (UC-063) — never for AUTO_FUNGIBLE_POOL or
  // CUSTOMER_CHOICE (M23-S01).
  assignedResourceName?: string;
  // Set only for a legged service (UC-065); mutually exclusive with assignedResourceName above.
  itinerary?: BookingLineItineraryLegResponse[];
}

export interface AddressResponse {
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string | null;
  city: string;
  state: string;
  zipCode: string;
}

export interface BookingResponse {
  bookingId: string;
  status: BookingStatus;
  scheduledAt: string;
  totalPrice: { amount: number; currency: string };
  totalDurationMins: number;
  pickupAddress: AddressResponse | null;
  beforeServicePhotoUrls: string[];
  lines: BookingLineResponse[];
}

export interface BookingLineSummary {
  lineId: string;
  serviceId: string;
  serviceNameAtBooking: string;
  durationMinsAtBooking: number;
  priceAtBooking: { amount: number; currency: string };
}

export interface BookingResourceAssignment {
  resourceId: string;
  resourceType: ResourceType;
  resourceName: string;
}

export interface BookingListItem {
  id: string;
  status: BookingStatus;
  type: BookingType;
  customerId: string | null;
  contactName: string;
  contactEmail: string;
  scheduledAt: string;
  totalDurationMins: number;
  totalPrice: { amount: number; currency: string };
  lineSummary: BookingLineSummary[];
  createdAt: string;
  // Customer self-cancellation deadline (UC-007) — non-null only for APPROVED bookings.
  cancellableUntil: string | null;
  // Which physical resource(s), if any, this booking's line(s) resolved to — display-only,
  // always present regardless of any client-side filter state (TD44-S2 round 3).
  assignedResources: BookingResourceAssignment[];
  // M23-S46 — an open "Reservas a resolver" entry exists for this booking; always false on a
  // customer-scoped list. Mapped into the staff card only, never into a customer response.
  hasOpenException: boolean;
}

export interface BookingListResponse {
  items: BookingListItem[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

export interface BookingLineDetail {
  lineId: string;
  serviceId: string;
  serviceNameAtBooking: string;
  priceAtBooking: { amount: number; currency: string };
  durationMinsAtBooking: number;
  pointsValueAtBooking: number;
  requiresPickupAddressAtBooking: boolean;
  actualPriceCharged: { amount: number; currency: string } | null;
}

export interface CancelBookingResponse {
  bookingId: string;
  status: string;
}

export interface RescheduleBookingResponse {
  bookingId: string;
  status: string;
  scheduledAt: string;
  // M23 Cluster 3 — present only when the reschedule changed the price (e.g. a variable-duration
  // service); absent for a same-price time-only reschedule.
  quoteRevision?: {
    revisionNo: number;
    amount: { amount: string; currency: string };
  };
}

export interface MarkNoShowResponse {
  bookingId: string;
  status: string;
}

export interface CorrectNoShowResponse {
  bookingId: string;
  status: string;
  completedAt: string;
}

export interface CompleteBookingResponse {
  bookingId: string;
  status: string;
  completedAt: string;
  totalActualPrice: { amount: number; currency: string };
}

export interface AttachmentSignedUrlResponse {
  signedUrl: string;
  filePath: string;
  expiresAt: string;
  /** Headers the client must send on the PUT exactly as given (signed into the URL). */
  requiredHeaders: Record<string, string>;
}

export interface BookingDetailResponse {
  id: string;
  status: BookingStatus;
  type: BookingType;
  customerId: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: AddressResponse | null;
  notes: string | null;
  scheduledAt: string;
  totalDurationMins: number;
  totalPrice: { amount: number; currency: string };
  totalActualPrice: { amount: number; currency: string } | null;
  discountPointsUsed: number | null;
  discountAmount: { amount: number; currency: string } | null;
  pickupAddress: AddressResponse | null;
  lines: BookingLineDetail[];
  beforeServicePhotoUrls: string[];
  afterServicePhotoUrls: string[];
  beforeServicePhotoPaths: string[];
  afterServicePhotoPaths: string[];
  adminNotes: string | null;
  infoRequestMessage: string | null;
  infoResponseMessage: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  cancellableUntil: string | null;
  reschedule: BookingRescheduleOptions | null;
  pointsEarned: number | null;
  // Present only on the staff-facing read (M23-S27); the backend resolves the actor names.
  statusHistory: BookingStatusHistoryEntry[] | null;
  // Present only on the staff-facing read (M23-S46): true when the booking has an open "Reservas a
  // resolver" entry; null on a customer or loyalty read, which never queries the worklist.
  hasOpenException: boolean | null;
  // M23-S47 — present on the staff and customer reads (null/empty on a read that did not ask).
  resources: BookingLineResourceEntry[] | null;
  itinerary: BookingItineraryLeg[] | null;
  participantCount: number | null;
  attendees: BookingDetailAttendee[] | null;
  intake: BackendBookingIntake | null;
  recurringScheduleId: string | null;
  createdByStaffId: string | null;
  createdByName: string | null;
  cancellation: BackendBookingTermination | null;
  rejection: BackendBookingTermination | null;
}

export interface BackendBookingIntake {
  schemaVersion: number;
  answers: BookingDetailIntakeAnswer[];
  consentAcceptedAt: string | null;
  consentVersion: number | null;
}

// The backend's cancel/reject facts: the actor id and name are for the staff read only.
export interface BackendBookingTermination {
  at: string;
  reason: string | null;
  byCustomer: boolean;
  // The system cancelled an unanswered manual-approval request (TD51); no actor, no reason.
  byExpiry: boolean;
  actorId: string | null;
  actorName: string | null;
}
