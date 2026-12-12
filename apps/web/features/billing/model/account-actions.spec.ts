import { describe, expect, it } from 'vitest';
import type { BillingSuspensionReason, TenantAccessStatus } from '@ikaro/types';
import {
  accountActionsOf,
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
): AccountActionFacts => ({ tenantId, status, suspensionReason, exempt });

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
