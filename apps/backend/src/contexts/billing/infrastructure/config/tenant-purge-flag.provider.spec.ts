import type { FactoryProvider } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { TENANT_PURGE_FLAG_PROVIDER } from './tenant-purge-flag.provider';

function configOf(values: Record<string, boolean | undefined>): ConfigService {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

describe('TENANT_PURGE_FLAG_PROVIDER', () => {
  const factory = (TENANT_PURGE_FLAG_PROVIDER as FactoryProvider).useFactory;

  it('is_off_for_both_flags_when_the_variables_are_unset', () => {
    const flag = factory(configOf({}));
    expect(flag.isEnabled()).toBe(false);
    expect(flag.isAutomaticEnabled()).toBe(false);
  });

  it('reads_each_flag_independently_from_its_own_variable', () => {
    const purgeOnly = factory(configOf({ FEATURE_FLAG_TENANT_PURGE: true }));
    expect([purgeOnly.isEnabled(), purgeOnly.isAutomaticEnabled()]).toEqual([true, false]);
    const automaticOnly = factory(configOf({ FEATURE_FLAG_AUTOMATIC_TENANT_PURGE: true }));
    expect([automaticOnly.isEnabled(), automaticOnly.isAutomaticEnabled()]).toEqual([false, true]);
  });

  it('treats_only_a_boolean_true_as_on', () => {
    const flag = factory(configOf({ FEATURE_FLAG_TENANT_PURGE: false }));
    expect(flag.isEnabled()).toBe(false);
  });
});
