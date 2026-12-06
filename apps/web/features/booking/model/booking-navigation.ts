export function resolveReturnTo(returnTo: string | undefined): string | null {
  if (typeof returnTo !== 'string') return null;
  return returnTo.startsWith('/dashboard/') ? returnTo : null;
}

export function appendReturnTo(path: string, returnTo: string | null | undefined): string {
  if (!returnTo) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}returnTo=${encodeURIComponent(returnTo)}`;
}

// Where a booking action screen (Mark complete, Reschedule) leads. Cancelar and the topbar back go
// to the booking the action was opened from, keeping a valid `returnTo`; the finished result goes
// to the screen the booking was opened from, or the agenda.
export function bookingActionHrefs(
  bookingId: string,
  returnTo: string | undefined,
): { readonly backHref: string; readonly agendaHref: string } {
  const returnHref = resolveReturnTo(returnTo);
  return {
    backHref: appendReturnTo(`/dashboard/bookings/${bookingId}`, returnHref),
    agendaHref: returnHref ?? '/dashboard/bookings',
  };
}
