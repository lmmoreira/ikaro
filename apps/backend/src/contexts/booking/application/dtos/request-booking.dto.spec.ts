import { BadRequestException } from '@nestjs/common';
import { ZodValidationPipe } from '@ikaro/nestjs-http';
import { RequestAuthenticatedBookingSchema } from './request-authenticated-booking.dto';
import { RequestBookingSchema } from './request-booking.dto';

const serviceId = '0198a000-0000-7000-8000-000000000001';
const resourceId = '0198a000-0000-7000-8000-000000000002';
const requirementId = '0198a000-0000-7000-8000-000000000003';

const guestBody = (resourceSelections: unknown[]) => ({
  contactEmail: 'ana@example.com',
  contactName: 'Ana Souza',
  contactPhone: '+5531999999999',
  scheduledAt: '2030-01-07T13:00:00.000Z',
  serviceIds: [serviceId],
  resourceSelections,
});

const authenticatedBody = (resourceSelections: unknown[]) => ({
  scheduledAt: '2030-01-07T13:00:00.000Z',
  serviceIds: [serviceId],
  resourceSelections,
});

describe.each([
  ['RequestBookingSchema', RequestBookingSchema, guestBody],
  ['RequestAuthenticatedBookingSchema', RequestAuthenticatedBookingSchema, authenticatedBody],
])('%s resourceSelections', (_name, schema, body) => {
  const pipe = new ZodValidationPipe(schema);

  it('accepts a pick by requirement id', () => {
    expect(() => pipe.transform(body([{ requirementId, resourceId }]))).not.toThrow();
  });

  it.each([
    [
      'a { serviceId, legIndex, resourceType } pick',
      { serviceId, legIndex: null, resourceType: 'STAFF', resourceId },
    ],
    ['a pick of only a resource type and id', { resourceType: 'ROOM', resourceId }],
  ])('rejects %s with a 400', (_label, legacy) => {
    expect(() => pipe.transform(body([legacy]))).toThrow(BadRequestException);
  });
});
