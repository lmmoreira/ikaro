import { TenantPurgeRootRequestedEventBuilder } from '../../../../test/builders/shared';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTenantPurgeFailureRecorder } from '../../../../test/infrastructure/in-memory-tenant-purge-failure-recorder';
import { TenantPurgeParticipantError } from '../../../../shared/purge/tenant-purge-work.errors';
import type {
  PurgeTenantRootUseCase,
  PurgeTenantRootUseCaseInput,
} from '../../application/use-cases/purge-tenant-root.use-case';
import { TenantPurgeRootRequestedPlatformHandler } from './tenant-purge-root-requested-platform.handler';

class RecordingPurgeTenantRoot {
  readonly inputs: PurgeTenantRootUseCaseInput[] = [];
  failWith: Error | null = null;

  async execute(input: PurgeTenantRootUseCaseInput): Promise<{ status: 'COMPLETED' }> {
    this.inputs.push(input);
    if (this.failWith) throw this.failWith;
    return { status: 'COMPLETED' };
  }
}

describe('TenantPurgeRootRequestedPlatformHandler', () => {
  let bus: InMemoryEventBus;
  let recorder: InMemoryTenantPurgeFailureRecorder;
  let useCase: RecordingPurgeTenantRoot;
  let handler: TenantPurgeRootRequestedPlatformHandler;

  beforeEach(() => {
    bus = new InMemoryEventBus();
    recorder = new InMemoryTenantPurgeFailureRecorder();
    useCase = new RecordingPurgeTenantRoot();
    // The handler calls only `execute()`; RecordingPurgeTenantRoot stands in for the class without its seven dependencies.
    handler = new TenantPurgeRootRequestedPlatformHandler(
      useCase as unknown as PurgeTenantRootUseCase,
      bus,
      recorder,
    );
  });

  it('subscribes only to TenantPurgeRootRequested, never TenantPurgeRequested, with skipWhenSuspended false', () => {
    handler.onModuleInit();

    expect(bus.subscriptions).toHaveLength(1);
    expect(bus.subscriptions[0]).toMatchObject({
      eventName: 'TenantPurgeRootRequested',
      consumerName: 'purge-tenant-root-platform',
      options: { skipWhenSuspended: false },
    });
  });

  it('calls exactly one use case and passes the event correlationId through', async () => {
    const event = new TenantPurgeRootRequestedEventBuilder()
      .withTenantId('tenant-a')
      .withPurgeJobId('job-1')
      .withCorrelationId('corr-7')
      .build();

    await handler.handle(event);

    expect(useCase.inputs).toEqual([
      { tenantId: 'tenant-a', purgeJobId: 'job-1', correlationId: 'corr-7' },
    ]);
  });

  it('prefixes a transient error with [PLATFORM] and rethrows so the message is redelivered', async () => {
    useCase.failWith = new Error('revalidation failed');
    const event = new TenantPurgeRootRequestedEventBuilder().build();

    const thrown = await handler.handle(event).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(TenantPurgeParticipantError);
    expect((thrown as Error).message).toBe('[PLATFORM] revalidation failed');
    expect(recorder.failures).toEqual([]);
  });

  it('records a permanent database error on the job as PLATFORM and acknowledges', async () => {
    useCase.failWith = Object.assign(new Error('violates foreign key'), {
      code: '23503',
      constraint: 'FK_platform_lead_form_submissions_tenant',
    });
    const event = new TenantPurgeRootRequestedEventBuilder()
      .withTenantId('tenant-a')
      .withPurgeJobId('job-1')
      .build();

    await expect(handler.handle(event)).resolves.toBeUndefined();

    expect(recorder.failures).toEqual([
      {
        tenantId: 'tenant-a',
        jobId: 'job-1',
        participant: 'PLATFORM',
        code: 'FK_VIOLATION',
        constraint: 'FK_platform_lead_form_submissions_tenant',
      },
    ]);
  });
});
