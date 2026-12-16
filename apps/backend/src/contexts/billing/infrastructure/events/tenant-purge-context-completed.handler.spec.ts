import { TenantPurgeContextCompletedEventBuilder } from '../../../../test/builders/shared';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { AppLogger } from '../../../../shared/observability/app-logger';
import {
  RecordTenantPurgeStepUseCase,
  type RecordTenantPurgeStepUseCaseInput,
  type RecordTenantPurgeStepUseCaseResult,
} from '../../application/use-cases/record-tenant-purge-step.use-case';
import { TenantPurgeContextCompletedHandler } from './tenant-purge-context-completed.handler';

// A recording stand-in for the one use case the handler may call (its own spec covers the flow).
class RecordingUseCase {
  readonly calls: RecordTenantPurgeStepUseCaseInput[] = [];
  failWith: Error | null = null;

  async execute(
    input: RecordTenantPurgeStepUseCaseInput,
  ): Promise<RecordTenantPurgeStepUseCaseResult> {
    this.calls.push(input);
    if (this.failWith) throw this.failWith;
    return { recorded: true, rootRequested: false, completed: false };
  }
}

describe('TenantPurgeContextCompletedHandler', () => {
  let handler: TenantPurgeContextCompletedHandler;
  let useCase: RecordingUseCase;
  let eventBus: InMemoryEventBus;

  beforeEach(() => {
    useCase = new RecordingUseCase();
    eventBus = new InMemoryEventBus();
    handler = new TenantPurgeContextCompletedHandler(
      eventBus,
      // The handler only calls execute(); the recording double stands in for the class, whose
      // constructor needs the whole persistence graph a handler spec has no reason to build.
      useCase as unknown as RecordTenantPurgeStepUseCase,
    );
    jest.spyOn(AppLogger.prototype, 'error').mockImplementation();
  });

  afterEach(() => jest.restoreAllMocks());

  it('calls exactly one use case, naming the job and the participant and carrying the correlation id', async () => {
    const event = new TenantPurgeContextCompletedEventBuilder()
      .withTenantId('aaaaaaaa-0000-4000-8000-000000000001')
      .withPurgeJobId('bbbbbbbb-0000-4000-8000-000000000002')
      .withParticipant('LOYALTY')
      .withCorrelationId('corr-coordinator')
      .build();

    await handler.handle(event);

    expect(useCase.calls).toEqual([
      {
        tenantId: 'aaaaaaaa-0000-4000-8000-000000000001',
        jobId: 'bbbbbbbb-0000-4000-8000-000000000002',
        participant: 'LOYALTY',
        correlationId: 'corr-coordinator',
      },
    ]);
  });

  it('rethrows the use case error so Pub/Sub nacks and retries', async () => {
    useCase.failWith = new Error('lock timeout');

    await expect(
      handler.handle(new TenantPurgeContextCompletedEventBuilder().build()),
    ).rejects.toThrow('lock timeout');
  });

  it('subscribes to TenantPurgeContextCompleted, running while suspended and never skipping when purging', () => {
    handler.onModuleInit();

    expect(eventBus.subscriptions).toEqual([
      expect.objectContaining({
        eventName: 'TenantPurgeContextCompleted',
        consumerName: TenantPurgeContextCompletedHandler.CONSUMER_NAME,
        options: { skipWhenSuspended: false },
      }),
    ]);
  });
});
