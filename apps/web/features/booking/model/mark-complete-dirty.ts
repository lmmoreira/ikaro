import type { StaffBookingDetailResponse } from '@ikaro/types';

// What the comparison reads from the booking: the quoted line prices and the photos it already has.
export interface MarkCompleteBaseline {
  readonly lines: readonly Pick<
    StaffBookingDetailResponse['lines'][number],
    'lineId' | 'priceAtBooking'
  >[];
  readonly afterServicePhotoUrls: StaffBookingDetailResponse['afterServicePhotoUrls'];
}

interface MarkCompleteEdits {
  readonly linePrices: Readonly<Record<string, string>>;
  readonly pointsUsed: number;
  readonly afterServicePhotoUrls: readonly string[];
  readonly adminNotes: string;
}

// Whether the Mark complete form holds anything the manager would have to enter again: a line
// price changed from the quoted one, loyalty points applied, an after-service photo added or
// removed (the photos already on the booking are the baseline), or a note typed.
export function isMarkCompleteDirty(
  booking: MarkCompleteBaseline,
  edits: MarkCompleteEdits,
): boolean {
  const pricesChanged = booking.lines.some(
    (line) => edits.linePrices[line.lineId] !== String(line.priceAtBooking.amount),
  );
  const photosChanged =
    edits.afterServicePhotoUrls.length !== booking.afterServicePhotoUrls.length ||
    edits.afterServicePhotoUrls.some((url, index) => url !== booking.afterServicePhotoUrls[index]);
  return pricesChanged || edits.pointsUsed !== 0 || photosChanged || edits.adminNotes !== '';
}
