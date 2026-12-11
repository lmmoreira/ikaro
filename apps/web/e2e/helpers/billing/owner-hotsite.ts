import { test, type Page } from '@playwright/test';
import { loginAsStaff } from '../auth';
import {
  getHotsiteConfig,
  getPublicManifest,
  publishHotsite,
  toUpdateRequest,
  unpublishHotsite,
  updateHotsiteConfig,
} from '../hotsite/hotsite-api';
import { assertSingleWorker } from './clock-scope';

// Ikaro's OWN hotsite (the seeded `ikaro` tenant, its manager `admin@ikaro.com`) is the only one that may
// carry the `TRIAL_SIGNUP_CTA` section (UC-131) and the one the `/ikaro-trial` pages are branded as. It is
// shared, tenant-wide state that several specs read and three of them change, so a spec that changes it
// (a) runs with one worker (CI already does; locally `--workers=1`, the way these specs are run anyway: two
// workers could snapshot each other's change and restore it for good) and (b) puts it back, to what it
// was, published or not (`helpers/hotsite/hotsite-api.ts`, the same rule as the tenant settings). `snapshotOwnerHotsite`
// returns the restore, and a spec arms it before it changes anything.

export const OWNER_SLUG = 'ikaro';
export const OWNER_MANAGER_EMAIL = 'admin@ikaro.com';

export async function signInAsOwnerManager(page: Page): Promise<void> {
  await loginAsStaff(page, OWNER_MANAGER_EMAIL, OWNER_SLUG);
}

type Restore = () => Promise<void>;

// A snapshot of the owner's hotsite as it is now (saved content and whether it is published). The caller
// registers the returned restore for its `afterEach` BEFORE calling any function below that changes the
// hotsite: a change that stalls until the test times out has then already armed its own undo.
export async function snapshotOwnerHotsite(page: Page): Promise<Restore> {
  assertSingleWorker(test.info().config.workers, 'changes the shared owner hotsite');
  const original = toUpdateRequest(await getHotsiteConfig(page));
  const wasPublished = (await getPublicManifest(page, OWNER_SLUG)).isPublished;
  return async () => {
    await updateHotsiteConfig(page, original);
    if (wasPublished) await publishHotsite(page);
    else await unpublishHotsite(page);
  };
}

// Adds an enabled signup CTA to the owner's layout and publishes it. The seeded layout has no such
// section (the editor offers it as the extra row only the owner sees).
export async function publishOwnerSignupCta(
  page: Page,
  copy: { title: string; ctaLabel: string },
): Promise<void> {
  const before = await getHotsiteConfig(page);
  await updateHotsiteConfig(
    page,
    toUpdateRequest({
      ...before,
      layout: [
        ...before.layout.filter((module) => module.type !== 'TRIAL_SIGNUP_CTA'),
        { type: 'TRIAL_SIGNUP_CTA', enabled: true, data: copy },
      ],
    }),
  );
  await publishHotsite(page);
}

// The owner's hotsite as a draft: the `/ikaro-trial` pages must still be served (UC-128: independent of
// `isPublished`).
export async function unpublishOwnerHotsite(page: Page): Promise<void> {
  await unpublishHotsite(page);
}
