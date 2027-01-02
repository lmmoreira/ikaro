// @tier standard

import { INestApplication } from '@nestjs/common';
import { runBillingProviderContract } from '../../../../test/contracts/billing-provider.contract';
import {
  BR_FAKE_CONTRACT_FLAVOUR,
  fakeBillingHarness,
  US_FAKE_CONTRACT_FLAVOUR,
} from '../../../../test/contracts/fake-billing-provider.harness';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { CLOCK, IClock } from '../../../../shared/ports/clock.port';
import {
  BILLING_PROVIDER_REGISTRY,
  BillingProviderRegistryPort,
} from '../../application/ports/billing-provider.port';
import { BillingProviderRegistry } from './billing-provider.registry';
import { FakeBillingProvider } from './fake-billing.provider';

describe('BillingProviderRegistry wiring (integration)', () => {
  let app: INestApplication;
  let registry: BillingProviderRegistryPort;
  let clock: IClock;

  beforeAll(async () => {
    ({ app } = await createBillingIntegrationApp());
    registry = app.get<BillingProviderRegistryPort>(BILLING_PROVIDER_REGISTRY, { strict: false });
    clock = app.get<IClock>(CLOCK, { strict: false });
  });

  afterAll(async () => {
    await app.close();
  });

  it('binds the registry token to BillingProviderRegistry with useClass', () => {
    expect(registry).toBeInstanceOf(BillingProviderRegistry);
  });

  it('serves BRL_FAKE and USD_FAKE each with its own fake instance', () => {
    const brl = registry.resolve('BRL_FAKE');
    const usd = registry.resolve('USD_FAKE');

    expect(brl).toBeInstanceOf(FakeBillingProvider);
    expect(usd).toBeInstanceOf(FakeBillingProvider);
    expect(usd).not.toBe(brl);
  });

  // The registry hands out one shared fake per key, so each case starts from a clean scenario state:
  // a case that failed while the queue was paused must not leave the next ones paused.
  const resolved = (flavour: typeof BR_FAKE_CONTRACT_FLAVOUR) => async () => {
    const fake = registry.resolve(flavour.merchantProfileKey) as FakeBillingProvider;
    await fake.reenableWebhookQueue(flavour.merchantProfileKey);
    fake.drainDeliveries();
    return fakeBillingHarness(fake, clock, flavour);
  };

  runBillingProviderContract(
    'FakeBillingProvider (BRL_FAKE) resolved through the registry',
    resolved(BR_FAKE_CONTRACT_FLAVOUR),
    BR_FAKE_CONTRACT_FLAVOUR.capabilities,
  );

  runBillingProviderContract(
    'FakeBillingProvider (USD_FAKE) resolved through the registry',
    resolved(US_FAKE_CONTRACT_FLAVOUR),
    US_FAKE_CONTRACT_FLAVOUR.capabilities,
  );
});
