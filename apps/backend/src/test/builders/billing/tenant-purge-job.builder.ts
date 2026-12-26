import { TenantPurgeJob } from '../../../contexts/billing/domain/tenant-purge-job.aggregate';
import type {
  PurgeJobStatus,
  TenantPurgeStepProps,
} from '../../../contexts/billing/domain/tenant-purge-job.types';
import { uuidv7 } from '../../../shared/domain/uuid-v7';
import type { PurgeParticipant } from '../../../shared/purge/purge-participants';
import type { PurgeReason } from '../../../shared/purge/purge-reason';

/** A persisted-looking job (`reconstitute`): `REQUESTED`, requested a minute ago, no steps. */
export class TenantPurgeJobBuilder {
  private id = uuidv7();
  private tenantId = uuidv7();
  private reason: PurgeReason = 'OPERATOR_REQUEST';
  private status: PurgeJobStatus = 'REQUESTED';
  private requestedAt = new Date(Date.now() - 60_000);
  private completedAt: Date | null = null;
  private lastError: string | null = null;
  private updatedAt: Date | null = null;
  private steps: TenantPurgeStepProps[] = [];

  withId(id: string): this {
    this.id = id;
    return this;
  }

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withReason(reason: PurgeReason): this {
    this.reason = reason;
    return this;
  }

  withStatus(status: PurgeJobStatus): this {
    this.status = status;
    return this;
  }

  withRequestedAt(requestedAt: Date): this {
    this.requestedAt = requestedAt;
    return this;
  }

  withCompletedAt(completedAt: Date | null): this {
    this.completedAt = completedAt;
    return this;
  }

  withLastError(lastError: string | null): this {
    this.lastError = lastError;
    return this;
  }

  /** The row's `updated_at`; defaults to `requestedAt`. */
  withUpdatedAt(updatedAt: Date): this {
    this.updatedAt = updatedAt;
    return this;
  }

  /** One recorded step per participant, each with an empty tally and no metadata. */
  withSteps(participants: readonly PurgeParticipant[]): this {
    this.steps = participants.map((participant) => ({
      participant,
      completedAt: new Date(Date.now() - 30_000),
      counts: {},
      metadata: null,
    }));
    return this;
  }

  /** Recorded steps with their own completion time, counts and metadata (a PROVIDER step with its warning). */
  withStepProps(steps: readonly TenantPurgeStepProps[]): this {
    this.steps = [...steps];
    return this;
  }

  /**
   * An unsaved job (`create`, `isNew = true`): `save()` inserts it and its recorded steps. Takes
   * the tenant, reason and `requestedAt`; the id is generated, and a status, steps or error are
   * reached through the aggregate's own methods, as production does.
   */
  buildNew(): TenantPurgeJob {
    return TenantPurgeJob.create({
      tenantId: this.tenantId,
      reason: this.reason,
      now: this.requestedAt,
    });
  }

  build(): TenantPurgeJob {
    return TenantPurgeJob.reconstitute({
      id: this.id,
      tenantId: this.tenantId,
      reason: this.reason,
      status: this.status,
      requestedAt: this.requestedAt,
      completedAt: this.completedAt,
      lastError: this.lastError,
      updatedAt: this.updatedAt ?? this.requestedAt,
      steps: this.steps,
    });
  }
}
