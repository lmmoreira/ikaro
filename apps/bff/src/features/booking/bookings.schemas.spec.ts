import {
  AuthenticatedBookingBodySchema,
  RequestBookingBodySchema,
  RescheduleBookingBodySchema,
} from './bookings.schemas';

const serviceId = '00000000-0000-4000-8000-000000000001';
const requirementId = '00000000-0000-4000-8000-000000000002';
const resourceId = '00000000-0000-4000-8000-000000000003';

const guestBody = (resourceSelections: unknown[]) => ({
  contactEmail: 'ana@example.com',
  contactName: 'Ana Souza',
  contactPhone: '+5531999999999',
  scheduledAt: '2030-01-07T13:00:00.000Z',
  serviceIds: [serviceId],
  resourceSelections,
});

const rescheduleBody = (resourceSelections: unknown[]) => ({
  scheduledAt: '2030-01-07T13:00:00.000Z',
  resourceSelections,
});

const authenticatedBody = (resourceSelections: unknown[]) => ({
  scheduledAt: '2030-01-07T13:00:00.000Z',
  serviceIds: [serviceId],
  resourceSelections,
});

describe.each([
  ['RequestBookingBodySchema', RequestBookingBodySchema, guestBody],
  ['AuthenticatedBookingBodySchema', AuthenticatedBookingBodySchema, authenticatedBody],
  ['RescheduleBookingBodySchema', RescheduleBookingBodySchema, rescheduleBody],
])('%s resourceSelections', (_name, schema, body) => {
  it('accepts a pick by requirement id', () => {
    expect(schema.safeParse(body([{ requirementId, resourceId }])).success).toBe(true);
  });

  it.each([
    [
      'a { serviceId, legIndex, resourceType } pick',
      { serviceId, legIndex: null, resourceType: 'STAFF', resourceId },
    ],
    ['a { resourceType, resourceId } pick', { resourceType: 'ROOM', resourceId }],
  ])('rejects %s', (_label, legacy) => {
    expect(schema.safeParse(body([legacy])).success).toBe(false);
  });
});
