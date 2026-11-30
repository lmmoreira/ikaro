import MockAdapter from 'axios-mock-adapter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bffClient } from '@/shared/lib/api/bff-client';
import { createCustomerAttachmentSignedUrl, rescheduleBookingAsCustomer } from './customer';

const mock = new MockAdapter(bffClient);

beforeEach(() => mock.reset());
afterEach(() => mock.reset());

describe('rescheduleBookingAsCustomer', () => {
  it('PATCHes /bookings/:id/reschedule with scheduledAt only', async () => {
    mock.onPatch('/bookings/b-1/reschedule').reply(200, { bookingId: 'b-1' });

    await rescheduleBookingAsCustomer('b-1', '2030-06-20T13:00:00.000Z');

    expect(JSON.parse(mock.history['patch']![0]!.data as string)).toEqual({
      scheduledAt: '2030-06-20T13:00:00.000Z',
    });
  });

  it('propagates the BFF error so the caller can resolve its problem code', async () => {
    mock.onPatch('/bookings/b-1/reschedule').reply(409, { code: 'BOOKING_SLOT_UNAVAILABLE' });

    await expect(rescheduleBookingAsCustomer('b-1', '2030-06-20T13:00:00.000Z')).rejects.toThrow();
  });
});

describe('createCustomerAttachmentSignedUrl', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('POSTs the file name and content type to the signed-url route and returns the response', async () => {
    const signedUrl = {
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tmp/photo.jpg',
      expiresAt: '2026-06-15T12:00:00.000Z',
    };
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify(signedUrl), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await createCustomerAttachmentSignedUrl('photo.jpg', 'image/jpeg');

    expect(result).toEqual(signedUrl);
    expect(fetchSpy).toHaveBeenCalledWith('/api/bookings/attachments/signed-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'photo.jpg', contentType: 'image/jpeg' }),
    });
  });

  it('sends no bookingId in the request body (the BFF schema has no such field)', async () => {
    fetchSpy.mockResolvedValue(new Response('{}', { status: 201 }));

    await createCustomerAttachmentSignedUrl('photo.jpg', 'image/jpeg');

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).not.toHaveProperty('bookingId');
    expect(Object.keys(body).sort()).toEqual(['contentType', 'fileName']);
  });

  it('throws with the response status when the route returns an error', async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 401 }));

    await expect(createCustomerAttachmentSignedUrl('photo.jpg', 'image/jpeg')).rejects.toThrow(
      'Failed to create signed upload URL (401)',
    );
  });
});
