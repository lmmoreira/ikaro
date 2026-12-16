import type { Envelope } from '../../shared/domain/envelope';
import type { IOutboxPublisher } from '../../shared/ports/outbox-publisher.port';

/**
 * Wraps a real outbox publisher and fails the next `publish()` on demand, so an integration spec
 * can prove that a failure after a write rolls the whole transaction back. The delegate is set
 * once the app exists (the bus is created with it).
 */
export class FailingOnceOutboxPublisher implements IOutboxPublisher {
  delegate!: IOutboxPublisher;
  private failure: Error | null = null;
  private failAfterInsert = false;

  /** The next publish throws before it reaches the delegate. */
  failNextPublish(error: Error = new Error('outbox unavailable')): void {
    this.failure = error;
    this.failAfterInsert = false;
  }

  /** The next publish inserts its outbox row through the delegate, then throws. */
  failNextPublishAfterInsert(error: Error = new Error('failed after the outbox insert')): void {
    this.failure = error;
    this.failAfterInsert = true;
  }

  async publish(event: Envelope): Promise<void> {
    const error = this.failure;
    this.failure = null;
    if (error && !this.failAfterInsert) throw error;
    await this.delegate.publish(event);
    if (error) throw error;
  }
}
