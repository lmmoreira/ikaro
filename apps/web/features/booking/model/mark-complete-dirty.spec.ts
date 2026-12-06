import { describe, expect, it } from 'vitest';
import type { StaffBookingDetailResponse } from '@ikaro/types';
import { isMarkCompleteDirty } from './mark-complete-dirty';

const BOOKING = {
  lines: [
    { lineId: 'l-1', priceAtBooking: { amount: 60, currency: 'BRL' } },
    { lineId: 'l-2', priceAtBooking: { amount: 40.5, currency: 'BRL' } },
  ],
  afterServicePhotoUrls: ['https://cdn.example.com/a.jpg'],
} as unknown as StaffBookingDetailResponse;

const CLEAN = {
  linePrices: { 'l-1': '60', 'l-2': '40.5' },
  pointsUsed: 0,
  afterServicePhotoUrls: ['https://cdn.example.com/a.jpg'],
  adminNotes: '',
};

describe('isMarkCompleteDirty', () => {
  it('is clean for the quoted prices, the photos already on the booking and no points or notes', () => {
    expect(isMarkCompleteDirty(BOOKING, CLEAN)).toBe(false);
  });

  it('is dirty when a line price differs', () => {
    expect(
      isMarkCompleteDirty(BOOKING, { ...CLEAN, linePrices: { 'l-1': '60', 'l-2': '41' } }),
    ).toBe(true);
  });

  it('is dirty when loyalty points are applied', () => {
    expect(isMarkCompleteDirty(BOOKING, { ...CLEAN, pointsUsed: 10 })).toBe(true);
  });

  it('is dirty when an after-service photo is added or removed', () => {
    expect(
      isMarkCompleteDirty(BOOKING, {
        ...CLEAN,
        afterServicePhotoUrls: [...CLEAN.afterServicePhotoUrls, 'https://cdn.example.com/b.jpg'],
      }),
    ).toBe(true);
    expect(isMarkCompleteDirty(BOOKING, { ...CLEAN, afterServicePhotoUrls: [] })).toBe(true);
  });

  it('is dirty when a note is typed', () => {
    expect(isMarkCompleteDirty(BOOKING, { ...CLEAN, adminNotes: 'x' })).toBe(true);
  });
});
