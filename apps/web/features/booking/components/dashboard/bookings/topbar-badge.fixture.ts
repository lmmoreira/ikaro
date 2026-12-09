import type { BookingStatus } from '@ikaro/types';
import type { BadgeTone } from '@/shared/components/ui/badge';

// What the dashboard topbar must show for each booking status, in both locales: the cases every
// booking page spec (detail, mark-complete, reschedule) walks, so a page that wires its status
// wrongly fails on its own spec and not only on the builder's.
export const BOOKING_TOPBAR_BADGE_CASES: readonly (readonly [
  status: BookingStatus,
  locale: 'pt-BR' | 'en',
  label: string,
  tone: BadgeTone,
])[] = [
  ['PENDING', 'pt-BR', 'Pendente', 'yellow'],
  ['INFO_REQUESTED', 'pt-BR', 'Aguardando info', 'info'],
  ['APPROVED', 'pt-BR', 'Aprovado', 'success'],
  ['REJECTED', 'pt-BR', 'Rejeitado', 'red'],
  ['CANCELLED', 'pt-BR', 'Cancelado', 'neutral'],
  ['COMPLETED', 'pt-BR', 'Concluído', 'slate'],
  ['NO_SHOW', 'pt-BR', 'Não compareceu', 'violet'],
  ['PENDING', 'en', 'Pending', 'yellow'],
  ['INFO_REQUESTED', 'en', 'Awaiting info', 'info'],
  ['APPROVED', 'en', 'Approved', 'success'],
  ['REJECTED', 'en', 'Rejected', 'red'],
  ['CANCELLED', 'en', 'Cancelled', 'neutral'],
  ['COMPLETED', 'en', 'Completed', 'slate'],
  ['NO_SHOW', 'en', 'No-show', 'violet'],
];
