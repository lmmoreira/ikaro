import { DataSource } from 'typeorm';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { OutboxPublisher } from '../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../shared/infrastructure/outbox/outbox-relay.service';
import { TypeOrmOutboxRepository } from '../../shared/infrastructure/outbox/typeorm-outbox.repository';
import { makeConfigService } from '../infrastructure/fake-config-service';

export interface OutboxRow {
  readonly eventName: string;
  readonly tenantId: string;
  readonly data: unknown;
}

/**
 * The real outbox publisher over the test database, with inline dispatch off so a row stays as the
 * transaction left it. A spec that wants "the event is durable, and only if the transaction
 * committed" asserts on `rowsOf`, which reads `shared.outbox`, instead of on an in-memory array
 * that records a publish whatever becomes of the transaction.
 */
export function createRealOutbox(ds: DataSource) {
  const repository = new TypeOrmOutboxRepository(ds.getRepository(OutboxEventEntity));
  const config = makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: false });
  const publisher = new OutboxPublisher(repository, {} as OutboxRelayService, config);

  async function rowsOf(tenantIds: readonly string[]): Promise<OutboxRow[]> {
    return ds.query<OutboxRow[]>(
      `SELECT "event_name" AS "eventName", "tenant_id" AS "tenantId", "payload"->'data' AS "data"
         FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[]) ORDER BY "created_at", "id"`,
      [tenantIds],
    );
  }

  async function cleanup(tenantIds: readonly string[]): Promise<void> {
    await ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
  }

  return { publisher, rowsOf, cleanup };
}
