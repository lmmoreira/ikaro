import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  deleteReturningBatch,
  deleteTenantRowsBatch,
} from '../../../../shared/infrastructure/purge/delete-tenant-rows-batch';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { ILoyaltyTenantEraser } from '../../application/ports/loyalty-tenant-eraser.port';
import { LOYALTY_PURGE_TABLES, type LoyaltyPurgeTable } from '../../domain/loyalty-purge-tables';

const LOYALTY_SCHEMA = 'loyalty';
const EXPIRY_LOG = 'balance_expiry_log';

/**
 * The expiry log has no `tenant_id`: a row belongs to a tenant through its entry. The batch is
 * chosen by the join (`IDX_loyalty_entries_tenant_id` on the entries side, the log's primary key
 * on the other) and deleted by `ctid`, the same way `deleteTenantRowsBatch` does for the others.
 */
export const EXPIRY_LOG_DELETE_BATCH_SQL = `DELETE FROM "loyalty"."balance_expiry_log"
     WHERE ctid IN (
       SELECT l.ctid FROM "loyalty"."balance_expiry_log" l
         JOIN "loyalty"."loyalty_entries" e ON e."id" = l."entry_id"
        WHERE e."tenant_id" = $1 LIMIT $2
     )
     RETURNING 1`;

export const EXPIRY_LOG_HAS_ROWS_SQL = `SELECT EXISTS (
       SELECT 1 FROM "loyalty"."balance_expiry_log" l
         JOIN "loyalty"."loyalty_entries" e ON e."id" = l."entry_id"
        WHERE e."tenant_id" = $1
     ) AS "present"`;

/**
 * The tenant purge's raw-SQL access to the `loyalty` schema (UC-132, M27-S09). A table name is
 * interpolated into the statement, so it must be one of the closed `LOYALTY_PURGE_TABLES`: the
 * type says so and the check below fails loudly for anything a cast smuggled in.
 */
@Injectable()
export class TypeOrmLoyaltyTenantEraserRepository implements ILoyaltyTenantEraser {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async deleteBatch(tenantId: string, table: LoyaltyPurgeTable, limit: number): Promise<number> {
    this.assertKnownTable(table);
    if (table === EXPIRY_LOG) {
      return deleteReturningBatch(
        `"${LOYALTY_SCHEMA}"."${EXPIRY_LOG}"`,
        EXPIRY_LOG_DELETE_BATCH_SQL,
        [tenantId, limit],
      );
    }
    return deleteTenantRowsBatch(LOYALTY_SCHEMA, table, tenantId, limit);
  }

  async hasRows(tenantId: string, table: LoyaltyPurgeTable): Promise<boolean> {
    this.assertKnownTable(table);
    const manager = getActiveEntityManager() ?? this.dataSource.manager;
    const sql =
      table === EXPIRY_LOG
        ? EXPIRY_LOG_HAS_ROWS_SQL
        : `SELECT EXISTS (SELECT 1 FROM "${LOYALTY_SCHEMA}"."${table}" WHERE "tenant_id" = $1) AS "present"`;
    const rows = (await manager.query(sql, [tenantId])) as Array<{ present: boolean }>;
    return rows[0]?.present === true;
  }

  private assertKnownTable(table: string): void {
    if (!(LOYALTY_PURGE_TABLES as readonly string[]).includes(table)) {
      throw new Error(`"${table}" is not a loyalty table the tenant purge erases`);
    }
  }
}
