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

  failNextPublish(error: Error = new Error('outbox unavailable')): void {
    this.failure = error;
  }

  async publish(event: Envelope): Promise<void> {
    if (this.failure) {
      const error = this.failure;
      this.failure = null;
      throw error;
    }
    await this.delegate.publish(event);
  }
}
