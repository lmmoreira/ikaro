import { Inject, Injectable } from '@nestjs/common';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { Address } from '../../../../shared/value-objects/address';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { AppLogger } from '../../../../shared/observability/app-logger';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { Booking } from '../../domain/booking.aggregate';
import { RequestBookingInput } from '../../domain/booking.types';
import { Service } from '../../domain/service.aggregate';
import { AvailabilityService } from '../../domain/services/availability.service';
import { IBookingRepository, BOOKING_REPOSITORY } from '../ports/booking-repository.port';
import {
  IResourceOccupancyRepository,
  RESOURCE_OCCUPANCY_REPOSITORY,
} from '../ports/resource-occupancy-repository.port';
import { IResourceRepository, RESOURCE_REPOSITORY } from '../ports/resource-repository.port';
import {
  IScheduleClosureRepository,
  SCHEDULE_CLOSURE_REPOSITORY,
} from '../ports/schedule-closure-repository.port';
import {
  IScheduleOpeningRepository,
  SCHEDULE_OPENING_REPOSITORY,
} from '../ports/schedule-opening-repository.port';
import { IServiceRepository, SERVICE_REPOSITORY } from '../ports/service-repository.port';
import {
  IServiceIntakeSchemaRepository,
  SERVICE_INTAKE_SCHEMA_REPOSITORY,
} from '../ports/service-intake-schema-repository.port';
import { BookingSlotConflictService } from '../services/booking-slot-conflict.service';
import { BookableUntilGuard } from '../services/bookable-until.guard';
import { BookingQuoteService } from '../services/booking-quote.service';
import { BookingIntakeValidationService } from '../services/booking-intake-validation.service';
import {
  PhotoExistenceService,
  PhotoPromotionOperation,
} from '../services/photo-existence.service';
import { RequestBookingDto } from '../dtos/request-booking.dto';
import {
  createBookingAddress,
  PersistRequestedBookingDeps,
  persistRequestedBooking,
  resolveVariableServiceInputs,
  VariableServiceResolution,
} from './booking-request.helpers';
import { resolveBookableServices } from './booking-request-subject.helpers';
import { buildLineInputs, toBookingResult } from './booking-request.mapper';
import { resolveWriteSelections } from './resource-selection-resolution.helpers';
import { BookingRequestResult } from './booking-request.types';
import { resolvesToAutoConfirm } from './booking-approval-mode.helpers';
import { BookingHoursRequest } from './booking-hours-gate.helpers';
import { assertWithinEffectiveBookingWindow, BookingWindowRequest } from './booking-window.helpers';

export type RequestBookingUseCaseInput = RequestBookingDto &
  BookingWindowRequest &
  BookingHoursRequest & {
    tenantId: string;
    correlationId: string;
    countryCode: string;
    // tenants.settings.booking.autoApproveEnabled — the default for a service with no override (TD65)
    tenantAutoApproveEnabled: boolean;
  };

export type RequestBookingUseCaseResult = BookingRequestResult;

@Injectable()
export class RequestBookingUseCase {
  private readonly logger = new AppLogger(RequestBookingUseCase.name);

  constructor(
    @Inject(SERVICE_REPOSITORY) private readonly serviceRepo: IServiceRepository,
    @Inject(RESOURCE_REPOSITORY) private readonly resourceRepo: IResourceRepository,
    @Inject(RESOURCE_OCCUPANCY_REPOSITORY)
    private readonly occupancyRepo: IResourceOccupancyRepository,
    @Inject(SERVICE_INTAKE_SCHEMA_REPOSITORY)
    private readonly intakeSchemaRepo: IServiceIntakeSchemaRepository,
    private readonly availabilityService: AvailabilityService,
    @Inject(SCHEDULE_CLOSURE_REPOSITORY) private readonly closureRepo: IScheduleClosureRepository,
    @Inject(SCHEDULE_OPENING_REPOSITORY) private readonly openingRepo: IScheduleOpeningRepository,
    private readonly slotConflictService: BookingSlotConflictService,
    private readonly photoExistenceService: PhotoExistenceService,
    private readonly quoteService: BookingQuoteService,
    private readonly intakeValidationService: BookingIntakeValidationService,
    @Inject(BOOKING_REPOSITORY) private readonly bookingRepo: IBookingRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    private readonly bookableUntilGuard: BookableUntilGuard,
  ) {}

  async execute(input: RequestBookingUseCaseInput): Promise<RequestBookingUseCaseResult> {
    const { tenantId } = input;

    const serviceMap = await resolveBookableServices(this.serviceRepo, input.serviceIds, tenantId);
    assertWithinEffectiveBookingWindow(input, serviceMap.values());
    const { contactAddress, pickupAddress } = this.resolveAddresses(input);
    const variableResolution = await resolveVariableServiceInputs(
      {
        intakeSchemaRepo: this.intakeSchemaRepo,
        quoteService: this.quoteService,
        intakeValidationService: this.intakeValidationService,
      },
      input.serviceIds,
      serviceMap,
      tenantId,
      input,
    );

    const autoConfirm = resolvesToAutoConfirm(serviceMap.values(), input.tenantAutoApproveEnabled);
    const { booking, scheduledAt, operations } = await this.prepareBooking(
      input,
      serviceMap,
      { contactAddress, pickupAddress },
      variableResolution,
      autoConfirm,
    );

    return this.persistAndLog(input, { booking, scheduledAt, operations, serviceMap, autoConfirm });
  }

  private persistDeps(): PersistRequestedBookingDeps {
    return {
      txManager: this.txManager,
      slotConflictService: this.slotConflictService,
      bookingRepo: this.bookingRepo,
      photoExistenceService: this.photoExistenceService,
      serviceRepo: this.serviceRepo,
      resourceRepo: this.resourceRepo,
      occupancyRepo: this.occupancyRepo,
      availabilityService: this.availabilityService,
      hoursRepos: { closureRepo: this.closureRepo, openingRepo: this.openingRepo },
      bookableUntilGuard: this.bookableUntilGuard,
    };
  }

  private async persistAndLog(
    input: RequestBookingUseCaseInput,
    prepared: {
      booking: Booking;
      scheduledAt: Date;
      operations: PhotoPromotionOperation[];
      serviceMap: Map<string, Service>;
      autoConfirm: boolean;
    },
  ): Promise<RequestBookingUseCaseResult> {
    const { booking, scheduledAt, operations, serviceMap, autoConfirm } = prepared;
    const candidatesByLine = await persistRequestedBooking(this.persistDeps(), {
      booking,
      tenantId: input.tenantId,
      scheduledAt,
      timezone: input.timezone,
      businessHours: input.businessHours,
      tenantServiceBufferMinutes: input.tenantServiceBufferMinutes,
      operations,
      serviceMap,
      resourceSelections: resolveWriteSelections(input.resourceSelections, serviceMap),
      // A booking born APPROVED holds its slot COMMITTED from the first insert (UC-108 shape).
      occupancyLockState: autoConfirm ? 'COMMITTED' : 'HOLD',
    });
    this.logger.log(autoConfirm ? 'Booking auto-confirmed' : 'Booking requested', {
      tenantId: input.tenantId,
      bookingId: booking.id,
      bookingType: booking.type,
    });

    return this.toResult(booking, candidatesByLine);
  }

  private resolveAddresses(input: RequestBookingUseCaseInput): {
    contactAddress: Address | undefined;
    pickupAddress: Address | undefined;
  } {
    const addressSpec = CountryCode.create(input.countryCode).spec.address;
    const buildAddress = (
      raw: RequestBookingUseCaseInput['contactAddress'],
      field: 'pickupAddress' | 'contactAddress',
    ) =>
      raw
        ? createBookingAddress(
            { ...raw, complement: raw.complement ?? undefined },
            addressSpec,
            field,
          )
        : undefined;
    return {
      contactAddress: buildAddress(input.contactAddress, 'contactAddress'),
      pickupAddress: buildAddress(input.pickupAddress, 'pickupAddress'),
    };
  }

  private async prepareBooking(
    input: RequestBookingUseCaseInput,
    serviceMap: Map<string, Service>,
    addresses: { contactAddress: Address | undefined; pickupAddress: Address | undefined },
    variableResolution: VariableServiceResolution,
    autoConfirm: boolean,
  ): Promise<{
    booking: Booking;
    scheduledAt: Date;
    operations: PhotoPromotionOperation[];
  }> {
    const scheduledAt = new Date(input.scheduledAt);

    const bookingId = uuidv7();
    const { permanentPaths: beforeServicePhotoUrls, operations } =
      await this.photoExistenceService.preparePhotoPromotion(
        input.beforeServicePhotoUrls ?? [],
        input.tenantId,
        bookingId,
      );

    const lineInputs = buildLineInputs(
      input.serviceIds,
      serviceMap,
      variableResolution.lineOverride,
    );
    const booking = this.buildBooking(input, bookingId, scheduledAt, lineInputs, {
      ...addresses,
      beforeServicePhotoUrls,
      variableResolution,
      autoConfirm,
    });

    return { booking, scheduledAt, operations };
  }

  private buildBooking(
    input: RequestBookingUseCaseInput,
    bookingId: string,
    scheduledAt: Date,
    lineInputs: ReturnType<typeof buildLineInputs>,
    rest: {
      contactAddress: Address | undefined;
      pickupAddress: Address | undefined;
      beforeServicePhotoUrls: string[];
      variableResolution: VariableServiceResolution;
      autoConfirm: boolean;
    },
  ): Booking {
    const { contactAddress, pickupAddress, beforeServicePhotoUrls, variableResolution } = rest;
    const requested: RequestBookingInput = {
      id: bookingId,
      tenantId: input.tenantId,
      contactEmail: input.contactEmail,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      scheduledAt,
      lineInputs,
      type: 'GUEST',
      correlationId: input.correlationId,
      contactAddress,
      pickupAddress,
      notes: input.notes,
      beforeServicePhotoUrls,
      participantCount: input.participantCount,
      intake: variableResolution.intake ?? undefined,
      attendeeInputs: variableResolution.attendeeInputs,
    };
    return rest.autoConfirm
      ? Booking.requestAutoApprovedBooking(requested)
      : Booking.requestBooking(requested);
  }

  private toResult(
    booking: Booking,
    candidatesByLine: Awaited<ReturnType<typeof persistRequestedBooking>>,
  ): RequestBookingUseCaseResult {
    return toBookingResult(booking, candidatesByLine);
  }
}
