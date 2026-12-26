import { describe, expect, it } from 'vitest';
import type {
  BillingOperatorPurgeJobDto,
  BillingSuspensionReason,
  TenantAccessStatus,
} from '@ikaro/types';
import {
  accountActionsOf,
  deleteOfferOf,
  deleteRefusalOf,
  earliestGraceInstant,
  endOfDayInstant,
  routeOfAction,
  situationOf,
  type AccountActionFacts,
} from './account-actions';

const OWN = 'tenant-ikaro';
const facts = (
  status: TenantAccessStatus,
  suspensionReason: BillingSuspensionReason | null = null,
  exempt = false,
  tenantId = 'tenant-a',
): AccountActionFacts => ({
  tenantId,
  status,
  suspensionReason,
  exempt,
  canDelete: false,
  deleteAvailableAt: null,
  purgeJob: null,
});
const JOB: BillingOperatorPurgeJobDto = {
  id: 'job-1',
  status: 'IN_PROGRESS',
  reason: 'OPERATOR',
  requestedAt: '2026-12-14T10:32:00.000Z',
  completedParticipants: 4,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
};

describe('accountActionsOf', () => {
  it.each([
    ['TRIALING', null, ['suspend', 'exempt']],
    ['ACTIVE', null, ['suspend', 'exempt']],
    ['PAST_DUE', null, ['grace', 'suspend', 'exempt']],
    ['SUSPENDED', 'OPERATOR', ['unsuspend', 'exempt']],
    ['SUSPENDED', 'NON_PAYMENT', ['exempt']],
    ['SUSPENDED', 'CANCELED', ['exempt']],
    ['SUSPENDED', 'PAYMENT_REVERSED', ['exempt']],
  ] as const)('%s / %s offers %j', (status, reason, expected) => {
    expect(accountActionsOf(facts(status, reason), OWN)).toEqual(expected);
  });

  it('an exempt account offers only to take the exemption away, in every state', () => {
    for (const status of ['TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'] as const) {
      expect(accountActionsOf(facts(status, null, true), OWN)).toEqual(['clearExempt']);
    }
  });

  it("NEGATIVE: Ikaro's own tenant gets no action, whatever its state", () => {
    for (const status of ['TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'] as const) {
      expect(accountActionsOf(facts(status, 'OPERATOR', false, OWN), OWN)).toEqual([]);
      expect(accountActionsOf(facts(status, null, true, OWN), OWN)).toEqual([]);
    }
  });

  it.each(['NON_PAYMENT', 'CANCELED', 'PAYMENT_REVERSED'] as const)(
    'NEGATIVE: no "Reativar" for a %s suspension',
    (reason) => {
      expect(accountActionsOf(facts('SUSPENDED', reason), OWN)).not.toContain('unsuspend');
    },
  );

  it('NEGATIVE: no "Suspender" on an exempt row, and none on an already suspended one', () => {
    expect(accountActionsOf(facts('ACTIVE', null, true), OWN)).not.toContain('suspend');
    expect(accountActionsOf(facts('SUSPENDED', 'OPERATOR'), OWN)).not.toContain('suspend');
  });

  it('NEGATIVE: grace is offered only to a past-due account', () => {
    for (const status of ['TRIALING', 'ACTIVE', 'SUSPENDED'] as const) {
      expect(accountActionsOf(facts(status, 'OPERATOR'), OWN)).not.toContain('grace');
    }
  });
});

describe('routeOfAction', () => {
  it('sends setting and clearing the exemption to the one exempt page', () => {
    expect(routeOfAction('exempt')).toBe('exempt');
    expect(routeOfAction('clearExempt')).toBe('exempt');
    expect(routeOfAction('grace')).toBe('grace');
  });
});

describe('situationOf', () => {
  it('lets exempt take over the status, and otherwise follows it', () => {
    expect(situationOf(facts('ACTIVE', null, true))).toBe('EXEMPT');
    expect(situationOf(facts('PAST_DUE'))).toBe('PAST_DUE');
  });
});

describe('earliestGraceInstant', () => {
  it('is 14 days after the account went past due', () => {
    expect(earliestGraceInstant('2026-12-02T00:00:00.000Z', null)?.toISOString()).toBe(
      '2026-12-16T00:00:00.000Z',
    );
  });

  it('is never before a grace already set', () => {
    expect(
      earliestGraceInstant('2026-12-02T00:00:00.000Z', '2027-01-10T00:00:00.000Z')?.toISOString(),
    ).toBe('2027-01-10T00:00:00.000Z');
  });

  it('is null when nothing says', () => {
    expect(earliestGraceInstant(null, null)).toBeNull();
  });
});

describe('endOfDayInstant', () => {
  it('is the end of the day in Brasília (UTC-3, no daylight saving)', () => {
    expect(endOfDayInstant('2026-12-23', 'America/Sao_Paulo')).toBe('2026-12-24T02:59:59.000Z');
  });

  it("follows the zone's own offset on that day, daylight saving included", () => {
    expect(endOfDayInstant('2026-07-01', 'America/New_York')).toBe('2026-07-02T03:59:59.000Z');
    expect(endOfDayInstant('2026-01-15', 'America/New_York')).toBe('2026-01-16T04:59:59.000Z');
  });

  it('is UTC for UTC', () => {
    expect(endOfDayInstant('2026-12-23', 'UTC')).toBe('2026-12-23T23:59:59.000Z');
  });
});

describe('deleting from the row (UC-147)', () => {
  const deletable = (over: Partial<AccountActionFacts> = {}): AccountActionFacts => ({
    ...facts('SUSPENDED', 'OPERATOR'),
    canDelete: true,
    ...over,
  });

  it('offers Excluir first, as a link, only when the backend says canDelete', () => {
    expect(accountActionsOf(deletable(), OWN)).toEqual(['delete', 'unsuspend', 'exempt']);
    expect(deleteOfferOf(deletable(), OWN)).toEqual({ kind: 'enabled' });
  });

  it('draws Excluir disabled with its date for an account suspended for less than 24 hours', () => {
    const young = deletable({ canDelete: false, deleteAvailableAt: '2026-12-16T14:30:00.000Z' });
    expect(deleteOfferOf(young, OWN)).toEqual({
      kind: 'disabled',
      availableAt: '2026-12-16T14:30:00.000Z',
    });
    expect(accountActionsOf(young, OWN)).not.toContain('delete');
  });

  it.each([
    ['active', facts('ACTIVE')],
    ['trialing', facts('TRIALING')],
    ['past due', facts('PAST_DUE')],
    ['exempt', facts('SUSPENDED', null, true)],
  ])('NEGATIVE: a %s account has Excluir disabled with no date', (_label, f) => {
    expect(deleteOfferOf(f, OWN)).toEqual({ kind: 'disabled', availableAt: null });
    expect(accountActionsOf(f, OWN)).not.toContain('delete');
  });

  it("NEGATIVE: Ikaro's own account has no delete offer even if the list said canDelete", () => {
    const own = deletable({ tenantId: OWN });
    expect(deleteOfferOf(own, OWN)).toEqual({ kind: 'none' });
    expect(accountActionsOf(own, OWN)).toEqual([]);
  });

  it('NEGATIVE: a row with a purge job offers no action, and Excluir is disabled', () => {
    const running = deletable({ purgeJob: JOB });
    expect(accountActionsOf(running, OWN)).toEqual([]);
    expect(deleteOfferOf(running, OWN)).toEqual({ kind: 'disabled', availableAt: null });
  });

  it('opens the delete page for the delete action', () => {
    expect(routeOfAction('delete')).toBe('delete');
  });
});

describe('deleteRefusalOf, in the order the backend decides it', () => {
  const base = facts('SUSPENDED', 'OPERATOR');
  const when = '2026-12-16T14:30:00.000Z';

  it.each([
    [
      'own tenant first, over everything else',
      { tenantId: OWN, canDelete: true, purgeJob: JOB },
      'OWN',
    ],
    ['a purge already requested, before exempt', { exempt: true, purgeJob: JOB }, 'IN_PROGRESS'],
    ['exempt, before the status', { exempt: true, status: 'ACTIVE' as const }, 'EXEMPT'],
    ['not suspended', { status: 'ACTIVE' as const }, 'NOT_SUSPENDED'],
    ['suspended for less than 24 hours', { deleteAvailableAt: when }, 'TOO_SOON'],
    ['suspended with nothing else to say', {}, 'UNAVAILABLE'],
  ] as const)('%s', (_label, over, expected) => {
    expect(deleteRefusalOf({ ...base, ...over } as AccountActionFacts, OWN)).toBe(expected);
  });

  it('offers the form when the backend says canDelete', () => {
    expect(deleteRefusalOf({ ...base, canDelete: true }, OWN)).toBeNull();
  });
});
