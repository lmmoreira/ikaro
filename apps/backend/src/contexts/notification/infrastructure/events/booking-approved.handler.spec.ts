import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { BookingApprovedEventBuilder } from '../../../../test/builders/booking/booking-approved-event.builder';
import { SendBookingApprovedNotificationUseCase } from '../../application/use-cases/send-booking-approved-notification/send-booking-approved-notification.use-case';
import { BookingApprovedHandler } from './booking-approved.handler';

const TENANT_ID = 'aaaaaaaa-0000-4000-8000-000000000011';

describe('BookingApprovedHandler', () => {
  let useCase: jest.Mocked<Pick<SendBookingApprovedNotificationUseCase, 'execute'>>;
  let eventBus: InMemoryEventBus;
  let handler: BookingApprovedHandler;

  beforeEach(() => {
    useCase = { execute: jest.fn().mockResolvedValue({ emailSent: true }) };
    eventBus = new InMemoryEventBus();
    handler = new BookingApprovedHandler(
      useCase as unknown as SendBookingApprovedNotificationUseCase,
      eventBus,
    );
    handler.onModuleInit();
  });

  it('delegates to use case with correct dto fields', async () => {
    const event = new BookingApprovedEventBuilder().withTenantId(TENANT_ID).build();

    await handler.handle(event);

    expect(useCase.execute).toHaveBeenCalledTimes(1);
    const dto = useCase.execute.mock.calls[0][0];
    expect(dto.tenantId).toBe(TENANT_ID);
    expect(dto.correlationId).toBe('corr-approved-1');
    expect(dto.contactEmail).toBe('joao@example.com');
    expect(dto.contactName).toBe('João Silva');
    expect(dto.approvedSlot).toEqual({
      startTime: '2026-06-15T16:00:00.000Z',
      endTime: '2026-06-15T17:00:00.000Z',
    });
    expect(dto.totalPrice).toEqual({ amount: '150.00', currency: 'BRL' });
    expect(dto.lineSummary).toHaveLength(1);
    expect(dto.lineSummary[0].serviceNameAtBooking).toBe('Lavagem Completa');
  });

  // TD65: eventVersion stays 1 while approvedBy widens to string | null. The handler never reads
  // the field, so a message from before the change (staff id) and one after (null, auto-confirm)
  // produce the same notification input.
  it.each([
    ['an old in-flight payload with a staff approver', 'staffid-0000-4000-8000-000000000001'],
    ['a born-APPROVED payload with no approver', null],
  ])('sends the same notification input for %s', async (_label, approvedBy) => {
    const event = new BookingApprovedEventBuilder()
      .withTenantId(TENANT_ID)
      .withApprovedBy(approvedBy)
      .build();

    await handler.handle(event);

    expect(event.eventVersion).toBe(1);
    expect(useCase.execute.mock.calls[0][0]).toEqual({
      tenantId: TENANT_ID,
      correlationId: 'corr-approved-1',
      eventId: event.eventId,
      contactEmail: 'joao@example.com',
      contactName: 'João Silva',
      approvedSlot: event.data.approvedSlot,
      totalPrice: event.data.totalPrice,
      lineSummary: event.data.lineSummary,
    });
  });

  it('rethrows errors from the use case', async () => {
    const err = new Error('use case failure');
    useCase.execute.mockRejectedValue(err);

    await expect(
      handler.handle(new BookingApprovedEventBuilder().withTenantId(TENANT_ID).build()),
    ).rejects.toThrow('use case failure');
  });
});
