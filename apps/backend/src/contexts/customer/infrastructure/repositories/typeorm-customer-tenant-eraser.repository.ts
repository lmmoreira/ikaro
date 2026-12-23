import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { deleteTenantRowsBatch } from '../../../../shared/infrastructure/purge/delete-tenant-rows-batch';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { ICustomerTenantEraser } from '../../application/ports/customer-tenant-eraser.port';
import { CUSTOMER_PURGE_TABLES, type CustomerPurgeTable } from '../../domain/customer-purge-tables';

const CUSTOMER_SCHEMA = 'customer';

/**
 * The tenant purge's raw-SQL access to the `customer` schema (UC-132, M27-S07). A table name is
 * interpolated into the statement, so it must be one of the closed `CUSTOMER_PURGE_TABLES`: the
 * type says so and the check below fails loudly for anything a cast smuggled in.
 */
@Injectable()
export class TypeOrmCustomerTenantEraserRepository implements ICustomerTenantEraser {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async deleteBatch(tenantId: string, table: CustomerPurgeTable, limit: number): Promise<number> {
    this.assertKnownTable(table);
    return deleteTenantRowsBatch(CUSTOMER_SCHEMA, table, tenantId, limit);
  }

  async hasRows(tenantId: string, table: CustomerPurgeTable): Promise<boolean> {
    this.assertKnownTable(table);
    const manager = getActiveEntityManager() ?? this.dataSource.manager;
    const rows = (await manager.query(
      `SELECT EXISTS (SELECT 1 FROM "${CUSTOMER_SCHEMA}"."${table}" WHERE "tenant_id" = $1) AS "present"`,
      [tenantId],
    )) as Array<{ present: boolean }>;
    return rows[0]?.present === true;
  }

  private assertKnownTable(table: string): void {
    if (!(CUSTOMER_PURGE_TABLES as readonly string[]).includes(table)) {
      throw new Error(`"${table}" is not a customer table the tenant purge erases`);
    }
  }
}
