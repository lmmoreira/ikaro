import { Column, Entity, PrimaryColumn } from 'typeorm';

// Composite primary key `(tenant_id, job_id, participant)`: one idempotent completion per
// participant. The composite foreign key `(tenant_id, job_id)` to the job keeps a step from
// pointing at another tenant's job.
@Entity('tenant_purge_steps', { schema: 'billing' })
export class TenantPurgeStepEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @PrimaryColumn({ name: 'job_id', type: 'uuid' })
  jobId!: string;

  @PrimaryColumn({ type: 'varchar', length: 16 })
  participant!: string;

  @Column({ name: 'completed_at', type: 'timestamptz' })
  completedAt!: Date;

  // `{ counts, metadata? }`: the participant's counts and its own free-form metadata under their
  // own keys. The mapper reads it back through `readTenantPurgeStepPayload`, never trusting the shape.
  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;
}
