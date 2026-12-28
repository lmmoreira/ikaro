import type {
  RecurringBookingScheduleListItem,
  ResourceListResponse,
  ResourceResponse,
  StaffBookingDetailResponse,
  StaffResponse,
} from '@ikaro/types';

// The typed sample data the pattern stories feed the real screens (TD78 Story 11). Names are pt-BR
// data, as in every story; ids are fixed so a story renders the same twice.

export const RESOURCES: readonly ResourceResponse[] = [
  {
    id: 'res-location',
    type: 'LOCATION',
    refId: null,
    name: 'Unidade Centro',
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: null,
    isActive: true,
  },
  {
    id: 'res-staff',
    type: 'STAFF',
    refId: 'staff-1',
    name: 'Camila Duarte',
    workingHours: null,
    turnoverMinutes: 15,
    maxCapacity: null,
    isActive: true,
  },
  {
    id: 'res-room',
    type: 'ROOM',
    refId: null,
    name: 'Sala 1',
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: 12,
    isActive: false,
  },
];

export const RESOURCE_LIST: ResourceListResponse = { items: [...RESOURCES] };
export const EMPTY_RESOURCE_LIST: ResourceListResponse = { items: [] };

export const STAFF_MEMBER: StaffResponse = {
  id: 'staff-1',
  email: 'camila@lavarapido.example',
  name: 'Camila Duarte',
  role: 'STAFF',
  isActive: true,
  createdAt: '2025-11-03T12:00:00.000Z',
};

export const STAFF_OPTIONS = {
  items: [
    {
      id: 'staff-1',
      email: 'camila@lavarapido.example',
      name: 'Camila Duarte',
      isActive: true,
      isWrapped: false,
    },
  ],
};

export const BOOKING_DETAIL: StaffBookingDetailResponse = {
  notes: null,
  adminNotes: null,
  createdAt: '2026-01-12T09:12:00.000Z',
  createdByName: null,
  resources: [],
  itinerary: [],
  participantCount: null,
  attendees: [],
  intake: null,
  recurringScheduleId: null,
  cancellation: null,
  rejection: null,
  hasOpenException: false,
  bookingId: 'booking-1',
  status: 'PENDING',
  scheduledAt: '2026-01-20T13:00:00.000Z',
  type: 'CUSTOMER',
  contactName: 'Jo\u00e3o Silva',
  contactEmail: 'joao@exemplo.com.br',
  contactPhone: '+5511999999999',
  contactAddress: null,
  pickupAddress: null,
  customerId: 'customer-1',
  loyaltyBalance: 240,
  lines: [
    {
      lineId: 'line-1',
      serviceId: 'service-1',
      serviceName: 'Lavagem completa',
      priceAtBooking: { amount: 100, currency: 'BRL' },
      durationMinsAtBooking: 30,
      pointsValueAtBooking: 5,
      requiresPickupAddressAtBooking: false,
      actualPriceCharged: null,
    },
  ],
  totalPrice: { amount: 100, currency: 'BRL' },
  totalActualPrice: null,
  discountPointsUsed: null,
  discountAmount: null,
  totalDurationMins: 30,
  beforeServicePhotoUrls: [],
  afterServicePhotoUrls: [],
  beforeServicePhotoPaths: [],
  afterServicePhotoPaths: [],
  infoRequestMessage: null,
  infoResponseMessage: null,
  approvedAt: null,
  approvedBy: null,
  completedAt: null,
  rejectionReason: null,
  statusHistory: [],
};

export const RECURRING_SCHEDULE: RecurringBookingScheduleListItem = {
  id: 'schedule-1',
  customerId: 'customer-1',
  serviceId: 'service-1',
  serviceName: 'Lavagem completa',
  recurrence: {
    frequency: 'WEEKLY',
    daysOfWeek: ['monday', 'wednesday'],
    startTime: '09:00',
    durationMinutes: 30,
  },
  startsOn: '2026-02-02',
  endsOn: '2026-02-27',
  status: 'PENDING_APPROVAL',
  assignmentPolicy: 'RESOLVE_PER_OCCURRENCE',
  approvalHoldExpiresAt: null,
};
