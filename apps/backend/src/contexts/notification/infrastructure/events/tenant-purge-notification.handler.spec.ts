import {
  TenantPurgeRequestedEventBuilder,
  TenantPurgeRootRequestedEventBuilder,
} from '../../../../test/builders/shared';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTenantPurgeFailureRecorder } from '../../../../test/infrastructure/in-memory-tenant-purge-failure-recorder';
import { TenantPurgeParticipantError } from '../../../../shared/purge/tenant-purge-work.errors';
import type {
  PurgeNotificationTenantDataUseCase,
  PurgeNotificationTenantDataUseCaseInput,
} from '../../application/use-cases/purge-notification-tenant-data.use-case';
import { TenantPurgeNotificationHandler } from './tenant-purge-notification.handler';

class RecordingPurgeNotificationTenantData {
  readonly inputs: PurgeNotificationTenantDataUseCaseInput[] = [];
  failWith: Error | null = null;

  async execute(input: PurgeNotificationTenantDataUseCaseInput): Promise<{ status: 'COMPLETED' }> {
    this.inputs.push(input);
    if (this.failWith) throw this.failWith;
    return { status: 'COMPLETED' };
  }
}

describe('TenantPurgeNotificationHandler', () => {
  let bus: InMemoryEventBus;
  let recorder: InMemoryTenantPurgeFailureRecorder;
  let useCase: RecordingPurgeNotificationTenantData;
  let handler: TenantPurgeNotificationHandler;

  beforeEach(() => {
    bus = new InMemoryEventBus();
    recorder = new InMemoryTenantPurgeFailureRecorder();
    useCase = new RecordingPurgeNotificationTenantData();
    // The handler calls only `execute()`; the recorder stands in for the class without its dependencies.
    handler = new TenantPurgeNotificationHandler(
      useCase as unknown as PurgeNotificationTenantDataUseCase,
      bus,
      recorder,
    );
  });

  it('subscribes only to TenantPurgeRequested, never the root event, with skipWhenSuspended false', () => {
    handler.onModuleInit();

    expect(bus.subscriptions).toHaveLength(1);
    expect(bus.subscriptions[0]).toMatchObject({
      eventName: 'TenantPurgeRequested',
      consumerName: 'purge-tenant-notification',
      options: { skipWhenSuspended: false },
    });
  });

  it('calls exactly one use case and passes the event correlationId and reason through', async () => {
    const event = new TenantPurgeRequestedEventBuilder()
      .withTenantId('tenant-a')
      .withPurgeJobId('job-1')
      .withCorrelationId('corr-7')
      .withReason('SELF_SERVICE_DISCARD')
      .build();

    await handler.handle(event);

    expect(useCase.inputs).toEqual([
      {
        tenantId: 'tenant-a',
        purgeJobId: 'job-1',
        correlationId: 'corr-7',
        reason: 'SELF_SERVICE_DISCARD',
      },
    ]);
  });

  it('prefixes a transient error with [NOTIFICATION] and rethrows so the message is redelivered', async () => {
    useCase.failWith = new Error('connection reset');

    const thrown = await handler
      .handle(new TenantPurgeRequestedEventBuilder().build())
      .catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(TenantPurgeParticipantError);
    expect((thrown as Error).message).toBe('[NOTIFICATION] connection reset');
    expect(recorder.failures).toEqual([]);
  });

  it('records a permanent database error on the job as NOTIFICATION and acknowledges', async () => {
    useCase.failWith = Object.assign(new Error('violates check'), {
      code: '23514',
      constraint: 'CHK_shared_tenant_purge_work_counts',
    });
    const event = new TenantPurgeRequestedEventBuilder()
      .withTenantId('tenant-a')
      .withPurgeJobId('job-1')
      .build();

    await expect(handler.handle(event)).resolves.toBeUndefined();

    expect(recorder.failures).toEqual([
      {
        tenantId: 'tenant-a',
        jobId: 'job-1',
        participant: 'NOTIFICATION',
        code: 'CHECK_VIOLATION',
        constraint: 'CHK_shared_tenant_purge_work_counts',
      },
    ]);
  });

  it('runs the use case when the bus delivers the event to its registered subscription', async () => {
    handler.onModuleInit();
    const event = new TenantPurgeRequestedEventBuilder().withTenantId('tenant-a').build();

    await bus.subscriptions[0]?.handler(event);

    expect(useCase.inputs).toHaveLength(1);
    expect(useCase.inputs[0]?.tenantId).toBe('tenant-a');
  });

  it('refuses the root event: it carries no reason and NOTIFICATION never runs with the root', async () => {
    const thrown = await handler
      .handle(new TenantPurgeRootRequestedEventBuilder().build())
      .catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(TenantPurgeParticipantError);
    expect((thrown as Error).message).toContain('cannot run TenantPurgeRootRequested');
    expect(useCase.inputs).toEqual([]);
  });

  it('accepts the envelope as Pub/Sub delivers it: parsed JSON, not a class instance', async () => {
    const event = new TenantPurgeRequestedEventBuilder()
      .withTenantId('tenant-a')
      .withPurgeJobId('job-1')
      .withCorrelationId('corr-9')
      .withReason('SUSPENSION_AGE')
      .build();
    const delivered = JSON.parse(JSON.stringify(event)) as typeof event;

    await handler.handle(delivered);

    expect(useCase.inputs).toEqual([
      {
        tenantId: 'tenant-a',
        purgeJobId: 'job-1',
        correlationId: 'corr-9',
        reason: 'SUSPENSION_AGE',
      },
    ]);
  });

  it('refuses a request event whose reason is missing or unknown', async () => {
    const event = new TenantPurgeRequestedEventBuilder().build();
    const delivered = JSON.parse(JSON.stringify(event)) as { data: Record<string, unknown> };
    delivered.data['reason'] = 'NOT_A_REASON';

    // A delivered message is parsed JSON, not the class: there is no typed way to build a payload
    // whose `reason` the `PurgeReason` type forbids, and that is the runtime guard under test.
    await expect(handler.handle(delivered as unknown as typeof event)).rejects.toThrow(
      '[NOTIFICATION] TenantPurgeNotificationHandler cannot run TenantPurgeRequested',
    );
    expect(useCase.inputs).toEqual([]);
  });
});
