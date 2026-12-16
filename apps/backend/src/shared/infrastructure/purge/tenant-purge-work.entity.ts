import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { PurgeParticipant } from '../../purge/purge-participants';
import type { TenantPurgeWorkResult } from '../../purge/tenant-purge-work.types';

/** `shared.tenant_purge_work` (migration `1748500000054`). */
@Entity('tenant_purge_work', { schema: 'shared' })
export class TenantPurgeWorkEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @PrimaryColumn({ name: 'job_id', type: 'uuid' })
  jobId!: string;

  @PrimaryColumn({ type: 'varchar', length: 20 })
  participant!: PurgeParticipant;

  @Column({ type: 'jsonb' })
  counts!: Record<string, number>;

  @Column({ name: 'unknown_outcomes', type: 'jsonb' })
  unknownOutcomes!: Record<string, unknown>;

  @Column({ type: 'jsonb' })
  checkpoint!: Record<string, unknown>;

  // BIGINT comes back from the driver as a string.
  @Column({ name: 'lease_generation', type: 'bigint' })
  leaseGeneration!: string;

  @Column({ name: 'lease_expires_at', type: 'timestamptz', nullable: true })
  leaseExpiresAt!: Date | null;

  @Column({ name: 'next_due_at', type: 'timestamptz', nullable: true })
  nextDueAt!: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  result!: TenantPurgeWorkResult | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({ name: 'created_at', type: 'timestamptz', update: false })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
