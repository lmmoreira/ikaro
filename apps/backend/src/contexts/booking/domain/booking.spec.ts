import { Money } from '../../../shared/value-objects/money';
import { testAddress } from '../../../test/utils/address-helpers';
import { BookingBuilder } from '../../../test/builders/booking/booking.builder';
import { BookingLineBuilder } from '../../../test/builders/booking/booking-line.builder';
import { BookingLineInputBuilder } from '../../../test/builders/booking/booking-line-input.builder';
import { Booking, BookingStatus, RequestBookingInput } from './booking.aggregate';
import { BookingActor, StaffBookingActor } from './booking-status-transition';
import {
  BookingAttendeeNameRequiredError,
  BookingDiscountExceedsTotalError,
  BookingInfoMessageTooShortError,
  BookingLineRequiredError,
  BookingRejectionReasonTooShortError,
  InvalidBookingTransitionError,
  PickupAddressRequiredError,
} from './errors/booking-domain.error';
import { BookingRequested } from './events/booking-requested.event';
import { BookingApproved } from './events/booking-approved.event';
import { BookingRejected } from './events/booking-rejected.event';
import { BookingInfoRequested } from './events/booking-info-requested.event';
import { BookingInfoSubmitted } from './events/booking-info-submitted.event';
import { BookingCompleted } from './events/booking-completed.event';
import { BookingCancelled } from './events/booking-cancelled.event';
import { BookingRescheduled } from './events/booking-rescheduled.event';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';
const STAFF_ID = '00000000-0000-7000-8000-000000000002';
const STAFF: StaffBookingActor = { type: 'STAFF', id: STAFF_ID };
const GUEST: BookingActor = { type: 'GUEST', id: null };
const CORRELATION_ID = '00000000-0000-7000-8000-000000000003';

const pickupAddr = testAddress();

function lineInput(): BookingLineInputBuilder {
  return new BookingLineInputBuilder();
}

function request(overrides: Partial<RequestBookingInput> = {}): Booking {
  return Booking.requestBooking({
    tenantId: TENANT_ID,
    contactEmail: 'g@t.com',
    contactName: 'Test Guest',
    contactPhone: '+5531999999999',
    scheduledAt: new Date(Date.now() + 3_600_000),
    lineInputs: [lineInput().build()],
    type: 'GUEST',
    correlationId: CORRELATION_ID,
    ...overrides,
  });
}

describe('Booking.requestBooking()', () => {
  it('creates a PENDING booking with correct totals from lines', () => {
    const line1 = lineInput()
      .withPriceAtBooking(Money.from(80, 'BRL'))
      .withDurationMinsAtBooking(20)
      .build();
    const line2 = lineInput()
      .withPriceAtBooking(Money.from(50, 'BRL'))
      .withDurationMinsAtBooking(15)
      .build();

    const booking = request({
      contactEmail: 'guest@test.com',
      contactName: 'João',
      lineInputs: [line1, line2],
    });

    expect(booking.status).toBe(BookingStatus.PENDING);
    expect(booking.type).toBe('GUEST');
    expect(booking.customerId).toBeNull();
    expect(booking.totalDurationMins).toBe(35);
    expect(booking.totalPrice.amount.toFixed(2)).toBe('130.00');
    expect(booking.lines).toHaveLength(2);
    expect(booking.totalActualPrice).toBeNull();
  });

  it('stores contactAddress and pickupAddress independently', () => {
    const guestAddr = testAddress({
      street: 'Av. Brasil',
      number: '200',
      city: 'BH',
      zipCode: '31000000',
    });

    const booking = request({
      contactEmail: 'g@test.com',
      contactName: 'Maria',
      contactAddress: guestAddr,
    });

    expect(booking.contactAddress?.city).toBe('BH');
    expect(booking.pickupAddress).toBeNull();
  });

  it('throws BookingLineRequiredError when lines array is empty', () => {
    expect(() => request({ lineInputs: [] })).toThrow(BookingLineRequiredError);
  });

  it('throws PickupAddressRequiredError when a pickup line has no pickupAddress', () => {
    const pickupLine = lineInput().withRequiresPickupAddressAtBooking(true).build();
    expect(() => request({ lineInputs: [pickupLine] })).toThrow(PickupAddressRequiredError);
  });

  it('accepts a pickup line when pickupAddress is provided', () => {
    const pickupLine = lineInput().withRequiresPickupAddressAtBooking(true).build();
    const booking = request({ lineInputs: [pickupLine], pickupAddress: pickupAddr });
    expect(booking.pickupAddress?.street).toBe('Rua das Flores');
  });

  it('emits BookingRequested domain event', () => {
    const booking = request({ contactEmail: 'g@test.com', contactName: 'João' });
    const events = booking.domainEvents;
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(BookingRequested);
    expect((events[0] as BookingRequested).data.bookingId).toBe(booking.id);
    expect((events[0] as BookingRequested).data.requiresPickup).toBe(false);
  });

  it('records no status transition on creation', () => {
    expect(request({}).drainStatusTransitions()).toEqual([]);
  });

  it('trims and stores notes when provided', () => {
    const booking = request({ notes: '  Favor chegar 10 minutos antes  ' });
    expect(booking.notes).toBe('Favor chegar 10 minutos antes');
  });

  it('defaults notes to null when not provided', () => {
    const booking = request({});
    expect(booking.notes).toBeNull();
  });

  it('sets type=CUSTOMER and customerId when authenticated', () => {
    const customerId = '00000000-0000-7000-8000-000000000099';
    const booking = request({
      contactEmail: 'c@test.com',
      contactName: 'Ana',
      contactPhone: '+5531888888888',
      type: 'CUSTOMER',
      customerId,
    });
    expect(booking.type).toBe('CUSTOMER');
    expect(booking.customerId).toBe(customerId);
  });

  it('uses the supplied id instead of generating its own', () => {
    const suppliedId = '00000000-0000-7000-8000-0000000000aa';
    const booking = request({ id: suppliedId });
    expect(booking.id).toBe(suppliedId);
  });

  it('generates its own id when none is supplied (backward compatible)', () => {
    const booking = request({});
    expect(booking.id).toEqual(expect.any(String));
    expect(booking.id).not.toBe('');
  });

  it('defaults participantCount/intake/attendees to null/empty when not provided (M23-S02)', () => {
    const booking = request({});
    expect(booking.participantCount).toBeNull();
    expect(booking.intake).toBeNull();
    expect(booking.attendees).toEqual([]);
  });

  it('stores participantCount, the intake snapshot, and named attendees when provided (UC-067/068)', () => {
    const consentAcceptedAt = new Date();
    const booking = request({
      participantCount: 3,
      intake: {
        intakeSchemaVersion: 2,
        intakeAnswers: { vehiclePlate: 'ABC1D23' },
        consentAcceptedAt,
        consentVersion: 2,
      },
      attendeeInputs: [{ name: 'Maria Silva', isMinor: true }],
    });

    expect(booking.participantCount).toBe(3);
    expect(booking.intake).toEqual({
      intakeSchemaVersion: 2,
      intakeAnswers: { vehiclePlate: 'ABC1D23' },
      consentAcceptedAt,
      consentVersion: 2,
    });
    expect(booking.attendees).toHaveLength(1);
    expect(booking.attendees[0].name).toBe('Maria Silva');
    expect(booking.attendees[0].isMinor).toBe(true);
    expect(booking.attendees[0].customerId).toBeNull();
  });

  it('throws BookingAttendeeNameRequiredError for a whitespace-only attendee name', () => {
    expect(() => request({ attendeeInputs: [{ name: '   ' }] })).toThrow(
      BookingAttendeeNameRequiredError,
    );
  });
});

describe('Booking.approve()', () => {
  it('transitions PENDING → APPROVED and emits BookingApproved', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    booking.approve(STAFF, CORRELATION_ID);

    expect(booking.status).toBe(BookingStatus.APPROVED);
    expect(booking.approvedBy).toBe(STAFF_ID);
    expect(booking.approvedAt).toBeInstanceOf(Date);
    const events = booking.domainEvents;
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(BookingApproved);
  });

  it('uses the provided scheduledAt override when approving', () => {
    const newScheduledAt = new Date('2026-07-01T14:30:00.000Z');
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.INFO_REQUESTED)
      .withScheduledAt(new Date('2026-07-01T13:00:00.000Z'))
      .withTotalDurationMins(45)
      .build();

    booking.approve(STAFF, CORRELATION_ID, newScheduledAt);

    expect(booking.status).toBe(BookingStatus.APPROVED);
    expect(booking.scheduledAt).toBe(newScheduledAt);
    expect(booking.approvedBy).toBe(STAFF_ID);
    expect(booking.approvedAt).toBeInstanceOf(Date);
    const events = booking.domainEvents;
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(BookingApproved);
    expect((events[0] as BookingApproved).data.approvedSlot).toEqual({
      startTime: '2026-07-01T14:30:00.000Z',
      endTime: '2026-07-01T15:15:00.000Z',
    });
  });

  it('transitions INFO_REQUESTED → APPROVED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.INFO_REQUESTED).build();
    booking.approve(STAFF, CORRELATION_ID);
    expect(booking.status).toBe(BookingStatus.APPROVED);
  });

  it('throws when already APPROVED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.APPROVED).build();
    expect(() => booking.approve(STAFF, CORRELATION_ID)).toThrow(InvalidBookingTransitionError);
  });

  it('throws when COMPLETED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.COMPLETED).build();
    expect(() => booking.approve(STAFF, CORRELATION_ID)).toThrow(InvalidBookingTransitionError);
  });

  it('throws when CANCELLED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.CANCELLED).build();
    expect(() => booking.approve(STAFF, CORRELATION_ID)).toThrow(InvalidBookingTransitionError);
  });

  it('throws when REJECTED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.REJECTED).build();
    expect(() => booking.approve(STAFF, CORRELATION_ID)).toThrow(InvalidBookingTransitionError);
  });
});

describe('Booking.reject()', () => {
  const VALID_REASON = 'Service unavailable for the requested date';

  it('transitions PENDING → REJECTED and emits BookingRejected', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    booking.reject(STAFF, VALID_REASON, CORRELATION_ID);

    expect(booking.status).toBe(BookingStatus.REJECTED);
    expect(booking.rejectionReason).toBe(VALID_REASON);
    const events = booking.domainEvents;
    expect(events[0]).toBeInstanceOf(BookingRejected);
  });

  it('transitions INFO_REQUESTED → REJECTED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.INFO_REQUESTED).build();
    booking.reject(STAFF, VALID_REASON, CORRELATION_ID);
    expect(booking.status).toBe(BookingStatus.REJECTED);
  });

  it('throws BookingRejectionReasonTooShortError when reason is too short', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    expect(() => booking.reject(STAFF, 'short', CORRELATION_ID)).toThrow(
      BookingRejectionReasonTooShortError,
    );
  });

  it('throws when COMPLETED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.COMPLETED).build();
    expect(() => booking.reject(STAFF, VALID_REASON, CORRELATION_ID)).toThrow(
      InvalidBookingTransitionError,
    );
  });
});

describe('Booking.requestMoreInfo()', () => {
  it('transitions PENDING → INFO_REQUESTED and emits BookingInfoRequested', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    const before = new Date();
    booking.requestMoreInfo(STAFF, 'Please send car photos', CORRELATION_ID);

    expect(booking.status).toBe(BookingStatus.INFO_REQUESTED);
    expect(booking.infoRequestMessage).toBe('Please send car photos');
    expect(booking.infoRequestedBy).toBe(STAFF_ID);
    expect(booking.infoRequestedAt).toBeInstanceOf(Date);
    expect(booking.infoRequestedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    const events = booking.domainEvents;
    expect(events[0]).toBeInstanceOf(BookingInfoRequested);
  });

  it('throws BookingInfoMessageTooShortError when message is shorter than 20 chars', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    expect(() => booking.requestMoreInfo(STAFF, 'Too short', CORRELATION_ID)).toThrow(
      BookingInfoMessageTooShortError,
    );
  });

  it('throws InvalidBookingTransitionError when already INFO_REQUESTED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.INFO_REQUESTED).build();
    expect(() =>
      booking.requestMoreInfo(
        STAFF,
        'Please provide more details about the vehicle',
        CORRELATION_ID,
      ),
    ).toThrow(InvalidBookingTransitionError);
  });
});

describe('Booking.submitInformation()', () => {
  it('transitions INFO_REQUESTED → PENDING and emits BookingInfoSubmitted', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.INFO_REQUESTED).build();
    const before = new Date();
    booking.submitInformation(
      'guest@test.com',
      { notes: 'Here are the photos' },
      CORRELATION_ID,
      GUEST,
    );

    expect(booking.status).toBe(BookingStatus.PENDING);
    expect(booking.infoResponseMessage).toBe('Here are the photos');
    expect(booking.infoSubmittedAt).toBeInstanceOf(Date);
    expect(booking.infoSubmittedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    const events = booking.domainEvents;
    expect(events[0]).toBeInstanceOf(BookingInfoSubmitted);
    expect((events[0] as BookingInfoSubmitted).data.photoUrls).toEqual([]);
  });

  it('appends photos to beforeServicePhotoUrls when provided', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.INFO_REQUESTED).build();
    booking.submitInformation('g@t.com', {}, CORRELATION_ID, GUEST, ['extra1.jpg', 'extra2.jpg']);

    expect(booking.beforeServicePhotoUrls).toEqual(['extra1.jpg', 'extra2.jpg']);
    const event = booking.domainEvents[0] as BookingInfoSubmitted;
    expect(event.data.photoUrls).toEqual(['extra1.jpg', 'extra2.jpg']);
  });

  it('does not modify beforeServicePhotoUrls when no photos provided', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.INFO_REQUESTED).build();
    booking.submitInformation('g@t.com', {}, CORRELATION_ID, GUEST);
    expect(booking.beforeServicePhotoUrls).toEqual([]);
  });

  it('throws when not INFO_REQUESTED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    expect(() => booking.submitInformation('g@t.com', {}, CORRELATION_ID, GUEST)).toThrow(
      InvalidBookingTransitionError,
    );
  });
});

describe('Booking.complete()', () => {
  it('transitions APPROVED → COMPLETED, sets actual prices, and emits BookingCompleted', () => {
    const line = new BookingLineBuilder().withPriceAtBooking(Money.from(100, 'BRL')).build();
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.APPROVED)
      .withLines([line])
      .withTotalPrice(Money.from(100, 'BRL'))
      .withTotalDurationMins(30)
      .build();

    const actualPrices = new Map([[line.lineId, Money.from(90, 'BRL')]]);
    booking.complete(STAFF, actualPrices, ['photo.jpg'], CORRELATION_ID);

    expect(booking.status).toBe(BookingStatus.COMPLETED);
    expect(booking.completedBy).toBe(STAFF_ID);
    expect(booking.totalActualPrice?.amount.toFixed(2)).toBe('90.00');
    expect(booking.afterServicePhotoUrls).toContain('photo.jpg');
    const events = booking.domainEvents;
    expect(events[0]).toBeInstanceOf(BookingCompleted);
    expect((events[0] as BookingCompleted).data.totalActualPrice.amount).toBe('90.00');
  });

  it('defaults to priceAtBooking when line not in actualPrices map', () => {
    const line = new BookingLineBuilder().withPriceAtBooking(Money.from(150, 'BRL')).build();
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.APPROVED)
      .withLines([line])
      .withTotalPrice(Money.from(150, 'BRL'))
      .build();

    booking.complete(STAFF, new Map(), [], CORRELATION_ID);

    expect(booking.totalActualPrice?.amount.toFixed(2)).toBe('150.00');
  });

  it('throws when not APPROVED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    expect(() => booking.complete(STAFF, new Map(), [], CORRELATION_ID)).toThrow(
      InvalidBookingTransitionError,
    );
  });

  it('applies a discountByPoints discount to totalActualPrice and persists the snapshot', () => {
    const line = new BookingLineBuilder().withPriceAtBooking(Money.from(100, 'BRL')).build();
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.APPROVED)
      .withLines([line])
      .withTotalPrice(Money.from(100, 'BRL'))
      .build();

    booking.complete(STAFF, new Map(), [], CORRELATION_ID, undefined, {
      pointsUsed: 200,
      amountDeducted: 20,
    });

    expect(booking.totalActualPrice?.amount.toFixed(2)).toBe('80.00');
    expect(booking.discountPointsUsed).toBe(200);
    expect(booking.discountAmount?.amount.toFixed(2)).toBe('20.00');
    const event = booking.domainEvents[0] as BookingCompleted;
    expect(event.data.discountByPoints).toEqual({
      pointsUsed: 200,
      amountDeducted: { amount: '20.00', currency: 'BRL' },
    });
  });

  it('leaves discountPointsUsed/discountAmount null when no discount is applied', () => {
    const line = new BookingLineBuilder().withPriceAtBooking(Money.from(100, 'BRL')).build();
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.APPROVED)
      .withLines([line])
      .withTotalPrice(Money.from(100, 'BRL'))
      .build();

    booking.complete(STAFF, new Map(), [], CORRELATION_ID);

    expect(booking.discountPointsUsed).toBeNull();
    expect(booking.discountAmount).toBeNull();
    const event = booking.domainEvents[0] as BookingCompleted;
    expect(event.data.discountByPoints).toBeUndefined();
  });

  it('throws BookingDiscountExceedsTotalError when amountDeducted exceeds the lines total', () => {
    const line = new BookingLineBuilder().withPriceAtBooking(Money.from(100, 'BRL')).build();
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.APPROVED)
      .withLines([line])
      .withTotalPrice(Money.from(100, 'BRL'))
      .build();

    expect(() =>
      booking.complete(STAFF, new Map(), [], CORRELATION_ID, undefined, {
        pointsUsed: 2000,
        amountDeducted: 150,
      }),
    ).toThrow(BookingDiscountExceedsTotalError);
  });
});

describe('Booking.cancel()', () => {
  it('cancels a PENDING booking and emits BookingCancelled', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    booking.cancel(STAFF, CORRELATION_ID, 'Admin cancelled');

    expect(booking.status).toBe(BookingStatus.CANCELLED);
    expect(booking.cancellationReason).toBe('Admin cancelled');
    const events = booking.domainEvents;
    expect(events[0]).toBeInstanceOf(BookingCancelled);
    expect((events[0] as BookingCancelled).data.cancelledByScheduleEnd).toBe(false);
  });

  it('marks BookingCancelled as cancelledByScheduleEnd when a recurring schedule is ended', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.APPROVED).build();
    booking.cancel(STAFF, CORRELATION_ID, undefined, true);

    expect((booking.domainEvents[0] as BookingCancelled).data.cancelledByScheduleEnd).toBe(true);
  });

  it('cancels INFO_REQUESTED booking', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.INFO_REQUESTED).build();
    booking.cancel(STAFF, CORRELATION_ID);
    expect(booking.status).toBe(BookingStatus.CANCELLED);
  });

  it('cancels APPROVED booking', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.APPROVED).build();
    booking.cancel(STAFF, CORRELATION_ID);
    expect(booking.status).toBe(BookingStatus.CANCELLED);
  });

  it('throws when COMPLETED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.COMPLETED).build();
    expect(() => booking.cancel(STAFF, CORRELATION_ID)).toThrow(InvalidBookingTransitionError);
  });

  it('throws when already CANCELLED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.CANCELLED).build();
    expect(() => booking.cancel(STAFF, CORRELATION_ID)).toThrow(InvalidBookingTransitionError);
  });

  it('throws when REJECTED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.REJECTED).build();
    expect(() => booking.cancel(STAFF, CORRELATION_ID)).toThrow(InvalidBookingTransitionError);
  });
});

describe('Booking.reschedule()', () => {
  it('updates scheduledAt and emits BookingRescheduled, status stays APPROVED', () => {
    const originalDate = new Date(Date.now() + 24 * 3_600_000);
    const newDate = new Date(Date.now() + 48 * 3_600_000);
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(originalDate)
      .build();

    booking.reschedule(STAFF_ID, newDate, CORRELATION_ID, true);

    expect(booking.status).toBe(BookingStatus.APPROVED);
    expect(booking.scheduledAt).toBe(newDate);
    const events = booking.domainEvents;
    expect(events[0]).toBeInstanceOf(BookingRescheduled);
    expect((events[0] as BookingRescheduled).data.rescheduledBy).toBe(STAFF_ID);
    expect((events[0] as BookingRescheduled).data.isBusiness).toBe(true);
  });

  it('throws when not APPROVED', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.PENDING).build();
    expect(() => booking.reschedule(STAFF_ID, new Date(), CORRELATION_ID, true)).toThrow(
      InvalidBookingTransitionError,
    );
  });

  it('emits isBusiness=false and rescheduledBy=customerId for a customer self-service reschedule', () => {
    const originalDate = new Date(Date.now() + 24 * 3_600_000);
    const newDate = new Date(Date.now() + 48 * 3_600_000);
    const booking = new BookingBuilder()
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(originalDate)
      .build();
    const customerId = 'cccccccc-0000-4000-8000-000000000001';

    booking.reschedule(customerId, newDate, CORRELATION_ID, false);

    const event = booking.domainEvents[0] as BookingRescheduled;
    expect(event.data.rescheduledBy).toBe(customerId);
    expect(event.data.isBusiness).toBe(false);
  });

  it('applies a duration change: updates the affected line, totalDurationMins, and totalPrice', () => {
    const booking = new BookingBuilder().withStatus(BookingStatus.APPROVED).build();
    const line = booking.lines[0];
    const originalDurationMins = line.durationMinsAtBooking;
    const newDurationMins = originalDurationMins * 2;
    const newPrice = line.priceAtBooking.add(line.priceAtBooking);

    booking.reschedule(
      STAFF_ID,
      new Date(Date.now() + 48 * 3_600_000),
      CORRELATION_ID,
      true,
      undefined,
      { lineId: line.lineId, durationMinutes: newDurationMins, priceAtBooking: newPrice },
    );

    expect(booking.lines[0].durationMinsAtBooking).toBe(newDurationMins);
    expect(booking.totalPrice.equals(newPrice)).toBe(true);
    expect(booking.linesModified).toBe(true);
  });
});

describe('Booking.isEligibleForCancellation()', () => {
  it('returns true when appointment is outside the window', () => {
    const booking = new BookingBuilder()
      .withScheduledAt(new Date(Date.now() + 72 * 3_600_000))
      .build();
    expect(booking.isEligibleForCancellation(48)).toBe(true);
  });

  it('returns false when appointment is inside the window', () => {
    const booking = new BookingBuilder()
      .withScheduledAt(new Date(Date.now() + 24 * 3_600_000))
      .build();
    expect(booking.isEligibleForCancellation(48)).toBe(false);
  });
});

describe('Booking.isEligibleForReschedule()', () => {
  it('returns true when appointment is outside the window', () => {
    const booking = new BookingBuilder()
      .withScheduledAt(new Date(Date.now() + 72 * 3_600_000))
      .build();
    expect(booking.isEligibleForReschedule(48)).toBe(true);
  });

  it('returns false when appointment is inside the window', () => {
    const booking = new BookingBuilder()
      .withScheduledAt(new Date(Date.now() + 24 * 3_600_000))
      .build();
    expect(booking.isEligibleForReschedule(48)).toBe(false);
  });
});

describe('Booking.pointsEarned()', () => {
  it('sums pointsValueAtBooking across all lines', () => {
    const lines = [
      lineInput().withPointsValueAtBooking(10).build(),
      lineInput().withPointsValueAtBooking(5).build(),
    ];
    const booking = request({ lineInputs: lines });
    expect(booking.pointsEarned()).toBe(15);
  });
});

describe('Booking — totalPrice and totalDurationMins derived correctly', () => {
  it('derives totals from line sum', () => {
    const lines = [
      lineInput().withPriceAtBooking(Money.from(80, 'BRL')).withDurationMinsAtBooking(20).build(),
      lineInput().withPriceAtBooking(Money.from(120, 'BRL')).withDurationMinsAtBooking(45).build(),
      lineInput().withPriceAtBooking(Money.from(50, 'BRL')).withDurationMinsAtBooking(15).build(),
    ];
    const booking = request({ lineInputs: lines });
    expect(booking.totalDurationMins).toBe(80);
    expect(booking.totalPrice.amount.toFixed(2)).toBe('250.00');
  });
});

describe('Booking domain events — event envelope fields', () => {
  it('BookingRequested carries correct tenantId and correlationId', () => {
    const booking = request();
    const event = booking.domainEvents[0] as BookingRequested;
    expect(event.tenantId).toBe(TENANT_ID);
    expect(event.correlationId).toBe(CORRELATION_ID);
    expect(event.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(event.occurredAt).toBeTruthy();
    expect(event.eventName).toBe('BookingRequested');
    expect(event.eventVersion).toBe(1);
  });
});

describe('Booking.materializeRecurringOccurrence()', () => {
  const SCHEDULE_ID = '00000000-0000-7000-8000-000000000010';
  const CUSTOMER_ID = '00000000-0000-7000-8000-000000000011';

  function materialize(
    overrides: Partial<Parameters<typeof Booking.materializeRecurringOccurrence>[0]> = {},
  ): Booking {
    return Booking.materializeRecurringOccurrence({
      tenantId: TENANT_ID,
      customerId: CUSTOMER_ID,
      contactEmail: 'ana@test.com',
      contactName: 'Ana Souza',
      contactPhone: '+5531999999999',
      scheduledAt: new Date(Date.now() + 86_400_000),
      lineInputs: [lineInput().withDurationMinsAtBooking(120).build()],
      recurringScheduleId: SCHEDULE_ID,
      approvedBy: null,
      ...overrides,
    });
  }

  it('creates the booking directly APPROVED, linked to its schedule, for the customer', () => {
    const booking = materialize();

    expect(booking.status).toBe(BookingStatus.APPROVED);
    expect(booking.recurringScheduleId).toBe(SCHEDULE_ID);
    expect(booking.customerId).toBe(CUSTOMER_ID);
    expect(booking.type).toBe('CUSTOMER');
    expect(booking.totalDurationMins).toBe(120);
    expect(booking.linesModified).toBe(true);
    expect(booking.approvedAt).toBeInstanceOf(Date);
  });

  it('records the approving staff member, or null when the schedule auto-confirmed', () => {
    expect(materialize({ approvedBy: STAFF_ID }).approvedBy).toBe(STAFF_ID);
    expect(materialize({ approvedBy: null }).approvedBy).toBeNull();
  });

  it('raises no BookingRequested and no BookingApproved', () => {
    expect(materialize().domainEvents).toHaveLength(0);
  });

  it('records no status transition, even though it is created APPROVED', () => {
    expect(materialize().drainStatusTransitions()).toEqual([]);
  });

  it('computes the totals across its lines', () => {
    const booking = materialize({
      lineInputs: [
        lineInput().withPriceAtBooking(Money.from(80, 'BRL')).withDurationMinsAtBooking(20).build(),
        lineInput().withPriceAtBooking(Money.from(50, 'BRL')).withDurationMinsAtBooking(15).build(),
      ],
    });

    expect(booking.totalDurationMins).toBe(35);
    expect(booking.totalPrice.amount.toFixed(2)).toBe('130.00');
  });

  it('requires at least one line', () => {
    expect(() => materialize({ lineInputs: [] })).toThrow(BookingLineRequiredError);
  });

  it('requires a pickup address when a line demands one, and accepts it when given', () => {
    const lineInputs = [lineInput().withRequiresPickupAddressAtBooking(true).build()];

    expect(() => materialize({ lineInputs })).toThrow(PickupAddressRequiredError);
    expect(materialize({ lineInputs, pickupAddress: pickupAddr }).pickupAddress).not.toBeNull();
  });

  it('is already APPROVED, so approve() refuses it', () => {
    expect(() => materialize().approve(STAFF, CORRELATION_ID)).toThrow(
      InvalidBookingTransitionError,
    );
  });
});

describe('Booking.createByStaff()', () => {
  const CUSTOMER_ID = '00000000-0000-7000-8000-000000000012';

  function createByStaff(overrides: Partial<Parameters<typeof Booking.createByStaff>[0]> = {}) {
    return Booking.createByStaff({
      tenantId: TENANT_ID,
      staffId: STAFF_ID,
      correlationId: CORRELATION_ID,
      type: 'CUSTOMER',
      customerId: CUSTOMER_ID,
      contactEmail: 'ana@test.com',
      contactName: 'Ana Souza',
      contactPhone: '+5531999999999',
      scheduledAt: new Date(Date.now() + 86_400_000),
      lineInputs: [lineInput().withDurationMinsAtBooking(60).build()],
      ...overrides,
    });
  }

  it('creates a CUSTOMER booking directly APPROVED, approved and created by the staff member', () => {
    const booking = createByStaff();

    expect(booking.status).toBe(BookingStatus.APPROVED);
    expect(booking.type).toBe('CUSTOMER');
    expect(booking.customerId).toBe(CUSTOMER_ID);
    expect(booking.approvedBy).toBe(STAFF_ID);
    expect(booking.createdByStaffId).toBe(STAFF_ID);
    expect(booking.approvedAt).toBeInstanceOf(Date);
    expect(booking.linesModified).toBe(true);
    expect(booking.recurringScheduleId).toBeNull();
  });

  it('creates a GUEST booking directly APPROVED with no customer', () => {
    const booking = createByStaff({ type: 'GUEST', customerId: undefined });

    expect(booking.status).toBe(BookingStatus.APPROVED);
    expect(booking.type).toBe('GUEST');
    expect(booking.customerId).toBeNull();
    expect(booking.createdByStaffId).toBe(STAFF_ID);
  });

  it.each(['CUSTOMER', 'GUEST'] as const)(
    'raises BookingApproved and no BookingRequested for a %s booking',
    (type) => {
      const booking = createByStaff({
        type,
        customerId: type === 'CUSTOMER' ? CUSTOMER_ID : undefined,
      });

      expect(booking.domainEvents).toHaveLength(1);
      const event = booking.domainEvents[0] as BookingApproved;
      expect(event).toBeInstanceOf(BookingApproved);
      expect(event.correlationId).toBe(CORRELATION_ID);
      expect(event.data.approvedBy).toBe(STAFF_ID);
      expect(event.data.contactEmail).toBe('ana@test.com');
      expect(event.data.customerId).toBe(type === 'CUSTOMER' ? CUSTOMER_ID : null);
      expect(event.data.lineSummary).toHaveLength(1);
    },
  );

  // Negative guarantee: creation is not a transition, so no audit row is written (M23-S26).
  it('records no status transition, even though it is created APPROVED', () => {
    expect(createByStaff().drainStatusTransitions()).toEqual([]);
  });

  it('carries the slot, totals and lines of its services', () => {
    const scheduledAt = new Date(Date.now() + 2 * 86_400_000);
    const booking = createByStaff({
      scheduledAt,
      lineInputs: [
        lineInput().withPriceAtBooking(Money.from(80, 'BRL')).withDurationMinsAtBooking(20).build(),
        lineInput().withPriceAtBooking(Money.from(50, 'BRL')).withDurationMinsAtBooking(15).build(),
      ],
    });

    expect(booking.scheduledAt).toEqual(scheduledAt);
    expect(booking.totalDurationMins).toBe(35);
    expect(booking.totalPrice.amount.toFixed(2)).toBe('130.00');
    const event = booking.domainEvents[0] as BookingApproved;
    expect(event.data.approvedSlot.endTime).toBe(
      new Date(scheduledAt.getTime() + 35 * 60_000).toISOString(),
    );
  });

  it('requires at least one line', () => {
    expect(() => createByStaff({ lineInputs: [] })).toThrow(BookingLineRequiredError);
  });

  it('requires a pickup address when a line demands one, and accepts it when given', () => {
    const lineInputs = [lineInput().withRequiresPickupAddressAtBooking(true).build()];

    expect(() => createByStaff({ lineInputs })).toThrow(PickupAddressRequiredError);
    expect(createByStaff({ lineInputs, pickupAddress: pickupAddr }).pickupAddress).not.toBeNull();
  });

  it('is already APPROVED, so approve() refuses it', () => {
    expect(() => createByStaff().approve(STAFF, CORRELATION_ID)).toThrow(
      InvalidBookingTransitionError,
    );
  });

  it('leaves createdByStaffId null for a self-service request', () => {
    expect(request().createdByStaffId).toBeNull();
  });
});

// TD65 — a one-off whose services all resolve to AUTO_CONFIRM: the third entry state.
describe('Booking.requestAutoApprovedBooking()', () => {
  const CUSTOMER_ID = '00000000-0000-7000-8000-000000000004';

  function autoApproved(overrides: Partial<RequestBookingInput> = {}): Booking {
    return Booking.requestAutoApprovedBooking({
      tenantId: TENANT_ID,
      contactEmail: 'ana@test.com',
      contactName: 'Ana Souza',
      contactPhone: '+5531999999999',
      scheduledAt: new Date(Date.now() + 86_400_000),
      lineInputs: [lineInput().withDurationMinsAtBooking(60).build()],
      type: 'CUSTOMER',
      customerId: CUSTOMER_ID,
      correlationId: CORRELATION_ID,
      ...overrides,
    });
  }

  it.each(['CUSTOMER', 'GUEST'] as const)(
    'is born APPROVED with no human approver or creator for a %s booking',
    (type) => {
      const booking = autoApproved({
        type,
        customerId: type === 'CUSTOMER' ? CUSTOMER_ID : undefined,
      });

      expect(booking.status).toBe(BookingStatus.APPROVED);
      expect(booking.type).toBe(type);
      expect(booking.customerId).toBe(type === 'CUSTOMER' ? CUSTOMER_ID : null);
      expect(booking.approvedAt).toBeInstanceOf(Date);
      expect(booking.approvedBy).toBeNull();
      expect(booking.createdByStaffId).toBeNull();
      expect(booking.linesModified).toBe(true);
    },
  );

  it('raises BookingApproved with a null approver and no BookingRequested', () => {
    const booking = autoApproved();

    expect(booking.domainEvents).toHaveLength(1);
    const event = booking.domainEvents[0] as BookingApproved;
    expect(event).toBeInstanceOf(BookingApproved);
    expect(event.eventVersion).toBe(1);
    expect(event.correlationId).toBe(CORRELATION_ID);
    expect(event.data.approvedBy).toBeNull();
    expect(event.data.contactEmail).toBe('ana@test.com');
    expect(event.data.lineSummary).toHaveLength(1);
    expect(booking.domainEvents.some((e) => e instanceof BookingRequested)).toBe(false);
  });

  // Negative guarantee: creation is not a transition, so no audit row is written.
  it('records no status transition, even though it is created APPROVED', () => {
    expect(autoApproved().drainStatusTransitions()).toEqual([]);
  });

  it('keeps the totals, lines and pickup rules of requestBooking', () => {
    const booking = autoApproved({
      lineInputs: [
        lineInput().withPriceAtBooking(Money.from(80, 'BRL')).withDurationMinsAtBooking(20).build(),
        lineInput().withPriceAtBooking(Money.from(50, 'BRL')).withDurationMinsAtBooking(15).build(),
      ],
    });
    expect(booking.totalDurationMins).toBe(35);
    expect(booking.totalPrice.amount.toFixed(2)).toBe('130.00');

    expect(() => autoApproved({ lineInputs: [] })).toThrow(BookingLineRequiredError);
    const lineInputs = [lineInput().withRequiresPickupAddressAtBooking(true).build()];
    expect(() => autoApproved({ lineInputs })).toThrow(PickupAddressRequiredError);
  });

  it('is already APPROVED, so approve() refuses it', () => {
    expect(() => autoApproved().approve(STAFF, CORRELATION_ID)).toThrow(
      InvalidBookingTransitionError,
    );
  });

  describe('lifecycle with a null approver', () => {
    it('can be rescheduled and stays APPROVED', () => {
      const booking = autoApproved();
      booking.clearDomainEvents();
      const newDate = new Date(Date.now() + 3 * 86_400_000);

      booking.reschedule(CUSTOMER_ID, newDate, CORRELATION_ID, false);

      expect(booking.status).toBe(BookingStatus.APPROVED);
      expect(booking.scheduledAt).toBe(newDate);
      expect(booking.approvedBy).toBeNull();
    });

    it('can be cancelled', () => {
      const booking = autoApproved();
      booking.cancel({ type: 'CUSTOMER', id: CUSTOMER_ID }, CORRELATION_ID, 'changed my mind');
      expect(booking.status).toBe(BookingStatus.CANCELLED);
    });

    it('can be completed', () => {
      const booking = autoApproved();
      const prices = new Map(booking.lines.map((l) => [l.lineId, l.priceAtBooking]));
      booking.complete(STAFF, prices, [], CORRELATION_ID);
      expect(booking.status).toBe(BookingStatus.COMPLETED);
    });

    it('can be marked no-show once the appointment has ended', () => {
      const booking = autoApproved();
      const endsAfter = new Date(booking.scheduledAt.getTime() + 2 * 3_600_000);
      booking.markNoShow(STAFF, CORRELATION_ID, undefined, endsAfter);
      expect(booking.status).toBe(BookingStatus.NO_SHOW);
    });
  });
});
