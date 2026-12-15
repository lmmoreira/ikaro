import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { ServiceNotFoundError } from '../../domain/errors/booking-domain.error';
import { ServiceBookingPolicyProps } from '../../domain/service.types';
import { UpdateServiceBookingPolicyDto } from '../dtos/update-service-booking-policy.dto';
import { BOOKING_PLATFORM_PORT, IBookingPlatformPort } from '../ports/booking-platform.port';
import { IServiceRepository, SERVICE_REPOSITORY } from '../ports/service-repository.port';
import { assertBookingWindowOverridesValid } from './booking-window.helpers';
import { resolveBookingPolicyResult, ServiceBookingPolicyResult } from './service-result.mapper';

export type UpdateServiceBookingPolicyUseCaseInput = UpdateServiceBookingPolicyDto & {
  id: string;
  tenantId: string;
};

export interface UpdateServiceBookingPolicyUseCaseResult {
  id: string;
  bookingPolicy: ServiceBookingPolicyResult;
}

// Every override/duration/pricing field is independently PATCH-resolved: omitted (undefined) in
// the request keeps the current value, an explicit value (including null on a nullable field)
// replaces it — mirrors update-service.use-case.ts's description field resolution.
function resolveNullable<T>(input: T | null | undefined, current: T | null): T | null {
  return input === undefined ? current : input;
}

@Injectable()
export class UpdateServiceBookingPolicyUseCase {
  constructor(
    @Inject(SERVICE_REPOSITORY) private readonly serviceRepo: IServiceRepository,
    @Inject(BOOKING_PLATFORM_PORT) private readonly bookingPlatform: IBookingPlatformPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(
    input: UpdateServiceBookingPolicyUseCaseInput,
  ): Promise<UpdateServiceBookingPolicyUseCaseResult> {
    const { id, tenantId } = input;

    // Read before the transaction opens — it is a platform read, not part of the service write.
    const tenantWindow = await this.bookingPlatform.getTenantBookingWindow(tenantId);

    const service = await this.tx.run(input.tenantId, async () => {
      // findByIdForUpdate — closes the lost-update race between two concurrent Service
      // configuration writes (see update-service-resource-requirements.use-case.ts's identical
      // comment).
      const current = await this.serviceRepo.findByIdForUpdate(id, tenantId);
      if (!current) throw new ServiceNotFoundError(id);

      const policy = this.resolvePolicy(current.bookingPolicy, input);
      // Only when an override actually changes: one that went stale after the tenant shrank its own
      // window must not block saving the rest of the policy (the dashboard re-sends all of it).
      if (
        policy.minBookingAdvanceHoursOverride !==
          current.bookingPolicy.minBookingAdvanceHoursOverride ||
        policy.maxBookingAdvanceDaysOverride !== current.bookingPolicy.maxBookingAdvanceDaysOverride
      ) {
        assertBookingWindowOverridesValid(policy, tenantWindow);
      }
      current.setBookingPolicy(policy);
      await this.serviceRepo.save(current);
      return current;
    });

    await this.bookingPlatform.revalidatePublicPages(tenantId);

    // M22-S02: a null defaultApprovalMode inherits settings.booking.autoApproveEnabled — resolved
    // on read, never persisted onto the service row.
    const autoApproveEnabled = await this.bookingPlatform.getAutoApproveEnabled(tenantId);
    return {
      id: service.id,
      bookingPolicy: resolveBookingPolicyResult(service, autoApproveEnabled, tenantWindow),
    };
  }

  // Split out of execute() to stay under docs/CODE_STANDARDS.md's function-length limit.
  private resolvePolicy(
    current: ServiceBookingPolicyProps,
    input: UpdateServiceBookingPolicyDto,
  ): ServiceBookingPolicyProps {
    return {
      ...this.resolveApprovalAndWindows(current, input),
      ...this.resolveRecurrenceFlags(current, input),
      ...this.resolveDurationAndPricing(current, input),
    };
  }

  // Split out of resolvePolicy() to stay under docs/CODE_STANDARDS.md's function-length limit.
  private resolveApprovalAndWindows(
    current: ServiceBookingPolicyProps,
    input: UpdateServiceBookingPolicyDto,
  ): Pick<
    ServiceBookingPolicyProps,
    | 'defaultApprovalMode'
    | 'manualHoldMinutes'
    | 'cancellationWindowHoursOverride'
    | 'rescheduleWindowHoursOverride'
    | 'minBookingAdvanceHoursOverride'
    | 'maxBookingAdvanceDaysOverride'
  > {
    return {
      defaultApprovalMode: resolveNullable(input.defaultApprovalMode, current.defaultApprovalMode),
      manualHoldMinutes: resolveNullable(input.manualHoldMinutes, current.manualHoldMinutes),
      cancellationWindowHoursOverride: resolveNullable(
        input.cancellationWindowHoursOverride,
        current.cancellationWindowHoursOverride,
      ),
      rescheduleWindowHoursOverride: resolveNullable(
        input.rescheduleWindowHoursOverride,
        current.rescheduleWindowHoursOverride,
      ),
      minBookingAdvanceHoursOverride: resolveNullable(
        input.minBookingAdvanceHoursOverride,
        current.minBookingAdvanceHoursOverride,
      ),
      maxBookingAdvanceDaysOverride: resolveNullable(
        input.maxBookingAdvanceDaysOverride,
        current.maxBookingAdvanceDaysOverride,
      ),
    };
  }

  // Split out of resolvePolicy() to stay under docs/CODE_STANDARDS.md's function-length limit —
  // M23-S04 added recurringHorizonDays alongside the pre-existing recurrence/availability flags.
  private resolveRecurrenceFlags(
    current: ServiceBookingPolicyProps,
    input: UpdateServiceBookingPolicyDto,
  ): Pick<
    ServiceBookingPolicyProps,
    'recurrenceEligible' | 'recurringHorizonDays' | 'availabilityAlertEligible'
  > {
    return {
      recurrenceEligible: input.recurrenceEligible ?? current.recurrenceEligible,
      recurringHorizonDays: resolveNullable(
        input.recurringHorizonDays,
        current.recurringHorizonDays,
      ),
      availabilityAlertEligible:
        input.availabilityAlertEligible ?? current.availabilityAlertEligible,
    };
  }

  // Split out of resolvePolicy() to stay under docs/CODE_STANDARDS.md's function-length limit.
  private resolveDurationAndPricing(
    current: ServiceBookingPolicyProps,
    input: UpdateServiceBookingPolicyDto,
  ): Pick<
    ServiceBookingPolicyProps,
    | 'durationPolicy'
    | 'durationMinMinutes'
    | 'durationMaxMinutes'
    | 'durationIncrementMinutes'
    | 'pricingPolicy'
    | 'pricingIncrementMinutes'
    | 'pricePerIncrementAmount'
    | 'minimumChargeAmount'
  > {
    return {
      durationPolicy: input.durationPolicy ?? current.durationPolicy,
      durationMinMinutes: resolveNullable(input.durationMinMinutes, current.durationMinMinutes),
      durationMaxMinutes: resolveNullable(input.durationMaxMinutes, current.durationMaxMinutes),
      durationIncrementMinutes: resolveNullable(
        input.durationIncrementMinutes,
        current.durationIncrementMinutes,
      ),
      pricingPolicy: input.pricingPolicy ?? current.pricingPolicy,
      pricingIncrementMinutes: resolveNullable(
        input.pricingIncrementMinutes,
        current.pricingIncrementMinutes,
      ),
      pricePerIncrementAmount: resolveNullable(
        input.pricePerIncrementAmount,
        current.pricePerIncrementAmount,
      ),
      minimumChargeAmount: resolveNullable(input.minimumChargeAmount, current.minimumChargeAmount),
    };
  }
}
