import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('tenant_storage_operations', { schema: 'shared' })
export class TenantStorageOperationEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @PrimaryColumn({ name: 'id', type: 'uuid' })
  id!: string;

  @Column({ name: 'storage_path', type: 'text' })
  storagePath!: string;

  @Column({ name: 'bucket', type: 'varchar', length: 10 })
  bucket!: 'private' | 'public';

  @Column({ name: 'status', type: 'varchar', length: 10 })
  status!: 'RESERVED' | 'READY' | 'PROMOTING';

  @Column({ name: 'generation', type: 'text', nullable: true })
  generation!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'created_at', type: 'timestamptz', update: false })
  createdAt!: Date;
}
