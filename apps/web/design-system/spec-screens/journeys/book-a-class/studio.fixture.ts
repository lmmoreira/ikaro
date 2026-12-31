import type { DaySummary } from '@ikaro/types';

// Fixed dates, so the exported pages never depend on the day they are built.

export const TENANT_PATH = '/vitta-studio';
export const AGENDA_PATH = `${TENANT_PATH}/classes/agenda`;
export const OPEN_ACCESS_PATH = `${AGENDA_PATH}/s-open/access`;
export const FULL_WAITLIST_PATH = `${AGENDA_PATH}/s-full/waitlist`;

export const SELECTED_DATE = '2026-08-03';

export const DAYS: readonly DaySummary[] = [
  { date: '2026-08-03', available: true, slotCount: 3 },
  { date: '2026-08-04', available: false, slotCount: 0 },
  { date: '2026-08-05', available: true, slotCount: 3 },
  { date: '2026-08-06', available: true, slotCount: 2 },
  { date: '2026-08-07', available: true, slotCount: 2 },
  { date: '2026-08-08', available: false, slotCount: 0 },
];

export interface ClassSessionFixture {
  readonly id: string;
  readonly name: string;
  readonly instructor: string;
  readonly room: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly reserved: number;
  readonly capacity: number;
}

export const OPEN_SESSION: ClassSessionFixture = {
  id: 's-open',
  name: 'Pilates Solo',
  instructor: 'Camila Duarte',
  room: 'Estúdio 1',
  startsAt: '2026-08-03T11:00:00.000Z',
  endsAt: '2026-08-03T12:00:00.000Z',
  reserved: 2,
  capacity: 4,
};

export const FULL_SESSION: ClassSessionFixture = {
  id: 's-full',
  name: 'Pilates Solo',
  instructor: 'Ana Beatriz',
  room: 'Estúdio 2',
  startsAt: '2026-08-03T21:00:00.000Z',
  endsAt: '2026-08-03T22:00:00.000Z',
  reserved: 4,
  capacity: 4,
};

export const SESSIONS: readonly ClassSessionFixture[] = [
  {
    id: 's-yoga',
    name: 'Yoga Manhã',
    instructor: 'Renata Souza',
    room: 'Estúdio 2',
    startsAt: '2026-08-03T10:00:00.000Z',
    endsAt: '2026-08-03T11:00:00.000Z',
    reserved: 3,
    capacity: 8,
  },
  OPEN_SESSION,
  FULL_SESSION,
];

export const FILTERS = ['Pilates', 'Yoga', 'Camila Duarte', 'Ana Beatriz', 'Renata Souza'];
export const GUEST = { name: 'Ana Costa', email: 'ana@example.com', phone: '11987654321' };
export const SECOND_ATTENDEE = 'Bia Santos';
export const MEMBER = {
  name: 'Ana Souza',
  email: 'ana.souza@example.com',
  phone: '+55 11 91234-5678',
};
// The customer's offer page is not exported: the hand-written one offers two seats of another request.
export const OFFER_PATH = `${TENANT_PATH}/my-account/waitlist-offer`;

// A reserved domain: the studio is fictional.
export const STUDIO_INSTAGRAM = 'https://instagram.example/vittastudio';
