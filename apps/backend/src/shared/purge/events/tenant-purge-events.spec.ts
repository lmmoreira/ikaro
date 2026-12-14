import {
  TenantPurgeContextCompletedEventBuilder,
  TenantPurgeRequestedEventBuilder,
  TenantPurgeRootRequestedEventBuilder,
} from '../../../test/builders/shared';

// One spec for the three shared purge events: same shape, kept together so the exact data keys of
// each are pinned side by side (docs/DOMAIN_EVENTS.md).
describe('shared purge events', () => {
  it.each([
    ['TenantPurgeRequested', new TenantPurgeRequestedEventBuilder()],
    ['TenantPurgeContextCompleted', new TenantPurgeContextCompletedEventBuilder()],
    ['TenantPurgeRootRequested', new TenantPurgeRootRequestedEventBuilder()],
  ])('%s carries the full envelope', (eventName, builder) => {
    const event = builder.withTenantId('tenant-1').withCorrelationId('corr-9').build();

    expect(event).toMatchObject({
      eventName,
      eventVersion: 1,
      tenantId: 'tenant-1',
      correlationId: 'corr-9',
    });
    expect(event.eventId).toEqual(expect.any(String));
    expect(event.occurredAt).toEqual(expect.any(String));
  });

  it('TenantPurgeRequested carries exactly the job id and the reason', () => {
    const { data } = new TenantPurgeRequestedEventBuilder()
      .withPurgeJobId('job-1')
      .withReason('SELF_SERVICE_DISCARD')
      .build();

    expect(data).toEqual({ purgeJobId: 'job-1', reason: 'SELF_SERVICE_DISCARD' });
  });

  it('TenantPurgeContextCompleted carries exactly the documented fields, metadata only when sent', () => {
    const without = new TenantPurgeContextCompletedEventBuilder().build().data;
    const withMetadata = new TenantPurgeContextCompletedEventBuilder()
      .withParticipant('PROVIDER')
      .withMetadata({ warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c-1'] })
      .build().data;

    expect(Object.keys(without).sort()).toEqual([
      'completedAt',
      'counts',
      'participant',
      'purgeJobId',
    ]);
    expect(Object.keys(withMetadata).sort()).toEqual([
      'completedAt',
      'counts',
      'metadata',
      'participant',
      'purgeJobId',
    ]);
    expect(withMetadata.metadata).toEqual({
      warning: 'OPEN_CHARGES_NOT_CANCELLED',
      chargeIds: ['c-1'],
    });
  });

  it('TenantPurgeRootRequested carries exactly the job id', () => {
    const { data } = new TenantPurgeRootRequestedEventBuilder().withPurgeJobId('job-1').build();

    expect(data).toEqual({ purgeJobId: 'job-1' });
  });
});
