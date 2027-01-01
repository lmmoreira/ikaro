// The booking rules the access screen draws (UC-088), so the screens cannot drift from them.

export function remainingSpots(session: { capacity: number; reserved: number }): number {
  return Math.max(session.capacity - session.reserved, 0);
}

/** A1: the selectable quantity is capped by the remaining capacity. */
export function canAddAttendee(attendees: number, remaining: number): boolean {
  return attendees < remaining;
}

/** The free first class is a solo-guest benefit; a group pays in person. */
export function paymentNoticeKey(attendees: number): 'freeFirst' | 'groupInPerson' {
  return attendees === 1 ? 'freeFirst' : 'groupInPerson';
}
