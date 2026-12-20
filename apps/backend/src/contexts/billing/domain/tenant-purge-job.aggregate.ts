import { uuidv7 } from '../../../shared/domain/uuid-v7';
import {
  NON_ROOT_PURGE_PARTICIPANTS,
  ROOT_PURGE_PARTICIPANT,
  type PurgeParticipant,
} from '../../../shared/purge/purge-participants';
import type { PurgeReason } from '../../../shared/purge/purge-reason';
import { IllegalPurgeJobTransitionError } from './errors/purge.errors';
import { TenantPurgeStep } from './tenant-purge-step';
import {
  PURGE_STALL_MINUTES,
  type CreateTenantPurgeJobInput,
  PurgeJobStatus,
  PurgeStepCounts,
  PurgeStepMetadata,
  RecordStepOutcome,
  TenantPurgeJobProps,
} from './tenant-purge-job.types';

const NOT_RECORDED: RecordStepOutcome = {
  recorded: false,
  rootRequestDue: false,
  completed: false,
};

/**
 * The durable record of one tenant erasure (docs/DOMAIN_MODEL.md § TenantPurgeJob): its status and
 * which of the nine participants finished. A plain aggregate: it raises no events, the
 * coordinator (S13) publishes the request and root events through the outbox. Concurrency is the
 * row lock B-J1 (`ITenantPurgeJobRepository.findByIdForUpdate`), never an optimistic version.
 * Statuses: `REQUESTED → IN_PROGRESS → COMPLETED`, and `REQUESTED | IN_PROGRESS → FAILED →
 * IN_PROGRESS`.
 */
export class TenantPurgeJob {
  private readonly _steps: TenantPurgeStep[];
  private _pendingSteps: TenantPurgeStep[];
  private _status: PurgeJobStatus;
  private _completedAt: Date | null;
  private _lastError: string | null;
  private _updatedAt: Date;
  private _isNew: boolean;

  private constructor(
    readonly id: string,
    readonly tenantId: string,
    readonly reason: PurgeReason,
    readonly requestedAt: Date,
    props: Pick<TenantPurgeJobProps, 'status' | 'completedAt' | 'lastError' | 'updatedAt'>,
    steps: TenantPurgeStep[],
    isNew: boolean,
  ) {
    this._status = props.status;
    this._completedAt = props.completedAt;
    this._lastError = props.lastError;
    this._updatedAt = new Date(props.updatedAt);
    this._steps = steps;
    this._pendingSteps = isNew ? [...steps] : [];
    this._isNew = isNew;
  }

  static create(input: CreateTenantPurgeJobInput): TenantPurgeJob {
    return new TenantPurgeJob(
      uuidv7(),
      input.tenantId,
      input.reason,
      new Date(input.now),
      { status: 'REQUESTED', completedAt: null, lastError: null, updatedAt: new Date(input.now) },
      [],
      true,
    );
  }

  static reconstitute(props: TenantPurgeJobProps): TenantPurgeJob {
    return new TenantPurgeJob(
      props.id,
      props.tenantId,
      props.reason,
      new Date(props.requestedAt),
      props,
      props.steps.map((step) => TenantPurgeStep.reconstitute(step)),
      false,
    );
  }

  get status(): PurgeJobStatus {
    return this._status;
  }

  get completedAt(): Date | null {
    return this._completedAt ? new Date(this._completedAt) : null;
  }

  get lastError(): string | null {
    return this._lastError;
  }

  /** The persisted row's `updated_at`; the repository stamps it from the injected clock on every save. */
  get updatedAt(): Date {
    return new Date(this._updatedAt);
  }

  get steps(): readonly TenantPurgeStep[] {
    return [...this._steps];
  }

  /** Steps recorded since the last save: the repository inserts exactly these. */
  get pendingSteps(): readonly TenantPurgeStep[] {
    return [...this._pendingSteps];
  }

  /** True until the first save: the repository inserts the job row instead of updating it. */
  get isNew(): boolean {
    return this._isNew;
  }

  /** The repository calls this after a save with the instant it stamped: nothing is pending and the row exists. */
  markPersisted(savedAt: Date): void {
    this._pendingSteps = [];
    this._isNew = false;
    this._updatedAt = new Date(savedAt);
  }

  /**
   * A job still in flight (`REQUESTED` or `IN_PROGRESS`) whose last progress is older than
   * `PURGE_STALL_MINUTES`. Progress is the newest of the job row's `updated_at` and the work rows'
   * `updated_at` (`latestWorkUpdatedAt`, `null` when it has no work yet), so a participant that
   * keeps committing batches is never stalled. Strictly greater: exactly 60:00 is not stalled.
   */
  isStalled(now: Date, latestWorkUpdatedAt: Date | null): boolean {
    if (this._status !== 'REQUESTED' && this._status !== 'IN_PROGRESS') return false;
    const lastProgress = Math.max(
      this._updatedAt.getTime(),
      latestWorkUpdatedAt?.getTime() ?? Number.NEGATIVE_INFINITY,
    );
    return now.getTime() - lastProgress > PURGE_STALL_MINUTES * 60_000;
  }

  /**
   * Records one participant's completion. A duplicate, any step on a `FAILED` or `COMPLETED` job
   * and the root step before the other eight leave the job unchanged (`recorded: false`). The
   * first recorded step starts the job; the 8th distinct non-root step makes the root request due
   * (once); the root step completes the job. Throws `PurgeJobInvariantError` for a value no
   * participant may send, whatever the job's state.
   */
  recordStep(
    participant: PurgeParticipant,
    completedAt: Date,
    result: { counts: PurgeStepCounts; metadata?: PurgeStepMetadata },
  ): RecordStepOutcome {
    const step = TenantPurgeStep.record({ participant, completedAt, ...result });
    if (this._status === 'FAILED' || this._status === 'COMPLETED') return NOT_RECORDED;
    if (this.hasStep(participant)) return NOT_RECORDED;
    if (participant === ROOT_PURGE_PARTICIPANT) return this.recordRootStep(step);
    this.addStep(step);
    if (this._status === 'REQUESTED') this._status = 'IN_PROGRESS';
    return { recorded: true, rootRequestDue: this.nonRootStepsRecorded() === 8, completed: false };
  }

  /** `REQUESTED | IN_PROGRESS → FAILED`: a participant failed permanently; `lastError` is `[PARTICIPANT] CODE constraint`, never exception text. */
  markFailed(lastError: string): void {
    if (this._status !== 'REQUESTED' && this._status !== 'IN_PROGRESS') {
      throw new IllegalPurgeJobTransitionError(this._status, 'fail');
    }
    this._status = 'FAILED';
    this._lastError = lastError;
  }

  /** `FAILED → IN_PROGRESS`: the bare transition; the retry use case (S15) republishes the right phase. */
  retry(): void {
    if (this._status !== 'FAILED') throw new IllegalPurgeJobTransitionError(this._status, 'retry');
    this._status = 'IN_PROGRESS';
    this._lastError = null;
  }

  private recordRootStep(step: TenantPurgeStep): RecordStepOutcome {
    if (this.nonRootStepsRecorded() !== NON_ROOT_PURGE_PARTICIPANTS.length) return NOT_RECORDED;
    this.addStep(step);
    this._status = 'COMPLETED';
    this._completedAt = new Date(step.completedAt);
    return { recorded: true, rootRequestDue: false, completed: true };
  }

  private addStep(step: TenantPurgeStep): void {
    this._steps.push(step);
    this._pendingSteps.push(step);
  }

  private hasStep(participant: PurgeParticipant): boolean {
    return this._steps.some((step) => step.participant === participant);
  }

  private nonRootStepsRecorded(): number {
    return this._steps.filter((step) => step.participant !== ROOT_PURGE_PARTICIPANT).length;
  }
}
