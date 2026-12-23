import { assertStoragePrefix } from './assert-storage-prefix';
import { InvalidStoragePrefixError } from './invalid-storage-prefix.error';

describe('assertStoragePrefix', () => {
  it.each(['tenants/tenant-1/', 'tmp/tenant-1/', 'tenants/tenant-1/bookings/'])(
    'accepts %s',
    (prefix) => {
      expect(() => assertStoragePrefix(prefix)).not.toThrow();
    },
  );

  it.each([
    ['an empty prefix', ''],
    ['a prefix without a trailing slash', 'tenants/tenant-1'],
    ['a single top-level folder', 'tenants/'],
    ['the bucket root', '/'],
    ['an empty segment', 'tenants//'],
    ['a leading slash', '/tenants/tenant-1/'],
  ])('rejects %s', (_label, prefix) => {
    expect(() => assertStoragePrefix(prefix)).toThrow(InvalidStoragePrefixError);
  });
});
