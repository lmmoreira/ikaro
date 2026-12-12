import type { ExecutionContext } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { PlatformOwnerGuard } from './platform-owner.guard';

const OWNER_TENANT = '0197b0a0-0000-7000-8000-0000000000a1';
const OTHER_TENANT = '0197b0a0-0000-7000-8000-0000000000a2';

function contextWith(headers: Record<string, string | undefined>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

function seed(platform: InMemoryBillingPlatformPort, tenantId: string, slug: string): void {
  platform.seed({
    tenantId,
    slug,
    countryCode: 'BR',
    timezone: 'America/Sao_Paulo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    isActive: true,
  });
}

async function statusOf(promise: Promise<unknown>): Promise<number | 'ok'> {
  try {
    await promise;
    return 'ok';
  } catch (err) {
    if (err instanceof HttpException) return err.getStatus();
    throw err;
  }
}

describe('PlatformOwnerGuard', () => {
  let platform: InMemoryBillingPlatformPort;
  let guard: PlatformOwnerGuard;

  beforeEach(() => {
    platform = new InMemoryBillingPlatformPort();
    seed(platform, OWNER_TENANT, 'ikaro');
    seed(platform, OTHER_TENANT, 'some-wash');
    platform.ownerSlugs.add('ikaro');
    guard = new PlatformOwnerGuard(platform);
  });

  it('lets the owner tenant through', async () => {
    await expect(guard.canActivate(contextWith({ 'x-tenant-id': OWNER_TENANT }))).resolves.toBe(
      true,
    );
  });

  it('answers 404, not 403, for any other tenant', async () => {
    await expect(
      statusOf(guard.canActivate(contextWith({ 'x-tenant-id': OTHER_TENANT }))),
    ).resolves.toBe(404);
  });

  it('answers 404 when no owner slug is configured (nobody is the owner)', async () => {
    platform.ownerSlugs.clear();

    await expect(
      statusOf(guard.canActivate(contextWith({ 'x-tenant-id': OWNER_TENANT }))),
    ).resolves.toBe(404);
  });

  it('answers 404 for a request with no tenant, and for an unknown tenant', async () => {
    await expect(statusOf(guard.canActivate(contextWith({})))).resolves.toBe(404);
    await expect(
      statusOf(
        guard.canActivate(contextWith({ 'x-tenant-id': '0197b0a0-0000-7000-8000-0000000000ff' })),
      ),
    ).resolves.toBe(404);
  });
});
