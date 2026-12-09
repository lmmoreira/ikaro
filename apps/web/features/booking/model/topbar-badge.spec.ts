import { describe, expect, it } from 'vitest';
import { BOOKING_STATUS } from '@ikaro/types';
import { BOOKING_STATUS_TONE } from './booking-status';
import { buildBookingTopbarBadge, buildServiceTopbarBadge } from './topbar-badge';

describe('buildBookingTopbarBadge', () => {
  it.each(Object.values(BOOKING_STATUS))(
    'labels %s with its status key and draws it in its tone',
    (status) => {
      const badge = buildBookingTopbarBadge(status, (key) => key);

      expect(badge.tone).toBe(BOOKING_STATUS_TONE[status]);
      expect(badge.label).toMatch(/^status[A-Z]/);
    },
  );

  it('uses the translator for the label', () => {
    const badge = buildBookingTopbarBadge(BOOKING_STATUS.APPROVED, () => 'Aprovado');

    expect(badge).toEqual({ label: 'Aprovado', tone: 'success' });
  });
});

describe('buildServiceTopbarBadge', () => {
  const t = (key: 'statusActive' | 'statusInactive') =>
    key === 'statusActive' ? 'Ativo' : 'Inativo';

  it('shows an active service as Ativo in the success tone', () => {
    expect(buildServiceTopbarBadge(true, t)).toEqual({ label: 'Ativo', tone: 'success' });
  });

  it('shows an inactive service as Inativo in the slate tone', () => {
    expect(buildServiceTopbarBadge(false, t)).toEqual({ label: 'Inativo', tone: 'slate' });
  });
});
