import { describe, expect, it } from 'vitest';
import { isTeamInviteRoute, matchTeamRoute, resolveTeamCreateAction } from './team-route';

describe('matchTeamRoute', () => {
  it('matches a staff detail route', () => {
    expect(matchTeamRoute('/dashboard/team/staff-1')).toEqual({
      staffId: 'staff-1',
      action: 'edit',
    });
  });

  it('matches a staff deactivate route', () => {
    expect(matchTeamRoute('/dashboard/team/staff-1/deactivate')).toEqual({
      staffId: 'staff-1',
      action: 'deactivate',
    });
  });

  it('returns null for the invite route (collides structurally with [id])', () => {
    expect(matchTeamRoute('/dashboard/team/invite')).toBeNull();
  });

  it('returns null for the list route', () => {
    expect(matchTeamRoute('/dashboard/team')).toBeNull();
  });

  it('returns null for other paths', () => {
    expect(matchTeamRoute('/dashboard/services')).toBeNull();
  });
});

describe('isTeamInviteRoute', () => {
  it('returns true only for the exact invite route', () => {
    expect(isTeamInviteRoute('/dashboard/team/invite')).toBe(true);
    expect(isTeamInviteRoute('/dashboard/team')).toBe(false);
    expect(isTeamInviteRoute('/dashboard/team/staff-1')).toBe(false);
  });
});

describe('resolveTeamCreateAction', () => {
  it('provides the invite action on the list route', () => {
    expect(resolveTeamCreateAction('/dashboard/team', 'Convidar membro')).toEqual({
      href: '/dashboard/team/invite',
      label: 'Convidar membro',
    });
  });

  it.each(['/dashboard/team/invite', '/dashboard/team/staff-1'])(
    'provides no action on %s',
    (pathname) => {
      expect(resolveTeamCreateAction(pathname, 'Convidar membro')).toBeNull();
    },
  );
});
