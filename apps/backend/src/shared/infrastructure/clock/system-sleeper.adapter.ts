import { setTimeout as delay } from 'node:timers/promises';
import { ISleeper } from '../../ports/sleeper.port';

export class SystemSleeper implements ISleeper {
  async wait(ms: number): Promise<void> {
    if (ms > 0) await delay(ms);
  }
}
