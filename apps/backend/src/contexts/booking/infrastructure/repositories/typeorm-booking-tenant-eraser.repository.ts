import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { deleteTenantRowsBatch } from '../../../../shared/infrastructure/purge/delete-tenant-rows-batch';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { IBookingTenantEraser } from '../../application/ports/booking-tenant-eraser.port';
import { BOOKING_PURGE_TABLES, type BookingPurgeTable } from '../../domain/booking-purge-tables';

const BOOKING_SCHEMA = 'booking';

/**
 * The tenant purge's raw-SQL access to the `booking` schema (UC-132, M27-S06). A table name is
 * interpolated into the statement, so it must be one of the closed `BOOKING_PURGE_TABLES`: the
 * type says so and the check below fails loudly for anything a cast smuggled in.
 */
@Injectable()
export class TypeOrmBookingTenantEraserRepository implements IBookingTenantEraser {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async deleteBatch(tenantId: string, table: BookingPurgeTable, limit: number): Promise<number> {
    this.assertKnownTable(table);
    return deleteTenantRowsBatch(BOOKING_SCHEMA, table, tenantId, limit);
  }

  async hasRows(tenantId: string, table: BookingPurgeTable): Promise<boolean> {
    this.assertKnownTable(table);
    const manager = getActiveEntityManager() ?? this.dataSource.manager;
    const rows = (await manager.query(
      `SELECT EXISTS (SELECT 1 FROM "${BOOKING_SCHEMA}"."${table}" WHERE "tenant_id" = $1) AS "present"`,
      [tenantId],
    )) as Array<{ present: boolean }>;
    return rows[0]?.present === true;
  }

  private assertKnownTable(table: string): void {
    if (!(BOOKING_PURGE_TABLES as readonly string[]).includes(table)) {
      throw new Error(`"${table}" is not a booking table the tenant purge erases`);
    }
  }
}
