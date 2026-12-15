import { ChargeBuilder } from '../../builders/billing';
import { InMemoryChargeRepository } from './in-memory-charge.repository';

// M27-S03b: the twin excludes a purge-requested tenant from every job selector, like the SQL does.
const NOW = new Date('2026-03-10T15:00:00Z');
const TENANT_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const TENANT_B = 'bbbbbbbb-0000-4000-8000-00000000000b';

describe('InMemoryChargeRepository purge exclusion', () => {
  let charges: InMemoryChargeRepository;

  beforeEach(async () => {
    charges = new InMemoryChargeRepository();
    for (const tenantId of [TENANT_A, TENANT_B]) {
      await charges.save(new ChargeBuilder().withTenantId(tenantId).build());
      // A payable charge (READY at the provider): the overdue selector's input.
      await charges.save(
        new ChargeBuilder()
          .withTenantId(tenantId)
          .withProviderReady('ASAAS', `pay_ready_${tenantId}`)
          .build(),
      );
      await charges.save(
        new ChargeBuilder()
          .withTenantId(tenantId)
          .withPaid('PIX', new Date('2026-03-10T14:00:00Z'))
          .build(),
      );
      await charges.save(
        new ChargeBuilder()
          .withTenantId(tenantId)
          .withProviderReady('ASAAS', `pay_${tenantId}`)
          .withStatus('CANCELED')
          .withProviderCancelPending()
          .build(),
      );
    }
    charges.purgeRequestedTenants.add(TENANT_A);
  });

  const tenantsOf = (refs: { tenantId: string }[]): string[] => [
    ...new Set(refs.map((r) => r.tenantId)),
  ];

  it.each([
    ['listPendingCreationForJob', () => charges.listPendingCreationForJob(NOW, 10)],
    ['listOverdueCandidatesForJob', () => charges.listOverdueCandidatesForJob('2099-01-01', 10)],
    ['listOpenDueForJob', () => charges.listOpenDueForJob('2099-01-01', 10)],
    [
      'listOpenDueBetweenForJob',
      () => charges.listOpenDueBetweenForJob('2000-01-01', '2099-01-01', 10),
    ],
    ['listOpenForJob', () => charges.listOpenForJob(10)],
    ['listRecentlyPaidForJob', () => charges.listRecentlyPaidForJob(new Date('2026-03-01'), 10)],
    ['listProviderCancelPendingForJob', () => charges.listProviderCancelPendingForJob(10)],
  ] as const)('%s leaves the marked tenant out and keeps the other', async (_name, select) => {
    const tenants = tenantsOf(await select());

    expect(tenants).toEqual([TENANT_B]);
  });

  it('claim_for_provider_creation_ignores_the_purge_marker: the selectors skip the tenant, the claim is eligibility and lease only', async () => {
    const awaiting = (tenantId: string) =>
      charges
        .findOpenByTenant(tenantId)
        .then((open) => open.find((c) => c.providerChargeId === null)!);
    const a = await awaiting(TENANT_A);
    const b = await awaiting(TENANT_B);

    expect(await charges.claimForProviderCreation(TENANT_A, a.id, NOW)).toBe(true);
    expect(await charges.claimForProviderCreation(TENANT_B, b.id, NOW)).toBe(true);
  });
});
