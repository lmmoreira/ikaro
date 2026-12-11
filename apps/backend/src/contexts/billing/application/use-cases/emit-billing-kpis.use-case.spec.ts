import { AppLogger } from '../../../../shared/observability/app-logger';
import { OperatorAuditBuilder } from '../../../../test/builders/billing';
import { InMemoryBillingKpiRepository } from '../../../../test/repositories/billing/in-memory-billing-kpi.repository';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { EmitBillingKpisUseCase } from './emit-billing-kpis.use-case';

const NOW = new Date('2026-12-11T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

describe('EmitBillingKpisUseCase', () => {
  let kpiRepository: InMemoryBillingKpiRepository;
  let audit: InMemoryOperatorAuditRepository;
  let useCase: EmitBillingKpisUseCase;
  let log: jest.SpyInstance;
  let error: jest.SpyInstance;

  const line = (): Record<string, unknown> => {
    const calls = log.mock.calls.filter(([message]) => message === 'billing_kpi_daily');
    expect(calls).toHaveLength(1);
    return calls[0][1] as Record<string, unknown>;
  };
  const run = () => useCase.execute({ now: NOW, correlationId: 'corr-kpi' });

  beforeEach(() => {
    kpiRepository = new InMemoryBillingKpiRepository();
    audit = new InMemoryOperatorAuditRepository();
    useCase = new EmitBillingKpisUseCase(kpiRepository, audit);
    log = jest.spyOn(AppLogger.prototype, 'log').mockImplementation();
    error = jest.spyOn(AppLogger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    log.mockRestore();
    error.mockRestore();
  });

  it('emits one line with every value the dashboard reads, computed over the trailing windows', async () => {
    kpiRepository.seed({
      activeSubscriptions: 47,
      involuntarilySuspended: 3,
      webhookEvents: 120,
      webhookProcessingP95Ms: 183.4,
      staleCreations: 2,
      staleProviderCancels: 1,
    });
    await audit.save(
      new OperatorAuditBuilder().withOccurredAt(new Date(NOW.getTime() - DAY_MS)).build(),
    );
    await audit.save(
      new OperatorAuditBuilder().withOccurredAt(new Date(NOW.getTime() - 5 * DAY_MS)).build(),
    );

    await expect(run()).resolves.toEqual({ emitted: true });

    expect(line()).toEqual({
      correlationId: 'corr-kpi',
      windowDays: 7,
      activeSubscriptions: 47,
      involuntarilySuspended: 3,
      involuntaryChurnRate: 0.06,
      webhookEvents: 120,
      webhookProcessingP95Ms: 183,
      staleCreations: 2,
      staleProviderCancels: 1,
      openExceptions: 3,
      operatorInterventions: 2,
      interventionWindowDays: 30,
      operatorInterventionsPer100: 4.2553,
    });
  });

  it('asks the kpiRepository for the trailing 7 days and the 24 h cutoff', async () => {
    await run();

    expect(kpiRepository.windows).toEqual([
      {
        since: new Date(NOW.getTime() - 7 * DAY_MS),
        staleBefore: new Date(NOW.getTime() - DAY_MS),
      },
    ]);
  });

  it('counts interventions over the trailing 30 days only: the edge is in, one ms before is out', async () => {
    const edge = new Date(NOW.getTime() - 30 * DAY_MS);
    await audit.save(new OperatorAuditBuilder().withOccurredAt(edge).build());
    await audit.save(
      new OperatorAuditBuilder().withOccurredAt(new Date(edge.getTime() - 1)).build(),
    );

    await run();

    expect(line().operatorInterventions).toBe(1);
  });

  it('a zero denominator is a defined 0, never NaN, Infinity or a throw', async () => {
    kpiRepository.seed({ activeSubscriptions: 0, involuntarilySuspended: 0 });
    await audit.save(new OperatorAuditBuilder().withOccurredAt(NOW).build());

    await expect(run()).resolves.toEqual({ emitted: true });

    expect(line()).toMatchObject({
      involuntaryChurnRate: 0,
      operatorInterventionsPer100: 0,
      webhookProcessingP95Ms: 0,
    });
  });

  it('a failure that is not an Error is logged too, as its string', async () => {
    jest.spyOn(kpiRepository, 'read').mockRejectedValue('connection reset');

    await expect(run()).resolves.toEqual({ emitted: false });

    expect(error).toHaveBeenCalledWith('billing_kpi_daily_failed', undefined, {
      correlationId: 'corr-kpi',
      error: 'connection reset',
    });
  });

  it('a kpiRepository failure is logged and never thrown into the host job', async () => {
    kpiRepository.failWith = new Error('database unavailable');

    await expect(run()).resolves.toEqual({ emitted: false });

    expect(log.mock.calls.some(([message]) => message === 'billing_kpi_daily')).toBe(false);
    expect(error).toHaveBeenCalledWith('billing_kpi_daily_failed', expect.any(String), {
      correlationId: 'corr-kpi',
      error: 'database unavailable',
    });
  });
});
