import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { AppLogger } from '../observability/app-logger';
import { EVENT_BUS, IEventBus } from '../ports/event-bus.port';
import {
  ITenantPurgeFailureRecorder,
  TENANT_PURGE_FAILURE_RECORDER,
} from '../ports/tenant-purge-failure-recorder.port';
import type { TenantPurgeRequested } from './events/tenant-purge-requested.event';
import type { TenantPurgeRootRequested } from './events/tenant-purge-root-requested.event';
import type { PurgeParticipant } from './purge-participants';
import { classifyPurgeError, type PurgeErrorClass } from './tenant-purge-error-classifier';
import { TenantPurgeParticipantError } from './tenant-purge-work.errors';

export type TenantPurgePhaseEvent = TenantPurgeRequested | TenantPurgeRootRequested;

function isLeaseBusy(outcome: unknown): boolean {
  return (outcome as { status?: unknown } | undefined)?.status === 'BUSY';
}

/**
 * The shared half of every participant's event handler (M27-S04): the constructor, the logger and
 * the one-use-case-and-rethrow `handle()`. A concrete handler declares `participant`, `toInput`
 * and `execute` (a single call to its use case), and spells out its own literal
 * `this.eventBus.subscribe(<Event>.name, (event) => this.handle(event), CONSUMER_NAME,
 * { skipWhenSuspended: false })` in `onModuleInit()`: the Pub/Sub catalog generator and the
 * `event-handler-suspension-declaration` detector read that exact call site, so this base never
 * subscribes (same reason as `AuditLogHandlerBase`). The handler class name must be unique across
 * the codebase.
 *
 * A thrown error is classified (`classifyPurgeError`, M27-S15). A **permanent** one (a data,
 * integrity or schema error, or a kit shape error) can never succeed on redelivery: the handler
 * records it on the job through `ITenantPurgeFailureRecorder` (Billing owns the job) and
 * acknowledges, the one purge-specific exception to "handle() rethrows". Every other error is
 * **transient**: it leaves prefixed `[PARTICIPANT]` (discovery decision 16) with the original as
 * `cause`, so Pub/Sub nacks and redelivers. If the recorder itself fails, the original error is
 * rethrown the same way, so nothing is lost. The full exception goes to the log only. A `BUSY`
 * result (a live lease) is nacked too, without calling the recorder.
 */
@Injectable()
export abstract class TenantPurgeParticipantHandler<TInput> implements OnModuleInit {
  private readonly logger = new AppLogger(this.constructor.name);

  protected abstract readonly participant: PurgeParticipant;

  constructor(
    @Inject(EVENT_BUS) protected readonly eventBus: IEventBus,
    @Inject(TENANT_PURGE_FAILURE_RECORDER)
    private readonly failureRecorder: ITenantPurgeFailureRecorder,
  ) {}

  abstract onModuleInit(): void;

  /** Builds the use case input; pass `event.correlationId` through, never a new id. */
  protected abstract toInput(event: TenantPurgePhaseEvent): TInput;

  /** Calls exactly one use case. */
  protected abstract execute(input: TInput): Promise<unknown>;

  async handle(event: TenantPurgePhaseEvent): Promise<void> {
    let outcome: unknown;
    try {
      outcome = await this.execute(this.toInput(event));
    } catch (error) {
      const context = {
        tenantId: event.tenantId,
        purgeJobId: event.data.purgeJobId,
        correlationId: event.correlationId,
      };
      const stack = error instanceof Error ? error.stack : String(error);
      const classified = classifyPurgeError(error);
      if (classified.kind === 'PERMANENT' && (await this.recordPermanent(event, classified))) {
        this.logger.error(
          `${this.constructor.name} failed permanently — job marked failed`,
          stack,
          {
            ...context,
            code: classified.code,
          },
        );
        return;
      }
      this.logger.error(`${this.constructor.name} failed — will nack for retry`, stack, context);
      throw new TenantPurgeParticipantError(this.participant, error);
    }
    if (isLeaseBusy(outcome)) this.redeliverWhileBusy(event);
  }

  /**
   * Another delivery holds the lease. Acknowledging here would drop the only message left if that
   * holder dies, so nack: a later redelivery replays a finished step or claims an expired lease.
   */
  private redeliverWhileBusy(event: TenantPurgePhaseEvent): never {
    this.logger.warn(`${this.constructor.name} found the step busy — will nack for redelivery`, {
      tenantId: event.tenantId,
      purgeJobId: event.data.purgeJobId,
      correlationId: event.correlationId,
    });
    throw new TenantPurgeParticipantError(
      this.participant,
      new Error('the step is leased by another delivery'),
    );
  }

  /** True once the failure is on the job; false when the recorder failed (the caller rethrows). */
  private async recordPermanent(
    event: TenantPurgePhaseEvent,
    failure: Extract<PurgeErrorClass, { kind: 'PERMANENT' }>,
  ): Promise<boolean> {
    try {
      await this.failureRecorder.record({
        tenantId: event.tenantId,
        jobId: event.data.purgeJobId,
        participant: this.participant,
        code: failure.code,
        ...(failure.constraint === undefined ? {} : { constraint: failure.constraint }),
      });
      return true;
    } catch (recorderError) {
      this.logger.error(
        `${this.constructor.name} could not record the failure`,
        recorderError instanceof Error ? recorderError.stack : String(recorderError),
        { tenantId: event.tenantId, purgeJobId: event.data.purgeJobId },
      );
      return false;
    }
  }
}
