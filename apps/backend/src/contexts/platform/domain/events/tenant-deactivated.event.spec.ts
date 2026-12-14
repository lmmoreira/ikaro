import { TenantDeactivatedEventBuilder } from '../../../../test/builders/platform';

describe('TenantDeactivated', () => {
  it('carries the full envelope', () => {
    const event = new TenantDeactivatedEventBuilder()
      .withTenantId('tenant-1')
      .withCorrelationId('corr-9')
      .build();

    expect(event).toMatchObject({
      eventName: 'TenantDeactivated',
      eventVersion: 1,
      tenantId: 'tenant-1',
      correlationId: 'corr-9',
    });
    expect(event.eventId).toEqual(expect.any(String));
    expect(event.occurredAt).toEqual(expect.any(String));
  });

  it('carries only the deactivation id: a free-text reason never enters the event', () => {
    const { data } = new TenantDeactivatedEventBuilder().withDeactivationId('deact-1').build();

    expect(data).toEqual({ deactivationId: 'deact-1' });
  });
});
