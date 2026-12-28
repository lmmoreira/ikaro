import type { FactoryProvider } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ProviderCustomerIdentityBuilder } from '../../../../test/builders/billing';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { AsaasBillingProvider } from '../providers/asaas-billing.provider';
import { FakeBillingProvider } from '../providers/fake-billing.provider';
import {
  ASAAS_BILLING_PROVIDER_PROVIDER,
  BILLING_APP_ENV_PROVIDER,
  BILLING_PROVISIONING_CONFIG_PROVIDER,
  USD_FAKE_BILLING_PROVIDER_PROVIDER,
} from './billing-config.providers';

function configOf(values: Record<string, string>): ConfigService {
  return {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      if (values[key] === undefined) throw new Error(`Missing ${key}`);
      return values[key];
    },
  } as unknown as ConfigService;
}

describe('Billing config providers', () => {
  describe('BILLING_PROVISIONING_CONFIG_PROVIDER', () => {
    const factory = (BILLING_PROVISIONING_CONFIG_PROVIDER as FactoryProvider).useFactory;

    it('carries the app env it is given and the owner slug from PLATFORM_OWNER_TENANT_SLUG', () => {
      expect(factory(configOf({ PLATFORM_OWNER_TENANT_SLUG: 'ikaro' }), 'staging')).toEqual({
        appEnv: 'staging',
        platformOwnerSlug: 'ikaro',
      });
    });

    it('has no owner slug when the variable is unset', () => {
      expect(factory(configOf({}), 'local')).toEqual({ appEnv: 'local', platformOwnerSlug: null });
    });
  });

  describe('USD_FAKE_BILLING_PROVIDER_PROVIDER (M28-S02)', () => {
    const factory = (USD_FAKE_BILLING_PROVIDER_PROVIDER as FactoryProvider).useFactory;

    it('builds a FakeBillingProvider of the Stripe flavour: a customer with no email is refused', async () => {
      const provider = factory(new FixedClock());

      expect(provider).toBeInstanceOf(FakeBillingProvider);
      await expect(
        provider.ensureCustomer(
          'tenant-1',
          new ProviderCustomerIdentityBuilder().withEmail(null).build(),
          null,
        ),
      ).rejects.toMatchObject({ reason: 'EMAIL_REQUIRED' });
    });

    it('builds a new instance on every call, so no state is shared with another fake', () => {
      expect(factory(new FixedClock())).not.toBe(factory(new FixedClock()));
    });
  });

  describe('ASAAS_BILLING_PROVIDER_PROVIDER', () => {
    const factory = (ASAAS_BILLING_PROVIDER_PROVIDER as FactoryProvider).useFactory;

    it('builds no adapter while ASAAS_API_KEY is unset, so no boot ever needs the secret', () => {
      expect(factory(configOf({}), 'production')).toBeNull();
    });

    it('builds the adapter once the key is set, in every environment', () => {
      expect(factory(configOf({ ASAAS_API_KEY: 'key' }), 'staging')).toBeInstanceOf(
        AsaasBillingProvider,
      );
      expect(factory(configOf({ ASAAS_API_KEY: 'key' }), 'production')).toBeInstanceOf(
        AsaasBillingProvider,
      );
    });
  });

  describe('BILLING_APP_ENV_PROVIDER', () => {
    it('resolves the environment from the process environment', () => {
      const factory = (BILLING_APP_ENV_PROVIDER as FactoryProvider).useFactory;

      expect(typeof factory()).toBe('string');
    });
  });
});
