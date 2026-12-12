import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import type { RequestContext } from '../../../../shared/request/request-context';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { GetOperatorContextUseCase } from '../../application/use-cases/get-operator-context.use-case';
import { PlatformOwnerGuard } from '../http/platform-owner.guard';
import { BillingOperatorContextController } from './billing-operator-context.controller';

const OWNER = '0197b0a0-0000-7000-8000-0000000000a1';
const OTHER = '0197b0a0-0000-7000-8000-0000000000a2';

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

describe('BillingOperatorContextController', () => {
  let platform: InMemoryBillingPlatformPort;
  let tenantId: string;
  let controller: BillingOperatorContextController;

  beforeEach(() => {
    platform = new InMemoryBillingPlatformPort();
    seed(platform, OWNER, 'ikaro');
    seed(platform, OTHER, 'some-wash');
    platform.ownerSlugs.add('ikaro');
    tenantId = OWNER;
    controller = new BillingOperatorContextController(
      {
        get tenantId() {
          return tenantId;
        },
      } as unknown as RequestContext,
      new GetOperatorContextUseCase(platform),
    );
  });

  it('is open to any MANAGER and is NOT behind the owner guard (the nav asks it for every tenant)', () => {
    const guards = Reflect.getMetadata('__guards__', BillingOperatorContextController) as unknown[];

    expect(guards).toEqual([ManagerRoleGuard]);
    expect(guards).not.toContain(PlatformOwnerGuard);
  });

  it("answers true for the owner's manager", async () => {
    await expect(controller.operatorContext()).resolves.toEqual({ isPlatformOwner: true });
  });

  it('answers false, not a 404, for a manager of any other tenant', async () => {
    tenantId = OTHER;

    await expect(controller.operatorContext()).resolves.toEqual({ isPlatformOwner: false });
  });
});
