import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import type { RunTenantPurgeSweepJob } from '../../application/jobs/run-tenant-purge-sweep.job';
import { CRON_BILLING_TENANT_PURGE_TRIGGER } from './cron-trigger-names.constants';
import { TenantPurgeTriggerHandler } from './tenant-purge-trigger.handler';

describe('TenantPurgeTriggerHandler', () => {
  let handler: TenantPurgeTriggerHandler;
  let job: jest.Mocked<Pick<RunTenantPurgeSweepJob, 'run'>>;
  let triggerBus: InMemoryEventBus;

  beforeEach(() => {
    job = { run: jest.fn().mockResolvedValue({ selected: 0, outcomes: {}, failed: 0 }) };
    triggerBus = new InMemoryEventBus();
    handler = new TenantPurgeTriggerHandler(job, triggerBus);
  });

  it('registers cron-billing-tenant-purge with the billing-tenant-purge consumer on init', () => {
    const spy = jest.spyOn(triggerBus, 'registerTrigger');

    handler.onModuleInit();

    expect(spy).toHaveBeenCalledWith(
      CRON_BILLING_TENANT_PURGE_TRIGGER,
      expect.any(Function),
      TenantPurgeTriggerHandler.CONSUMER_NAME,
    );
    expect(TenantPurgeTriggerHandler.CONSUMER_NAME).toBe('billing-tenant-purge');
  });

  it('the registered callback runs the job, and a failed run propagates so the message is nacked', async () => {
    let registered: (() => Promise<void>) | undefined;
    jest.spyOn(triggerBus, 'registerTrigger').mockImplementation((_name, callback) => {
      registered = callback;
    });
    handler.onModuleInit();

    await registered?.();
    expect(job.run).toHaveBeenCalledTimes(1);

    job.run.mockRejectedValue(new Error('boom'));
    await expect(registered?.()).rejects.toThrow('boom');
  });

  it('calls the one job with a fresh correlation id for each run and nothing else', async () => {
    await handler.handle();
    await handler.handle();

    const [first, second] = job.run.mock.calls.map(([input]) => input);
    expect(Object.keys(first)).toEqual(['correlationId']);
    expect(first.correlationId).not.toBe(second.correlationId);
  });
});
