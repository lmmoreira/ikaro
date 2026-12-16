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
});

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
      { status: 'ACTIVE', suspendedAt: null, exempt: false },
      { status: 'SUSPENDED', suspendedAt: null, exempt: false },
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

  it.each(['SUSPENSION_AGE', 'SELF_SERVICE_DISCARD'] as const)(
    'fails closed for %s until its owning story registers the real rule',
    (reason) => {
      expect(() => assertPurgeReasonAdmissible(reason, suspendedFor(24 * 365), NOW)).toThrow(
        PurgeNotAllowedError,
      );
    },
  );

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
