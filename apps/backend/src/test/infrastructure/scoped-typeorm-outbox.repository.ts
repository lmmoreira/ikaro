import { Repository } from 'typeorm';
import { mapSequentially } from '../../shared/utils/sequential';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { TypeOrmOutboxRepository } from '../../shared/infrastructure/outbox/typeorm-outbox.repository';
import type { OutboxClaim } from '../../shared/ports/outbox-repository.port';

/**
 * The real outbox repository, whose sweep claim hands the relay only the rows a spec owns.
 *
 * The integration database is shared by every spec of a run, and an unfiltered sweep would publish
 * (through a fake bus) and mark the unpublished rows another spec left behind. The real claim
 * predicate still runs; rows that are not the spec's own are released again inside the same
 * transaction. Use a batch size larger than the number of rows in the table so a foreign row can
 * never fill the batch and hide an owned one.
 */
export class ScopedTypeOrmOutboxRepository extends TypeOrmOutboxRepository {
  constructor(
    repo: Repository<OutboxEventEntity>,
    private readonly ownedIds: ReadonlySet<string>,
  ) {
    super(repo);
  }

  override async claimUnpublished(
    graceSeconds: number,
    batchSize: number,
    leaseToken: string,
    leaseSeconds: number,
  ): Promise<OutboxClaim[]> {
    const claimed = await super.claimUnpublished(graceSeconds, batchSize, leaseToken, leaseSeconds);
    const foreign = claimed.filter((row) => !this.ownedIds.has(row.id));
    await mapSequentially(foreign, (row) => this.releaseClaim(row.id, row.leaseToken));
    return claimed.filter((row) => this.ownedIds.has(row.id));
  }
}
