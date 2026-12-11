import type {
  BillingKpiReading,
  BillingKpiWindow,
  IBillingKpiRepository,
} from '../../../contexts/billing/application/ports/billing-kpi-repository.port';

const EMPTY_READING: BillingKpiReading = {
  activeSubscriptions: 0,
  involuntarilySuspended: 0,
  webhookEvents: 0,
  webhookProcessingP95Ms: null,
  staleCreations: 0,
  staleProviderCancels: 0,
};

/** Returns what a spec seeds, records the windows it was asked for, and can be made to fail. */
export class InMemoryBillingKpiRepository implements IBillingKpiRepository {
  readonly windows: BillingKpiWindow[] = [];
  failWith: Error | null = null;
  private reading: BillingKpiReading = EMPTY_READING;

  seed(reading: Partial<BillingKpiReading>): void {
    this.reading = { ...EMPTY_READING, ...reading };
  }

  async read(window: BillingKpiWindow): Promise<BillingKpiReading> {
    this.windows.push(window);
    if (this.failWith) throw this.failWith;
    return this.reading;
  }
}
