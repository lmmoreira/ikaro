import { InMemoryStorageService } from '../../test/infrastructure/in-memory-storage.service';
import { AppLogger } from '../observability/app-logger';
import {
  beginTenantPromotions,
  executeTenantImagePromotion,
  prepareTenantImagePromotion,
} from './tenant-image-promotion';
import { InMemoryTenantStorageOperationRepository } from '../../test/repositories/shared/in-memory-tenant-storage-operation.repository';

const TENANT = '10000000-0000-4000-8000-000000000001';
const OTHER_TENANT = '10000000-0000-4000-8000-000000000002';

class InvalidPathError extends Error {}

function rules(overrides: { permanentPrefix?: string; tmpPurpose?: string } = {}) {
  return {
    permanentPrefix: `tenants/${TENANT}/`,
    invalidPathError: (path: string) => new InvalidPathError(path),
    ...overrides,
  };
}

describe('prepareTenantImagePromotion()', () => {
  let storage: InMemoryStorageService;

  beforeEach(() => {
    storage = new InMemoryStorageService();
  });

  it('plans the move of an uploaded tmp image to its permanent hotsite path', async () => {
    const tmp = `tmp/${TENANT}/gallery/u1/a.webp`;
    const generation = storage.markAsUploaded(tmp);

    await expect(prepareTenantImagePromotion(storage, tmp, TENANT, rules())).resolves.toEqual({
      tenantId: TENANT,
      from: tmp,
      to: `tenants/${TENANT}/hotsite/gallery/u1/a.webp`,
      sourceGeneration: generation,
    });
  });

  it('rejects the empty placeholder an upload reservation created: nobody uploaded over it', async () => {
    const tmp = `tmp/${TENANT}/gallery/u1/a.webp`;
    storage.simulateClientUpload(tmp, 0);

    await expect(prepareTenantImagePromotion(storage, tmp, TENANT, rules())).rejects.toBeInstanceOf(
      InvalidPathError,
    );
  });

  it('rejects a tmp path that was never uploaded', async () => {
    const tmp = `tmp/${TENANT}/gallery/u1/a.webp`;
    await expect(prepareTenantImagePromotion(storage, tmp, TENANT, rules())).rejects.toBeInstanceOf(
      InvalidPathError,
    );
  });

  it("rejects another tenant's tmp path", async () => {
    const tmp = `tmp/${OTHER_TENANT}/gallery/u1/a.webp`;
    storage.markAsUploaded(tmp);
    await expect(prepareTenantImagePromotion(storage, tmp, TENANT, rules())).rejects.toBeInstanceOf(
      InvalidPathError,
    );
  });

  it('rejects a booking-shaped tmp path (no purpose segment)', async () => {
    const tmp = `tmp/${TENANT}/u1/photo.webp`;
    storage.markAsUploaded(tmp);
    await expect(prepareTenantImagePromotion(storage, tmp, TENANT, rules())).rejects.toBeInstanceOf(
      InvalidPathError,
    );
  });

  it('accepts only the required tmp purpose when one is set', async () => {
    const wrong = `tmp/${TENANT}/gallery/u1/a.webp`;
    const right = `tmp/${TENANT}/service-profile/u1/a.webp`;
    storage.markAsUploaded(wrong);
    const rightGeneration = storage.markAsUploaded(right);
    const withPurpose = rules({ tmpPurpose: 'service-profile' });

    await expect(
      prepareTenantImagePromotion(storage, wrong, TENANT, withPurpose),
    ).rejects.toBeInstanceOf(InvalidPathError);
    await expect(prepareTenantImagePromotion(storage, right, TENANT, withPurpose)).resolves.toEqual(
      {
        tenantId: TENANT,
        from: right,
        to: `tenants/${TENANT}/hotsite/service-profile/u1/a.webp`,
        sourceGeneration: rightGeneration,
      },
    );
  });

  it('needs nothing moved for an existing permanent path inside the prefix', async () => {
    const permanent = `tenants/${TENANT}/hotsite/gallery/u1/a.webp`;
    storage.markAsUploaded(permanent);
    await expect(
      prepareTenantImagePromotion(storage, permanent, TENANT, rules()),
    ).resolves.toBeNull();
  });

  it('rejects a permanent path outside the prefix or that does not exist', async () => {
    const outside = `tenants/${OTHER_TENANT}/hotsite/gallery/u1/a.webp`;
    const missing = `tenants/${TENANT}/hotsite/gallery/u1/missing.webp`;
    storage.markAsUploaded(outside);

    await expect(
      prepareTenantImagePromotion(storage, outside, TENANT, rules()),
    ).rejects.toBeInstanceOf(InvalidPathError);
    await expect(
      prepareTenantImagePromotion(storage, missing, TENANT, rules()),
    ).rejects.toBeInstanceOf(InvalidPathError);
  });

  it('honours a narrower permanent prefix', async () => {
    const hotsiteImage = `tenants/${TENANT}/hotsite/gallery/u1/a.webp`;
    storage.markAsUploaded(hotsiteImage);
    const narrow = rules({ permanentPrefix: `tenants/${TENANT}/hotsite/service-profile/` });
    await expect(
      prepareTenantImagePromotion(storage, hotsiteImage, TENANT, narrow),
    ).rejects.toBeInstanceOf(InvalidPathError);
  });
});

describe('executeTenantImagePromotion()', () => {
  it('copies each promotion to the public bucket, deletes the tmp source and the superseded objects', async () => {
    const storage = new InMemoryStorageService();
    const logger = new AppLogger('test');
    const sourceGeneration = storage.markAsUploaded('tmp/t/p/u/a.webp');

    await executeTenantImagePromotion(
      storage,
      new InMemoryTenantStorageOperationRepository(),
      logger,
      [
        {
          tenantId: 't',
          from: 'tmp/t/p/u/a.webp',
          to: 'tenants/t/hotsite/p/u/a.webp',
          sourceGeneration,
        },
      ],
      ['tenants/t/hotsite/p/old.webp'],
    );

    expect(storage.copiedPaths).toEqual([
      {
        sourcePath: 'tmp/t/p/u/a.webp',
        destinationPath: 'tenants/t/hotsite/p/u/a.webp',
        destinationBucket: 'public',
      },
    ]);
    expect(storage.deletedPaths).toEqual(['tmp/t/p/u/a.webp', 'tenants/t/hotsite/p/old.webp']);
  });

  it('never rethrows: a failing copy is logged and the other operations still run', async () => {
    const storage = new InMemoryStorageService();
    const logger = new AppLogger('test');
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    jest.spyOn(storage, 'copy').mockRejectedValueOnce(new Error('boom'));

    await expect(
      executeTenantImagePromotion(
        storage,
        new InMemoryTenantStorageOperationRepository(),
        logger,
        [
          {
            tenantId: 't',
            from: 'tmp/t/p/u/a.webp',
            to: 'tenants/t/hotsite/p/u/a.webp',
            sourceGeneration: '1',
          },
        ],
        ['tenants/t/hotsite/p/old.webp'],
      ),
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(storage.deletedPaths).toEqual(['tenants/t/hotsite/p/old.webp']);
  });

  it('settles each promotion record once its copy has returned, whether it succeeded or failed', async () => {
    const storage = new InMemoryStorageService();
    const operations = new InMemoryTenantStorageOperationRepository();
    const logger = new AppLogger('test');
    jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    const okGeneration = storage.markAsUploaded('tmp/t/p/u/ok.webp');
    const failGeneration = storage.markAsUploaded('tmp/t/p/u/fail.webp');
    const promotions = [
      {
        tenantId: 't',
        from: 'tmp/t/p/u/ok.webp',
        to: 'tenants/t/hotsite/p/u/ok.webp',
        sourceGeneration: okGeneration,
      },
      {
        tenantId: 't',
        from: 'tmp/t/p/u/fail.webp',
        to: 'tenants/t/hotsite/p/u/fail.webp',
        sourceGeneration: failGeneration,
      },
    ];
    await beginTenantPromotions(operations, 't', promotions);
    expect(operations.all.map((row) => row.status)).toEqual(['PROMOTING', 'PROMOTING']);
    jest.spyOn(storage, 'copy').mockImplementation(async (from) => {
      if (from.endsWith('fail.webp')) throw new Error('boom');
    });

    await executeTenantImagePromotion(storage, operations, logger, promotions, []);

    expect(operations.all).toEqual([]);
  });

  it('a record that cannot be settled stays outstanding and is logged, never thrown', async () => {
    const storage = new InMemoryStorageService();
    const operations = new InMemoryTenantStorageOperationRepository();
    const logger = new AppLogger('test');
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    const sourceGeneration = storage.markAsUploaded('tmp/t/p/u/a.webp');
    const promotions = [
      {
        tenantId: 't',
        from: 'tmp/t/p/u/a.webp',
        to: 'tenants/t/hotsite/p/u/a.webp',
        sourceGeneration,
      },
    ];
    await beginTenantPromotions(operations, 't', promotions);
    jest.spyOn(operations, 'settle').mockRejectedValue(new Error('db down'));

    await expect(
      executeTenantImagePromotion(storage, operations, logger, promotions, []),
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalled();
    await expect(operations.countOutstanding('t', new Date())).resolves.toBe(1);
  });
});
