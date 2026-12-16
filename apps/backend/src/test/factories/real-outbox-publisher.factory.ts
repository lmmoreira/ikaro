import { DataSource } from 'typeorm';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { TypeOrmInboxRepository } from '../../shared/infrastructure/inbox/typeorm-inbox.repository';
import { OutboxPublisher } from '../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../shared/infrastructure/outbox/outbox-relay.service';
import { TypeOrmTransactionManager } from '../../shared/infrastructure/typeorm-transaction-manager';
import { IEventBus } from '../../shared/ports/event-bus.port';
import { IOutboxPublisher } from '../../shared/ports/outbox-publisher.port';
import { IOutboxRepository } from '../../shared/ports/outbox-repository.port';
import { makeConfigService } from '../infrastructure/fake-config-service';

// Shared factory for the integration specs that wire a job or use case by hand against the real
// database (TD24-S03, bad-smell-audit BE-3): a real OutboxPublisher whose relay uses the real
// transaction manager and the real inbox repository of the same DataSource, as in the app. A
// spec that boots the Nest app takes the repository, relay and config from the app instead and
// never needs this factory.
//
// Inline dispatch defaults to disabled so a test controls exactly when the relay runs, through an
// explicit relay.relay([rowId]) call, instead of racing the after-commit callback; that flag is
// the one setting the config supplies here.
export function makeRealOutboxPublisher(
  ds: DataSource,
  outboxRepo: IOutboxRepository,
  eventBus: IEventBus,
  inlineDispatchEnabled = false,
): IOutboxPublisher {
  const config = makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: inlineDispatchEnabled });
  const relay = new OutboxRelayService(
    outboxRepo,
    eventBus,
    new TypeOrmInboxRepository(ds.getRepository(InboxRecordEntity)),
    config,
    new TypeOrmTransactionManager(ds),
  );
  return new OutboxPublisher(outboxRepo, relay, config);
}
