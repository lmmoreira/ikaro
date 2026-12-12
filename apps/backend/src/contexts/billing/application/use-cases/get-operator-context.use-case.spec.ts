import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { GetOperatorContextUseCase } from './get-operator-context.use-case';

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

describe('GetOperatorContextUseCase', () => {
  let platform: InMemoryBillingPlatformPort;
  let useCase: GetOperatorContextUseCase;

  beforeEach(() => {
    platform = new InMemoryBillingPlatformPort();
    seed(platform, OWNER, 'ikaro');
    seed(platform, OTHER, 'some-wash');
    platform.ownerSlugs.add('ikaro');
    useCase = new GetOperatorContextUseCase(platform);
  });

  it('is true only for the owner tenant', async () => {
    await expect(useCase.execute({ tenantId: OWNER })).resolves.toEqual({ isPlatformOwner: true });
  });

  it('is false for every other tenant, never an error', async () => {
    await expect(useCase.execute({ tenantId: OTHER })).resolves.toEqual({
      isPlatformOwner: false,
    });
  });

  it('is false for everyone when the owner slug is unset', async () => {
    platform.ownerSlugs.clear();

    await expect(useCase.execute({ tenantId: OWNER })).resolves.toEqual({
      isPlatformOwner: false,
    });
  });
});
