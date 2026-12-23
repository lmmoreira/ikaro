import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { InvalidStoragePrefixError } from '../../../shared/domain/invalid-storage-prefix.error';
import { tenantStoragePrefixes } from './tenant-storage-prefixes';

describe('tenantStoragePrefixes', () => {
  it('returns exactly the three folders: permanent in both buckets, tmp in the private one', () => {
    const tenantId = uuidv7();

    expect(tenantStoragePrefixes(tenantId)).toEqual([
      { bucket: 'private', prefix: `tenants/${tenantId}/`, countKey: 'gcs_private_tenants' },
      { bucket: 'public', prefix: `tenants/${tenantId}/`, countKey: 'gcs_public_tenants' },
      { bucket: 'private', prefix: `tmp/${tenantId}/`, countKey: 'gcs_private_tmp' },
    ]);
  });

  it('builds the prefixes from the lowercase id when handed an uppercase one', () => {
    const tenantId = uuidv7();

    expect(tenantStoragePrefixes(tenantId.toUpperCase())).toEqual(tenantStoragePrefixes(tenantId));
  });

  it.each(['', 'tenant-a', '../x', 'tenants/', uuidv7() + '/'])(
    'rejects %j as a tenant id',
    (tenantId) => {
      expect(() => tenantStoragePrefixes(tenantId)).toThrow(InvalidStoragePrefixError);
    },
  );
});
