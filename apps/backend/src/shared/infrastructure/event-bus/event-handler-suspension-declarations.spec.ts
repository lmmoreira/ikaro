import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The `event-handler-suspension-declaration` detector forces every `subscribe()` to state
// `skipWhenSuspended` explicitly, but not the *right* value: a notification send handler wrongly
// declared `false` passes CI and would email a suspended tenant's customers. This spec pins the
// declared value of the handlers where the wrong one is harmful (UC-121, UC-123, UC-125).
const CONTEXTS_DIR = join(__dirname, '../../../contexts');

function handlerFiles(context: string): string[] {
  const dir = join(CONTEXTS_DIR, context, 'infrastructure/events');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.handler.ts') && !name.endsWith('.spec.ts'))
    .sort();
}

function readHandler(context: string, file: string): string {
  return readFileSync(join(CONTEXTS_DIR, context, 'infrastructure/events', file), 'utf8');
}

// Every options literal written at a `eventBus.subscribe(` call site of the file, in source order.
// `skipWhenPurging` (M27-S21) is the only key allowed after `skipWhenSuspended`.
const OPTIONS_LITERAL =
  /\{\s*(?:requires:\s*'(\w+)',\s*)?skipWhenSuspended:\s*(true|false)\s*(?:,\s*skipWhenPurging:\s*(true|false))?\s*,?\s*\}/;

function optionLiterals(context: string, file: string) {
  const calls = readHandler(context, file).split('eventBus.subscribe').slice(1);
  return calls.map((call) => {
    const match = OPTIONS_LITERAL.exec(call);
    if (!match) throw new Error(`${file}: a subscribe() call without a skipWhenSuspended literal`);
    return { requires: match[1], suspended: match[2], purging: match[3] };
  });
}

// What each subscription declares for `skipWhenSuspended`, e.g. 'skipWhenSuspended false'.
function declarations(context: string, file: string): string[] {
  return optionLiterals(context, file).map(
    ({ requires, suspended }) =>
      `${requires ? `requires ${requires}, ` : ''}skipWhenSuspended ${suspended}`,
  );
}

// What each subscription declares for `skipWhenPurging`: 'true', 'false' or 'absent'.
function purgeDeclarations(context: string, file: string): string[] {
  return optionLiterals(context, file).map(({ purging }) => purging ?? 'absent');
}

describe('declared skipWhenSuspended values (UC-123)', () => {
  const mustRunWhileSuspended = new Set([
    'dead-letter.handler.ts', // its envelope may lack a tenantId and it must always run
    'staff-invited.handler.ts', // inviting staff to a suspended tenant is an operator action
    'tenant-provisioned.handler.ts', // template seed
    'tenant-unavailable-notice.handler.ts', // the tenant is already suspended when each notice arrives (UC-123)
    // Billing's manager emails exist for a tenant that may be suspended (UC-124, M26-S12)
    'charge-issued-notification.handler.ts',
    'charge-paid-notification.handler.ts',
    'subscription-past-due-notification.handler.ts',
    'subscription-suspended-notification.handler.ts',
    'subscription-reactivated-notification.handler.ts',
    'subscription-cancelled-notification.handler.ts',
    'plan-changed-notification.handler.ts',
    'billing-reminder-notification.handler.ts',
    'price-change-announced-notification.handler.ts',
    'tenant-purge-warning.handler.ts', // warns a tenant that is suspended by definition (M27-S22)
    'tenant-purge-notification.handler.ts', // the NOTIFICATION purge participant: the tenant is denied for the whole purge (M27-S10)
  ]);

  describe('Notification', () => {
    const files = handlerFiles('notification');

    it('finds every Notification handler (guards a silently empty glob)', () => {
      expect(files.length).toBeGreaterThanOrEqual(19);
    });

    it.each(files.filter((file) => !mustRunWhileSuspended.has(file)))(
      '%s is a send handler: skipWhenSuspended true on every subscription',
      (file) => {
        const declared = declarations('notification', file);
        expect(declared.length).toBeGreaterThan(0);
        expect(declared.every((value) => value === 'skipWhenSuspended true')).toBe(true);
      },
    );

    it.each([...mustRunWhileSuspended])(
      '%s must run while a tenant is suspended: skipWhenSuspended false',
      (file) => {
        expect(declarations('notification', file)).toEqual(['skipWhenSuspended false']);
      },
    );

    it('has 21 send subscriptions declared true and 15 declared false (36 sites)', () => {
      const all = files.flatMap((file) => declarations('notification', file));
      expect(all.filter((value) => value === 'skipWhenSuspended true')).toHaveLength(21);
      expect(all.filter((value) => value === 'skipWhenSuspended false')).toHaveLength(15);
    });
  });

  describe('Loyalty', () => {
    it('always runs: settling a redemption already applied must not depend on current access', () => {
      // The use case itself skips only the earning half (`complete-booking-loyalty-effects.use-case.spec.ts`).
      expect(declarations('loyalty', 'booking-completed.handler.ts')).toEqual([
        'skipWhenSuspended false',
      ]);
    });

    it('keeps the audit log running while suspended', () => {
      expect(declarations('loyalty', 'loyalty-audit-log.handler.ts')).toEqual([
        'skipWhenSuspended false',
      ]);
    });
  });

  describe('Booking', () => {
    it.each([
      'booking-cancelled-availability-alert.handler.ts',
      'booking-rejected-availability-alert.handler.ts',
      'booking-rescheduled-availability-alert.handler.ts',
    ])('%s ends up notifying customers: skipWhenSuspended true', (file) => {
      expect(declarations('booking', file)).toEqual(['skipWhenSuspended true']);
    });

    it.each([
      'staff-deactivated.handler.ts',
      'tenant-provisioned.handler.ts',
      'subscription-suspended-tenant-unavailable.handler.ts', // runs because of the suspension (UC-123)
    ])('%s is state sync, seeding or caused by the suspension: skipWhenSuspended false', (file) => {
      expect(declarations('booking', file)).toEqual(['skipWhenSuspended false']);
    });

    it('keeps every audit-log subscription running while suspended', () => {
      const declared = declarations('booking', 'booking-audit-log.handler.ts');
      expect(declared).toHaveLength(23);
      expect(declared.every((value) => value === 'skipWhenSuspended false')).toBe(true);
    });
  });

  describe('Staff, Platform and Billing', () => {
    it.each([
      ['staff', 'staff-audit-log.handler.ts', 3],
      ['staff', 'tenant-provisioned.handler.ts', 1],
      ['platform', 'platform-audit-log.handler.ts', 2],
      ['billing', 'billing-audit-log.handler.ts', 12],
      ['billing', 'tenant-provisioned-billing.handler.ts', 1],
      ['billing', 'tenant-purge-context-completed.handler.ts', 1], // the purge coordinator (M27-S13)
      ['billing', 'tenant-purge-billing.handler.ts', 1], // the BILLING purge participant (M27-S12)
    ])('%s/%s runs while suspended (state sync, audit, Billing)', (context, file, sites) => {
      const declared = declarations(context, file);
      expect(declared).toHaveLength(sites);
      expect(declared.every((value) => value === 'skipWhenSuspended false')).toBe(true);
    });
  });

  // M27-S21: a handler that runs for a suspended tenant and writes tenant data or sends e-mail must
  // also drop a late event for a tenant with a purge requested (`skipWhenPurging: true`).
  describe('skipWhenPurging (M27-S21)', () => {
    const MUST_SKIP_WHEN_PURGING: ReadonlyArray<readonly [string, string]> = [
      ['loyalty', 'booking-completed.handler.ts'],
      ['booking', 'staff-deactivated.handler.ts'],
      ['booking', 'tenant-provisioned.handler.ts'],
      ['booking', 'subscription-suspended-tenant-unavailable.handler.ts'],
      ['staff', 'tenant-provisioned.handler.ts'],
      ['billing', 'tenant-provisioned-billing.handler.ts'],
      ['notification', 'tenant-provisioned.handler.ts'],
      ['notification', 'staff-invited.handler.ts'],
      ['notification', 'tenant-unavailable-notice.handler.ts'],
      ['notification', 'billing-reminder-notification.handler.ts'],
      ['notification', 'charge-paid-notification.handler.ts'],
      ['notification', 'plan-changed-notification.handler.ts'],
      ['notification', 'charge-issued-notification.handler.ts'],
      ['notification', 'subscription-suspended-notification.handler.ts'],
      ['notification', 'price-change-announced-notification.handler.ts'],
      ['notification', 'subscription-past-due-notification.handler.ts'],
      ['notification', 'subscription-reactivated-notification.handler.ts'],
      ['notification', 'subscription-cancelled-notification.handler.ts'],
      ['notification', 'tenant-purge-warning.handler.ts'],
    ];

    // Runs while a purge is requested, by design: the audit trail, the three hotsite revalidations
    // (no tenant data), the dead-letter monitor (logs only) and the purge participants themselves.
    const RUNS_WHILE_PURGING = new Set([
      'loyalty-audit-log.handler.ts',
      'booking-audit-log.handler.ts',
      'staff-audit-log.handler.ts',
      'platform-audit-log.handler.ts',
      'billing-audit-log.handler.ts',
      'plan-changed-hotsite-revalidation.handler.ts',
      'subscription-reactivated-hotsite-revalidation.handler.ts',
      'subscription-suspended-hotsite-revalidation.handler.ts',
      'dead-letter.handler.ts',
    ]);
    // The warning handler (M27-S22) is a send handler, not a participant: it must skip when purging.
    const PURGE_PARTICIPANT_HANDLER = /^tenant-purge-(?!warning\.).*\.handler\.ts$/;

    function contexts(): string[] {
      return readdirSync(CONTEXTS_DIR, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((name) => {
          try {
            return handlerFiles(name).length > 0;
          } catch {
            return false;
          }
        });
    }

    it('has 19 subscriptions that must skip when purging', () => {
      expect(MUST_SKIP_WHEN_PURGING).toHaveLength(19);
    });

    it.each(MUST_SKIP_WHEN_PURGING.map(([context, file]) => [context, file]))(
      '%s/%s declares skipWhenSuspended false and skipWhenPurging true',
      (context, file) => {
        expect(declarations(context, file)).toEqual(['skipWhenSuspended false']);
        expect(purgeDeclarations(context, file)).toEqual(['true']);
      },
    );

    it('classifies every skipWhenSuspended false handler: it skips when purging or is on the allow-list', () => {
      const must = new Set(MUST_SKIP_WHEN_PURGING.map(([context, file]) => `${context}/${file}`));
      const unclassified: string[] = [];
      for (const context of contexts()) {
        for (const file of handlerFiles(context)) {
          const runsWhileSuspended = declarations(context, file).some(
            (value) => value === 'skipWhenSuspended false',
          );
          if (!runsWhileSuspended) continue;
          const classified =
            must.has(`${context}/${file}`) ||
            RUNS_WHILE_PURGING.has(file) ||
            PURGE_PARTICIPANT_HANDLER.test(file);
          if (!classified) unclassified.push(`${context}/${file}`);
        }
      }
      // A new handler that runs while suspended must be placed in MUST_SKIP_WHEN_PURGING (it writes
      // tenant data or sends e-mail) or in RUNS_WHILE_PURGING with a reason.
      expect(unclassified).toEqual([]);
    });

    it('never declares skipWhenPurging on the audit-log, revalidation, dead-letter or participant handlers', () => {
      const offenders: string[] = [];
      for (const context of contexts()) {
        for (const file of handlerFiles(context)) {
          const exempt = RUNS_WHILE_PURGING.has(file) || PURGE_PARTICIPANT_HANDLER.test(file);
          if (exempt && purgeDeclarations(context, file).some((value) => value === 'true')) {
            offenders.push(`${context}/${file}`);
          }
        }
      }
      expect(offenders).toEqual([]);
    });
  });
});
