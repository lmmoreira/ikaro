import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InMemoryEventBus } from '../../test/infrastructure/in-memory-event-bus';
import { TenantPurgeRequestedEventBuilder } from '../../test/builders/shared';
import { TenantPurgeRequested } from './events/tenant-purge-requested.event';
import type { PurgeParticipant } from './purge-participants';
import {
  TenantPurgeParticipantHandler,
  type TenantPurgePhaseEvent,
} from './tenant-purge-participant.handler';
import { TenantPurgeParticipantError } from './tenant-purge-work.errors';

interface RecordingInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
}

// A concrete participant the way S05–S12 write one: the literal subscribe lives in the subclass.
class TestParticipantHandler extends TenantPurgeParticipantHandler<RecordingInput> {
  static readonly CONSUMER_NAME = 'test-purge-participant';
  protected readonly participant: PurgeParticipant = 'BOOKING';
  readonly inputs: RecordingInput[] = [];
  failWith: Error | null = null;

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeRequested>(
      TenantPurgeRequested.name,
      (event) => this.handle(event),
      TestParticipantHandler.CONSUMER_NAME,
      { skipWhenSuspended: false },
    );
  }

  protected toInput(event: TenantPurgePhaseEvent): RecordingInput {
    return {
      tenantId: event.tenantId,
      purgeJobId: event.data.purgeJobId,
      correlationId: event.correlationId,
    };
  }

  protected async execute(input: RecordingInput): Promise<void> {
    this.inputs.push(input);
    if (this.failWith) throw this.failWith;
  }
}

describe('TenantPurgeParticipantHandler', () => {
  let bus: InMemoryEventBus;
  let handler: TestParticipantHandler;

  beforeEach(() => {
    bus = new InMemoryEventBus();
    handler = new TestParticipantHandler(bus);
  });

  it('test_subclass_passes_skipWhenSuspended_false: the bus receives exactly the literal options', () => {
    handler.onModuleInit();
    const [subscription] = bus.subscriptions;
    expect(subscription?.eventName).toBe('TenantPurgeRequested');
    expect(subscription?.consumerName).toBe('test-purge-participant');
    expect(subscription?.options).toEqual({ skipWhenSuspended: false });
  });

  it('calls_exactly_one_use_case and passes the event correlationId through', async () => {
    const event = new TenantPurgeRequestedEventBuilder()
      .withTenantId('tenant-a')
      .withCorrelationId('corr-1')
      .withPurgeJobId('job-1')
      .build();
    await handler.handle(event);
    expect(handler.inputs).toEqual([
      { tenantId: 'tenant-a', purgeJobId: 'job-1', correlationId: 'corr-1' },
    ]);
  });

  it('rethrows_with_participant_prefix_and_correlation_id: the original is kept as cause', async () => {
    const original = new Error('disk full');
    handler.failWith = original;
    const event = new TenantPurgeRequestedEventBuilder().withCorrelationId('corr-9').build();
    const thrown = await handler.handle(event).catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(TenantPurgeParticipantError);
    expect((thrown as Error).message).toBe('[BOOKING] disk full');
    expect((thrown as Error).cause).toBe(original);
  });

  it('base_source_has_no_subscribe_call: only a concrete handler subscribes', () => {
    const source = readFileSync(join(__dirname, 'tenant-purge-participant.handler.ts'), 'utf8');
    const code = source
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('*') && !line.trimStart().startsWith('//'))
      .join('\n');
    expect(code).not.toMatch(/\.subscribe\s*[<(]/);
  });
});
