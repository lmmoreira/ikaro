import { Column, Entity, PrimaryColumn } from 'typeorm';

// `UQ_billing_tenant_purge_jobs_in_flight` (one in-flight job per tenant, B-Q1) lives in the
// migration only. The table has no `version` column: the job row lock B-J1 is the primitive.
@Entity('tenant_purge_jobs', { schema: 'billing' })
export class TenantPurgeJobEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 32 })
  reason!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: string;

  @Column({ name: 'requested_at', type: 'timestamptz' })
  requestedAt!: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError!: string | null;

  @Column({ name: 'created_at', type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
