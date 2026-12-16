import { InMemoryOutboxPublisher } from '../../test/infrastructure/in-memory-outbox-publisher';
import { TenantPurgeContextCompleted } from './events/tenant-purge-context-completed.event';
import { TenantPurgeCompletionPublisher } from './tenant-purge-completion.publisher';
import { TenantPurgeInvalidWorkValueError } from './tenant-purge-work.errors';

describe('TenantPurgeCompletionPublisher', () => {
  const base = {
    tenantId: 'tenant-a',
    correlationId: 'corr-1',
    jobId: 'job-1',
    participant: 'BOOKING' as const,
    completedAt: new Date('2026-12-01T10:00:00.000Z'),
  };

  it('publishes TenantPurgeContextCompleted with numeric counts and a plain-object metadata', async () => {
    const outbox = new InMemoryOutboxPublisher();
    await new TenantPurgeCompletionPublisher(outbox).publish({
      ...base,
      counts: { bookings: 3 },
      metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c-1'] },
    });
    const [event] = outbox.published as TenantPurgeContextCompleted[];
    expect(event).toBeInstanceOf(TenantPurgeContextCompleted);
    expect(event?.tenantId).toBe('tenant-a');
    expect(event?.correlationId).toBe('corr-1');
    expect(event?.data).toEqual({
      purgeJobId: 'job-1',
      participant: 'BOOKING',
      completedAt: '2026-12-01T10:00:00.000Z',
      counts: { bookings: 3 },
      metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c-1'] },
    });
  });

  it('omits metadata when the participant has none', async () => {
    const outbox = new InMemoryOutboxPublisher();
    await new TenantPurgeCompletionPublisher(outbox).publish({ ...base, counts: {} });
    expect((outbox.published[0] as TenantPurgeContextCompleted).data).not.toHaveProperty(
      'metadata',
    );
  });

  it('emits a new event id on every publish (a replay is a new envelope)', async () => {
    const outbox = new InMemoryOutboxPublisher();
    const publisher = new TenantPurgeCompletionPublisher(outbox);
    await publisher.publish({ ...base, counts: { t: 1 } });
    await publisher.publish({ ...base, counts: { t: 1 } });
    expect(outbox.published[0]?.eventId).not.toBe(outbox.published[1]?.eventId);
  });

  it.each([{ t: -1 }, { t: 1.5 }, { t: '3' as unknown as number }])(
    'rejects counts %p: numbers only',
    async (counts) => {
      await expect(
        new TenantPurgeCompletionPublisher(new InMemoryOutboxPublisher()).publish({
          ...base,
          counts,
        }),
      ).rejects.toBeInstanceOf(TenantPurgeInvalidWorkValueError);
    },
  );

  it('rejects metadata that is not a plain object or exceeds the size cap', async () => {
    const publisher = new TenantPurgeCompletionPublisher(new InMemoryOutboxPublisher());
    await expect(
      publisher.publish({
        ...base,
        counts: {},
        metadata: [] as unknown as Record<string, unknown>,
      }),
    ).rejects.toBeInstanceOf(TenantPurgeInvalidWorkValueError);
    await expect(
      publisher.publish({ ...base, counts: {}, metadata: { blob: 'x'.repeat(20_000) } }),
    ).rejects.toBeInstanceOf(TenantPurgeInvalidWorkValueError);
  });
});
