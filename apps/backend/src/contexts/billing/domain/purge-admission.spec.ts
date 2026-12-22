import { PURGE_REASONS } from '../../../shared/purge/purge-reason';
import { PURGE_MIN_SUSPENSION_HOURS } from './billing-constants';
import { PurgeNotAllowedError } from './errors/purge.errors';
import {
  assertPurgeReasonAdmissible,
  PURGE_ADMISSION_RULES,
  type PurgeAdmissionFacts,
} from './purge-admission';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const suspendedFor = (hours: number): PurgeAdmissionFacts => ({
  status: 'SUSPENDED',
  suspendedAt: new Date(NOW.getTime() - hours * HOUR_MS),
  exempt: false,
  suspensionReason: 'NON_PAYMENT',
  hasEverPaid: false,
  nominalPurgeAt: new Date(NOW.getTime() + 90 * 24 * HOUR_MS - hours * HOUR_MS),
  purgeWarnedAt: null,
});
const discardedFor = (hours: number): PurgeAdmissionFacts => ({
  ...suspendedFor(hours),
  suspensionReason: 'SELF_DISCARD',
});
const activeFacts: PurgeAdmissionFacts = {
  status: 'ACTIVE',
  suspendedAt: null,
  exempt: false,
  suspensionReason: null,
  hasEverPaid: false,
  nominalPurgeAt: null,
  purgeWarnedAt: null,
};

describe('purge admission rules (UC-132 step 1)', () => {
  it('has exactly one rule for every purge reason, so a new reason cannot be admitted by omission', () => {
    expect(Object.keys(PURGE_ADMISSION_RULES).sort()).toEqual([...PURGE_REASONS].sort());
    for (const reason of PURGE_REASONS) {
      expect(typeof PURGE_ADMISSION_RULES[reason]).toBe('function');
    }
  });

  it('admits OPERATOR_REQUEST from exactly the minimum suspension age and not a minute before', () => {
    const minimum = PURGE_MIN_SUSPENSION_HOURS;
    expect(() =>
      assertPurgeReasonAdmissible('OPERATOR_REQUEST', suspendedFor(minimum), NOW),
    ).not.toThrow();
    expect(() =>
      assertPurgeReasonAdmissible('OPERATOR_REQUEST', suspendedFor(minimum - 1 / 60), NOW),
    ).toThrow(PurgeNotAllowedError);
  });

  it('refuses OPERATOR_REQUEST for an exempt, an active and a never-suspended tenant, with no date to wait for', () => {
    const facts: PurgeAdmissionFacts[] = [
      { ...suspendedFor(100), exempt: true },
      activeFacts,
      { ...activeFacts, status: 'SUSPENDED' },
    ];
    for (const fact of facts) {
      let refusal: unknown;
      try {
        assertPurgeReasonAdmissible('OPERATOR_REQUEST', fact, NOW);
      } catch (caught) {
        refusal = caught;
      }
      expect(refusal).toBeInstanceOf(PurgeNotAllowedError);
      expect((refusal as PurgeNotAllowedError).availableAt).toBeNull();
    }
  });

  it('refuses SUSPENSION_AGE for a tenant that was never warned however old it is', () => {
    expect(() =>
      assertPurgeReasonAdmissible('SUSPENSION_AGE', suspendedFor(24 * 365), NOW),
    ).toThrow(PurgeNotAllowedError);
  });

  describe('SELF_SERVICE_DISCARD (UC-141)', () => {
    const minimum = PURGE_MIN_SUSPENSION_HOURS;
    const refusal = (facts: PurgeAdmissionFacts): PurgeNotAllowedError => {
      try {
        assertPurgeReasonAdmissible('SELF_SERVICE_DISCARD', facts, NOW);
      } catch (caught) {
        return caught as PurgeNotAllowedError;
      }
      throw new Error('expected a refusal');
    };

    it('admits_a_discard_suspended_exactly_the_minimum_age', () => {
      expect(() =>
        assertPurgeReasonAdmissible('SELF_SERVICE_DISCARD', discardedFor(minimum), NOW),
      ).not.toThrow();
    });

    it('refuses_a_discard_one_minute_short_of_the_minimum_age_and_names_when_it_is_eligible', () => {
      const facts = discardedFor(minimum - 1 / 60);
      const error = refusal(facts);
      expect(error).toBeInstanceOf(PurgeNotAllowedError);
      expect(error.availableAt?.getTime()).toBe(
        (facts.suspendedAt as Date).getTime() + minimum * HOUR_MS,
      );
    });

    it.each(['NON_PAYMENT', 'CANCELED', 'OPERATOR', 'PAYMENT_REVERSED'] as const)(
      'refuses_a_%s_suspension_however_old_because_it_is_not_a_discard',
      (suspensionReason) => {
        expect(refusal({ ...suspendedFor(24 * 365), suspensionReason }).availableAt).toBeNull();
      },
    );

    it('refuses_an_ever_paid_and_an_exempt_tenant', () => {
      expect(refusal({ ...discardedFor(100), hasEverPaid: true }).availableAt).toBeNull();
      expect(refusal({ ...discardedFor(100), exempt: true }).availableAt).toBeNull();
    });

    it('refuses_a_tenant_that_is_not_suspended', () => {
      expect(refusal(activeFacts).availableAt).toBeNull();
    });
  });

  it.each(['toString', 'constructor', 'hasOwnProperty', '__proto__'])(
    'refuses the inherited name %s as a reason instead of calling the inherited function',
    (name) => {
      expect(() => assertPurgeReasonAdmissible(name as never, suspendedFor(100), NOW)).toThrow(
        PurgeNotAllowedError,
      );
    },
  );

  it('throws for a reason missing from the table instead of admitting it', () => {
    expect(() =>
      assertPurgeReasonAdmissible('OPERATOR_REQUEST', suspendedFor(100), NOW, {}),
    ).toThrow(PurgeNotAllowedError);
  });
});
