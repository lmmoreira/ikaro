import { checkTenantWriteAdmission } from '../index';
import { expectScannedTargets, expectZeroTargets, fixtureProject } from '../testing/fixtures';

const MANAGER_PORT = `
  export interface ITransactionManager { run<T>(work: () => Promise<T>): Promise<T> }
`;
const ADMITTED_PORT = `
  export interface ITenantAdmittedTransaction { run<T>(tenantId: string, work: () => Promise<T>): Promise<T> }
`;
const EXEMPTION = {
  path: 'apps/backend/src/contexts/billing/application/use-cases/record-payment-return.use-case.ts',
  rationale: 'A payment fact is recorded after a purge is admitted.',
  owner: 'billing',
  reviewBy: '2027-06-01',
};

describe('checkTenantWriteAdmission', () => {
  it('deliberately_unguarded_writer_is_caught: a use case opening a raw ITransactionManager transaction', () => {
    const project = fixtureProject({
      '/repo/apps/backend/src/shared/ports/transaction-manager.port.ts': MANAGER_PORT,
      '/repo/apps/backend/src/contexts/booking/application/use-cases/create-thing.use-case.ts': `
        import { ITransactionManager } from '../../../../shared/ports/transaction-manager.port';
        export class CreateThingUseCase {
          constructor(private readonly txManager: ITransactionManager) {}
          async execute() { await this.txManager.run(async () => undefined); }
        }
      `,
    });

    const result = checkTenantWriteAdmission(project, []);

    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([
      expect.objectContaining({
        rule: 'tenant-write-admission',
        message: expect.stringContaining('ITenantAdmittedTransaction'),
      }),
    ]);
  });

  it('flags a repository that opens its own transaction with runInNewTransaction()', () => {
    const project = fixtureProject({
      '/repo/apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-thing.repository.ts': `
        declare function runInNewTransaction(root: unknown, work: () => Promise<void>): Promise<void>;
        export class TypeOrmThingRepository {
          async save() { await runInNewTransaction({}, async () => undefined); }
        }
      `,
    });

    const result = checkTenantWriteAdmission(project, []);

    expectScannedTargets(result, 1);
    expect(result.findings).toHaveLength(1);
  });

  it('allows a writer that opens its transaction through ITenantAdmittedTransaction', () => {
    const project = fixtureProject({
      '/repo/apps/backend/src/shared/ports/tenant-admitted-transaction.port.ts': ADMITTED_PORT,
      '/repo/apps/backend/src/contexts/booking/application/use-cases/create-thing.use-case.ts': `
        import { ITenantAdmittedTransaction } from '../../../../shared/ports/tenant-admitted-transaction.port';
        export class CreateThingUseCase {
          constructor(private readonly tx: ITenantAdmittedTransaction) {}
          async execute() { await this.tx.run('t', async () => undefined); }
        }
      `,
    });

    const result = checkTenantWriteAdmission(project, []);

    expectZeroTargets(result);
    expect(result.findings).toEqual([]);
  });

  it('allows a registered exemption and ignores specs and test helpers', () => {
    const project = fixtureProject({
      '/repo/apps/backend/src/shared/ports/transaction-manager.port.ts': MANAGER_PORT,
      '/repo/apps/backend/src/contexts/billing/application/use-cases/record-payment-return.use-case.ts': `
        import { ITransactionManager } from '../../../../shared/ports/transaction-manager.port';
        export class RecordPaymentReturnUseCase {
          constructor(private readonly txManager: ITransactionManager) {}
          async execute() { await this.txManager.run(async () => undefined); }
        }
      `,
      '/repo/apps/backend/src/contexts/billing/application/use-cases/x.use-case.spec.ts': `
        import { ITransactionManager } from '../../../../shared/ports/transaction-manager.port';
        export const t = (m: ITransactionManager) => m.run(async () => undefined);
      `,
      '/repo/apps/backend/src/test/infrastructure/in-memory-transaction-manager.ts': `
        import { ITransactionManager } from '../../shared/ports/transaction-manager.port';
        export const t = (m: ITransactionManager) => m.run(async () => undefined);
      `,
    });

    const result = checkTenantWriteAdmission(project, [EXEMPTION]);

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('flags a stale exemption whose file no longer opens a transaction', () => {
    const project = fixtureProject({
      '/repo/apps/backend/src/shared/ports/transaction-manager.port.ts': MANAGER_PORT,
    });

    const result = checkTenantWriteAdmission(project, [EXEMPTION]);

    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('is stale') }),
    ]);
  });

  it('requires a rationale, an owner and a review date on every exemption', () => {
    const project = fixtureProject({
      '/repo/apps/backend/src/shared/ports/transaction-manager.port.ts': MANAGER_PORT,
      '/repo/apps/backend/src/contexts/billing/application/use-cases/record-payment-return.use-case.ts': `
        import { ITransactionManager } from '../../../../shared/ports/transaction-manager.port';
        export class RecordPaymentReturnUseCase {
          constructor(private readonly txManager: ITransactionManager) {}
          async execute() { await this.txManager.run(async () => undefined); }
        }
      `,
    });

    const result = checkTenantWriteAdmission(project, [{ ...EXEMPTION, rationale: '' }]);

    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('needs a rationale') }),
    ]);
  });
});
