import { Inject, Injectable } from '@nestjs/common';
import type {
  ITenantPurgeFailureRecorder,
  TenantPurgeFailure,
} from '../../../../shared/ports/tenant-purge-failure-recorder.port';
import { RecordTenantPurgeFailureUseCase } from '../../application/use-cases/record-tenant-purge-failure.use-case';

/**
 * Billing's side of `ITenantPurgeFailureRecorder` (M27-S15), the mirror of
 * `BillingTenantPurgeDispatchValidator`: a participant's handler reports a permanent failure and
 * Billing, which owns the job, records it under B-J1. A thin adapter, no logic of its own.
 */
@Injectable()
export class BillingTenantPurgeFailureRecorder implements ITenantPurgeFailureRecorder {
  constructor(
    @Inject(RecordTenantPurgeFailureUseCase)
    private readonly recordFailure: RecordTenantPurgeFailureUseCase,
  ) {}

  async record(failure: TenantPurgeFailure): Promise<void> {
    await this.recordFailure.execute(failure);
  }
}
