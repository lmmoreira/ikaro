import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { AvailabilityAlert } from '../../domain/availability-alert.aggregate';
import { AvailabilityAlertNotFoundError } from '../../domain/errors/availability-alert.error';
import { BookingServiceNotInTenantError } from '../../domain/errors/booking-domain.error';
import {
  AVAILABILITY_ALERT_REPOSITORY,
  IAvailabilityAlertRepository,
} from '../ports/availability-alert-repository.port';
import { IResourceRepository, RESOURCE_REPOSITORY } from '../ports/resource-repository.port';
import { IServiceRepository, SERVICE_REPOSITORY } from '../ports/service-repository.port';
import { AvailabilityAlertResultAssembler } from '../services/availability-alert-result.assembler';
import { BookableUntilGuard } from '../services/bookable-until.guard';
import { alertLastMatchableInstant, assertEndsWithinBookableUntil } from './bookable-until.helpers';
import { BookingQuoteService } from '../services/booking-quote.service';
import {
  assertAlertDuration,
  assertPreferredResourceEligible,
  AvailabilityAlertCriteriaFields,
  AvailabilityAlertResult,
  hasCriteriaFields,
  toCriteriaPatch,
} from './availability-alert-input.helpers';

export interface UpdateAvailabilityAlertUseCaseInput extends AvailabilityAlertCriteriaFields {
  alertId: string;
  tenantId: string;
  correlationId: string;
  customerId: string;
  preferredResourceId?: string | null;
  durationMinutes?: number | null;
  participantCount?: number | null;
  expiresAt?: string;
}

export type UpdateAvailabilityAlertUseCaseResult = AvailabilityAlertResult;

// UC-076: edits the criteria, resource preference, numeric criteria or expiry of the caller's own
// ACTIVE alert. The aggregate re-validates the merged result and refuses a non-ACTIVE alert.
@Injectable()
export class UpdateAvailabilityAlertUseCase {
  constructor(
    @Inject(AVAILABILITY_ALERT_REPOSITORY)
    private readonly alertRepo: IAvailabilityAlertRepository,
    @Inject(SERVICE_REPOSITORY) private readonly serviceRepo: IServiceRepository,
    @Inject(RESOURCE_REPOSITORY) private readonly resourceRepo: IResourceRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    private readonly quoteService: BookingQuoteService,
    private readonly resultAssembler: AvailabilityAlertResultAssembler,
    private readonly bookableUntilGuard: BookableUntilGuard,
  ) {}

  async execute(
    input: UpdateAvailabilityAlertUseCaseInput,
  ): Promise<UpdateAvailabilityAlertUseCaseResult> {
    // Another customer's alert (same tenant) reads as not found, exactly like another tenant's.
    const alert = await this.alertRepo.findById(input.alertId, input.tenantId);
    if (alert?.customerId !== input.customerId) {
      throw new AvailabilityAlertNotFoundError(input.alertId);
    }
    alert.update(
      {
        ...(hasCriteriaFields(input) && { criteria: toCriteriaPatch(input) }),
        ...(input.preferredResourceId !== undefined && {
          preferredResourceId: input.preferredResourceId,
        }),
        ...(input.durationMinutes !== undefined && { durationMinutes: input.durationMinutes }),
        ...(input.participantCount !== undefined && { participantCount: input.participantCount }),
        ...(input.expiresAt !== undefined && { expiresAt: new Date(input.expiresAt) }),
      },
      input.correlationId,
    );
    // After alert.update(), never before: the aggregate owns "can this alert still be edited" and
    // answers 409 for a notified, expired or cancelled one, which must win over a 422 about the
    // body. Nothing is persisted or published until save(), so a refusal here discards the edit.
    await this.assertAgainstService(alert, input);
    await this.tx.run(input.tenantId, async () => {
      // First lock of the transaction (docs/LOCK_CATALOG.md B-U1, L-1); an edit must not make the
      // alert reach past the removal's effective date (UC-136 A11).
      const bookableUntil = await this.bookableUntilGuard.acquire(input.tenantId);
      assertEndsWithinBookableUntil(
        alertLastMatchableInstant(alert.criteria, alert.expiresAt),
        bookableUntil,
        alert.timezone,
      );
      await this.alertRepo.save(alert);
    });
    return this.resultAssembler.assembleOne(input.tenantId, alert);
  }

  // The alert's service is loaded once, and only when the request touches something it governs:
  // a sent duration (null counts as missing for a customer-selected-duration service) or a
  // preferred resource. An update that sends neither is not re-validated.
  private async assertAgainstService(
    alert: AvailabilityAlert,
    input: UpdateAvailabilityAlertUseCaseInput,
  ): Promise<void> {
    const checksDuration = input.durationMinutes !== undefined;
    if (!checksDuration && !input.preferredResourceId) return;
    const service = await this.serviceRepo.findById(alert.serviceId, input.tenantId);
    if (!service) throw new BookingServiceNotInTenantError(alert.serviceId);
    if (checksDuration) assertAlertDuration(this.quoteService, service, input.durationMinutes);
    if (input.preferredResourceId) {
      const resource = await this.resourceRepo.findById(input.preferredResourceId, input.tenantId);
      assertPreferredResourceEligible(service, resource);
    }
  }
}
