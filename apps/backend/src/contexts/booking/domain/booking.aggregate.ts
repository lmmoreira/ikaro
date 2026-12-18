import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { Address } from '../../../shared/value-objects/address';
import { Email } from '../../../shared/value-objects/email.vo';
import { Money } from '../../../shared/value-objects/money';
import { PhoneNumber } from '../../../shared/value-objects/phone-number.vo';
import { normalizeOptionalText, normalizeText } from '../../../shared/utils/text-normalization';
import { BookingAttendee } from './booking-attendee.entity';
import { BookingLine } from './booking-line.entity';
import {
  BookingActor,
  BookingStatusTransition,
  IdentifiedBookingActor,
  StaffBookingActor,
} from './booking-status-transition';
import {
  BookingAlreadyTerminalError,
  BookingDiscountExceedsTotalError,
  BookingInfoMessageTooShortError,
  BookingLineRequiredError,
  BookingNotYetEndedError,
  BookingRejectionReasonTooShortError,
  InvalidBookingTransitionError,
  PickupAddressRequiredError,
} from './errors/booking-domain.error';
import { BookingApproved } from './events/booking-approved.event';
import { BookingCancelled } from './events/booking-cancelled.event';
import { BookingCompleted } from './events/booking-completed.event';
import { BookingInfoRequested } from './events/booking-info-requested.event';
import { BookingInfoSubmitted } from './events/booking-info-submitted.event';
import { BookingNoShow } from './events/booking-no-show.event';
import { BookingRequested } from './events/booking-requested.event';
import { BookingResourceReassigned } from './events/booking-resource-reassigned.event';
import { BookingRescheduled } from './events/booking-rescheduled.event';
import { BookingRejected } from './events/booking-rejected.event';
import {
  APPROVAL_EXPIRED_REASON,
  BookingIntakeSnapshot,
  BookingProps,
  BookingStatus,
  BookingType,
  CreateBookingByStaffInput,
  MaterializeRecurringOccurrenceInput,
  RequestBookingInput,
  RescheduleDurationChange,
} from './booking.types';

// BookingStatus/BookingType/BookingProps/RequestBookingInput moved to booking.types.ts to keep
// this file under the file-length cap — re-exported so existing imports of these symbols keep
// working.
export * from './booking.types';

export class Booking extends AggregateRoot {
  private readonly props: BookingProps;
  private _linesModified = false;
  private _pendingStatusTransitions: BookingStatusTransition[] = [];

  private constructor(props: BookingProps) {
    super();
    this.props = props;
  }

  // Mirrors clearDomainEvents(): the repository persists the returned audit rows in the same
  // transaction as the booking's own save.
  drainStatusTransitions(): BookingStatusTransition[] {
    const transitions = this._pendingStatusTransitions;
    this._pendingStatusTransitions = [];
    return transitions;
  }

  // The only place a booking's status changes: recording the audit row and assigning the status
  // are one step, so a new status-changing method cannot do one without the other.
  private transitionTo(
    toStatus: BookingStatus,
    actor: BookingActor,
    correlationId: string,
    reason?: string | null,
  ): void {
    this._pendingStatusTransitions.push(
      BookingStatusTransition.record({
        tenantId: this.props.tenantId,
        bookingId: this.props.id,
        fromStatus: this.props.status,
        toStatus,
        reason,
        actorType: actor.type,
        actorId: actor.id,
        correlationId,
      }),
    );
    this.props.status = toStatus;
  }

  get linesModified(): boolean {
    return this._linesModified;
  }

  get version(): number | undefined {
    return this.props.version;
  }

  get id(): string {
    return this.props.id;
  }
  get tenantId(): string {
    return this.props.tenantId;
  }
  get status(): BookingStatus {
    return this.props.status;
  }
  get type(): BookingType {
    return this.props.type;
  }
  get customerId(): string | null {
    return this.props.customerId;
  }
  get contactEmail(): Email {
    return this.props.contactEmail;
  }
  get contactName(): string {
    return this.props.contactName;
  }
  get contactPhone(): PhoneNumber {
    return this.props.contactPhone;
  }
  get contactAddress(): Address | null {
    return this.props.contactAddress;
  }
  get pickupAddress(): Address | null {
    return this.props.pickupAddress;
  }
  get notes(): string | null {
    return this.props.notes;
  }
  get scheduledAt(): Date {
    return this.props.scheduledAt;
  }
  get totalDurationMins(): number {
    return this.props.totalDurationMins;
  }
  get totalPrice(): Money {
    return this.props.totalPrice;
  }
  get totalActualPrice(): Money | null {
    return this.props.totalActualPrice;
  }
  get discountPointsUsed(): number | null {
    return this.props.discountPointsUsed;
  }
  get discountAmount(): Money | null {
    return this.props.discountAmount;
  }
  get lines(): BookingLine[] {
    return [...this.props.lines];
  }
  get beforeServicePhotoUrls(): string[] {
    return [...this.props.beforeServicePhotoUrls];
  }
  get afterServicePhotoUrls(): string[] {
    return [...this.props.afterServicePhotoUrls];
  }
  get adminNotes(): string | null {
    return this.props.adminNotes;
  }
  get infoRequestMessage(): string | null {
    return this.props.infoRequestMessage;
  }
  get infoRequestedAt(): Date | null {
    return this.props.infoRequestedAt;
  }
  get infoRequestedBy(): string | null {
    return this.props.infoRequestedBy;
  }
  get infoResponseMessage(): string | null {
    return this.props.infoResponseMessage;
  }
  get infoSubmittedAt(): Date | null {
    return this.props.infoSubmittedAt;
  }
  get approvedAt(): Date | null {
    return this.props.approvedAt;
  }
  get approvedBy(): string | null {
    return this.props.approvedBy;
  }
  get completedAt(): Date | null {
    return this.props.completedAt;
  }
  get completedBy(): string | null {
    return this.props.completedBy;
  }
  get cancelledAt(): Date | null {
    return this.props.cancelledAt;
  }
  get cancelledBy(): string | null {
    return this.props.cancelledBy;
  }
  // True for a booking the system cancelled because its hold ran out (TD51). cancellation_reason is
  // free text, so the reason alone proves nothing: a person's own cancellation always carries an
  // actor id.
  get cancelledByHoldExpiry(): boolean {
    return (
      this.props.status === BookingStatus.CANCELLED &&
      this.props.cancelledBy === null &&
      this.props.cancellationReason === APPROVAL_EXPIRED_REASON
    );
  }
  get cancellationReason(): string | null {
    return this.props.cancellationReason;
  }
  get rejectedAt(): Date | null {
    return this.props.rejectedAt;
  }
  get rejectedBy(): string | null {
    return this.props.rejectedBy;
  }
  get rejectionReason(): string | null {
    return this.props.rejectionReason;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get participantCount(): number | null {
    return this.props.participantCount;
  }
  get intake(): BookingIntakeSnapshot | null {
    return this.props.intake;
  }
  get attendees(): BookingAttendee[] {
    return [...this.props.attendees];
  }
  get recurringScheduleId(): string | null {
    return this.props.recurringScheduleId;
  }
  get createdByStaffId(): string | null {
    return this.props.createdByStaffId;
  }

  static requestBooking(input: RequestBookingInput): Booking {
    const {
      id: suppliedId,
      tenantId,
      lineInputs,
      pickupAddress,
      beforeServicePhotoUrls = [],
    } = input;

    if (!lineInputs.length) throw new BookingLineRequiredError();

    const requiresPickup = lineInputs.some((l) => l.requiresPickupAddressAtBooking);
    if (requiresPickup && !pickupAddress) throw new PickupAddressRequiredError();

    const id = suppliedId ?? uuidv7();
    const { lines, totalDurationMins, totalPrice } = Booking.buildLines(id, tenantId, lineInputs);
    const attendees = (input.attendeeInputs ?? []).map((attendeeInput) =>
      BookingAttendee.create(id, tenantId, attendeeInput),
    );

    const booking = new Booking(
      Booking.buildRequestedProps(id, input, lines, attendees, totalDurationMins, totalPrice),
    );
    booking._linesModified = true;

    booking.addDomainEvent(
      Booking.buildRequestedEvent(
        id,
        input,
        lines,
        totalDurationMins,
        totalPrice,
        requiresPickup,
        beforeServicePhotoUrls,
      ),
    );

    return booking;
  }

  // M23-S05: created directly APPROVED (an entry state requestBooking() never produces) and raising
  // no BookingRequested/BookingApproved — those drive one customer email per booking, so a term of
  // occurrences would otherwise send one pair per occurrence (docs/DOMAIN_MODEL.md § Booking).
  static materializeRecurringOccurrence(input: MaterializeRecurringOccurrenceInput): Booking {
    const { tenantId, lineInputs, pickupAddress, recurringScheduleId, approvedBy } = input;
    if (!lineInputs.length) throw new BookingLineRequiredError();
    if (lineInputs.some((l) => l.requiresPickupAddressAtBooking) && !pickupAddress) {
      throw new PickupAddressRequiredError();
    }

    const id = uuidv7();
    const { lines, totalDurationMins, totalPrice } = Booking.buildLines(id, tenantId, lineInputs);
    const props = Booking.buildRequestedProps(
      id,
      { ...input, type: 'CUSTOMER', correlationId: '' },
      lines,
      [],
      totalDurationMins,
      totalPrice,
    );
    const booking = new Booking({
      ...props,
      status: BookingStatus.APPROVED,
      approvedAt: new Date(),
      approvedBy,
      recurringScheduleId,
    });
    booking._linesModified = true;
    return booking;
  }

  // M23-S39 (UC-108): a one-off booking staff create for a customer who phoned or walked in,
  // directly APPROVED (the second entry state requestBooking() never produces). Like the recurring
  // occurrence above, creation is not a status transition, so no booking_status_transitions row is
  // written; unlike it, this raises BookingApproved (and no BookingRequested) so the customer or
  // guest gets the confirmation email and no manager is asked to decide anything.
  static createByStaff(input: CreateBookingByStaffInput): Booking {
    const { tenantId, lineInputs, pickupAddress, staffId, correlationId } = input;
    if (!lineInputs.length) throw new BookingLineRequiredError();
    if (lineInputs.some((l) => l.requiresPickupAddressAtBooking) && !pickupAddress) {
      throw new PickupAddressRequiredError();
    }

    const id = input.id ?? uuidv7();
    const { lines, totalDurationMins, totalPrice } = Booking.buildLines(id, tenantId, lineInputs);
    const attendees = (input.attendeeInputs ?? []).map((attendeeInput) =>
      BookingAttendee.create(id, tenantId, attendeeInput),
    );
    const booking = new Booking({
      ...Booking.buildRequestedProps(id, input, lines, attendees, totalDurationMins, totalPrice),
      status: BookingStatus.APPROVED,
      approvedAt: new Date(),
      approvedBy: staffId,
      createdByStaffId: staffId,
    });
    booking._linesModified = true;
    booking.addDomainEvent(booking.buildApprovedEvent(correlationId, staffId));
    return booking;
  }

  // TD65: a customer/guest one-off whose services all resolve to AUTO_CONFIRM — the third entry
  // state. Born APPROVED with no human approver (approvedBy/createdByStaffId null) and raising
  // BookingApproved only (customer confirmation email, no BookingRequested, so no manager email).
  // Like createByStaff, creation is not a status transition: no booking_status_transitions row.
  static requestAutoApprovedBooking(input: RequestBookingInput): Booking {
    const { tenantId, lineInputs, pickupAddress, correlationId } = input;
    if (!lineInputs.length) throw new BookingLineRequiredError();
    if (lineInputs.some((l) => l.requiresPickupAddressAtBooking) && !pickupAddress) {
      throw new PickupAddressRequiredError();
    }

    const id = input.id ?? uuidv7();
    const { lines, totalDurationMins, totalPrice } = Booking.buildLines(id, tenantId, lineInputs);
    const attendees = (input.attendeeInputs ?? []).map((attendeeInput) =>
      BookingAttendee.create(id, tenantId, attendeeInput),
    );
    const booking = new Booking({
      ...Booking.buildRequestedProps(id, input, lines, attendees, totalDurationMins, totalPrice),
      status: BookingStatus.APPROVED,
      approvedAt: new Date(),
    });
    booking._linesModified = true;
    booking.addDomainEvent(booking.buildApprovedEvent(correlationId, null));
    return booking;
  }

  private static buildLines(
    bookingId: string,
    tenantId: string,
    lineInputs: RequestBookingInput['lineInputs'],
  ): { lines: BookingLine[]; totalDurationMins: number; totalPrice: Money } {
    const lines = lineInputs.map((input) => BookingLine.create(bookingId, tenantId, input));
    const totalDurationMins = lines.reduce((sum, l) => sum + l.durationMinsAtBooking, 0);
    const totalPrice = lines.reduce(
      (sum, l) => sum.add(l.priceAtBooking),
      Money.zero(lines[0].priceAtBooking.currency),
    );
    return { lines, totalDurationMins, totalPrice };
  }

  private static buildRequestedProps(
    id: string,
    input: RequestBookingInput,
    lines: BookingLine[],
    attendees: BookingAttendee[],
    totalDurationMins: number,
    totalPrice: Money,
  ): BookingProps {
    const { tenantId, contactEmail, contactName, contactPhone, contactAddress, pickupAddress } =
      input;
    return {
      id,
      tenantId,
      status: BookingStatus.PENDING,
      type: input.type,
      customerId: input.customerId ?? null,
      contactEmail: Email.create(contactEmail),
      contactName: normalizeText(contactName),
      contactPhone: PhoneNumber.create(contactPhone),
      contactAddress: contactAddress ?? null,
      pickupAddress: pickupAddress ?? null,
      notes: normalizeOptionalText(input.notes),
      scheduledAt: input.scheduledAt,
      totalDurationMins,
      totalPrice,
      totalActualPrice: null,
      discountPointsUsed: null,
      participantCount: input.participantCount ?? null,
      intake: input.intake ?? null,
      attendees,
      recurringScheduleId: null,
      createdByStaffId: null,
      discountAmount: null,
      lines,
      beforeServicePhotoUrls: [...(input.beforeServicePhotoUrls ?? [])],
      afterServicePhotoUrls: [],
      createdAt: new Date(),
      ...Booking.freshLifecycleProps(),
    };
  }

  // The lifecycle fields a freshly-requested booking always starts empty — split out purely to
  // keep buildRequestedProps under the function-length cap, not a semantic grouping beyond
  // "not yet happened".
  private static freshLifecycleProps(): Pick<
    BookingProps,
    | 'adminNotes'
    | 'infoRequestMessage'
    | 'infoRequestedAt'
    | 'infoRequestedBy'
    | 'infoResponseMessage'
    | 'infoSubmittedAt'
    | 'approvedAt'
    | 'approvedBy'
    | 'completedAt'
    | 'completedBy'
    | 'cancelledAt'
    | 'cancelledBy'
    | 'cancellationReason'
    | 'rejectedAt'
    | 'rejectedBy'
    | 'rejectionReason'
  > {
    return {
      adminNotes: null,
      infoRequestMessage: null,
      infoRequestedAt: null,
      infoRequestedBy: null,
      infoResponseMessage: null,
      infoSubmittedAt: null,
      approvedAt: null,
      approvedBy: null,
      completedAt: null,
      completedBy: null,
      cancelledAt: null,
      cancelledBy: null,
      cancellationReason: null,
      rejectedAt: null,
      rejectedBy: null,
      rejectionReason: null,
    };
  }

  private static buildRequestedEvent(
    id: string,
    input: RequestBookingInput,
    lines: BookingLine[],
    totalDurationMins: number,
    totalPrice: Money,
    requiresPickup: boolean,
    beforeServicePhotoUrls: string[],
  ): BookingRequested {
    const { tenantId, correlationId, contactEmail, contactName, contactPhone } = input;
    return new BookingRequested(tenantId, correlationId, {
      bookingId: id,
      type: input.type,
      customerId: input.customerId ?? null,
      contactEmail,
      contactName: normalizeText(contactName),
      contactPhone,
      contactAddress: Booking.toAddressPayload(input.contactAddress ?? null),
      scheduledAt: input.scheduledAt.toISOString(),
      totalDurationMins,
      totalPrice: { amount: totalPrice.amount.toFixed(2), currency: totalPrice.currency },
      requiresPickup,
      pickupAddress: Booking.toAddressPayload(input.pickupAddress ?? null),
      lines: lines.map((l) => ({
        lineId: l.lineId,
        serviceId: l.serviceId,
        serviceNameAtBooking: l.serviceNameAtBooking,
        priceAtBooking: {
          amount: l.priceAtBooking.amount.toFixed(2),
          currency: l.priceAtBooking.currency,
        },
        durationMinsAtBooking: l.durationMinsAtBooking,
        pointsValueAtBooking: l.pointsValueAtBooking,
        requiresPickupAddressAtBooking: l.requiresPickupAddressAtBooking,
      })),
      beforeServicePhotoUrls: [...beforeServicePhotoUrls],
    });
  }

  approve(actor: StaffBookingActor, correlationId: string, scheduledAt?: Date): void {
    if (
      this.props.status !== BookingStatus.PENDING &&
      this.props.status !== BookingStatus.INFO_REQUESTED
    ) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.APPROVED);
    }

    if (scheduledAt) {
      this.props.scheduledAt = scheduledAt;
    }

    this.transitionTo(BookingStatus.APPROVED, actor, correlationId);
    this.props.approvedAt = new Date();
    this.props.approvedBy = actor.id;

    this.addDomainEvent(this.buildApprovedEvent(correlationId, actor.id));
  }

  private buildApprovedEvent(correlationId: string, approvedBy: string | null): BookingApproved {
    const endTime = new Date(
      this.props.scheduledAt.getTime() + this.props.totalDurationMins * 60_000,
    );
    return new BookingApproved(this.props.tenantId, correlationId, {
      bookingId: this.props.id,
      customerId: this.props.customerId,
      contactEmail: this.props.contactEmail.address,
      contactName: this.props.contactName,
      approvedSlot: {
        startTime: this.props.scheduledAt.toISOString(),
        endTime: endTime.toISOString(),
      },
      totalPrice: this.totalPricePayload(),
      lineSummary: this.lineSummaryPayload(),
      approvedBy,
    });
  }

  reject(actor: StaffBookingActor, reason: string, correlationId: string): void {
    const normalizedReason = normalizeText(reason);
    if (normalizedReason.length < 10) {
      throw new BookingRejectionReasonTooShortError();
    }
    if (
      this.props.status !== BookingStatus.PENDING &&
      this.props.status !== BookingStatus.INFO_REQUESTED
    ) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.REJECTED);
    }

    this.transitionTo(BookingStatus.REJECTED, actor, correlationId, normalizedReason);
    this.props.rejectedAt = new Date();
    this.props.rejectedBy = actor.id;
    this.props.rejectionReason = normalizedReason;

    this.addDomainEvent(
      new BookingRejected(this.props.tenantId, correlationId, {
        bookingId: this.props.id,
        customerId: this.props.customerId,
        contactEmail: this.props.contactEmail.address,
        contactName: this.props.contactName,
        reason: normalizedReason,
        rejectedBy: actor.id,
      }),
    );
  }

  requestMoreInfo(actor: StaffBookingActor, message: string, correlationId: string): void {
    const normalizedMessage = normalizeText(message);
    if (normalizedMessage.length < 20) {
      throw new BookingInfoMessageTooShortError();
    }
    if (this.props.status !== BookingStatus.PENDING) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.INFO_REQUESTED);
    }

    this.transitionTo(BookingStatus.INFO_REQUESTED, actor, correlationId, normalizedMessage);
    this.props.infoRequestMessage = normalizedMessage;
    this.props.infoRequestedAt = new Date();
    this.props.infoRequestedBy = actor.id;

    this.addDomainEvent(
      new BookingInfoRequested(this.props.tenantId, correlationId, {
        bookingId: this.props.id,
        customerId: this.props.customerId,
        contactEmail: this.props.contactEmail.address,
        contactName: this.props.contactName,
        informationNeeded: normalizedMessage,
        requestedBy: actor.id,
      }),
    );
  }

  submitInformation(
    submittedByEmail: string,
    infoPayload: Record<string, unknown>,
    correlationId: string,
    actor: BookingActor,
    photoUrls: string[] = [],
  ): void {
    if (this.props.status !== BookingStatus.INFO_REQUESTED) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.PENDING);
    }

    this.transitionTo(BookingStatus.PENDING, actor, correlationId);
    this.props.infoResponseMessage =
      typeof infoPayload['notes'] === 'string' ? infoPayload['notes'] : null;
    this.props.infoSubmittedAt = new Date();

    if (photoUrls.length) {
      this.props.beforeServicePhotoUrls.push(...photoUrls);
    }

    this.addDomainEvent(
      new BookingInfoSubmitted(this.props.tenantId, correlationId, {
        bookingId: this.props.id,
        customerId: actor.type === 'CUSTOMER' ? actor.id : null,
        submittedByEmail,
        infoPayload,
        photoUrls,
      }),
    );
  }

  complete(
    actor: StaffBookingActor,
    lineActualPrices: Map<string, Money>,
    afterPhotos: string[],
    correlationId: string,
    adminNotes?: string,
    discountByPoints?: { pointsUsed: number; amountDeducted: number },
  ): void {
    if (this.props.status !== BookingStatus.APPROVED) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.COMPLETED);
    }
    this.applyCompletion(
      actor,
      lineActualPrices,
      afterPhotos,
      correlationId,
      null,
      adminNotes,
      discountByPoints,
    );
  }

  // UC-074 A3 — a manager corrects a mistaken no-show. The booking is completed at its booked
  // prices (no photos, notes or points discount), so the resulting BookingCompleted carries a valid
  // payload for Loyalty, which awards the service points exactly once, here.
  correctNoShow(actor: StaffBookingActor, correlationId: string, reason: string): void {
    if (this.props.status !== BookingStatus.NO_SHOW) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.COMPLETED);
    }
    this.applyCompletion(actor, new Map(), [], correlationId, reason);
  }

  // UC-074 — terminal status reachable only from APPROVED, and only after the appointment's
  // scheduled end (scheduledAt + totalDurationMins). Precedence: already-terminal (409) first, then
  // not-APPROVED (422), then not-yet-ended (422). No loyalty event; BookingCompleted is only
  // published by a later manager correction.
  markNoShow(
    actor: StaffBookingActor,
    correlationId: string,
    reason?: string,
    now: Date = new Date(),
  ): void {
    if (Booking.TERMINAL_STATUSES.includes(this.props.status)) {
      throw new BookingAlreadyTerminalError(this.props.status);
    }
    if (this.props.status !== BookingStatus.APPROVED) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.NO_SHOW);
    }
    const endsAt = new Date(
      this.props.scheduledAt.getTime() + this.props.totalDurationMins * 60_000,
    );
    if (now.getTime() < endsAt.getTime()) throw new BookingNotYetEndedError(endsAt);

    const normalizedReason = normalizeOptionalText(reason);
    this.transitionTo(BookingStatus.NO_SHOW, actor, correlationId, normalizedReason);
    this.addDomainEvent(
      new BookingNoShow(this.props.tenantId, correlationId, {
        bookingId: this.props.id,
        actorId: actor.id,
        reason: normalizedReason,
        occurredAt: now.toISOString(),
        customerId: this.props.customerId,
        contactEmail: this.props.contactEmail.address,
        contactName: this.props.contactName,
        scheduledAt: this.props.scheduledAt.toISOString(),
        lineSummary: this.lineSummaryPayload(),
      }),
    );
  }

  private static readonly TERMINAL_STATUSES: readonly BookingStatus[] = [
    BookingStatus.COMPLETED,
    BookingStatus.REJECTED,
    BookingStatus.CANCELLED,
    BookingStatus.NO_SHOW,
  ];

  private applyCompletion(
    actor: StaffBookingActor,
    lineActualPrices: Map<string, Money>,
    afterPhotos: string[],
    correlationId: string,
    reason: string | null,
    adminNotes?: string,
    discountByPoints?: { pointsUsed: number; amountDeducted: number },
  ): void {
    const { totalActualPrice, discountAmount } = this.applyActualPrices(
      lineActualPrices,
      discountByPoints,
    );

    this._linesModified = true;
    this.transitionTo(BookingStatus.COMPLETED, actor, correlationId, reason);
    this.props.completedAt = new Date();
    this.props.completedBy = actor.id;
    this.props.totalActualPrice = totalActualPrice;
    this.props.discountPointsUsed = discountByPoints?.pointsUsed ?? null;
    this.props.discountAmount = discountAmount;
    this.props.afterServicePhotoUrls = [...afterPhotos];
    if (adminNotes !== undefined) this.props.adminNotes = normalizeOptionalText(adminNotes);

    this.addDomainEvent(
      this.buildCompletedEvent(
        actor.id,
        afterPhotos,
        correlationId,
        totalActualPrice,
        discountByPoints,
        discountAmount,
      ),
    );
  }

  private applyActualPrices(
    lineActualPrices: Map<string, Money>,
    discountByPoints?: { pointsUsed: number; amountDeducted: number },
  ): { totalActualPrice: Money; discountAmount: Money | null } {
    for (const line of this.props.lines) {
      const actual = lineActualPrices.get(line.lineId) ?? line.priceAtBooking;
      line.setActualPrice(actual);
    }

    const linesTotal = this.props.lines.reduce(
      (sum, l) => sum.add(l.actualPriceCharged!),
      Money.zero(this.props.totalPrice.currency),
    );

    if (!discountByPoints) return { totalActualPrice: linesTotal, discountAmount: null };

    const discountAmount = Money.from(
      discountByPoints.amountDeducted,
      this.props.totalPrice.currency,
    );
    if (discountAmount.isGreaterThan(linesTotal)) throw new BookingDiscountExceedsTotalError();
    return { totalActualPrice: linesTotal.subtract(discountAmount), discountAmount };
  }

  private buildCompletedEvent(
    staffId: string,
    afterPhotos: string[],
    correlationId: string,
    totalActualPrice: Money,
    discountByPoints: { pointsUsed: number; amountDeducted: number } | undefined,
    discountAmount: Money | null,
  ): BookingCompleted {
    const endTime = new Date(
      this.props.scheduledAt.getTime() + this.props.totalDurationMins * 60_000,
    );

    return new BookingCompleted(this.props.tenantId, correlationId, {
      bookingId: this.props.id,
      customerId: this.props.customerId,
      contactEmail: this.props.contactEmail.address,
      contactName: this.props.contactName,
      completedSlot: {
        startTime: this.props.scheduledAt.toISOString(),
        endTime: endTime.toISOString(),
      },
      completedBy: staffId,
      afterServicePhotoUrls: [...afterPhotos],
      adminNotes: this.props.adminNotes,
      pickupAddress: Booking.toAddressPayload(this.props.pickupAddress),
      totalPrice: {
        amount: this.props.totalPrice.amount.toFixed(2),
        currency: this.props.totalPrice.currency,
      },
      totalActualPrice: {
        amount: totalActualPrice.amount.toFixed(2),
        currency: totalActualPrice.currency,
      },
      lines: this.completedLinesPayload(),
      discountByPoints: Booking.discountByPointsPayload(discountByPoints, discountAmount),
    });
  }

  private completedLinesPayload() {
    return this.props.lines.map((l) => ({
      lineId: l.lineId,
      serviceId: l.serviceId,
      priceAtBooking: {
        amount: l.priceAtBooking.amount.toFixed(2),
        currency: l.priceAtBooking.currency,
      },
      actualPriceCharged: {
        amount: l.actualPriceCharged!.amount.toFixed(2),
        currency: l.actualPriceCharged!.currency,
      },
      pointsValueAtBooking: l.pointsValueAtBooking,
    }));
  }

  private static discountByPointsPayload(
    discountByPoints: { pointsUsed: number; amountDeducted: number } | undefined,
    discountAmount: Money | null,
  ) {
    if (!discountByPoints) return undefined;
    return {
      pointsUsed: discountByPoints.pointsUsed,
      amountDeducted: {
        amount: discountAmount!.amount.toFixed(2),
        currency: discountAmount!.currency,
      },
    };
  }

  cancel(
    actor: IdentifiedBookingActor,
    correlationId: string,
    reason?: string,
    cancelledByScheduleEnd = false,
  ): void {
    const cancellable = [
      BookingStatus.PENDING,
      BookingStatus.INFO_REQUESTED,
      BookingStatus.APPROVED,
    ];
    if (!cancellable.includes(this.props.status)) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.CANCELLED);
    }

    const normalizedReason = normalizeOptionalText(reason);
    this.transitionTo(BookingStatus.CANCELLED, actor, correlationId, normalizedReason);
    this.props.cancelledAt = new Date();
    this.props.cancelledBy = actor.id;
    this.props.cancellationReason = normalizedReason;

    this.addDomainEvent(
      new BookingCancelled(this.props.tenantId, correlationId, {
        bookingId: this.props.id,
        customerId: this.props.customerId,
        contactEmail: this.props.contactEmail.address,
        contactName: this.props.contactName,
        cancelledBy: actor.id,
        isBusiness: actor.type !== 'CUSTOMER',
        reason: normalizedReason,
        scheduledAt: this.props.scheduledAt.toISOString(),
        lineSummary: this.lineSummaryPayload(),
        totalPrice: this.totalPricePayload(),
        cancelledByScheduleEnd,
        cancelledByHoldExpiry: false,
      }),
    );
  }

  // TD51 — the system cancels a request nobody decided within its hold. Only PENDING expires: an
  // INFO_REQUESTED booking is waiting on the customer, not on staff.
  expireApproval(correlationId: string): void {
    if (this.props.status !== BookingStatus.PENDING) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.CANCELLED);
    }

    this.transitionTo(
      BookingStatus.CANCELLED,
      { type: 'SYSTEM', id: null },
      correlationId,
      APPROVAL_EXPIRED_REASON,
    );
    this.props.cancelledAt = new Date();
    this.props.cancelledBy = null;
    this.props.cancellationReason = APPROVAL_EXPIRED_REASON;

    this.addDomainEvent(this.buildHoldExpiredCancelledEvent(correlationId));
  }

  private buildHoldExpiredCancelledEvent(correlationId: string): BookingCancelled {
    return new BookingCancelled(this.props.tenantId, correlationId, {
      bookingId: this.props.id,
      customerId: this.props.customerId,
      contactEmail: this.props.contactEmail.address,
      contactName: this.props.contactName,
      cancelledBy: null,
      isBusiness: true,
      reason: APPROVAL_EXPIRED_REASON,
      scheduledAt: this.props.scheduledAt.toISOString(),
      lineSummary: this.lineSummaryPayload(),
      totalPrice: this.totalPricePayload(),
      cancelledByScheduleEnd: false,
      cancelledByHoldExpiry: true,
    });
  }

  reschedule(
    actorId: string,
    newScheduledAt: Date,
    correlationId: string,
    isBusiness: boolean,
    adminNotes?: string,
    durationChange?: RescheduleDurationChange,
  ): void {
    if (this.props.status !== BookingStatus.APPROVED) {
      throw new InvalidBookingTransitionError(this.props.status, BookingStatus.APPROVED);
    }

    const previousEndTime = new Date(
      this.props.scheduledAt.getTime() + this.props.totalDurationMins * 60_000,
    );
    const previousSlot = {
      startTime: this.props.scheduledAt.toISOString(),
      endTime: previousEndTime.toISOString(),
    };

    if (durationChange) this.applyRescheduleDurationChange(durationChange);

    this.props.scheduledAt = newScheduledAt;
    if (adminNotes !== undefined) this.props.adminNotes = normalizeOptionalText(adminNotes);

    this.addDomainEvent(
      this.buildRescheduledEvent(actorId, newScheduledAt, correlationId, isBusiness, previousSlot),
    );
  }

  // UC-077 REASSIGN (M23-S23) — the booking's occupancy moved to another resource at the same
  // window, so nothing on the aggregate changes; this only records the fact so the customer hears
  // about it. The caller persists through bookingRepo.save(), which drains the event.
  recordResourceReassigned(
    actorId: string,
    correlationId: string,
    newResourceName: string | null,
    requirementLabel: string | null = null,
  ): void {
    const endsAt = new Date(
      this.props.scheduledAt.getTime() + this.props.totalDurationMins * 60_000,
    );
    this.addDomainEvent(
      new BookingResourceReassigned(this.props.tenantId, correlationId, {
        bookingId: this.props.id,
        customerId: this.props.customerId,
        contactEmail: this.props.contactEmail.address,
        contactName: this.props.contactName,
        slot: { startTime: this.props.scheduledAt.toISOString(), endTime: endsAt.toISOString() },
        lineSummary: this.lineSummaryPayload(),
        reassignedBy: actorId,
        newResourceName,
        // The label goes only with the name it qualifies (UC-062/063: a hidden resource has none).
        requirementLabel: newResourceName === null ? null : requirementLabel,
      }),
    );
  }

  private buildRescheduledEvent(
    actorId: string,
    newScheduledAt: Date,
    correlationId: string,
    isBusiness: boolean,
    previousSlot: { startTime: string; endTime: string },
  ): BookingRescheduled {
    const newEndTime = new Date(newScheduledAt.getTime() + this.props.totalDurationMins * 60_000);
    return new BookingRescheduled(this.props.tenantId, correlationId, {
      bookingId: this.props.id,
      customerId: this.props.customerId,
      contactEmail: this.props.contactEmail.address,
      contactName: this.props.contactName,
      newSlot: { startTime: newScheduledAt.toISOString(), endTime: newEndTime.toISOString() },
      previousSlot,
      rescheduledBy: actorId,
      isBusiness,
      adminNotes: this.props.adminNotes,
      lineSummary: this.lineSummaryPayload(),
      totalPrice: this.totalPricePayload(),
    });
  }

  // UC-067's re-quote applied to a reschedule (M23-S03) — the line was already resolved by the
  // caller (RescheduleBookingUseCase/RescheduleBookingAsCustomerUseCase), so it's guaranteed to
  // belong to this booking; same non-null-assertion convention as applyActualPrices() above.
  private applyRescheduleDurationChange(change: RescheduleDurationChange): void {
    const line = this.props.lines.find((l) => l.lineId === change.lineId)!;
    line.updateDurationAndPrice(change.durationMinutes, change.priceAtBooking);
    this._linesModified = true;
    this.props.totalDurationMins = this.props.lines.reduce(
      (sum, l) => sum + l.durationMinsAtBooking,
      0,
    );
    this.props.totalPrice = this.props.lines.reduce(
      (sum, l) => sum.add(l.priceAtBooking),
      Money.zero(this.props.totalPrice.currency),
    );
  }

  private lineSummaryPayload() {
    return this.props.lines.map((l) => ({
      serviceId: l.serviceId,
      serviceNameAtBooking: l.serviceNameAtBooking,
      priceAtBooking: {
        amount: l.priceAtBooking.amount.toFixed(2),
        currency: l.priceAtBooking.currency,
      },
    }));
  }

  private totalPricePayload() {
    return {
      amount: this.props.totalPrice.amount.toFixed(2),
      currency: this.props.totalPrice.currency,
    };
  }

  private static toAddressPayload(addr: Address | null) {
    if (!addr) return null;
    const j = addr.toJSON();
    return {
      street: j.street,
      number: j.number,
      complement: j.complement ?? null,
      neighborhood: j.neighborhood ?? null,
      city: j.city,
      state: j.state,
      zipCode: j.zipCode,
    };
  }

  cancellableUntil(cancellationWindowHours: number): Date {
    const windowMs = cancellationWindowHours * 60 * 60 * 1000;
    return new Date(this.props.scheduledAt.getTime() - windowMs);
  }

  // Customer-facing self-cancellation deadline (UC-007) — non-null only for APPROVED
  // bookings. Single-sourced here so list/detail read models never drift from each other.
  cancellableUntilIso(cancellationWindowHours: number): string | null {
    return this.props.status === BookingStatus.APPROVED
      ? this.cancellableUntil(cancellationWindowHours).toISOString()
      : null;
  }

  isEligibleForCancellation(cancellationWindowHours: number): boolean {
    return Date.now() < this.cancellableUntil(cancellationWindowHours).getTime();
  }

  // UC-069 precondition, customer-initiated reschedule only — mirrors cancellableUntil()/
  // isEligibleForCancellation() exactly; the effective window resolves from the same source
  // (Service.rescheduleWindowHoursOverride ?? tenant default), computed by the caller.
  rescheduleEligibleUntil(rescheduleWindowHours: number): Date {
    const windowMs = rescheduleWindowHours * 60 * 60 * 1000;
    return new Date(this.props.scheduledAt.getTime() - windowMs);
  }

  isEligibleForReschedule(rescheduleWindowHours: number): boolean {
    return Date.now() < this.rescheduleEligibleUntil(rescheduleWindowHours).getTime();
  }

  pointsEarned(): number {
    return this.props.lines.reduce((sum, l) => sum + l.pointsValueAtBooking, 0);
  }

  markPersisted(version: number): void {
    this.props.version = version;
    this._linesModified = false;
  }

  static reconstitute(props: BookingProps, linesModified = false): Booking {
    const booking = new Booking(props);
    booking._linesModified = linesModified;
    return booking;
  }
}
