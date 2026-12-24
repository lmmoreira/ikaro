import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { deleteTenantRowsBatch } from '../../../../shared/infrastructure/purge/delete-tenant-rows-batch';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { INotificationTenantEraser } from '../../application/ports/notification-tenant-eraser.port';
import {
  NOTIFICATION_PURGE_TABLES,
  type NotificationPurgeTable,
} from '../../domain/notification-purge-tables';

const NOTIFICATION_SCHEMA = 'notification';

/**
 * The tenant purge's raw-SQL access to the `notification` schema (UC-132, M27-S10). A table name is
 * interpolated into the statement, so it must be one of the closed `NOTIFICATION_PURGE_TABLES`: the
 * type says so and the check below fails loudly for anything a cast smuggled in.
 */
@Injectable()
export class TypeOrmNotificationTenantEraserRepository implements INotificationTenantEraser {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async deleteBatch(
    tenantId: string,
    table: NotificationPurgeTable,
    limit: number,
  ): Promise<number> {
    this.assertKnownTable(table);
    return deleteTenantRowsBatch(NOTIFICATION_SCHEMA, table, tenantId, limit);
  }

  async hasRows(tenantId: string, table: NotificationPurgeTable): Promise<boolean> {
    this.assertKnownTable(table);
    const manager = getActiveEntityManager() ?? this.dataSource.manager;
    const rows = (await manager.query(
      `SELECT EXISTS (SELECT 1 FROM "${NOTIFICATION_SCHEMA}"."${table}" WHERE "tenant_id" = $1) AS "present"`,
      [tenantId],
    )) as Array<{ present: boolean }>;
    return rows[0]?.present === true;
  }

  private assertKnownTable(table: string): void {
    if (!(NOTIFICATION_PURGE_TABLES as readonly string[]).includes(table)) {
      throw new Error(`"${table}" is not a notification table the tenant purge erases`);
    }
  }
}
