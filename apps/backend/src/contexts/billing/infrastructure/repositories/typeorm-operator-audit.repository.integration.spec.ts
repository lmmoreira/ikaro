// @tier standard

import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  OperatorAuditBuilder,
  OperatorAuditEntityBuilder,
} from '../../../../test/builders/billing';
import { createTestDataSource } from '../../../../test/test-datasource';
import { OperatorAuditEntity } from '../entities/operator-audit.entity';
import { TypeOrmOperatorAuditRepository } from './typeorm-operator-audit.repository';

describe('TypeOrmOperatorAuditRepository (integration)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmOperatorAuditRepository;
  // A fresh tenant per scenario; its rows are deleted after each test.
  const tenants: string[] = [];

  const newTenant = (): string => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    return tenantId;
  };

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    repo = new TypeOrmOperatorAuditRepository(dataSource.getRepository(OperatorAuditEntity));
  });

  afterEach(async () => {
    await dataSource
      .createQueryBuilder()
      .delete()
      .from(OperatorAuditEntity)
      .where('tenant_id IN (:...tenants)', { tenants: tenants.length > 0 ? tenants : [uuidv7()] })
      .execute();
    tenants.length = 0;
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('persists a record and reads it back by (tenantId, id), reason included', async () => {
    const tenantId = newTenant();
    const audit = new OperatorAuditBuilder()
      .withTenantId(tenantId)
      .withAction('GRACE')
      .withReason('customer asked')
      .withDetails({ graceUntil: '2026-12-01T00:00:00.000Z' })
      .withOccurredAt(new Date('2026-11-12T10:00:00.000Z'))
      .build();

    await repo.save(audit);
    const found = await repo.findByIdAndTenant(tenantId, audit.id);

    expect(found).toEqual(audit);
    expect(found?.reason).toBe('customer asked');
  });

  it('tenant isolation: another tenant asking for the same id gets nothing', async () => {
    const tenantA = newTenant();
    const tenantB = newTenant();
    const audit = new OperatorAuditBuilder().withTenantId(tenantA).build();
    await repo.save(audit);

    await expect(repo.findByIdAndTenant(tenantB, audit.id)).resolves.toBeNull();
    await expect(repo.findByIdAndTenant(tenantA, audit.id)).resolves.not.toBeNull();
  });

  it('answers null for an id that does not exist', async () => {
    await expect(repo.findByIdAndTenant(newTenant(), uuidv7())).resolves.toBeNull();
  });

  it('countSince counts only the rows from the date on, across tenants', async () => {
    // Dates in 2099: no other spec writes an audit row that late, so the platform-wide count is ours.
    const since = new Date('2099-01-10T00:00:00.000Z');
    const at = (iso: string, tenantId: string) =>
      new OperatorAuditBuilder().withTenantId(tenantId).withOccurredAt(new Date(iso)).build();
    const tenantA = newTenant();
    const tenantB = newTenant();
    await repo.save(at('2099-01-09T23:59:59.999Z', tenantA));
    await repo.save(at('2099-01-10T00:00:00.000Z', tenantA));
    await repo.save(at('2099-01-11T08:00:00.000Z', tenantB));
    await repo.save(at('2099-02-01T08:00:00.000Z', tenantB));

    await expect(repo.countSince(since)).resolves.toBe(3);
    await expect(repo.countSince(new Date('2099-03-01T00:00:00.000Z'))).resolves.toBe(0);
  });

  it('has the standalone occurred_at index the cross-tenant count needs', async () => {
    const rows: { indexdef: string }[] = await dataSource.query(
      `SELECT indexdef FROM pg_indexes
        WHERE schemaname = 'billing' AND indexname = 'IDX_billing_operator_audit_occurred_at'`,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].indexdef).toContain('(occurred_at)');
  });

  it.each(['GRACE', 'SUSPEND', 'UNSUSPEND', 'SET_EXEMPT', 'DELETE_TENANT'])(
    'the action CHECK admits %s (the old four stay valid, M27-S01 adds DELETE_TENANT)',
    async (action) => {
      const entity = new OperatorAuditEntityBuilder()
        .withTenantId(newTenant())
        .withAction(action)
        .build();

      await expect(
        dataSource.getRepository(OperatorAuditEntity).insert(entity),
      ).resolves.toBeDefined();
    },
  );

  it('the action CHECK is validated, so the NOT VALID + VALIDATE pair completed (M27-S01)', async () => {
    const rows: { convalidated: boolean }[] = await dataSource.query(
      `SELECT c.convalidated FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'billing' AND t.relname = 'operator_audit'
          AND c.conname = 'CHK_billing_operator_audit_action'`,
    );

    expect(rows).toEqual([{ convalidated: true }]);
  });

  it.each(['PAYMENT_OVERRIDE', 'DEACTIVATE_TENANT'])(
    'the action CHECK rejects %s (outside the closed set; DEACTIVATE_TENANT was removed by M27-S03e)',
    async (action) => {
      const entity = new OperatorAuditEntityBuilder()
        .withTenantId(newTenant())
        .withAction(action)
        .build();

      await expect(dataSource.getRepository(OperatorAuditEntity).insert(entity)).rejects.toThrow(
        /CHK_billing_operator_audit_action/,
      );
    },
  );
});
