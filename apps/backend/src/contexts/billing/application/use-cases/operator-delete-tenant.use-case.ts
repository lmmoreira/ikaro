import { Inject, Injectable } from '@nestjs/common';
import { SlugConfirmationMismatchError } from '../../domain/errors/purge.errors';
import { BILLING_PLATFORM_PORT, type IBillingPlatformPort } from '../ports/billing-platform.port';
import {
  TenantPurgeRequesterService,
  type TenantPurgeRequestResult,
} from '../services/tenant-purge-requester.service';

export interface OperatorDeleteTenantUseCaseInput {
  tenantId: string;
  /** The authenticated operator: the staff UUID on the dashboard route, the typed name on the CLI. */
  operator: string;
  /** The slug the operator typed to confirm. */
  confirmSlug: string;
  /** The caller's correlation id, carried onto `TenantPurgeRequested`. */
  correlationId: string;
}

export type OperatorDeleteTenantUseCaseResult = TenantPurgeRequestResult;

/**
 * UC-147: the operator deletes a tenant. The typed slug is checked first, with no lock: a tenant's
 * slug has no mutator, so it cannot change before the lock is taken. Everything that can change
 * (the suspension and its age, exemption, owner protection, an existing job) is decided by
 * `TenantPurgeRequesterService` under B-R1, which also writes the job, `purge_requested_at`, the
 * outbox row and the `DELETE_TENANT` audit row in one transaction. The reason the operator typed is
 * validated at the edge and never reaches here: only the fixed reason code is audited.
 */
@Injectable()
export class OperatorDeleteTenantUseCase {
  constructor(
    @Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort,
    private readonly requester: TenantPurgeRequesterService,
  ) {}

  async execute(
    input: OperatorDeleteTenantUseCaseInput,
  ): Promise<OperatorDeleteTenantUseCaseResult> {
    const tenant = await this.platform.getTenantInfo(input.tenantId);
    if (tenant.slug !== input.confirmSlug) throw new SlugConfirmationMismatchError();
    return this.requester.request({
      reason: 'OPERATOR_REQUEST',
      tenantId: input.tenantId,
      operator: input.operator,
      correlationId: input.correlationId,
    });
  }
}
