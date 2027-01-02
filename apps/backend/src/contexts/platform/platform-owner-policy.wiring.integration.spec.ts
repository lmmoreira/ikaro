// @tier standard

import { INestApplication } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { createSuspendedExperienceApp } from '../../test/utils/suspended-experience-integration-app';
import { PLATFORM_OWNER_POLICY, PlatformOwnerPolicy } from './domain/platform-owner.policy';
import { PlatformSettingsModule } from './platform-settings.module';
import { PlatformModule } from './platform.module';

const OWNER_SLUG = 'wiring-owner';

// M26-S42: `PlatformOwnerPolicy` is provided once, in `PlatformSettingsModule`, and exported; the
// Platform use cases that decide on the owner (UC-131) and Billing's owner guard must therefore
// resolve the SAME instance, built from the one `PLATFORM_OWNER_TENANT_SLUG` variable.
describe('PLATFORM_OWNER_POLICY wiring (integration)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env['PLATFORM_OWNER_TENANT_SLUG'] = OWNER_SLUG;
    ({ app } = await createSuspendedExperienceApp());
  });

  afterAll(async () => {
    await app.close();
    delete process.env['PLATFORM_OWNER_TENANT_SLUG'];
  });

  it('resolves one policy for Platform and for Billing, built from the one variable', () => {
    const fromSettings = app
      .select(PlatformSettingsModule)
      .get<PlatformOwnerPolicy>(PLATFORM_OWNER_POLICY, { strict: false });
    const fromPlatform = app
      .select(PlatformModule)
      .get<PlatformOwnerPolicy>(PLATFORM_OWNER_POLICY, { strict: false });
    const fromBilling = app
      .select(BillingModule)
      .get<PlatformOwnerPolicy>(PLATFORM_OWNER_POLICY, { strict: false });

    expect(fromPlatform).toBe(fromSettings);
    expect(fromBilling).toBe(fromSettings);
    expect(fromSettings.isOwner(OWNER_SLUG)).toBe(true);
    expect(fromSettings.isOwner('some-other-tenant')).toBe(false);
  });
});
