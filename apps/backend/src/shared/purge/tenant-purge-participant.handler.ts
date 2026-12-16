import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { AppLogger } from '../observability/app-logger';
import { EVENT_BUS, IEventBus } from '../ports/event-bus.port';
import type { TenantPurgeRequested } from './events/tenant-purge-requested.event';
import type { TenantPurgeRootRequested } from './events/tenant-purge-root-requested.event';
import type { PurgeParticipant } from './purge-participants';
import { TenantPurgeParticipantError } from './tenant-purge-work.errors';

export type TenantPurgePhaseEvent = TenantPurgeRequested | TenantPurgeRootRequested;

/**
 * The shared half of every participant's event handler (M27-S04): the constructor, the logger and
 * the one-use-case-and-rethrow `handle()`. A concrete handler declares `participant`, `toInput`
 * and `execute` (a single call to its use case), and spells out its own literal
 * `this.eventBus.subscribe(<Event>.name, (event) => this.handle(event), CONSUMER_NAME,
 * { skipWhenSuspended: false })` in `onModuleInit()`: the Pub/Sub catalog generator and the
 * `event-handler-suspension-declaration` detector read that exact call site, so this base never
 * subscribes (same reason as `AuditLogHandlerBase`). The handler class name must be unique across
 * the codebase. Errors leave prefixed `[PARTICIPANT]` (discovery decision 16) with the original as
 * `cause`, so Pub/Sub nacks and redelivers.
 */
@Injectable()
export abstract class TenantPurgeParticipantHandler<TInput> implements OnModuleInit {
  private readonly logger = new AppLogger(this.constructor.name);

  protected abstract readonly participant: PurgeParticipant;

  constructor(@Inject(EVENT_BUS) protected readonly eventBus: IEventBus) {}

  abstract onModuleInit(): void;

  /** Builds the use case input; pass `event.correlationId` through, never a new id. */
  protected abstract toInput(event: TenantPurgePhaseEvent): TInput;

  /** Calls exactly one use case. */
  protected abstract execute(input: TInput): Promise<unknown>;

  async handle(event: TenantPurgePhaseEvent): Promise<void> {
    try {
      await this.execute(this.toInput(event));
    } catch (error) {
      this.logger.error(
        `${this.constructor.name} failed — will nack for retry`,
        error instanceof Error ? error.stack : String(error),
        { tenantId: event.tenantId, correlationId: event.correlationId },
      );
      throw new TenantPurgeParticipantError(this.participant, error);
    }
  }
}
