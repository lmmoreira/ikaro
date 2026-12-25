import { IClock } from '../../shared/ports/clock.port';
import { ISleeper } from '../../shared/ports/sleeper.port';
import { AdvanceableClock } from './advanceable-clock';

/** A sleeper that does not wait: it moves the spec's clock by the requested time and records it. */
export class AdvancingSleeper implements ISleeper {
  readonly waits: number[] = [];

  constructor(private readonly clock: AdvanceableClock & IClock) {}

  async wait(ms: number): Promise<void> {
    this.waits.push(ms);
    this.clock.advanceMs(ms);
  }
}
