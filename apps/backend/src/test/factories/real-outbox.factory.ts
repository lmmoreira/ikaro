import { DataSource } from 'typeorm';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { TypeOrmInboxRepository } from '../../shared/infrastructure/inbox/typeorm-inbox.repository';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { OutboxPublisher } from '../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../shared/infrastructure/outbox/outbox-relay.service';
import { TypeOrmOutboxRepository } from '../../shared/infrastructure/outbox/typeorm-outbox.repository';
import { TypeOrmTransactionManager } from '../../shared/infrastructure/typeorm-transaction-manager';
import { IEventBus } from '../../shared/ports/event-bus.port';
import { IInboxRepository } from '../../shared/ports/inbox.port';
import { IOutboxRepository } from '../../shared/ports/outbox-repository.port';
import { makeConfigService } from '../infrastructure/fake-config-service';

export interface RealOutbox {
  readonly repository: IOutboxRepository;
  readonly publisher: OutboxPublisher;
  readonly relay: OutboxRelayService;
}

export interface RealOutboxOptions {
  /**
   * Run the relay right after commit, as the app does. Default false, so a test controls when the
   * relay runs through an explicit `relay.relay([rowId])` instead of racing the after-commit
   * callback.
   */
  readonly inlineDispatch?: boolean;
  /** Config values the publisher and relay read (`OUTBOX_SWEEP_GRACE_SECONDS`, ...). */
  readonly config?: Record<string, unknown>;
  /** Replaces the real outbox repository, for a spec that needs a scoped or instrumented one. */
  readonly repository?: IOutboxRepository;
  /** Replaces the real inbox repository, for a spec that asserts on the relay's claims. */
  readonly inbox?: IInboxRepository;
}

// Shared factory for the integration specs that wire a job, use case or repository by hand against
// the real database (TD24-S03, bad-smell-audit BE-3): the real outbox repository, relay and
// publisher over one DataSource, with the real transaction manager and inbox repository, as in the
// app. A spec that boots the Nest app takes all of them from the app instead (a `failableOutbox`
// billing app, `useRealOutbox` on the booking and notification apps) and never needs this factory.
export function makeRealOutbox(
  ds: DataSource,
  eventBus: IEventBus,
  options: RealOutboxOptions = {},
): RealOutbox {
  const repository =
    options.repository ?? new TypeOrmOutboxRepository(ds.getRepository(OutboxEventEntity));
  const config = makeConfigService({
    OUTBOX_INLINE_DISPATCH_ENABLED: options.inlineDispatch ?? false,
    ...options.config,
  });
  const relay = new OutboxRelayService(
    repository,
    eventBus,
    options.inbox ?? new TypeOrmInboxRepository(ds.getRepository(InboxRecordEntity)),
    config,
    new TypeOrmTransactionManager(ds),
  );
  return { repository, publisher: new OutboxPublisher(repository, relay, config), relay };
}
