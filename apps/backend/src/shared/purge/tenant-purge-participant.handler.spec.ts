import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InMemoryEventBus } from '../../test/infrastructure/in-memory-event-bus';
import { InMemoryTenantPurgeFailureRecorder } from '../../test/infrastructure/in-memory-tenant-purge-failure-recorder';
import { TenantPurgeRequestedEventBuilder } from '../../test/builders/shared';
import { TenantPurgeRequested } from './events/tenant-purge-requested.event';
import type { PurgeParticipant } from './purge-participants';
import {
  TenantPurgeParticipantHandler,
  type TenantPurgePhaseEvent,
} from './tenant-purge-participant.handler';
import {
  TenantPurgeInvalidWorkValueError,
  TenantPurgeParticipantError,
} from './tenant-purge-work.errors';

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
  outcome: unknown = undefined;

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

  protected async execute(input: RecordingInput): Promise<unknown> {
    this.inputs.push(input);
    if (this.failWith) throw this.failWith;
    return this.outcome;
  }
}

describe('TenantPurgeParticipantHandler', () => {
  let bus: InMemoryEventBus;
  let recorder: InMemoryTenantPurgeFailureRecorder;
  let handler: TestParticipantHandler;

  beforeEach(() => {
    bus = new InMemoryEventBus();
    recorder = new InMemoryTenantPurgeFailureRecorder();
    handler = new TestParticipantHandler(bus, recorder);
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

  it('a_busy_step_is_nacked_so_the_message_survives_a_dead_lease_holder', async () => {
    handler.outcome = { status: 'BUSY' };

    await expect(handler.handle(new TenantPurgeRequestedEventBuilder().build())).rejects.toThrow(
      'leased by another delivery',
    );
    expect(recorder.failures).toEqual([]);
  });

  it('a_transient_error_is_rethrown_and_the_recorder_is_not_called', async () => {
    handler.failWith = new Error('connection reset');
    const event = new TenantPurgeRequestedEventBuilder().build();
    await expect(handler.handle(event)).rejects.toBeInstanceOf(TenantPurgeParticipantError);
    expect(recorder.failures).toEqual([]);
  });

  it('a_permanent_error_is_recorded_once_and_acknowledged', async () => {
    handler.failWith = Object.assign(new Error('insert violates foreign key for a@b.com'), {
      code: '23503',
      constraint: 'FK_booking_customer',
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
        participant: 'BOOKING',
        code: 'FK_VIOLATION',
        constraint: 'FK_booking_customer',
      },
    ]);
  });

  it('a_kit_shape_error_is_recorded_as_INVARIANT_without_a_constraint', async () => {
    handler.failWith = new TenantPurgeInvalidWorkValueError('checkpoint too large');
    await handler.handle(new TenantPurgeRequestedEventBuilder().build());
    expect(recorder.failures).toHaveLength(1);
    expect(recorder.failures[0]).toMatchObject({ code: 'INVARIANT' });
    expect(recorder.failures[0]).not.toHaveProperty('constraint');
  });

  it('a_recorder_failure_rethrows_the_original_error_so_nothing_is_lost', async () => {
    const original = Object.assign(new Error('null value'), { code: '23502' });
    handler.failWith = original;
    recorder.failWith(new Error('billing is down'));
    const thrown = await handler
      .handle(new TenantPurgeRequestedEventBuilder().build())
      .catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(TenantPurgeParticipantError);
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
