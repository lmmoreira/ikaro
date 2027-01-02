// @tier critical

import { uuidv7 } from '../domain/uuid-v7';
import {
  createTenantPurgeWorkWorld,
  type TenantPurgeWorkWorld,
} from '../../test/utils/tenant-purge-work-world';

const TABLE = 'purge_kit_probe_eraser';

describe('BatchEraser against a real table (integration)', () => {
  let world: TenantPurgeWorkWorld;

  beforeAll(async () => {
    world = await createTenantPurgeWorkWorld();
    await world.probe(TABLE).create();
  });

  afterAll(async () => {
    await world.probe(TABLE).drop();
    await world.cleanup();
  });

  it('eraser_never_touches_other_tenant: erasing tenant A leaves tenant B untouched', async () => {
    const probe = world.probe(TABLE);
    const key = await world.seedJob();
    const otherTenant = uuidv7();
    await probe.seed(key.tenantId, 35);
    await probe.seed(otherTenant, 35);

    const result = await world.service.execute({
      ...key,
      correlationId: 'corr-eraser',
      phase: { kind: 'REQUESTED', reason: 'OPERATOR_REQUEST' },
      work: async (session) => {
        await session.eraseTable('probe', (limit) =>
          probe.deleteBatch(key.tenantId, Math.min(limit, 10)),
        );
      },
    });

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(await probe.count(key.tenantId)).toBe(0);
    expect(await probe.count(otherTenant)).toBe(35);
    expect((await world.workRow(key))?.counts).toEqual({ probe: 35 });
    await world.ds.query(`DELETE FROM "shared"."${TABLE}" WHERE "tenant_id" = $1`, [otherTenant]);
  });
});
