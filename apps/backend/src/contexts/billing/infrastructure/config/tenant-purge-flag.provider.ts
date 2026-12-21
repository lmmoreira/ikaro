import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  TENANT_PURGE_FLAG,
  type TenantPurgeFlag,
} from '../../application/ports/tenant-purge-flag.port';

/** The two rollout flags (`env.validation.ts`, default false), read once from the validated config. */
export const TENANT_PURGE_FLAG_PROVIDER: Provider = {
  provide: TENANT_PURGE_FLAG,
  inject: [ConfigService],
  useFactory: (config: ConfigService): TenantPurgeFlag => {
    const purge = config.get<boolean>('FEATURE_FLAG_TENANT_PURGE') === true;
    const automatic = config.get<boolean>('FEATURE_FLAG_AUTOMATIC_TENANT_PURGE') === true;
    return { isEnabled: () => purge, isAutomaticEnabled: () => automatic };
  },
};
