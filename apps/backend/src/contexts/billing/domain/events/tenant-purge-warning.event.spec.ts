import { TenantPurgeWarningEventBuilder } from '../../../../test/builders/billing';

describe('TenantPurgeWarning', () => {
  it('carries the full envelope', () => {
    const event = new TenantPurgeWarningEventBuilder()
      .withTenantId('tenant-1')
      .withCorrelationId('corr-9')
      .build();

    expect(event).toMatchObject({
      eventName: 'TenantPurgeWarning',
      eventVersion: 1,
      tenantId: 'tenant-1',
      correlationId: 'corr-9',
    });
    expect(event.eventId).toEqual(expect.any(String));
    expect(event.occurredAt).toEqual(expect.any(String));
  });

  it('carries exactly the documented data fields', () => {
    const { data } = new TenantPurgeWarningEventBuilder().build();

    expect(Object.keys(data).sort()).toEqual([
      'daysBefore',
      'noticeId',
      'purgeAt',
      'recipientEmail',
      'subscriptionId',
      'suspendedAt',
      'suspensionReason',
    ]);
  });

  it('allows a missing recipient and reason (the managers are the fallback)', () => {
    const { data } = new TenantPurgeWarningEventBuilder()
      .withRecipientEmail(null)
      .withSuspensionReason(null)
      .build();

    expect(data.recipientEmail).toBeNull();
    expect(data.suspensionReason).toBeNull();
  });
});
